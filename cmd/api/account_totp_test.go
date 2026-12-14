package main

import (
	"bytes"
	"encoding/base32"
	"encoding/json"
	"golang.org/x/crypto/bcrypt"
	"net/http/httptest"
	"testing"
	"time"
)

func TestConsoleTOTP(t *testing.T) {
	if otpCode([]byte("12345678901234567890"), 59/30) != "287082" {
		t.Fatal("RFC 6238 vector")
	}
	dir := t.TempDir()
	db, e := openAccounts(dir)
	if e != nil {
		t.Fatal(e)
	}
	const pass = "test-credential-only"
	h, _ := bcrypt.GenerateFromPassword([]byte(pass), 10)
	if e = db.seed("admin", h, "bootstrap"); e != nil {
		t.Fatal(e)
	}
	a, _ := db.account("admin")
	run := func(action, code string, recovered bool, want int) map[string]any {
		w := httptest.NewRecorder()
		body, _ := json.Marshal(obj{"action": action, "code": code, "password": pass})
		db.factorAPI(w, httptest.NewRequest("POST", "/", bytes.NewReader(body)), a, nil, recovered)
		if w.Code != want {
			t.Fatalf("%s got %d", action, w.Code)
		}
		var data map[string]any
		if json.Unmarshal(w.Body.Bytes(), &data) != nil {
			t.Fatal("JSON")
		}
		return data
	}
	start := run("start", "", false, 200)
	key, e := base32.StdEncoding.DecodeString(start["secret"].(string))
	if e != nil {
		t.Fatal(e)
	}
	run("confirm", "bad", false, 409)
	now := time.Now().Unix()
	first := otpCode(key, now/30)
	confirmed := run("confirm", first, false, 200)
	recovery := confirmed["recovery"].(string)
	var saved []byte
	var digest string
	if db.QueryRow("SELECT secret,recovery FROM factors").Scan(&saved, &digest) != nil || bytes.Contains(saved, key) || digest == recovery {
		t.Fatal("unprotected factor")
	}
	db.Close()
	db, e = openAccounts(dir)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if db.checkFactor(a.ID, first, now) || db.checkFactor(a.ID, "", now) {
		t.Fatal("missing or reused code accepted")
	}
	next := otpCode(key, now/30+1)
	if !db.checkFactor(a.ID, next, now+30) || db.checkFactor(a.ID, next, now+30) {
		t.Fatal("OTP replay")
	}
	if !db.checkFactor(a.ID, recovery, now+31) || db.checkFactor(a.ID, recovery, now+32) {
		t.Fatal("recovery replay")
	}
	a, _ = db.account("admin")
	run("disable", "", false, 409)
	run("disable", "", true, 200)
	if !db.checkFactor(a.ID, "", now) {
		t.Fatal("factor not removed")
	}
}
