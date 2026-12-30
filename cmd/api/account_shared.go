package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"
)

// Only digests are persisted. Bind sessions to an installation and its Secret
// so a changed administrator credential cannot inherit an old browser session.
type sharedSessions struct {
	s     *accountStore
	scope string
}

var errSessionLimit = errors.New("session limit")

func (p sharedSessions) issue(token, old string, a consoleAccount, recovery bool, ttl time.Duration) error {
	tx, e := p.s.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if _, e = tx.Exec("LOCK TABLE console_sessions IN SHARE ROW EXCLUSIVE MODE"); e != nil {
		return e
	}
	if _, e = tx.Exec("DELETE FROM console_sessions WHERE expires<=CURRENT_TIMESTAMP OR (digest=? AND scope=?)", ticketDigest(old), p.scope); e != nil {
		return e
	}
	var n int
	if e = tx.QueryRow("SELECT count(*) FROM console_sessions WHERE scope=?", p.scope).Scan(&n); e != nil {
		return e
	}
	var maximum int
	if e = tx.QueryRow("SELECT maximum FROM session_policy WHERE id=1").Scan(&maximum); e != nil {
		return e
	}
	if n >= maximum {
		return errSessionLimit
	}
	_, e = tx.Exec("INSERT INTO console_sessions(digest,scope,uid,revision,recovery,expires) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP+? * interval '1 second')", ticketDigest(token), p.scope, a.ID, a.Version, recovery, int64(ttl.Seconds()))
	if e != nil {
		return e
	}
	return tx.Commit()
}

const activeShared = " FROM console_sessions s JOIN accounts a ON a.id=s.uid AND a.version=s.revision WHERE a.disabled=0 AND s.expires>CURRENT_TIMESTAMP AND s.scope=?"

func (p sharedSessions) read(ctx context.Context, token string) (loginSession, error) {
	var v loginSession
	if len(token) != 64 {
		return v, sql.ErrNoRows
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	q := "SELECT s.uid,a.name,s.revision,s.recovery,s.started,s.expires" + activeShared + " AND s.digest=?"
	e := p.s.DB.QueryRowContext(ctx, p.s.bind(q), p.scope, ticketDigest(token)).Scan(&v.id, &v.name, &v.version, &v.recovery, &v.started, &v.Time)
	return v, e
}
func (p sharedSessions) watch(ctx context.Context, token string, cancel context.CancelFunc) {
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if _, e := p.read(ctx, token); e != nil {
				cancel()
				return
			}
		}
	}
}
func (p sharedSessions) end(token string) error {
	_, e := p.s.Exec("DELETE FROM console_sessions WHERE scope=? AND digest=?", p.scope, ticketDigest(token))
	return e
}
func (p sharedSessions) manage(w http.ResponseWriter, r *http.Request, a consoleAccount, current string) {
	var req struct{ ID string }
	if r.Method == "POST" {
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 512)).Decode(&req) != nil || len(req.ID) != 64 {
			reply(w, 400, obj{"error": "세션 선택 오류"})
			return
		}
	} else if r.Method != "GET" {
		w.WriteHeader(405)
		return
	}
	failed := func() { reply(w, 503, obj{"error": "공유 세션 조회 실패"}) }
	rows, e := p.s.Query("SELECT s.digest,s.uid,a.name,s.started,s.expires"+activeShared+" ORDER BY s.started", p.scope)
	if e != nil {
		failed()
		return
	}
	defer rows.Close()
	list := []obj{}
	var remove, target string
	for rows.Next() {
		var digest, name string
		var uid int64
		var started, expires time.Time
		if rows.Scan(&digest, &uid, &name, &started, &expires) != nil {
			failed()
			return
		}
		if !a.Admin && uid != a.ID {
			continue
		}
		id := ticketDigest("public-session:" + digest)
		if req.ID == id {
			remove, target = digest, name
		}
		list = append(list, obj{"id": id, "name": name, "current": digest == ticketDigest(current), "started": started, "expires": expires})
	}
	if rows.Err() != nil {
		failed()
		return
	}
	if req.ID == "" {
		reply(w, 200, obj{"sessions": list})
		return
	}
	if remove == "" {
		w.WriteHeader(404)
		return
	}
	if _, e = p.s.Exec("DELETE FROM console_sessions WHERE scope=? AND digest=?", p.scope, remove); e != nil {
		failed()
		return
	}
	p.s.event(a.Name, "session-end", target)
	reply(w, 200, obj{"ok": true})
}
