package main

import (
	"context"
	"encoding/json"
	"fmt"
	"k8s.io/client-go/rest"
	"net/http"
)

type localIdentityKey struct{}
type localIdentity struct {
	User   string
	Groups []string
}

func (i localIdentity) key() string { data, _ := json.Marshal(i); return string(data) }
func (s *accountStore) subject(kind string, id int64) string {
	return fmt.Sprintf("%s%s:%d", s.prefix, kind, id)
}
func (s *accountStore) identity(a consoleAccount) (localIdentity, error) {
	i := localIdentity{User: s.subject("user", a.ID)}
	rows, err := s.Query("SELECT group_id FROM members WHERE account_id=? ORDER BY group_id", a.ID)
	if err != nil {
		return i, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			return i, err
		}
		i.Groups = append(i.Groups, s.subject("group", id))
	}
	return i, rows.Err()
}
func (s *accountStore) withIdentity(r *http.Request, a consoleAccount) (*http.Request, error) {
	i, err := s.identity(a)
	if err != nil {
		return nil, err
	}
	return r.WithContext(context.WithValue(r.Context(), localIdentityKey{}, i)), nil
}
func scopedConfig(r *http.Request, c rest.Config) (rest.Config, string) {
	if target, ok := r.Context().Value(targetKey{}).(rest.Config); ok {
		c = target
	}
	if i, ok := r.Context().Value(localIdentityKey{}).(localIdentity); ok {
		c.Impersonate = rest.ImpersonationConfig{UserName: i.User, Groups: i.Groups}
		return c, i.key()
	}
	return c, ""
}

type groupView struct {
	ID            int64
	Name, Subject string
	Members       []int64
}

func (s *accountStore) groups() ([]groupView, error) {
	rows, err := s.Query("SELECT g.id,g.name,COALESCE(m.account_id,0) FROM user_groups g LEFT JOIN members m ON m.group_id=g.id ORDER BY g.id,m.account_id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	groups := []groupView{}
	for rows.Next() {
		var id, uid int64
		var name string
		if err = rows.Scan(&id, &name, &uid); err != nil {
			return nil, err
		}
		if len(groups) == 0 || groups[len(groups)-1].ID != id {
			groups = append(groups, groupView{id, name, s.subject("group", id), []int64{}})
		}
		g := &groups[len(groups)-1]
		if uid > 0 {
			g.Members = append(g.Members, uid)
		}
	}
	return groups, rows.Err()
}
func (s *accountStore) changeGroup(action, name string, gid, uid int64) error {
	tx, err := s.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	run := func(q string, args ...any) error {
		res, e := tx.Exec(q, args...)
		if e != nil {
			return e
		}
		n, e := res.RowsAffected()
		if e != nil || n != 1 {
			return fmt.Errorf("group conflict")
		}
		return nil
	}
	switch action {
	case "group-create", "group-rename":
		if !accountName.MatchString(name) {
			return fmt.Errorf("invalid group name")
		}
		if action == "group-create" {
			err = run("INSERT INTO user_groups(name) VALUES(?)", name)
		} else {
			err = run("UPDATE user_groups SET name=? WHERE id=?", name, gid)
		}
	case "group-delete":
		if s.pg {
			if _, err = tx.Exec("UPDATE accounts SET version=version+1 WHERE id IN(SELECT account_id FROM members WHERE group_id=?)", gid); err != nil {
				return err
			}
		}
		err = run("DELETE FROM user_groups WHERE id=? AND name=?", gid, name)
	case "join", "leave":
		if action == "join" {
			err = run("INSERT INTO members SELECT a.id,g.id FROM accounts a,user_groups g WHERE a.id=? AND a.admin=0 AND g.id=? AND (SELECT count(*) FROM members WHERE account_id=a.id)<24", uid, gid)
		} else {
			err = run("DELETE FROM members WHERE account_id=? AND group_id=?", uid, gid)
		}
		if err == nil {
			err = run("UPDATE accounts SET version=version+1 WHERE id=?", uid)
		}
	default:
		return fmt.Errorf("unknown operation")
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}
