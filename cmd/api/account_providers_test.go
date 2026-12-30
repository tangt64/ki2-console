package main

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestExternalLogin(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "providers.json")
	ca := filepath.Join(dir, "ca.pem")
	enc := base64.RawURLEncoding.EncodeToString
	encode := func(v any) string { b, _ := json.Marshal(v); return enc(b) }
	key, e := rsa.GenerateKey(rand.Reader, 2048)
	if e != nil {
		t.Fatal(e)
	}
	var issuer, nonce, challenge, mode string
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		out := json.NewEncoder(w)
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			out.Encode(obj{"issuer": issuer, "authorization_endpoint": issuer + "/auth", "token_endpoint": issuer + "/token", "jwks_uri": issuer + "/keys", "id_token_signing_alg_values_supported": []string{"RS256"}})
		case "/keys":
			out.Encode(obj{"keys": []obj{{"kty": "RSA", "kid": "test", "alg": "RS256", "use": "sig", "n": enc(key.N.Bytes()), "e": "AQAB"}}})
		case "/token":
			sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
			if challenge == "" || challenge != enc(sum[:]) || r.FormValue("code") != "code" {
				http.Error(w, "invalid", 400)
				return
			}
			claims := obj{"iss": issuer, "aud": "console", "sub": "owner-123", "preferred_username": "admin", "exp": time.Now().Unix() + 90, "iat": time.Now().Unix(), "nonce": nonce}
			if mode == "nonce" {
				claims["nonce"] = "other"
			}
			if mode == "aud" {
				claims["aud"] = "different"
			}
			raw := encode(obj{"alg": "RS256", "kid": "test"}) + "." + encode(claims)
			digest := sha256.Sum256([]byte(raw))
			sig, _ := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
			if mode == "signature" {
				sig[0] ^= 1
			}
			out.Encode(obj{"access_token": "mock", "token_type": "Bearer", "id_token": raw + "." + enc(sig)})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	issuer = srv.URL
	if e = os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw}), 0600); e != nil {
		t.Fatal(e)
	}
	cfg, _ := json.Marshal(providerConfig{Issuer: issuer, ClientID: "console", ClientSecret: "test", CAFile: ca})
	if e = os.WriteFile(path, cfg, 0600); e != nil {
		t.Fatal(e)
	}
	p, e := loadProviders(path, "https://console.invalid")
	if e != nil {
		t.Fatal(e)
	}
	db, e := openAccounts(dir)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = db.seed("admin", nil, "secret"); e != nil {
		t.Fatal(e)
	}
	handler := externalHandler(t, path)
	w0 := httptest.NewRecorder()
	handler.ServeHTTP(w0, httptest.NewRequest("GET", "/oidc/start", nil))
	loc, e := url.Parse(w0.Header().Get("Location"))
	if e != nil || w0.Code != 303 {
		t.Fatal("OIDC redirect")
	}
	nonce = loc.Query().Get("nonce")
	challenge = loc.Query().Get("code_challenge")
	callback := httptest.NewRequest("GET", "/oidc/callback?code=code&state="+loc.Query().Get("state"), nil)
	callback.AddCookie(w0.Result().Cookies()[0])
	assertExternalSession(t, handler, callback, "oidc:")
	for _, scenario := range []string{"ok", "nonce", "aud", "signature", "state"} {
		mode = scenario
		w := httptest.NewRecorder()
		_, sent := p.oidcFlow(w, httptest.NewRequest("GET", "/oidc/start", nil))
		if !sent {
			t.Fatal("start")
		}
		location, _ := url.Parse(w.Header().Get("Location"))
		nonce = location.Query().Get("nonce")
		challenge = location.Query().Get("code_challenge")
		state := location.Query().Get("state")
		if mode == "state" {
			state += "x"
		}
		r := httptest.NewRequest("GET", "/oidc/callback?code=code&state="+state, nil)
		r.AddCookie(w.Result().Cookies()[0])
		id, _ := p.oidcFlow(httptest.NewRecorder(), r)
		if mode == "ok" {
			if !strings.HasPrefix(id, "oidc:admin:") {
				t.Fatal("missing id")
			}
			a, ok := db.externalAccount(id)
			if !ok || a.Admin || a.Name == "admin" {
				t.Fatal("account collision")
			}
			renamed, ok := db.externalAccount(externalName("oidc", "renamed", issuer, "owner-123"))
			if !ok || renamed.ID != a.ID {
				t.Fatal("mapping")
			}
			if repeat, _ := p.oidcFlow(httptest.NewRecorder(), r); repeat != "" {
				t.Fatal("replay")
			}
		} else if id != "" {
			t.Fatal(mode)
		}
	}
}
func TestLDAPSIntegration(t *testing.T) {
	cfg := os.Getenv("KI2_LDAP_TEST_CFG")
	if cfg == "" {
		t.Skip("requires disposable LDAPS fixture")
	}
	p, err := loadProviders(cfg, "https://console.invalid")
	if err != nil {
		t.Fatal(err)
	}
	pass, err := os.ReadFile(cfg + ".pass")
	if err != nil {
		t.Fatal(err)
	}
	handler := externalHandler(t, cfg)
	form := url.Values{"provider": {"ldap"}, "username": {"reader"}, "password": {strings.TrimSpace(string(pass))}}
	request := httptest.NewRequest("POST", "/login", strings.NewReader(form.Encode()))
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request.Header.Set("Origin", "https://console.invalid")
	assertExternalSession(t, handler, request, "ldap:")
	name, err := p.directory("reader", strings.TrimSpace(string(pass)))
	if err != nil || !strings.HasPrefix(name, "ldap:reader:") {
		t.Fatal("directory login")
	}
	if _, err = p.directory("reader", ""); err == nil {
		t.Fatal("empty password")
	}
	if _, err = p.directory("reader", "invalid"); err == nil {
		t.Fatal("invalid password")
	}
}

func externalHandler(t *testing.T, config string) http.Handler {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("KI2_AUTH_BOOTSTRAP_DIR", "")
	t.Setenv("KI2_AUTH_DB_DIR", dir)
	t.Setenv("KI2_AUTH_PROVIDERS_FILE", config)
	h, e := bcrypt.GenerateFromPassword([]byte("example-password-only"), 10)
	if e != nil {
		t.Fatal(e)
	}
	if os.WriteFile(filepath.Join(dir, "username"), []byte("admin"), 0600) != nil || os.WriteFile(filepath.Join(dir, "passwordHash"), h, 0600) != nil {
		t.Fatal("fixture")
	}
	handler, e := standaloneLogin(dir, "https://console.invalid", "", http.NotFoundHandler())
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(handler.(*standaloneServer).closeForTest)
	return handler
}
func assertExternalSession(t *testing.T, h http.Handler, r *http.Request, prefix string) {
	t.Helper()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 303 || w.Header().Get("Location") != "/console/" {
		t.Fatalf("session status %d", w.Code)
	}
	var session *http.Cookie
	for _, c := range w.Result().Cookies() {
		if c.Name == "__Host-ki2-standalone" {
			session = c
		}
	}
	if session == nil {
		t.Fatal("missing session")
	}
	for path, want := range map[string]int{"/console/targets": 200, "/console/accounts": 403, "/console/policy": 403} {
		req := httptest.NewRequest("GET", path, nil)
		req.AddCookie(session)
		w = httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s status %d", path, w.Code)
		}
		if want == 200 && !strings.Contains(w.Body.String(), prefix) {
			t.Fatal("missing identity")
		}
	}
}
