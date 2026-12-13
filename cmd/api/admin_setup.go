package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type setupState struct {
	Token   string    `json:"token,omitempty"`
	Expires time.Time `json:"expires,omitempty"`
	Hash    string    `json:"hash,omitempty"`
}

type adminSetup struct {
	mu    sync.Mutex
	path  string
	state setupState
}

func openAdminSetup(dir string, lifetime time.Duration) (*adminSetup, error) {
	a := &adminSetup{path: filepath.Join(dir, "admin-setup.json")}
	data, err := os.ReadFile(a.path)
	if err == nil {
		if json.Unmarshal(data, &a.state) != nil || (a.state.Hash == "" && (a.state.Token == "" || a.state.Expires.IsZero())) {
			return nil, errors.New("invalid administrator setup state")
		}
		return a, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	var token [32]byte
	if _, err = rand.Read(token[:]); err != nil {
		return nil, err
	}
	state := setupState{Token: hex.EncodeToString(token[:]), Expires: time.Now().Add(lifetime)}
	if err = a.save(state); err != nil {
		return nil, err
	}
	return a, nil
}

func (a *adminSetup) save(state setupState) error {
	f, err := os.CreateTemp(filepath.Dir(a.path), ".admin-setup-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(state)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), a.path); err != nil {
		return err
	}
	a.state = state
	return nil
}

func (a *adminSetup) passwordHash() []byte {
	a.mu.Lock()
	defer a.mu.Unlock()
	return []byte(a.state.Hash)
}

func (a *adminSetup) submit(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	if err := r.ParseForm(); err != nil {
		writeSetup(w, 400, "입력값을 확인하세요.")
		return
	}
	token, password := r.PostForm.Get("token"), r.PostForm.Get("password")
	a.mu.Lock()
	defer a.mu.Unlock()
	switch {
	case a.state.Hash != "":
		writeSetup(w, 409, "관리자 설정이 이미 완료되었습니다.")
	case !time.Now().Before(a.state.Expires):
		writeSetup(w, 410, "설정 토큰이 만료되었습니다.")
	case subtle.ConstantTimeCompare([]byte(token), []byte(a.state.Token)) != 1:
		writeSetup(w, 403, "설정 토큰을 확인하세요.")
	case len(password) < 12 || len(password) > 72 || password != r.PostForm.Get("confirm"):
		writeSetup(w, 400, "12~72바이트 비밀번호와 확인값을 입력하세요.")
	default:
		hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
		if err != nil || a.save(setupState{Hash: string(hash)}) != nil {
			writeSetup(w, 500, "관리자 설정을 저장하지 못했습니다.")
			return
		}
		http.Redirect(w, r, "/login", 303)
	}
}

func writeSetup(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; form-action 'self'; frame-ancestors 'none'")
	w.WriteHeader(status)
	fmt.Fprintf(w, `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>관리자 초기 설정</title><main><h1>관리자 초기 설정</h1><p role="alert">%s</p><form method="post" action="/setup"><p><label>초기 설정 토큰 <input name="token" type="password" required></label></p><p><label>새 비밀번호 <input name="password" type="password" autocomplete="new-password" required></label></p><p><label>비밀번호 확인 <input name="confirm" type="password" autocomplete="new-password" required></label></p><button>관리자 비밀번호 설정</button></form><p><a href="/login">로그인으로 돌아가기</a></p></main></html>`, message)
}

func printSetupToken() error {
	dir := os.Getenv("KI2_AUTH_BOOTSTRAP_DIR")
	if dir == "" {
		return errors.New("initial setup is disabled")
	}
	data, err := os.ReadFile(filepath.Join(dir, "admin-setup.json"))
	if err != nil {
		return err
	}
	var state setupState
	if json.Unmarshal(data, &state) != nil || state.Hash != "" || state.Token == "" || !time.Now().Before(state.Expires) {
		return errors.New("no active setup token")
	}
	fmt.Println(strings.TrimSpace(state.Token))
	return nil
}
