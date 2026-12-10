package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"time"
)

type stateConfig struct {
	DSN, Scope string
	Key        []byte
}
type sharedState struct {
	db    *sql.DB
	scope string
	aead  cipher.AEAD
}

var shared *sharedState

func openState(cfg stateConfig) (*sharedState, error) {
	if len(cfg.Key) != 32 || cfg.Scope == "" || cfg.DSN == "" {
		return nil, errors.New("invalid shared state settings")
	}
	block, err := aes.NewCipher(cfg.Key)
	if err != nil {
		return nil, err
	}
	seal, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("postgres", cfg.DSN)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(8)
	db.SetMaxIdleConns(2)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err = db.ExecContext(ctx, `BEGIN;
 SELECT pg_advisory_xact_lock(134823761);
 CREATE TABLE IF NOT EXISTS ki2_approvals(scope text NOT NULL, ticket text NOT NULL, actor text NOT NULL, expires timestamptz NOT NULL, payload bytea NOT NULL, PRIMARY KEY(scope,ticket));
 CREATE INDEX IF NOT EXISTS ki2_expiry ON ki2_approvals(scope,expires);
 CREATE TABLE IF NOT EXISTS ki2_audit(id bigserial PRIMARY KEY, scope text NOT NULL, actor text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(), entry jsonb NOT NULL);
 CREATE INDEX IF NOT EXISTS ki2_events ON ki2_audit(scope,actor,id DESC);
 COMMIT;`)
	if err != nil {
		db.Close()
		return nil, err
	}
	s := &sharedState{db, hash(cfg.Scope), seal}
	return s, nil
}
func initState() error {
	file := os.Getenv("KI2_STATE_FILE")
	if file == "" {
		return nil
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	var cfg stateConfig
	if err = json.Unmarshal(data, &cfg); err != nil {
		return err
	}
	shared, err = openState(cfg)
	if err == nil {
		go shared.cleanup()
	}
	return err
}
func (s *sharedState) cleanup() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_, _ = s.db.ExecContext(ctx, "DELETE FROM ki2_approvals WHERE scope=$1 AND expires<=clock_timestamp()", s.scope)
		cancel()
	}
}

type persisted struct {
	Request               input
	Resource              resource
	Method, Path, UID, RV string
	Payload               []byte
}

func (s *sharedState) save(p change, id string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	raw, err := json.Marshal(persisted{p.request, p.resource, p.method, p.path, p.uid, p.rv, p.payload})
	if err != nil {
		return err
	}
	nonce := make([]byte, s.aead.NonceSize())
	rand.Read(nonce)
	key := hash(id)
	actor := hash(p.actor)
	encrypted := s.aead.Seal(nonce, nonce, raw, []byte(s.scope+key+actor))
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", s.scope); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO ki2_approvals(scope,ticket,actor,expires,payload)
 SELECT $1,$2,$3,clock_timestamp()+interval '120 seconds',$4::bytea
 FROM ki2_approvals WHERE scope=$1 AND expires>clock_timestamp()
 HAVING count(*)<128 AND coalesce(sum(octet_length(payload)),0)+octet_length($4::bytea)<=25165824`, s.scope, key, actor, encrypted)
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n != 1 {
		return errors.New("approval limit")
	}
	return tx.Commit()
}
func (s *sharedState) take(actor, id string) (change, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	var data []byte
	key := hash(id)
	subject := hash(actor)
	err := s.db.QueryRowContext(ctx, `DELETE FROM ki2_approvals WHERE scope=$1 AND ticket=$2 AND actor=$3 AND expires>clock_timestamp() RETURNING payload`, s.scope, key, subject).Scan(&data)
	n := s.aead.NonceSize()
	if err != nil || len(data) <= n {
		return change{}, false
	}
	plain, err := s.aead.Open(nil, data[:n], data[n:], []byte(s.scope+key+subject))
	if err != nil {
		return change{}, false
	}
	var p persisted
	if json.Unmarshal(plain, &p) != nil {
		return change{}, false
	}
	return change{actor: actor, request: p.Request, resource: p.Resource, method: p.Method, path: p.Path, uid: p.UID, rv: p.RV, payload: p.Payload}, true
}
func (s *sharedState) record(actor string, event obj) error {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, "INSERT INTO ki2_audit(scope,actor,entry) VALUES($1,$2,$3::jsonb)", s.scope, hash(actor), string(wire(event)))
	return err
}
func (s *sharedState) history(actor string) ([]obj, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, "SELECT entry FROM ki2_audit WHERE scope=$1 AND actor=$2 ORDER BY id DESC LIMIT 100", s.scope, hash(actor))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []obj{}
	for rows.Next() {
		var b []byte
		var m obj
		if err = rows.Scan(&b); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(b, &m); err != nil {
			return nil, err
		}
		result = append(result, m)
	}
	return result, rows.Err()
}
