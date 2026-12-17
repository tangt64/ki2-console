package main

import (
	"context"
	"encoding/json"
	"k8s.io/client-go/rest"
	"log"
	"time"
)

type collectorKey struct{}
type collectPass struct{}

// Only resource coordinates are persisted. Every sample rechecks current access.
func savedTargets(ctx context.Context, owner, key string, now time.Time) ([]string, error) {
	db, err := noticeDB()
	if err != nil {
		return nil, err
	}
	defer db.Close()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS scale_targets(owner TEXT NOT NULL,target TEXT NOT NULL,seen INTEGER NOT NULL,PRIMARY KEY(owner,target))`); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM scale_targets WHERE seen<=?", now.Add(-24*time.Hour).UnixNano()); err != nil {
		return nil, err
	}
	if key != "" {
		if _, err = tx.ExecContext(ctx, "INSERT OR REPLACE INTO scale_targets VALUES(?,?,?)", owner, key, now.UnixNano()); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM scale_targets WHERE owner=? AND target IN
    (SELECT target FROM scale_targets WHERE owner=? ORDER BY seen DESC,target LIMIT -1 OFFSET 32)`, owner, owner); err != nil {
			return nil, err
		}
		return nil, tx.Commit()
	}
	rows, err := tx.QueryContext(ctx, "SELECT target FROM scale_targets WHERE owner=? ORDER BY seen DESC LIMIT 32", owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var targets []string
	for rows.Next() {
		var v string
		if err = rows.Scan(&v); err != nil {
			return nil, err
		}
		targets = append(targets, v)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return targets, tx.Commit()
}

type scaleCollector struct{}

func (s *scaleCollector) run(ctx context.Context, c cluster, cfg *rest.Config) {
	ctx = context.WithValue(ctx, collectPass{}, true)
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	for {
		if ctx.Err() != nil {
			return
		}
		pass, cancel := context.WithTimeout(ctx, 25*time.Second)
		c.scaleInfo(pass, cfg, input{Action: "cluster-info"})
		owner, err := noticeOwner(pass, cfg)
		var targets []string
		if err == nil {
			targets, err = savedTargets(pass, owner, "", time.Now())
		}
		if err != nil && pass.Err() == nil {
			log.Print("스케일링 수집 대상 조회 실패")
		}
		for _, key := range targets {
			if pass.Err() != nil {
				break
			}
			var b input
			if json.Unmarshal([]byte(key), &b) == nil && b.Action == "scale-history" {
				c.scaleInfo(pass, cfg, b)
			}
		}
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func (c cluster) nodeUsage(ctx context.Context) (obj, int) {
	path := "/apis/metrics.k8s.io/v1beta1/nodes"
	data, status := c.call(ctx, "GET", path, nil)
	if status != 200 {
		return nil, status
	}
	items, ok := data["items"].([]any)
	if !ok || len(items) == 0 || str(data, "metadata.continue", "") != "" {
		return nil, 503
	}
	cpu := metricTotal(items, "cpu", 1000)
	memory := metricTotal(items, "memory", 1.0/1048576)
	if cpu == nil || memory == nil {
		return nil, 503
	}
	return obj{"노드 CPU (m)": cpu, "노드 메모리 (MiB)": memory}, 200
}
