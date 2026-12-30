package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	_ "github.com/lib/pq"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// SQL in the account store uses positional parameters only, never quoted question marks.
func (s *accountStore) bind(q string) string {
	if !s.pg {
		return q
	}
	var b strings.Builder
	n := 0
	for _, ch := range q {
		if ch == '?' {
			n++
			b.WriteString("$" + strconv.Itoa(n))
		} else {
			b.WriteRune(ch)
		}
	}
	return b.String()
}
func (s *accountStore) Exec(q string, a ...any) (sql.Result, error) {
	return s.DB.Exec(s.bind(q), a...)
}
func (s *accountStore) Query(q string, a ...any) (*sql.Rows, error) {
	return s.DB.Query(s.bind(q), a...)
}
func (s *accountStore) QueryRow(q string, a ...any) *sql.Row { return s.DB.QueryRow(s.bind(q), a...) }

type accountTx struct {
	*sql.Tx
	s *accountStore
}

func (s *accountStore) Begin() (*accountTx, error) {
	tx, e := s.DB.Begin()
	if e != nil {
		return nil, e
	}
	return &accountTx{tx, s}, nil
}
func (t *accountTx) Exec(q string, a ...any) (sql.Result, error) { return t.Tx.Exec(t.s.bind(q), a...) }
func (t *accountTx) QueryRow(q string, a ...any) *sql.Row        { return t.Tx.QueryRow(t.s.bind(q), a...) }

func openPostgres(dir, filename string) (*accountStore, error) {
	raw, e := os.ReadFile(filename)
	if e != nil {
		return nil, e
	}
	u, e := url.Parse(strings.TrimSpace(string(raw)))
	if e != nil || u.Scheme != "postgres" && u.Scheme != "postgresql" || u.Hostname() == "" || u.Path == "" || u.Fragment != "" {
		return nil, errors.New("invalid account database URL")
	}
	q, e := url.ParseQuery(u.RawQuery)
	if e != nil {
		return nil, errors.New("invalid database options")
	}
	for key, v := range q {
		if len(v) != 1 || key != "sslmode" && key != "sslrootcert" && key != "sslcert" && key != "sslkey" {
			return nil, errors.New("unsupported database option")
		}
	}
	if q.Get("sslmode") != "verify-full" && !(q.Get("sslmode") == "disable" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1")) {
		return nil, errors.New("PostgreSQL requires sslmode=verify-full outside loopback")
	}
	q.Set("connect_timeout", "8")
	u.RawQuery = q.Encode()
	db, e := sql.Open("postgres", u.String())
	if e != nil {
		return nil, errors.New("account database config failed")
	}
	db.SetMaxOpenConns(1)
	tx, e := db.Begin()
	if e != nil {
		db.Close()
		return nil, errors.New("account database connection failed")
	}
	defer tx.Rollback()
	_, e = tx.Exec(`
 SELECT pg_advisory_xact_lock(590214300); CREATE TABLE IF NOT EXISTS accounts(id BIGSERIAL PRIMARY KEY,name TEXT UNIQUE NOT NULL,password_hash BYTEA,admin INTEGER NOT NULL DEFAULT 0,disabled INTEGER NOT NULL DEFAULT 0,version BIGINT NOT NULL DEFAULT 1,source TEXT NOT NULL CHECK(source IN ('bootstrap','secret','local')),created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON accounts((1)) WHERE source <> 'local';
 CREATE TABLE IF NOT EXISTS console_sessions(digest TEXT PRIMARY KEY,scope TEXT NOT NULL,uid BIGINT NOT NULL REFERENCES accounts ON DELETE CASCADE,revision BIGINT NOT NULL,recovery BOOLEAN NOT NULL,started TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,expires TIMESTAMPTZ NOT NULL);
 CREATE TABLE IF NOT EXISTS account_profiles(account_id BIGINT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,display_name TEXT NOT NULL,expires BIGINT NOT NULL);
 CREATE TABLE IF NOT EXISTS factors(account_id BIGINT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,secret BYTEA NOT NULL,active INTEGER NOT NULL,expires BIGINT NOT NULL,last_step BIGINT NOT NULL,recovery TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS session_policy(id INTEGER PRIMARY KEY, maximum INTEGER NOT NULL CHECK(maximum BETWEEN 2 AND 4096));
 INSERT INTO session_policy VALUES(1,128) ON CONFLICT(id) DO NOTHING;
 CREATE TABLE IF NOT EXISTS login_policy(id INTEGER PRIMARY KEY,min_bytes INTEGER NOT NULL,attempts INTEGER NOT NULL,lock_minutes INTEGER NOT NULL,session_minutes INTEGER NOT NULL);
 INSERT INTO login_policy VALUES(1,12,5,15,480) ON CONFLICT(id) DO NOTHING;
 CREATE TABLE IF NOT EXISTS login_limits(account_id BIGINT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,failures INTEGER NOT NULL,locked_until BIGINT NOT NULL);
 CREATE TABLE IF NOT EXISTS account_events(id BIGSERIAL PRIMARY KEY,ts BIGINT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS identity_scope(id INTEGER PRIMARY KEY,scope TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS user_groups(id BIGSERIAL PRIMARY KEY,name TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS members(account_id BIGINT NOT NULL REFERENCES accounts ON DELETE CASCADE,group_id BIGINT NOT NULL REFERENCES user_groups ON DELETE CASCADE,PRIMARY KEY(account_id,group_id));`)
	var scope [12]byte
	if e == nil {
		_, e = rand.Read(scope[:])
	}
	if e == nil {
		_, e = tx.Exec("INSERT INTO identity_scope VALUES(1,$1) ON CONFLICT(id) DO NOTHING", hex.EncodeToString(scope[:]))
	}
	if e == nil {
		e = tx.Commit()
	}
	if e != nil {
		tx.Rollback()
		db.Close()
		return nil, errors.New("account database initialization failed")
	}
	return finishAccounts(db, dir, true)
}
