package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/url"
	"os"
	"sort"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
	"golang.org/x/time/rate"
)

// Endpoints and credentials are provisioned together. The UI cannot redirect
// a configured credential to an arbitrary server.
type deliveryProfile struct {
	Mode, Address, User, Password, From, URL, Token, CAFile string
}

func mailAddress(s string) bool {
	a, e := mail.ParseAddress(s)
	return e == nil && a.Address == s && len(s) <= 254 && !strings.ContainsAny(s, "\r\n<>")
}
func (p deliveryProfile) send(ctx context.Context, to, body string) error {
	bad := errors.New("invalid delivery configuration")
	if !mailAddress(to) {
		return bad
	}
	cfg := &tls.Config{MinVersion: tls.VersionTLS12}
	if p.CAFile != "" {
		data, e := os.ReadFile(p.CAFile)
		cfg.RootCAs = x509.NewCertPool()
		if e != nil || !cfg.RootCAs.AppendCertsFromPEM(data) {
			return bad
		}
	}
	if p.Mode == "webhook" {
		u, e := url.Parse(p.URL)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
			return bad
		}
		raw, _ := json.Marshal(obj{"template": "account-access", "to": to, "text": body})
		r, e := http.NewRequestWithContext(ctx, "POST", p.URL, bytes.NewReader(raw))
		if e != nil {
			return bad
		}
		r.Header.Set("Content-Type", "application/json")
		if p.Token != "" {
			r.Header.Set("Authorization", "Bearer "+p.Token)
		}
		c := http.Client{Transport: &http.Transport{TLSClientConfig: cfg, DisableKeepAlives: true}, Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		res, e := c.Do(r)
		if e != nil {
			return e
		}
		defer res.Body.Close()
		if res.StatusCode/100 != 2 {
			return bad
		}
		return nil
	}
	host, _, e := net.SplitHostPort(p.Address)
	if e != nil || host == "" || !mailAddress(p.From) {
		return bad
	}
	if p.Mode != "starttls" && p.Mode != "tls" && !(p.Mode == "loopback" && net.ParseIP(host).IsLoopback() && p.User == "" && p.Password == "") {
		return bad
	}
	conn, e := (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "tcp", p.Address)
	if e != nil {
		return e
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(12 * time.Second))
	cfg.ServerName = host
	if p.Mode == "tls" {
		conn = tls.Client(conn, cfg)
	}
	c, e := smtp.NewClient(conn, host)
	if e != nil {
		return e
	}
	defer c.Close()
	if p.Mode == "starttls" {
		if e = c.StartTLS(cfg); e != nil {
			return e
		}
	}
	if p.User != "" {
		if e = c.Auth(smtp.PlainAuth("", p.User, p.Password, host)); e != nil {
			return e
		}
	}
	if e = c.Mail(p.From); e != nil {
		return e
	}
	if e = c.Rcpt(to); e != nil {
		return e
	}
	w, e := c.Data()
	if e != nil {
		return e
	}
	_, e = fmt.Fprintf(w, "From: %s\r\nTo: %s\r\nSubject: KI2 Console account\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n%s\r\n", p.From, to, base64.StdEncoding.EncodeToString([]byte(body)))
	if e != nil {
		return e
	}
	return w.Close()
}

type accountMailer struct {
	s        *accountStore
	origin   string
	profiles map[string]deliveryProfile
	throttle *rate.Limiter
}

func newAccountMailer(s *accountStore, origin string) (*accountMailer, error) {
	m := &accountMailer{s, origin, map[string]deliveryProfile{}, rate.NewLimiter(rate.Every(3*time.Second), 5)}
	file := os.Getenv("KI2_AUTH_MAIL_FILE")
	if file == "" {
		return m, nil
	}
	raw, e := os.ReadFile(file)
	if e != nil || json.Unmarshal(raw, &m.profiles) != nil || len(m.profiles) == 0 {
		return nil, errors.New("invalid mail profiles")
	}
	for name := range m.profiles {
		if !accountName.MatchString(name) || name == "disabled" {
			return nil, errors.New("invalid profile name")
		}
	}
	_, e = s.Exec("CREATE TABLE IF NOT EXISTS mail_choice(id INTEGER PRIMARY KEY, profile TEXT NOT NULL)")
	if e != nil {
		return nil, e
	}
	_, e = s.Exec("CREATE TABLE IF NOT EXISTS account_tickets(name TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, uid BIGINT NOT NULL, revision BIGINT NOT NULL, expires BIGINT NOT NULL)")
	return m, e
}
func ticketDigest(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}
func (m *accountMailer) admin(w http.ResponseWriter, r *http.Request, actor consoleAccount) {
	fail := func(n int, msg string) { reply(w, n, obj{"error": msg}) }
	if !actor.Admin {
		fail(403, "관리자 전용입니다.")
		return
	}
	active := "disabled"
	names := []string{}
	for name := range m.profiles {
		names = append(names, name)
	}
	sort.Strings(names)
	if len(names) > 0 {
		var current string
		if m.s.QueryRow("SELECT profile FROM mail_choice WHERE id=1").Scan(&current) == nil {
			if _, ok := m.profiles[current]; ok {
				active = current
			}
		}
	}
	if r.Method == "GET" {
		reply(w, 200, obj{"profiles": names, "active": active})
		return
	}
	if r.Method != "POST" {
		fail(405, "POST 요청이 필요합니다.")
		return
	}
	var q struct{ Action, Profile, Name, To string }
	if len(names) == 0 || json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&q) != nil {
		fail(400, "메일 설정을 확인하세요.")
		return
	}
	if q.Action == "select" {
		if _, ok := m.profiles[q.Profile]; !ok && q.Profile != "disabled" {
			fail(400, "잘못된 설정입니다.")
			return
		}
		tx, e := m.s.Begin()
		if e != nil {
			fail(503, "저장 오류")
			return
		}
		defer tx.Rollback()
		if _, e = tx.Exec("INSERT INTO mail_choice(id,profile) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET profile=excluded.profile", q.Profile); e == nil && q.Profile != active {
			_, e = tx.Exec("DELETE FROM account_tickets")
		}
		if e != nil || tx.Commit() != nil {
			fail(503, "저장 오류")
			return
		}
		m.s.event(actor.Name, "mail-select", q.Profile)
		reply(w, 200, obj{"ok": true})
		return
	}
	p, ok := m.profiles[active]
	if !ok || !mailAddress(q.To) {
		fail(400, "발송 설정과 이메일을 확인하세요.")
		return
	}
	if !m.throttle.Allow() {
		fail(429, "잠시 후 다시 시도하세요.")
		return
	}
	msg := "KI² Console 메일 연결 확인"
	digest := ""
	if q.Action != "test" {
		if !accountName.MatchString(q.Name) {
			fail(400, "아이디를 확인하세요.")
			return
		}
		var id, rev int64
		switch q.Action {
		case "invite":
			var count int
			if m.s.QueryRow("SELECT COUNT(*) FROM accounts WHERE name=?", q.Name).Scan(&count) != nil || count != 0 {
				fail(409, "이미 사용 중인 아이디입니다.")
				return
			}
		case "reset":
			a, e := m.s.account(q.Name)
			if e != nil || a.Admin || a.Disabled || a.Source != "local" {
				fail(409, "활성 로컬 사용자만 가능합니다.")
				return
			}
			id, rev = a.ID, a.Version
		default:
			fail(400, "잘못된 요청입니다.")
			return
		}
		var raw [32]byte
		if _, e := rand.Read(raw[:]); e != nil {
			fail(503, "코드 생성 오류")
			return
		}
		token := base64.RawURLEncoding.EncodeToString(raw[:])
		digest = ticketDigest(token)
		if _, e := m.s.Exec("DELETE FROM account_tickets WHERE expires<=?", time.Now().Unix()); e != nil {
			fail(503, "만료 코드 정리 오류")
			return
		}
		_, e := m.s.Exec("INSERT INTO account_tickets(name,digest,uid,revision,expires) VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET digest=excluded.digest,uid=excluded.uid,revision=excluded.revision,expires=excluded.expires", q.Name, digest, id, rev, time.Now().Unix()+900)
		if e != nil {
			fail(503, "코드 저장 오류")
			return
		}
		msg = fmt.Sprintf("KI² Console %s · 비밀번호 설정\n%s/account-setup\n15분 이내에 일회용 코드를 입력하세요.\n%s\n요청한 적이 없다면 관리자에게 문의하세요.", q.Name, m.origin, token)
	}
	if p.send(r.Context(), q.To, msg) != nil {
		if digest != "" {
			m.s.Exec("DELETE FROM account_tickets WHERE digest=?", digest)
		}
		fail(502, "메일 발송에 실패했습니다.")
		return
	}
	m.s.event(actor.Name, "mail-"+q.Action, q.Name)
	reply(w, 200, obj{"ok": true})
}
func (m *accountMailer) setup(w http.ResponseWriter, r *http.Request, limiter *rate.Limiter, revoke func(int64)) {
	if len(m.profiles) == 0 {
		http.NotFound(w, r)
		return
	}
	if r.Method == "GET" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
		fmt.Fprint(w, `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KI² 비밀번호 설정</title><style>body{background:#242424;font:16px system-ui;margin:5vh auto;padding:1rem;max-width:26rem}form{background:white;border-radius:14px;padding:1.5rem}input,button{display:block;padding:12px;width:100%;box-sizing:border-box;border:1px solid #999;border-radius:6px;margin:6px 0 16px}button{background:#ffda34;font-weight:700}</style><form method="post"><h2>KI² 비밀번호 설정</h2><label>이메일 일회용 코드<input name="token" autocomplete="one-time-code" required></label><label>새 비밀번호<input type="password" name="password" autocomplete="new-password" required></label><label>비밀번호 확인<input type="password" name="confirm" autocomplete="new-password" required></label><button>저장 후 로그인</button></form></html>`)
		return
	}
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	if !limiter.Allow() {
		http.Error(w, "잠시 후 다시 시도하세요.", 429)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	pass := r.PostFormValue("password")
	digest := ticketDigest(strings.TrimSpace(r.PostFormValue("token")))
	p, e := m.s.policy()
	if e != nil || pass != r.PostFormValue("confirm") || len(pass) < p.MinBytes || len(pass) > 72 {
		http.Error(w, "비밀번호 정책과 확인 입력을 확인하세요.", 400)
		return
	}
	invalid := func() { http.Error(w, "코드가 유효하지 않거나 만료되었습니다.", 409) }
	var name string
	var id, rev int64
	if m.s.QueryRow("SELECT name,uid,revision FROM account_tickets WHERE digest=? AND expires>?", digest, time.Now().Unix()).Scan(&name, &id, &rev) != nil {
		invalid()
		return
	}
	hash, e := bcrypt.GenerateFromPassword([]byte(pass), 12)
	if e != nil {
		invalid()
		return
	}
	tx, e := m.s.Begin()
	if e != nil {
		invalid()
		return
	}
	defer tx.Rollback()
	res, e := tx.Exec("DELETE FROM account_tickets WHERE digest=? AND expires>?", digest, time.Now().Unix())
	if e != nil {
		invalid()
		return
	}
	if n, _ := res.RowsAffected(); n != 1 {
		invalid()
		return
	}
	if id == 0 {
		_, e = tx.Exec("INSERT INTO accounts(name,password_hash,source) VALUES(?,?,'local')", name, hash)
	} else {
		res, e = tx.Exec("UPDATE accounts SET password_hash=?,version=version+1 WHERE id=? AND name=? AND version=? AND admin=0 AND disabled=0 AND source='local'", hash, id, name, rev)
		if e != nil {
			invalid()
			return
		}
		if n, _ := res.RowsAffected(); n != 1 {
			invalid()
			return
		}
		_, e = tx.Exec("DELETE FROM login_limits WHERE account_id=?", id)
	}
	if e != nil || tx.Commit() != nil {
		invalid()
		return
	}
	if id != 0 {
		revoke(id)
	}
	m.s.event(name, "mail-password-set", name)
	http.Redirect(w, r, "/login", 303)
}
