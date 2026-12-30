package main

import (
	"bufio"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"golang.org/x/crypto/bcrypt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAccountDelivery(t *testing.T) {
	l, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	messages := make(chan string, 8)
	go func() {
		for {
			c, e := l.Accept()
			if e != nil {
				return
			}
			c.SetDeadline(time.Now().Add(8 * time.Second))
			fmt.Fprint(c, "220 localhost ready\r\n")
			scan := bufio.NewScanner(c)
			for scan.Scan() {
				if scan.Text() != "DATA" {
					fmt.Fprint(c, "250 ok\r\n")
					continue
				}
				fmt.Fprint(c, "354 send\r\n")
				var raw string
				for scan.Scan() && scan.Text() != "." {
					raw += scan.Text() + "\n"
				}
				_, data, _ := strings.Cut(raw, "\n\n")
				decoded, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(data))
				messages <- string(decoded)
				fmt.Fprint(c, "250 accepted\r\n")
				break
			}
			c.Close()
		}
	}()
	d := t.TempDir()
	file := func(name string, b []byte) string {
		path := filepath.Join(d, name)
		if e := os.WriteFile(path, b, 0600); e != nil {
			t.Fatal(e)
		}
		return path
	}
	profiles, _ := json.Marshal(map[string]deliveryProfile{"sandbox": {Mode: "loopback", Address: l.Addr().String(), From: "sender@example.org"}})
	t.Setenv("KI2_AUTH_MAIL_FILE", file("mail", profiles))
	t.Setenv("KI2_AUTH_DB_DIR", d)
	t.Setenv("KI2_AUTH_BOOTSTRAP_DIR", "")
	t.Setenv("KI2_AUTH_POSTGRES_FILE", "")
	const pass = "initial-strong-1234"
	const origin = "https://test.invalid"
	hash, _ := bcrypt.GenerateFromPassword([]byte(pass), 10)
	file("username", []byte("admin"))
	file("passwordHash", hash)
	h, e := standaloneLogin(d, origin, file("token", []byte("stub")), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(h.(*standaloneServer).closeForTest)
	post := func(path, body string, c *http.Cookie, want int) *http.Cookie {
		req := httptest.NewRequest("POST", origin+path, strings.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		if strings.HasPrefix(body, "{") {
			req.Header.Set("Content-Type", "application/json")
		}
		if c != nil {
			req.AddCookie(c)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s got %d want %d", path, w.Code, want)
		}
		if cs := w.Result().Cookies(); len(cs) > 0 {
			return cs[0]
		}
		return nil
	}
	admin := post("/login", "username=admin&password="+pass, nil, 303)
	const route = "/console/account-mail"
	selectProfile := `{"action":"select","profile":"sandbox"}`
	post(route, selectProfile, admin, 200)
	send := func(action string) string {
		post(route, fmt.Sprintf(`{"action":"%s","name":"sample","to":"owner@example.org"}`, action), admin, 200)
		select {
		case text := <-messages:
			if action == "test" {
				if !strings.Contains(text, "연결 확인") {
					t.Fatal("test body")
				}
				return ""
			}
			lines := strings.Split(text, "\n")
			if len(lines) != 5 || len(lines[3]) != 43 || lines[1] != origin+"/account-setup" {
				t.Fatal("mail content")
			}
			return lines[3]
		case <-time.After(time.Second):
			t.Fatal("SMTP timeout")
		}
		return ""
	}
	redeem := func(code, pw string, n int) {
		post("/account-setup", url.Values{"token": {code}, "password": {pw}, "confirm": {pw}}.Encode(), nil, n)
	}
	send("test")
	post(route, `{"action":"select","profile":"disabled"}`, admin, 200)
	post(route, `{"action":"test","to":"owner@example.org"}`, admin, 400)
	post(route, selectProfile, admin, 200)
	old := send("invite")
	fresh := send("invite")
	redeem(old, pass, 409)
	redeem(fresh, pass, 303)
	redeem(fresh, pass, 409)
	user := post("/login", "username=sample&password="+pass, nil, 303)
	post(route, selectProfile, user, 403)
	expired := send("reset")
	s, e := openAccounts(d)
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if _, e = s.Exec("UPDATE account_tickets SET expires=0"); e != nil {
		t.Fatal(e)
	}
	redeem(expired, pass, 409)
	reset := send("reset")
	redeem(reset, "replacement-strong-1234", 303)
	post(route, selectProfile, user, 401)
	post("/login", "username=sample&password="+pass, nil, 401)
	post("/login", "username=sample&password=replacement-strong-1234", nil, 303)
}
