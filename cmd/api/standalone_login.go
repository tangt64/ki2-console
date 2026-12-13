package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
	"golang.org/x/time/rate"
)

func standaloneLogin(dir, publicOrigin, tokenFile string, next http.Handler) (http.Handler, error) {
	endpoint, err := url.Parse(publicOrigin)
	if err != nil || endpoint.Host == "" || endpoint.User != nil || endpoint.Path != "" || endpoint.RawQuery != "" || endpoint.Fragment != "" || endpoint.ForceQuery ||
		(endpoint.Scheme != "https" && !(endpoint.Scheme == "http" && endpoint.Hostname() == "127.0.0.1")) {
		return nil, fmt.Errorf("KI2_AUTH_PUBLIC_ORIGIN must be HTTPS or HTTP loopback")
	}
	var setup *adminSetup
	var user string
	var hash []byte
	if stateDir := os.Getenv("KI2_AUTH_BOOTSTRAP_DIR"); stateDir != "" {
		ttl, e := time.ParseDuration(env("KI2_AUTH_BOOTSTRAP_TTL", "30m"))
		if e != nil || ttl <= 0 || ttl > time.Hour {
			return nil, fmt.Errorf("invalid bootstrap TTL")
		}
		user = "admin"
		setup, e = openAdminSetup(stateDir, ttl)
		if e != nil {
			return nil, e
		}
	} else {
		rawUser, e := os.ReadFile(filepath.Join(dir, "username"))
		user = strings.TrimSpace(string(rawUser))
		if e != nil || user == "" {
			return nil, fmt.Errorf("invalid login Secret username")
		}
		rawHash, e := os.ReadFile(filepath.Join(dir, "passwordHash"))
		hash = []byte(strings.TrimSpace(string(rawHash)))
		cost, costErr := bcrypt.Cost(hash)
		if e != nil || costErr != nil || cost < 10 || cost > 14 {
			return nil, fmt.Errorf("invalid login Secret bcrypt hash")
		}
	}
	const lifetime = 8 * time.Hour
	name := "ki2-standalone"
	secure := endpoint.Scheme == "https"
	if secure {
		name = "__Host-" + name
	}
	sessions := map[string]time.Time{}
	var mu sync.Mutex
	limiter := rate.NewLimiter(rate.Every(time.Second), 5)
	console := http.StripPrefix("/console", next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.URL.Path == "/healthz" && r.Method == http.MethodGet {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method != "GET" && r.Header.Get("Origin") != publicOrigin {
			reply(w, 403, obj{"error": "origin"})
			return
		}
		cookie := func(value string, age int) {
			http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: age, HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode})
		}
		session := ""
		if c, e := r.Cookie(name); e == nil {
			session = c.Value
		}
		switch {
		case r.URL.Path == "/setup" && setup != nil && r.Method == "GET":
			if len(setup.passwordHash()) != 0 {
				http.Redirect(w, r, "/login", 303)
				return
			}
			writeSetup(w, 200, "")
			return
		case r.URL.Path == "/setup" && setup != nil && r.Method == "POST":
			if !limiter.Allow() {
				writeSetup(w, 429, "잠시 후 다시 시도하세요.")
				return
			}
			setup.submit(w, r)
			return
		case r.Method == "GET" && (r.URL.Path == "/" || r.URL.Path == "/login"):
			writeLocalLogin(w, 200, "", setup != nil && len(setup.passwordHash()) == 0)
			return
		case r.Method == "POST" && r.URL.Path == "/logout":
			mu.Lock()
			delete(sessions, session)
			mu.Unlock()
			cookie("", -1)
			http.Redirect(w, r, "/", 303)
			return
		case r.Method == "POST" && r.URL.Path == "/login":
			if !limiter.Allow() {
				writeLocalLogin(w, 429, "잠시 후 다시 로그인하세요.")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, 2048)
			currentHash := hash
			if setup != nil {
				currentHash = setup.passwordHash()
			}
			valid := bcrypt.CompareHashAndPassword(currentHash, []byte(r.PostFormValue("password"))) == nil
			if !valid || r.PostFormValue("username") != user {
				writeLocalLogin(w, 401, "아이디 또는 비밀번호를 확인하세요.")
				return
			}
			var secret [32]byte
			if _, e := rand.Read(secret[:]); e != nil {
				reply(w, 500, obj{"error": "session"})
				return
			}
			now := time.Now()
			sessionNew := hex.EncodeToString(secret[:])
			mu.Lock()
			for k, v := range sessions {
				if !v.After(now) {
					delete(sessions, k)
				}
			}
			delete(sessions, session)
			if len(sessions) >= 128 {
				mu.Unlock()
				reply(w, 503, obj{"error": "session limit"})
				return
			}
			sessions[sessionNew] = now.Add(lifetime)
			mu.Unlock()
			cookie(sessionNew, int(lifetime.Seconds()))
			http.Redirect(w, r, "/console/", 303)
			return
		}
		mu.Lock()
		authenticated := sessions[session].After(time.Now())
		mu.Unlock()
		if !authenticated {
			if r.Method == "GET" && r.URL.Path == "/console/" {
				http.Redirect(w, r, "/login", 303)
				return
			}
			reply(w, 401, obj{"error": "로그인이 필요합니다."})
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/console/") {
			http.NotFound(w, r)
			return
		}
		token, err := os.ReadFile(tokenFile)
		if err != nil || !bearer.MatchString("Bearer "+strings.TrimSpace(string(token))) {
			reply(w, 503, obj{"error": "Kubernetes 인증 정보를 읽을 수 없습니다."})
			return
		}
		r.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
		console.ServeHTTP(w, r)
	}), nil
}

func writeLocalLogin(w http.ResponseWriter, status int, message string, pending ...bool) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
	setupLink := ""
	if len(pending) > 0 && pending[0] {
		setupLink = `<p><a href="/setup">관리자 초기 설정</a></p>`
	}
	w.WriteHeader(status)
	fmt.Fprintf(w, `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KI² Console 로그인</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:#f3f4f6;color:#222;font:16px system-ui}main{width:min(100%%,400px);padding:24px;border:1px solid #d9d9d9;border-radius:12px;background:#fff}h1{margin:0;font-size:25px}form,label{display:grid;gap:8px}form{gap:14px}input,button{width:100%%;min-height:44px;border:1px solid #bcbcbc;border-radius:6px;padding:8px 12px;font:inherit}button{border-color:#e9b800;background:#ffda35;color:#262015;font-weight:650}p[role=alert]{color:#a32323}p[role=alert]:empty{display:none}
</style><main><h1>KI² Console 로그인</h1><p>KI² Console 계정으로 로그인하세요.</p><p role="alert">%s</p><form action="/login" method="post"><label>아이디<input name="username" required maxlength="64" autocomplete="username"></label><label>비밀번호<input type="password" name="password" required maxlength="72" autocomplete="current-password"></label><button>로그인</button></form><p><a href="https://www.terminal-lab.kr/?view=magnum">터미널랩 계정으로 로그인</a></p>%s</main></html>`, message, setupLink)
}
