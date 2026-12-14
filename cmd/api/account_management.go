package main

import (
	"encoding/json"
	"fmt"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"regexp"
)

var accountName = regexp.MustCompile("^[a-z][a-z0-9._-]{2,62}$")

func (s *accountStore) manage(w http.ResponseWriter, r *http.Request, actor consoleAccount) {
	fail := func(code int, msg string) { reply(w, code, obj{"error": msg}) }
	if !actor.Admin {
		fail(403, "관리자 권한이 필요합니다.")
		return
	}
	if r.Method == "GET" {
		rows, err := s.Query("SELECT id,name,admin,disabled,source,version,COALESCE(p.display_name,''),COALESCE(p.expires,0) FROM accounts LEFT JOIN account_profiles p ON p.account_id=accounts.id ORDER BY admin DESC,name")
		if err != nil {
			fail(503, "계정 조회 실패")
			return
		}
		defer rows.Close()
		list := []consoleAccount{}
		for rows.Next() {
			var a consoleAccount
			if rows.Scan(&a.ID, &a.Name, &a.Admin, &a.Disabled, &a.Source, &a.Version, &a.Display, &a.Expires) != nil {
				fail(503, "계정 조회 실패")
				return
			}
			list = append(list, a)
		}
		if rows.Err() != nil {
			fail(503, "계정 조회 실패")
			return
		}
		groups, err := s.groups()
		if err != nil {
			fail(503, "그룹 조회 실패")
			return
		}
		subjects := map[string]string{}
		for _, a := range list {
			if !a.Admin {
				subjects[a.Name] = s.subject("user", a.ID)
			}
		}
		reply(w, 200, obj{"users": list, "groups": groups, "subjects": subjects})
		return
	}
	if r.Method != "POST" {
		fail(405, "허용되지 않은 요청")
		return
	}
	var req struct {
		Action, Name, Password, Display string
		Expires                         int64
		GroupID, ID, Version            int64
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	if d.Decode(&req) != nil {
		fail(400, "입력 오류")
		return
	}
	switch req.Action {
	case "profile":
		if len(req.Display) > 240 || req.Expires < 0 || req.Expires > 253402300799 {
			fail(400, "표시 이름과 만료 시간을 확인하세요.")
			return
		}
		tx, e := s.Begin()
		if e != nil {
			fail(503, "저장 실패")
			return
		}
		defer tx.Rollback()
		result, e := tx.Exec("UPDATE accounts SET version=version+1 WHERE id=? AND name=? AND version=? AND admin=0", req.ID, req.Name, req.Version)
		if e != nil {
			fail(503, "저장 실패")
			return
		}
		if n, _ := result.RowsAffected(); n != 1 {
			fail(409, "계정을 다시 확인하세요.")
			return
		}
		_, e = tx.Exec("INSERT INTO account_profiles(account_id,display_name,expires) VALUES(?,?,?) ON CONFLICT(account_id) DO UPDATE SET display_name=excluded.display_name,expires=excluded.expires", req.ID, req.Display, req.Expires)
		if e != nil || tx.Commit() != nil {
			fail(503, "저장 실패")
			return
		}
		s.event(actor.Name, "profile", req.Name)
		reply(w, 200, obj{"ok": true})
		return
	case "group-create", "group-rename", "group-delete", "join", "leave":
		if s.changeGroup(req.Action, req.Name, req.GroupID, req.ID) != nil {
			fail(409, "그룹 이름, 중복 또는 구성원 정보를 확인하세요.")
			return
		}
		s.event(actor.Name, req.Action, fmt.Sprintf("%s group=%d user=%d", req.Name, req.GroupID, req.ID))
		reply(w, 200, obj{"ok": true})
		return
	}
	var hash []byte
	if req.Action == "create" || req.Action == "password" {
		p, err := s.policy()
		if err != nil {
			fail(503, "정책 조회 실패")
			return
		}
		if len(req.Password) < p.MinBytes || len(req.Password) > 72 {
			fail(400, fmt.Sprintf("비밀번호는 %d~72바이트로 입력하세요.", p.MinBytes))
			return
		}
		hash, err = bcrypt.GenerateFromPassword([]byte(req.Password), 12)
		if err != nil {
			fail(500, "암호 처리 실패")
			return
		}
	}
	if req.Action == "create" {
		if !accountName.MatchString(req.Name) {
			fail(400, "영문 소문자로 시작하는 3~63자의 소문자, 숫자, 점, 밑줄, 하이픈을 사용하세요.")
			return
		}
		_, err := s.Exec("INSERT INTO accounts(name,password_hash,source) VALUES(?,?,'local')", req.Name, hash)
		if err != nil {
			fail(409, "사용자 이름 중복 또는 저장 오류")
			return
		}
	} else {
		where := " WHERE id=? AND version=? AND name=?"
		args := []any{req.ID, req.Version, req.Name}
		var q string
		switch req.Action {
		case "password":
			q = "UPDATE accounts SET password_hash=?,version=version+1" + where + " AND source!='secret' AND password_hash IS NOT NULL"
			args = append([]any{hash}, args...)
		case "lock", "unlock":
			q = "UPDATE accounts SET disabled=?,version=version+1" + where + " AND admin=0"
			locked := 0
			if req.Action == "lock" {
				locked = 1
			}
			args = append([]any{locked}, args...)
		case "delete":
			q = "DELETE FROM accounts" + where + " AND admin=0"
		default:
			fail(400, "지원하지 않는 작업")
			return
		}
		res, err := s.Exec(q, args...)
		if err != nil {
			fail(503, "계정 변경 실패")
			return
		}
		if n, e := res.RowsAffected(); n != 1 || e != nil {
			fail(409, "보호된 계정이거나 변경된 정보입니다. 다시 조회하세요.")
			return
		}
	}
	if req.Action == "password" || req.Action == "unlock" {
		if _, e := s.Exec("DELETE FROM login_limits WHERE account_id=?", req.ID); e != nil {
			fail(503, "잠금 해제 오류")
			return
		}
	}
	s.event(actor.Name, req.Action, req.Name)
	reply(w, 200, obj{"ok": true})
}
