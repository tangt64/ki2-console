package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"time"

	authv1 "k8s.io/api/authentication/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	authclient "k8s.io/client-go/kubernetes/typed/authentication/v1"
	"k8s.io/client-go/rest"
)

// This key is set only by authenticated server-side adapters.
type noticePrincipal struct{}

func noticeOwner(ctx context.Context, cfg *rest.Config) (string, error) {
	principal, _ := ctx.Value(noticePrincipal{}).(string)
	if principal == "" {
		client, err := authclient.NewForConfig(cfg)
		if err != nil {
			return "", err
		}
		review, err := client.SelfSubjectReviews().Create(ctx, &authv1.SelfSubjectReview{}, metav1.CreateOptions{})
		if err != nil {
			return "", err
		}
		u := review.Status.UserInfo
		if u.Username == "" || u.Username == "system:anonymous" {
			return "", fmt.Errorf("missing identity")
		}
		principal = "kube:" + u.Username + "\x00" + u.UID
	}
	return hash(principal + "\x00" + cfg.Host + "\x00" + hash(string(cfg.CAData))), nil
}

type noticeData struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Scope    string `json:"scope"`
	Resource string `json:"resource"`
	Space    string `json:"space"`
	Type     string `json:"type"`
	Code     int    `json:"code"`
	Count    int    `json:"count"`
	Time     int64  `json:"time"`
	Read     bool   `json:"read"`
	Success  bool   `json:"success"`
}
type noticeOp struct {
	Op   string
	Item noticeData
	IDs  []string
	Read bool
}

func noticeDB() (*sql.DB, error) {
	dir := env("KI2_NOTICE_DIR", env("KI2_AUTH_DB_DIR", os.Getenv("KI2_AUTH_BOOTSTRAP_DIR")))
	if dir == "" {
		home, err := os.UserConfigDir()
		if err != nil {
			return nil, err
		}
		dir = filepath.Join(home, "ki2-console", "notifications")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "notifications.sqlite")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = f.Close(); err != nil {
		return nil, err
	}
	u := url.URL{Scheme: "file", Path: filepath.ToSlash(path)}
	if filepath.VolumeName(path) != "" {
		u.Path = "/" + u.Path
	}
	return sql.Open("sqlite", u.String()+"?_pragma=busy_timeout(5000)")
}

func noticeAPI(ctx context.Context, cfg *rest.Config, raw string) (int, obj) {
	var cmd noticeOp
	if len(raw) > 16384 || json.Unmarshal([]byte(raw), &cmd) != nil || len(cmd.IDs) > 50 {
		return upstream(400)
	}
	owner, err := noticeOwner(ctx, cfg)
	if err != nil {
		return upstream(403)
	}
	out, err := noticeQuery(ctx, owner, cmd)
	if err != nil {
		return failure(503, "알림 저장소를 사용할 수 없습니다.")
	}
	return 200, out
}

func noticeQuery(ctx context.Context, owner string, cmd noticeOp) (obj, error) {
	db, err := noticeDB()
	if err != nil {
		return nil, err
	}
	defer db.Close()
	if _, err = db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS notices (
 seq INTEGER PRIMARY KEY, owner TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
 seen INTEGER NOT NULL DEFAULT 0, UNIQUE(owner,id));
 CREATE INDEX IF NOT EXISTS notice_order ON notices(owner,seq)`); err != nil {
		return nil, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	out := obj{"ok": true}
	switch cmd.Op {
	case "list":
		rows, err := tx.QueryContext(ctx, "SELECT payload,seen FROM notices WHERE owner=? ORDER BY seq DESC LIMIT 50", owner)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		items := []noticeData{}
		for rows.Next() {
			var data []byte
			var seen bool
			var n noticeData
			if err = rows.Scan(&data, &seen); err != nil {
				return nil, err
			}
			if err = json.Unmarshal(data, &n); err != nil {
				return nil, err
			}
			n.Read = seen
			items = append(items, n)
		}
		if err = rows.Err(); err != nil {
			return nil, err
		}
		out["items"] = items
	case "add":
		n := cmd.Item
		if len(n.ID) != 36 || n.Title == "" || len(n.Title) > 512 || len(n.Scope) > 2048 || len(n.Resource) > 400 || len(n.Space) > 63 || len(n.Type) > 24 || n.Count < 1 {
			return nil, fmt.Errorf("invalid notice")
		}
		n.Time = time.Now().UnixMilli()
		n.Read = false
		payload, err := json.Marshal(n)
		if err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "INSERT OR REPLACE INTO notices(owner,id,payload) VALUES(?,?,?)", owner, n.ID, string(payload)); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "DELETE FROM notices WHERE owner=? AND seq NOT IN (SELECT seq FROM notices WHERE owner=? ORDER BY seq DESC LIMIT 50)", owner, owner); err != nil {
			return nil, err
		}
	case "read", "clear":
		for _, id := range cmd.IDs {
			if cmd.Op == "read" {
				_, err = tx.ExecContext(ctx, "UPDATE notices SET seen=? WHERE owner=? AND id=?", cmd.Read, owner, id)
			} else {
				_, err = tx.ExecContext(ctx, "DELETE FROM notices WHERE owner=? AND id=?", owner, id)
			}
			if err != nil {
				return nil, err
			}
		}
	default:
		return nil, fmt.Errorf("unknown operation")
	}
	return out, tx.Commit()
}
