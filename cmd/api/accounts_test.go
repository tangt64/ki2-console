package main

import (
	"encoding/json"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAccountLogin(t *testing.T) {
	for _, source := range []string{"bootstrap", "secret"} {
		t.Run(source, func(t *testing.T) {
			d := t.TempDir()
			const origin = "https://test.invalid"
			t.Setenv("KI2_AUTH_BOOTSTRAP_DIR", "")
			t.Setenv("KI2_AUTH_DB_DIR", d)
			save := func(file string, data []byte) {
				if err := os.WriteFile(filepath.Join(d, file), data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			hash := func(pass string) []byte {
				h, e := bcrypt.GenerateFromPassword([]byte(pass), 10)
				if e != nil {
					t.Fatal(e)
				}
				return h
			}
			pass := "test-only-example"
			save("token", []byte("test-token"))
			if source == "bootstrap" {
				t.Setenv("KI2_AUTH_BOOTSTRAP_DIR", d)
			} else {
				save("username", []byte("admin"))
				save("passwordHash", hash(pass))
			}
			var h http.Handler
			start := func() {
				var e error
				h, e = standaloneLogin(d, origin, filepath.Join(d, "token"), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.Header.Get("Authorization") != "Bearer test-token" {
						t.Fatal("token")
					}
					if i, ok := r.Context().Value(localIdentityKey{}).(localIdentity); ok {
						if !strings.HasPrefix(i.User, "ki2:local:") {
							t.Fatal("invalid subject")
						}
						w.WriteHeader(403)
						return
					}
					w.WriteHeader(204)
				}))
				if e != nil {
					t.Fatal(e)
				}
				t.Cleanup(h.(*standaloneServer).closeForTest)
			}
			start()
			request := func(path string, values url.Values, c *http.Cookie, status int) *http.Cookie {
				m := "POST"
				if values == nil {
					m = "GET"
				}
				r := httptest.NewRequest(m, origin+path, strings.NewReader(values.Encode()))
				r.Header.Set("Origin", origin)
				r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
				if c != nil {
					r.AddCookie(c)
				}
				w := httptest.NewRecorder()
				h.ServeHTTP(w, r)
				if w.Code != status {
					t.Fatalf("%s got %d want %d", path, w.Code, status)
				}
				if cs := w.Result().Cookies(); len(cs) > 0 {
					return cs[0]
				}
				return nil
			}
			login := url.Values{"username": {"admin"}, "password": {pass}}
			if source == "bootstrap" {
				raw, e := os.ReadFile(filepath.Join(d, "admin-setup.json"))
				var state setupState
				if e != nil || json.Unmarshal(raw, &state) != nil || state.Token == "" {
					t.Fatal("setup")
				}
				form := url.Values{"token": {state.Token}, "password": {pass}, "confirm": {pass}}
				request("/setup", form, nil, 303)
				request("/setup", form, nil, 409)
			}
			c := request("/login", login, nil, 303)
			request("/console/", nil, c, 204)
			db, e := openAccounts(d)
			if e != nil {
				t.Fatal(e)
			}
			defer db.Close()
			a, e := db.account("admin")
			if e != nil || !a.Admin || a.Source != source {
				t.Fatal(e)
			}
			if source == "secret" && len(a.hash) > 0 {
				t.Fatal("copied Secret")
			}
			manage := func(cookie *http.Cookie, action, name string, expect int) {
				a, _ := db.account(name)
				raw, _ := json.Marshal(obj{"name": name, "id": a.ID, "version": a.Version, "action": action, "password": pass})
				req := httptest.NewRequest("POST", origin+"/console/accounts", strings.NewReader(string(raw)))
				req.AddCookie(cookie)
				req.Header.Set("Origin", origin)
				rec := httptest.NewRecorder()
				h.ServeHTTP(rec, req)
				if rec.Code != expect {
					t.Fatalf("%s %s got %d want %d", action, name, rec.Code, expect)
				}
			}
			manage(c, "delete", "admin", 409)
			manage(c, "lock", "admin", 409)
			manage(c, "create", "developer", 200)
			request("/console/accounts", nil, c, 200)
			dev := url.Values{"username": {"developer"}, "password": {pass}}
			dc := request("/login", dev, nil, 303)
			manage(dc, "delete", "admin", 403)
			request("/console/api", nil, dc, 403)
			manage(c, "lock", "developer", 200)
			request("/console/api", nil, dc, 401)
			request("/login", dev, nil, 401)
			manage(c, "unlock", "developer", 200)
			manage(c, "password", "developer", 200)
			manage(c, "delete", "developer", 200)
			manage(c, "create", "developer", 200)
			request("/console/api", nil, dc, 401)
			if _, e = db.Exec("UPDATE accounts SET version=version+1"); e != nil {
				t.Fatal(e)
			}
			request("/console/api", nil, c, 401)
			start()
			request("/login", login, nil, 303)
			next := hash("changed-test-only")
			if source == "secret" {
				save("passwordHash", next)
			} else if _, e = db.Exec("UPDATE accounts SET password_hash=?", next); e != nil {
				t.Fatal(e)
			}
			start()
			request("/login", login, nil, 401)
			login.Set("password", "changed-test-only")
			request("/login", login, nil, 303)
		})
	}
}

func (s *standaloneServer) closeForTest() { _ = s.Close() }
