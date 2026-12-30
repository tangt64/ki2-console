package main

import (
	"database/sql"
	"errors"
	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

type accountStore struct {
	*sql.DB
	pg     bool
	prefix string
	otpKey []byte
}
type consoleAccount struct {
	Display  string
	Expires  int64
	ID       int64
	Name     string
	Admin    bool
	Disabled bool
	Version  int64
	Source   string
	hash     []byte
}

func openAccounts(dir string) (*accountStore, error) {
	if filename := os.Getenv("KI2_AUTH_POSTGRES_FILE"); filename != "" {
		return openPostgres(dir, filename)
	}
	dsn := ":memory:"
	if dir != "" {
		p, err := filepath.Abs(filepath.Join(dir, "accounts.db"))
		if err != nil {
			return nil, err
		}
		file, err := os.OpenFile(p, os.O_CREATE|os.O_RDWR, 0600)
		if err != nil {
			return nil, err
		}
		if err = file.Close(); err != nil {
			return nil, err
		}
		path := filepath.ToSlash(p)
		if path[0] != '/' {
			path = "/" + path
		}
		dsn = (&url.URL{Scheme: "file", Path: path}).String()
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS accounts(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL,
 password_hash BLOB,
 admin INTEGER NOT NULL DEFAULT 0,
 disabled INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1,
 source TEXT NOT NULL CHECK(source IN ('bootstrap','secret','local')),
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON accounts((1)) WHERE source <> 'local';
 CREATE TABLE IF NOT EXISTS account_profiles(account_id INTEGER PRIMARY KEY,display_name TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS cleanup_profile AFTER DELETE ON accounts BEGIN DELETE FROM account_profiles WHERE account_id=OLD.id; END;
 CREATE TABLE IF NOT EXISTS factors(account_id INTEGER PRIMARY KEY,secret BLOB NOT NULL,active INTEGER NOT NULL,expires INTEGER NOT NULL,last_step INTEGER NOT NULL,recovery TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS cleanup_factor AFTER DELETE ON accounts BEGIN DELETE FROM factors WHERE account_id=OLD.id; END;
 CREATE TABLE IF NOT EXISTS session_policy(id INTEGER PRIMARY KEY, maximum INTEGER NOT NULL CHECK(maximum BETWEEN 2 AND 4096));
 INSERT INTO session_policy VALUES(1,128) ON CONFLICT(id) DO NOTHING;
 CREATE TABLE IF NOT EXISTS login_policy(id INTEGER PRIMARY KEY,min_bytes INTEGER NOT NULL,attempts INTEGER NOT NULL,lock_minutes INTEGER NOT NULL,session_minutes INTEGER NOT NULL);
 INSERT INTO login_policy VALUES(1,12,5,15,480) ON CONFLICT(id) DO NOTHING;
 CREATE TABLE IF NOT EXISTS login_limits(account_id INTEGER PRIMARY KEY,failures INTEGER NOT NULL,locked_until INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS account_events(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS cleanup_limits AFTER DELETE ON accounts BEGIN DELETE FROM login_limits WHERE account_id=OLD.id; END;
 CREATE TABLE IF NOT EXISTS identity_scope (id INTEGER PRIMARY KEY, scope TEXT NOT NULL);
 INSERT INTO identity_scope SELECT 1,lower(hex(randomblob(12))) WHERE NOT EXISTS(SELECT 1 FROM identity_scope);
 CREATE TABLE IF NOT EXISTS user_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS members (account_id INTEGER NOT NULL, group_id INTEGER NOT NULL, PRIMARY KEY(account_id,group_id));
 CREATE TRIGGER IF NOT EXISTS cleanup_account AFTER DELETE ON accounts BEGIN DELETE FROM members WHERE account_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS cleanup_group BEFORE DELETE ON user_groups BEGIN
 UPDATE accounts SET version=version+1 WHERE id IN(SELECT account_id FROM members WHERE group_id=OLD.id);
 DELETE FROM members WHERE group_id=OLD.id; END;
 `)
	if err != nil {
		db.Close()
		return nil, err
	}
	return finishAccounts(db, dir, false)
}
func finishAccounts(db *sql.DB, dir string, pg bool) (*accountStore, error) {
	var err error
	var scope string
	if err = db.QueryRow("SELECT scope FROM identity_scope WHERE id=1").Scan(&scope); err != nil || len(scope) != 24 {
		db.Close()
		return nil, errors.New("invalid identity scope")
	}
	key, err := factorKey(dir)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &accountStore{db, pg, "ki2:local:" + scope + ":", key}, nil
}

func (s *accountStore) account(name string) (a consoleAccount, err error) {
	err = s.QueryRow("SELECT id,name,password_hash,admin,disabled,version,source,COALESCE(p.display_name,''),COALESCE(p.expires,0) FROM accounts LEFT JOIN account_profiles p ON p.account_id=accounts.id WHERE name=?", name).Scan(&a.ID, &a.Name, &a.hash, &a.Admin, &a.Disabled, &a.Version, &a.Source, &a.Display, &a.Expires)
	if a.Expires > 0 && a.Expires <= time.Now().Unix() {
		a.Disabled = true
	}
	return
}

// Only import a bootstrap password once. Secret-managed credentials stay outside SQLite.
func (s *accountStore) seed(name string, hash []byte, source string) error {
	if source == "secret" {
		hash = nil
	} else if len(hash) == 0 {
		return nil
	} else if _, err := bcrypt.Cost(hash); err != nil {
		return err
	}
	_, err := s.Exec("INSERT INTO accounts(name,password_hash,admin,source) VALUES(?,?,1,?) ON CONFLICT(name) DO NOTHING", name, hash, source)
	if err != nil {
		return err
	}
	a, err := s.account(name)
	if err != nil {
		return err
	}
	if a.Source != source || !a.Admin {
		return errors.New("administrator identity conflict")
	}
	return nil
}

func (s *accountStore) authenticate(name, password string, fallback []byte) (consoleAccount, bool) {
	a, err := s.account(name)
	hash := a.hash
	if err != nil || a.Source == "secret" {
		hash = fallback
	}
	match := bcrypt.CompareHashAndPassword(hash, []byte(password)) == nil
	return a, err == nil && !a.Disabled && match
}
