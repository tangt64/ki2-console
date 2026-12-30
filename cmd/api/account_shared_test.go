package main

import (
	"encoding/json"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSharedPostgresSessions(t *testing.T) {
	path := os.Getenv("KI2_TEST_EMPTY_PG_FILE")
	if path == "" {
		t.Skip("needs temporary PostgreSQL")
	}
	t.Setenv("KI2_AUTH_POSTGRES_FILE", path)
	dir := t.TempDir()
	t.Setenv("KI2_AUTH_DB_DIR", dir)
	t.Setenv("KI2_AUTH_BOOTSTRAP_DIR", "")
	const origin = "https://sessions.invalid"
	hash, _ := bcrypt.GenerateFromPassword([]byte("example-pass-strong"), 10)
	for name, b := range map[string][]byte{"username": []byte("admin"), "passwordHash": hash, "token": []byte("test")} {
		if e := os.WriteFile(filepath.Join(dir, name), b, 0600); e != nil {
			t.Fatal(e)
		}
	}
	replica := func() http.Handler {
		h, e := standaloneLogin(dir, origin, filepath.Join(dir, "token"), http.NotFoundHandler())
		if e != nil {
			t.Fatal(e)
		}
		t.Cleanup(h.(*standaloneServer).closeForTest)
		return h
	}
	a, b := replica(), replica()
	var cookie *http.Cookie
	call := func(h http.Handler, path, body string, want int) string {
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, origin+path, strings.NewReader(body))
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s got %d want %d", path, w.Code, want)
		}
		if path == "/login" {
			cookie = w.Result().Cookies()[0]
		}
		return w.Body.String()
	}
	const login = "username=admin&password=example-pass-strong"
	call(a, "/login", login, 303)
	call(b, "/console/targets", "", 200)
	c := replica()
	call(c, "/console/accounts", "", 200)
	raw := call(b, "/console/sessions", "", 200)
	var data struct {
		Sessions []struct {
			ID      string
			Current bool
		}
	}
	if json.Unmarshal([]byte(raw), &data) != nil || len(data.Sessions) != 1 || !data.Sessions[0].Current || strings.Contains(raw, cookie.Value) {
		t.Fatal("session isolation")
	}
	call(c, "/console/sessions", `{"id":"`+data.Sessions[0].ID+`"}`, 200)
	call(a, "/console/targets", "", 401)
	call(b, "/login", login, 303)
	call(a, "/logout", "logout=1", 303)
	call(b, "/console/targets", "", 401)
}
