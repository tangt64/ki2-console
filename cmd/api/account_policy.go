package main

import (
	"encoding/json"
	"log"
	"net/http"
	"time"
)

type loginPolicy struct {
	MinBytes       int
	Attempts       int
	LockMinutes    int
	SessionMinutes int
	MaxSessions    int
}

func (s *accountStore) policy() (p loginPolicy, err error) {
	err = s.QueryRow("SELECT min_bytes,attempts,lock_minutes,session_minutes,(SELECT maximum FROM session_policy WHERE id=1) FROM login_policy WHERE id=1").Scan(&p.MinBytes, &p.Attempts, &p.LockMinutes, &p.SessionMinutes, &p.MaxSessions)
	return
}
func (s *accountStore) event(actor, action, target string) {
	_, err := s.Exec("INSERT INTO account_events(ts,actor,action,target) VALUES(?,?,?,?)", time.Now().Unix(), actor, action, target)
	if err != nil {
		log.Print("account audit write failed")
		return
	}
	if _, err = s.Exec("DELETE FROM account_events WHERE id <= (SELECT MAX(id) FROM account_events)-10000"); err != nil {
		log.Print("account audit retention failed")
	}
}
func (s *accountStore) recordAttempt(a consoleAccount, match bool, p loginPolicy, now int64) bool {
	if a.ID == 0 {
		s.event("unknown", "login-failed", "")
		return false
	}
	success := match && !a.Disabled
	tx, e := s.Begin()
	if e != nil {
		return false
	}
	defer tx.Rollback()
	_, e = tx.Exec("INSERT INTO login_limits VALUES(?,0,0) ON CONFLICT(account_id) DO NOTHING", a.ID)
	if e != nil {
		return false
	}
	var fails int
	var until int64
	if tx.QueryRow("SELECT failures,locked_until FROM login_limits WHERE account_id=?", a.ID).Scan(&fails, &until) != nil {
		return false
	}
	state := "login-failed"
	if until > now || a.Disabled {
		success = false
		state = "login-blocked"
	} else {
		if until != 0 {
			fails = 0
			until = 0
		}
		if success {
			fails = 0
			state = "login"
		} else {
			fails++
			if fails >= p.Attempts {
				until = now + int64(p.LockMinutes)*60
				state = "login-locked"
			}
		}
		if _, e = tx.Exec("UPDATE login_limits SET failures=?,locked_until=? WHERE account_id=?", fails, until, a.ID); e != nil {
			return false
		}
	}
	if tx.Commit() != nil {
		return false
	}
	s.event(a.Name, state, "")
	return success
}
func (s *accountStore) policyAPI(w http.ResponseWriter, r *http.Request, a consoleAccount) {
	if !a.Admin {
		reply(w, 403, obj{"error": "관리자 권한이 필요합니다."})
		return
	}
	fail := func() { reply(w, 503, obj{"error": "정책 저장소 오류"}) }
	if r.Method == "POST" {
		var p loginPolicy
		p.MaxSessions = -1 // Older clients omit this field.
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&p) != nil || p.MinBytes < 12 || p.MinBytes > 72 || p.Attempts < 3 || p.Attempts > 20 || p.LockMinutes < 1 || p.LockMinutes > 1440 || p.SessionMinutes < 5 || p.SessionMinutes > 1440 || (p.MaxSessions != -1 && (p.MaxSessions < 2 || p.MaxSessions > 4096)) {
			reply(w, 400, obj{"error": "정책 범위를 확인하세요."})
			return
		}
		tx, e := s.Begin()
		if e != nil {
			fail()
			return
		}
		defer tx.Rollback()
		if p.MaxSessions != -1 {
			if _, e = tx.Exec("UPDATE session_policy SET maximum=? WHERE id=1", p.MaxSessions); e != nil {
				fail()
				return
			}
		}
		if _, e := tx.Exec("UPDATE login_policy SET min_bytes=?,attempts=?,lock_minutes=?,session_minutes=? WHERE id=1", p.MinBytes, p.Attempts, p.LockMinutes, p.SessionMinutes); e != nil {
			fail()
			return
		}
		if tx.Commit() != nil {
			fail()
			return
		}
		s.event(a.Name, "policy-update", "")
	} else if r.Method != "GET" {
		reply(w, 405, obj{"error": "method"})
		return
	}
	p, e := s.policy()
	if e != nil {
		fail()
		return
	}
	rows, e := s.Query("SELECT ts,actor,action,target FROM account_events ORDER BY id DESC LIMIT 100")
	if e != nil {
		fail()
		return
	}
	defer rows.Close()
	events := []obj{}
	for rows.Next() {
		var ts int64
		var actor, action, target string
		if rows.Scan(&ts, &actor, &action, &target) != nil {
			fail()
			return
		}
		events = append(events, obj{"at": time.Unix(ts, 0), "actor": actor, "action": action, "target": target})
	}
	if rows.Err() != nil {
		fail()
		return
	}
	reply(w, 200, obj{"policy": p, "events": events})
}
