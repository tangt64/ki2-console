package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"database/sql"
	"encoding/base32"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

func factorKey(dir string) ([]byte, error) {
	path := os.Getenv("KI2_TOTP_KEY_FILE")
	if path == "" {
		path = filepath.Join(dir, "factor.key")
		if _, e := os.Stat(path); errors.Is(e, os.ErrNotExist) {
			key := make([]byte, 32)
			if _, e = rand.Read(key); e != nil {
				return nil, e
			}
			f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
			if e != nil {
				return nil, e
			}
			_, e = f.Write(key)
			if e == nil {
				e = f.Sync()
			}
			ce := f.Close()
			if e != nil {
				return nil, e
			}
			if ce != nil {
				return nil, ce
			}
		}
	}
	key, e := os.ReadFile(path)
	if e != nil || len(key) != 32 {
		return nil, errors.New("invalid factor encryption key")
	}
	return key, nil
}
func (s *accountStore) factorCipher() (cipher.AEAD, error) {
	b, e := aes.NewCipher(s.otpKey)
	if e != nil {
		return nil, e
	}
	return cipher.NewGCMWithRandomNonce(b)
}

// RFC 6238, 30 second period, 6 digits.
func otpCode(key []byte, step int64) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))
	mac := hmac.New(sha1.New, key)
	mac.Write(msg[:])
	sum := mac.Sum(nil)
	pos := sum[len(sum)-1] & 15
	num := binary.BigEndian.Uint32(sum[pos:pos+4]) & 0x7fffffff
	return fmt.Sprintf("%06d", num%1000000)
}
func (s *accountStore) checkFactor(id int64, code string, now int64) bool {
	var secret []byte
	var recovery string
	var last int64
	err := s.QueryRow("SELECT secret,recovery,last_step FROM factors WHERE account_id=? AND active=1", id).Scan(&secret, &recovery, &last)
	if errors.Is(err, sql.ErrNoRows) {
		return code == ""
	}
	if err != nil {
		return false
	}
	var result sql.Result
	if len(code) == 32 && subtle.ConstantTimeCompare([]byte(recovery), []byte(hash(code))) == 1 {
		result, err = s.Exec("UPDATE factors SET recovery='' WHERE account_id=? AND active=1 AND recovery=?", id, recovery)
	} else {
		aead, e := s.factorCipher()
		if e != nil {
			return false
		}
		key, e := aead.Open(nil, nil, secret, []byte(strconv.FormatInt(id, 10)))
		if e != nil {
			return false
		}
		step := validStep(key, code, now, last)
		if step < 0 {
			return false
		}
		result, err = s.Exec("UPDATE factors SET last_step=? WHERE account_id=? AND active=1 AND last_step<? AND secret=?", step, id, step, secret)
	}
	if err != nil {
		return false
	}
	n, e := result.RowsAffected()
	return e == nil && n == 1
}
func validStep(key []byte, code string, now, last int64) int64 {
	for _, step := range []int64{now / 30, now/30 - 1, now/30 + 1} {
		if step > last && subtle.ConstantTimeCompare([]byte(code), []byte(otpCode(key, step))) == 1 {
			return step
		}
	}
	return -1
}
func (s *accountStore) factorAPI(w http.ResponseWriter, r *http.Request, a consoleAccount, fallback []byte, recovered bool) {
	fail := func() { reply(w, 409, obj{"error": "비밀번호, 코드 또는 등록 상태를 확인하세요."}) }
	var active int
	if err := s.QueryRow("SELECT COUNT(*) FROM factors WHERE account_id=? AND active=1", a.ID).Scan(&active); err != nil {
		fail()
		return
	}
	if r.Method == "GET" {
		reply(w, 200, obj{"enabled": active == 1, "recovered": recovered})
		return
	}
	var b struct{ Action, Password, Code string }
	if r.Method != "POST" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&b) != nil {
		fail()
		return
	}
	current, ok := s.authenticate(a.Name, b.Password, fallback)
	if !ok || current.ID != a.ID || current.Version != a.Version {
		fail()
		return
	}
	now := time.Now().Unix()
	aad := []byte(strconv.FormatInt(a.ID, 10))
	cipher, e := s.factorCipher()
	if e != nil {
		fail()
		return
	}
	if b.Action == "start" && active == 0 {
		key := make([]byte, 20)
		if _, e = rand.Read(key); e != nil {
			fail()
			return
		}
		res, e := s.Exec("INSERT INTO factors VALUES(?,?,0,?,-1,'') ON CONFLICT(account_id) DO UPDATE SET secret=excluded.secret,expires=excluded.expires WHERE factors.active=0", a.ID, cipher.Seal(nil, nil, key, aad), now+600)
		if e != nil {
			fail()
			return
		}
		if n, _ := res.RowsAffected(); n != 1 {
			fail()
			return
		}
		reply(w, 200, obj{"secret": base32.StdEncoding.EncodeToString(key)})
		return
	}
	if b.Action == "disable" && (active != 1 || !recovered && !s.checkFactor(a.ID, b.Code, now)) {
		fail()
		return
	}
	tx, e := s.Begin()
	if e != nil {
		fail()
		return
	}
	defer tx.Rollback()
	var res sql.Result
	data := obj{"ok": true}
	switch b.Action {
	case "confirm":
		var encrypted []byte
		if tx.QueryRow("SELECT secret FROM factors WHERE account_id=? AND active=0 AND expires>?", a.ID, now).Scan(&encrypted) != nil {
			fail()
			return
		}
		key, err := cipher.Open(nil, nil, encrypted, aad)
		if err != nil {
			fail()
			return
		}
		step := validStep(key, b.Code, now, -1)
		if step < 0 {
			fail()
			return
		}
		raw := make([]byte, 16)
		if _, e = rand.Read(raw); e != nil {
			fail()
			return
		}
		recovery := hex.EncodeToString(raw)
		data["recovery"] = recovery
		res, e = tx.Exec("UPDATE factors SET active=1,last_step=?,recovery=? WHERE account_id=? AND active=0 AND secret=?", step, hash(recovery), a.ID, encrypted)
	case "disable":
		res, e = tx.Exec("DELETE FROM factors WHERE account_id=? AND active=1", a.ID)
	default:
		fail()
		return
	}
	if e != nil {
		fail()
		return
	}
	if n, _ := res.RowsAffected(); n != 1 {
		fail()
		return
	}
	res, e = tx.Exec("UPDATE accounts SET version=version+1 WHERE id=? AND version=?", a.ID, a.Version)
	if e != nil {
		fail()
		return
	}
	if n, _ := res.RowsAffected(); n != 1 || tx.Commit() != nil {
		fail()
		return
	}
	s.event(a.Name, "factor-"+b.Action, "")
	reply(w, 200, data)
}
