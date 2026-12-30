package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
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
	"k8s.io/client-go/rest"
)

type standaloneServer struct {
	http.Handler
	closeDB func() error
}

func (s *standaloneServer) Close() error { return s.closeDB() }

func standaloneLogin(dir, publicOrigin, tokenFile string, next http.Handler, primary ...rest.Config) (http.Handler, error) {
	endpoint, err := url.Parse(publicOrigin)
	if err != nil || endpoint.Host == "" || endpoint.User != nil || endpoint.Path != "" || endpoint.RawQuery != "" || endpoint.Fragment != "" || endpoint.ForceQuery ||
		(endpoint.Scheme != "https" && !(endpoint.Scheme == "http" && endpoint.Hostname() == "127.0.0.1")) {
		return nil, fmt.Errorf("KI2_AUTH_PUBLIC_ORIGIN must be HTTPS or HTTP loopback")
	}
	targets, err := loadTargets(os.Getenv("KI2_CLUSTER_DIR"), tokenFile)
	if err != nil {
		return nil, err
	}
	providers, err := loadProviders(os.Getenv("KI2_AUTH_PROVIDERS_FILE"), publicOrigin)
	if err != nil {
		return nil, err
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
	dbDir := os.Getenv("KI2_AUTH_DB_DIR")
	source := "secret"
	if setup != nil {
		source = "bootstrap"
		dbDir = os.Getenv("KI2_AUTH_BOOTSTRAP_DIR")
		hash = setup.passwordHash()
	}
	if dbDir == "" {
		return nil, fmt.Errorf("KI2_AUTH_DB_DIR required for standalone Secret login")
	}
	accounts, err := openAccounts(dbDir)
	if err != nil {
		return nil, err
	}
	if err = accounts.seed(user, hash, source); err != nil {
		accounts.Close()
		return nil, err
	}

	mailer, mailErr := newAccountMailer(accounts, publicOrigin)
	if mailErr != nil {
		accounts.Close()
		return nil, mailErr
	}
	ticketLimiter := rate.NewLimiter(rate.Every(time.Second), 8)
	name := "ki2-standalone"
	secure := endpoint.Scheme == "https"
	if secure {
		name = "__Host-" + name
	}
	shared := sharedSessions{accounts, ticketDigest(publicOrigin + "|" + user + "|" + string(hash))}
	startedAt := time.Now()
	sessions := map[string]loginSession{}
	var mu sync.Mutex
	limiter := rate.NewLimiter(rate.Every(time.Second), 5)
	console := http.StripPrefix("/console", next)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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
		if r.URL.Path == "/account-setup" {
			mailer.setup(w, r, ticketLimiter, func(id int64) {
				mu.Lock()
				defer mu.Unlock()
				for key, sess := range sessions {
					if sess.id == id {
						endSession(sessions, key)
					}
				}
			})
			return
		}
		sameSite := http.SameSiteStrictMode
		if r.URL.Path == "/oidc/callback" {
			sameSite = http.SameSiteLaxMode
		}
		cookie := func(value string, age int) {
			http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: age, HttpOnly: true, Secure: secure, SameSite: sameSite})
		}
		session := ""
		if c, e := r.Cookie(name); e == nil {
			session = c.Value
		}
		var external string
		oidcRequest := r.Method == "GET" && (r.URL.Path == "/oidc/start" || r.URL.Path == "/oidc/callback")
		if oidcRequest {
			if !limiter.Allow() {
				writeLocalLogin(w, 429, "잠시 후 다시 시도하세요.")
				return
			}
			var sent bool
			external, sent = providers.oidcFlow(w, r)
			if sent {
				return
			}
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
			writeLocalLogin(w, 200, "", setup != nil && len(setup.passwordHash()) == 0, providers.Issuer != "", providers.LDAPURL != "")
			return
		case r.Method == "POST" && r.URL.Path == "/logout":
			mu.Lock()
			actor := sessions[session].name
			endSession(sessions, session)
			mu.Unlock()
			if accounts.pg {
				v, _ := shared.read(r.Context(), session)
				actor = v.name
				if shared.end(session) != nil {
					reply(w, 503, obj{"error": "로그아웃 처리 실패"})
					return
				}
			}
			if actor != "" {
				accounts.event(actor, "logout", "")
			}
			cookie("", -1)
			http.Redirect(w, r, "/", 303)
			return
		case oidcRequest || r.Method == "POST" && r.URL.Path == "/login":
			if !oidcRequest && !limiter.Allow() {
				writeLocalLogin(w, 429, "잠시 후 다시 로그인하세요.")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, 2048)
			currentHash := hash
			if setup != nil {
				currentHash = setup.passwordHash()
			}
			if setup != nil && len(hash) == 0 {
				if len(currentHash) == 0 {
					writeLocalLogin(w, 401, "초기 설정이 필요합니다.")
					return
				}
				if err := accounts.seed(user, currentHash, source); err != nil {
					reply(w, 503, obj{"error": "계정 저장소 오류"})
					return
				}
			}
			var a consoleAccount
			var valid bool
			directory := r.PostFormValue("provider") == "ldap"
			if oidcRequest || directory {
				if directory && !oidcRequest {
					external, _ = providers.directory(r.PostFormValue("username"), r.PostFormValue("password"))
				}
				a, valid = accounts.externalAccount(external)
			} else {
				a, valid = accounts.authenticate(r.PostFormValue("username"), r.PostFormValue("password"), currentHash)
			}
			otp := strings.TrimSpace(r.PostFormValue("otp"))
			recovered := false
			if valid {
				valid = accounts.checkFactor(a.ID, otp, time.Now().Unix())
				recovered = valid && len(otp) == 32
			}
			policy, policyErr := accounts.policy()
			if policyErr != nil {
				writeLocalLogin(w, 503, "정책을 읽을 수 없습니다.")
				return
			}
			lifetime := time.Duration(policy.SessionMinutes) * time.Minute
			if !accounts.recordAttempt(a, valid, policy, time.Now().Unix()) {
				writeLocalLogin(w, 401, "아이디, 비밀번호와 인증 코드를 확인하세요.")
				return
			}
			var secret [32]byte
			if _, e := rand.Read(secret[:]); e != nil {
				reply(w, 500, obj{"error": "session"})
				return
			}
			now := time.Now()
			sessionNew := hex.EncodeToString(secret[:])
			if accounts.pg {
				if issueErr := shared.issue(sessionNew, session, a, recovered, lifetime); issueErr != nil {
					if errors.Is(issueErr, errSessionLimit) {
						sessionLimitReply(w)
						return
					}
					reply(w, 503, obj{"error": "공유 세션 생성 실패"})
					return
				}
				cookie(sessionNew, int(lifetime.Seconds()))
				http.Redirect(w, r, "/console/", 303)
				return
			}
			mu.Lock()
			for k, v := range sessions {
				if !v.After(now) {
					endSession(sessions, k)
				}
			}
			occupied := len(sessions)
			if _, ok := sessions[session]; ok {
				occupied--
			}
			if occupied >= policy.MaxSessions {
				mu.Unlock()
				sessionLimitReply(w)
				return
			}
			endSession(sessions, session)
			life, cancel := context.WithTimeout(context.Background(), lifetime)
			sessions[sessionNew] = loginSession{recovered, a.ID, now.Add(lifetime), a.Name, a.Version, now, life, cancel}
			mu.Unlock()
			cookie(sessionNew, int(lifetime.Seconds()))
			http.Redirect(w, r, "/console/", 303)
			return
		}
		mu.Lock()
		active := sessions[session]
		mu.Unlock()
		if accounts.pg {
			v, e := shared.read(r.Context(), session)
			if e != nil && !errors.Is(e, sql.ErrNoRows) {
				reply(w, 503, obj{"error": "공유 세션 조회 실패"})
				return
			}
			active = v
			if e == nil {
				life, stop := context.WithDeadline(r.Context(), active.Time)
				defer stop()
				active.life = life
				go shared.watch(life, session, stop)
			}
		}
		valid := active.After(time.Now())
		var principal consoleAccount
		if valid {
			a, e := accounts.account(active.name)
			principal = a
			valid = e == nil && a.Version == active.version && !a.Disabled && active.id == a.ID
		}
		if !valid {
			mu.Lock()
			endSession(sessions, session)
			mu.Unlock()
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
		r, selectedToken, ok := targets.route(w, r, principal)
		if !ok {
			return
		}
		ctx, cancelRequest := context.WithCancel(r.Context())
		stop := context.AfterFunc(active.life, cancelRequest)
		defer stop()
		defer cancelRequest()
		r = r.WithContext(ctx)
		if r.URL.Path == "/console/factor" {
			if r.Method == "POST" && !limiter.Allow() {
				reply(w, 429, obj{"error": "잠시 후 다시 시도하세요."})
				return
			}
			accounts.factorAPI(w, r, principal, hash, active.recovery)
			return
		}
		if r.URL.Path == "/console/runtime-status" {
			if !principal.Admin {
				reply(w, 403, obj{"error": "관리자 전용"})
				return
			}
			if r.Method != "GET" {
				w.WriteHeader(405)
				return
			}
			accounts.runtimeStatus(w, r, startedAt)
			return
		}
		if r.URL.Path == "/console/policy" {
			accounts.policyAPI(w, r, principal)
			return
		}
		if r.URL.Path == "/console/sessions" {
			if accounts.pg {
				shared.manage(w, r, principal, session)
				return
			}
			accounts.sessionAPI(w, r, principal, session, &mu, sessions)
			return
		}
		if r.URL.Path == "/console/access-review" {
			var cfg rest.Config
			if len(primary) > 0 {
				cfg = primary[0]
			}
			accounts.reviewAccess(w, r, principal, cfg, selectedToken)
			return
		}
		if r.URL.Path == "/console/account-mail" {
			mailer.admin(w, r, principal)
			return
		}
		if r.URL.Path == "/console/accounts" {
			accounts.manage(w, r, principal)
			return
		}
		if principal.Name != user || !principal.Admin {
			var err error
			r, err = accounts.withIdentity(r, principal)
			if err != nil {
				reply(w, 503, obj{"error": "사용자 권한 조회 실패"})
				return
			}
		}
		token, err := os.ReadFile(selectedToken)
		if err != nil || !bearer.MatchString("Bearer "+strings.TrimSpace(string(token))) {
			reply(w, 503, obj{"error": "Kubernetes 인증 정보를 읽을 수 없습니다."})
			return
		}
		r.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
		identity, impersonated := r.Context().Value(localIdentityKey{}).(localIdentity)
		guard := func() bool {
			if accounts.pg {
				if _, err := shared.read(context.Background(), session); err != nil {
					return false
				}
			}
			current, err := accounts.account(principal.Name)
			if err != nil || current.Disabled || current.ID != principal.ID || current.Version != principal.Version || current.Admin != principal.Admin {
				return false
			}
			if !impersonated {
				return true
			}
			now, err := accounts.identity(current)
			return err == nil && identity.key() == now.key()
		}
		taskCtx := context.WithValue(r.Context(), taskGuard{}, guard)
		console.ServeHTTP(w, r.WithContext(context.WithValue(taskCtx, noticePrincipal{}, fmt.Sprintf("account:%d", principal.ID))))
	})
	return &standaloneServer{handler, func() error {
		mu.Lock()
		for key := range sessions {
			endSession(sessions, key)
		}
		mu.Unlock()
		return accounts.Close()
	}}, nil
}

func writeLocalLogin(w http.ResponseWriter, status int, message string, pending ...bool) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
	setupLink := ""
	if len(pending) > 0 && pending[0] {
		setupLink = `<p><a href="/setup">관리자 초기 설정</a></p>`
	}
	var loginOptions, providerLink string
	if len(pending) > 1 && pending[1] {
		providerLink = `<p><a href="/oidc/start">조직 계정으로 로그인 (OIDC)</a></p>`
	}
	if len(pending) > 2 && pending[2] {
		loginOptions = `<label>인증 방식<select name="provider"><option value="local">로컬 계정</option><option value="ldap">LDAP</option></select></label>`
	}
	if status != 200 {
		providerLink = `<p><a href="/login">로그인 방식 다시 선택</a></p>`
	}
	w.WriteHeader(status)
	fmt.Fprintf(w, `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%%3Csvg%%20xmlns%%3D%%22http%%3A%%2F%%2Fwww.w3.org%%2F2000%%2Fsvg%%22%%20viewBox%%3D%%220%%200%%20100%%20100%%22%%3E%%3Crect%%20width%%3D%%22100%%22%%20height%%3D%%22100%%22%%20rx%%3D%%2223%%22%%20fill%%3D%%22%%23FFDC40%%22%%2F%%3E%%3Cg%%20transform%%3D%%22translate(-1%%201)%%22%%3E%%3Cpath%%20fill%%3D%%22%%231E1F1C%%22%%20d%%3D%%22M15%%2028H26V47L41%%2028H55L36%%2051L56%%2076H42L26%%2055V76H15ZM58%%2028H69V76H58Z%%20M72%%2024Q74%%2016%%2083%%2016C94%%2016%%2096%%2026%%2089%%2032L83%%2037H93V43H72V38L84%%2027Q89%%2021%%2083%%2022Q80%%2022%%2078%%2027Z%%22%%2F%%3E%%3C%%2Fg%%3E%%3C%%2Fsvg%%3E"><title>KI² Console 로그인</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:#f3f4f6;color:#222;font:16px system-ui}main{width:min(100%%,400px);padding:24px;border:1px solid #d9d9d9;border-radius:12px;background:#fff}h1{margin:0;font-size:25px}form,label{display:grid;gap:8px}form{gap:14px}input,button{width:100%%;min-height:44px;border:1px solid #bcbcbc;border-radius:6px;padding:8px 12px;font:inherit}button{border-color:#e9b800;background:#ffda35;color:#262015;font-weight:650}p[role=alert]{color:#a32323}p[role=alert]:empty{display:none}
</style><main><h1 style="display:flex;align-items:center;gap:9px"><svg class="ki2-mark" role="img" aria-label="KI²" width="42" height="42" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#FFDC40" d="M45 3Q50 0 55 3L89 22Q94 25 94 31V69Q94 75 89 78L55 97Q50 100 45 97L11 78Q6 75 6 69V31Q6 25 11 22Z"/><g transform="translate(8 11) scale(.79)"><path fill="#1E1F1C" d="M15 28H26V47L41 28H55L36 51L56 76H42L26 55V76H15ZM58 28H69V76H58Z M72 24Q74 16 83 16C94 16 96 26 89 32L83 37H93V43H72V38L84 27Q89 21 83 22Q80 22 78 27Z"/></g></svg> Console 로그인</h1><p>KI² Console 계정으로 로그인하세요.</p><p role="alert">%s</p><form action="/login" method="post">%s<label>아이디<input name="username" required maxlength="64" autocomplete="username"></label><label>비밀번호<input type="password" name="password" required maxlength="72" autocomplete="current-password"></label><label>2단계 인증 사용 시<input type="password" name="otp" maxlength="64" autocomplete="one-time-code" placeholder="인증 앱 코드 또는 복구 코드"></label><button>로그인</button></form>%s%s</main></html>`, message, loginOptions, providerLink, setupLink)
}
