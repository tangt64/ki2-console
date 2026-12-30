package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"k8s.io/client-go/rest"
)

type taskGuard struct{}
type helmTask struct {
	ID            string
	State         string
	Started       int64
	Done          int
	Releases      []string
	StopRequested bool
}
type taskCommand struct {
	Op, ID    string
	Tickets   []string
	Namespace string
	Images    []string
}

func taskTables(db *sql.DB) error {
	_, err := db.Exec(`CREATE TABLE IF NOT EXISTS helm_tasks(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, target TEXT NOT NULL, state TEXT NOT NULL,
 started INTEGER NOT NULL, heartbeat INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0,
 releases TEXT NOT NULL, stop INTEGER NOT NULL DEFAULT 0);
 CREATE UNIQUE INDEX IF NOT EXISTS helm_running ON helm_tasks(target) WHERE state='running';
 CREATE INDEX IF NOT EXISTS helm_owner ON helm_tasks(owner,started);
 CREATE TABLE IF NOT EXISTS helm_lines(seq INTEGER PRIMARY KEY, task TEXT NOT NULL, line TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS helm_log ON helm_lines(task,seq);`)
	return err
}
func (e *engine) taskAPI(ctx context.Context, cfg *rest.Config, actor, raw string) (int, obj) {
	owner, err := noticeOwner(ctx, cfg)
	if err != nil || actor == "" {
		return upstream(403)
	}
	var cmd taskCommand
	if len(raw) > 8192 || json.Unmarshal([]byte(raw), &cmd) != nil {
		return upstream(400)
	}
	db, err := noticeDB()
	if err != nil {
		return upstream(503)
	}
	handedOff := false
	defer func() {
		if !handedOff {
			db.Close()
		}
	}()
	if taskTables(db) != nil {
		return upstream(503)
	}
	now := time.Now().UnixMilli()
	// Never replay a write after losing the worker. Require a fresh release review.
	if _, err = db.ExecContext(ctx, "UPDATE helm_tasks SET state='interrupted' WHERE state='running' AND heartbeat<?", now-90000); err != nil {
		return upstream(503)
	}
	switch cmd.Op {
	case "list":
		rows, err := db.QueryContext(ctx, "SELECT id,state,started,done,releases,stop FROM helm_tasks WHERE owner=? ORDER BY started DESC LIMIT 50", owner)
		if err != nil {
			return upstream(503)
		}
		defer rows.Close()
		items := []helmTask{}
		for rows.Next() {
			var t helmTask
			var s string
			if rows.Scan(&t.ID, &t.State, &t.Started, &t.Done, &s, &t.StopRequested) != nil || json.Unmarshal([]byte(s), &t.Releases) != nil {
				return upstream(503)
			}
			items = append(items, t)
		}
		if rows.Err() != nil {
			return upstream(503)
		}
		return 200, obj{"items": items}
	case "logs":
		rows, err := db.QueryContext(ctx, `SELECT line FROM (SELECT l.line,l.seq FROM helm_lines l JOIN helm_tasks t ON t.id=l.task WHERE t.owner=? AND t.id=? ORDER BY l.seq DESC LIMIT 500) ORDER BY seq`, owner, cmd.ID)
		if err != nil {
			return upstream(503)
		}
		defer rows.Close()
		lines := []string{}
		for rows.Next() {
			var line string
			if rows.Scan(&line) != nil {
				return upstream(503)
			}
			lines = append(lines, line)
		}
		if rows.Err() != nil {
			return upstream(503)
		}
		return 200, obj{"lines": lines}
	case "stop":
		r, err := db.ExecContext(ctx, "UPDATE helm_tasks SET stop=1 WHERE id=? AND owner=? AND state='running'", cmd.ID, owner)
		if err != nil {
			return upstream(503)
		}
		if n, _ := r.RowsAffected(); n != 1 {
			return upstream(409)
		}
		return 200, obj{"ok": true}
	case "start", "reports":
		if cmd.Op == "start" && (len(cmd.Tickets) == 0 || len(cmd.Tickets) > 24) || cmd.Op == "reports" && (len(cmd.Tickets) != 0 || len(cmd.Images) == 0 || len(cmd.Images) > 10) {
			return upstream(400)
		}
		plans := []change{}
		names := []string{}
		seen := map[string]bool{}
		if cmd.Op == "reports" {
			if guard, _ := ctx.Value(taskGuard{}).(func() bool); guard == nil || !guard() {
				return upstream(403)
			}
			c, err := connect(cfg)
			if err != nil {
				return upstream(502)
			}
			code, data := c.imageSecurity(ctx, input{Namespace: cmd.Namespace})
			if code != 200 {
				return upstream(code)
			}
			inventory, _ := data["images"].(map[string]*imageUsage)
			for _, key := range cmd.Images {
				usage := inventory[key]
				if usage == nil || usage.Digest == "" || seen[key] {
					return failure(409, "사용 중인 이미지와 다이제스트를 다시 확인하세요.")
				}
				seen[key] = true
				names = append(names, "CVE · "+cmd.Namespace+" · "+key)
				plans = append(plans, change{method: "REPORT", request: input{Action: "imagesecurity", Input: key, Name: usage.Image, Namespace: cmd.Namespace}})
			}
		}
		for _, ticket := range cmd.Tickets {
			p, ok := e.take(actor, ticket)
			b := p.request
			if !ok || !backgroundAllowed(p) {
				return failure(409, "작업 승인이 만료됐거나 유효하지 않습니다. 다시 검토하세요.")
			}
			name := b.Namespace + "/" + b.Name
			if p.method != "HELM" {
				if guard, _ := ctx.Value(taskGuard{}).(func() bool); guard == nil || len(cmd.Tickets) != 1 {
					return upstream(403)
				}
				name = b.Action + " · " + b.Resource + " · " + name
			}
			if seen[name] {
				return upstream(409)
			}
			seen[name] = true
			plans = append(plans, p)
			names = append(names, name)
		}
		target := hash(cfg.Host + "|" + hash(string(cfg.CAData)))
		var buf [18]byte
		rand.Read(buf[:])
		id := hex.EncodeToString(buf[:])
		result, err := db.ExecContext(ctx, "INSERT OR IGNORE INTO helm_tasks(id,owner,target,state,started,heartbeat,releases) VALUES(?,?,?,'running',?,?,?)", id, owner, target, now, now, string(wire(names)))
		if err != nil {
			return upstream(503)
		}
		if n, _ := result.RowsAffected(); n != 1 {
			return failure(409, "이 클러스터에서 작업이 진행 중입니다. 완료 후 다시 검토하세요.")
		}
		handedOff = true
		worker := context.WithValue(context.Background(), sdkKey{}, rest.CopyConfig(cfg))
		guard, _ := ctx.Value(taskGuard{}).(func() bool)
		go e.runTask(worker, db, actor, owner, id, plans, guard)
		return 202, obj{"id": id}
	}
	return upstream(400)
}

func (e *engine) runTask(ctx context.Context, db *sql.DB, actor, owner, id string, plans []change, guard func() bool) {
	defer db.Close()
	done := 0
	incomplete := false
	state := "failed"
	log := func(s string) {
		db.Exec("INSERT INTO helm_lines(task,line) VALUES(?,?)", id, time.Now().UTC().Format(time.RFC3339)+" · "+s)
	}
	defer func() {
		if recover() != nil {
			state = "interrupted"
		}
		title := map[string]string{"partial": "일부 보고서 미확인", "done": "작업 요청 완료", "failed": "작업 실패", "stopped": "후속 작업 또는 추적 중단", "interrupted": "작업 결과 확인 필요"}[state]
		log(fmt.Sprintf("%s · %d/%d", title, done, len(plans)))
		db.Exec("UPDATE helm_tasks SET state=?,done=? WHERE id=? AND state='running'", state, done, id)
		noticeQuery(context.Background(), owner, noticeOp{Op: "add", Item: noticeData{ID: id, Title: title, Scope: "클러스터 / " + plans[0].request.Namespace + " / " + plans[0].request.Name, Type: map[bool]string{true: "성공", false: "경고"}[state == "done"], Count: 1, Success: state == "done"}})
	}()
	alive, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() {
		tick := time.NewTicker(10 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-alive.Done():
				return
			case <-tick.C:
				db.ExecContext(alive, "UPDATE helm_tasks SET heartbeat=? WHERE id=? AND state='running'", time.Now().UnixMilli(), id)
			}
		}
	}()
	cfg := ctx.Value(sdkKey{}).(*rest.Config)
	for _, p := range plans {
		var stop bool
		if db.QueryRow("SELECT stop FROM helm_tasks WHERE id=? AND state='running'", id).Scan(&stop) != nil {
			state = "interrupted"
			return
		}
		if stop {
			state = "stopped"
			return
		}
		b := p.request
		log(fmt.Sprintf("[%d/%d] %s · %s/%s", done+1, len(plans), b.Action, b.Namespace, b.Name))
		if guard != nil && !guard() {
			log("계정 또는 권한 변경으로 중단")
			return
		}
		code := func() int {
			step, end := context.WithTimeout(ctx, 210*time.Second)
			defer end()
			if p.method == "REPORT" {
				c, err := connect(cfg)
				if err != nil {
					return 502
				}
				code, data := c.imageSecurity(step, b)
				if code != 200 {
					return code
				}
				if guard == nil || !guard() {
					return 403
				}
				rows, ok := data["items"].([]obj)
				if !ok {
					incomplete = true
					log("CVE 보고서 미확인 · 저장소 연결과 검사 상태를 확인하세요.")
					return 200
				}
				serious := 0
				for _, item := range rows {
					level := strings.ToUpper(str(item, "severity", ""))
					if level == "HIGH" || level == "CRITICAL" {
						serious++
					}
				}
				log(fmt.Sprintf("기존 보고서 조회 · 취약점 %d건 · High/Critical %d건", len(rows), serious))
				return 200
			}
			if p.method != "HELM" {
				if guard == nil || !guard() || !time.Now().Before(p.expires) {
					return 409
				}
				c, err := connect(cfg)
				if err != nil {
					return 502
				}
				// Reuse synchronous confirmation so UID, resource version, RBAC and audit checks stay identical.
				ticket := e.save(p)
				if ticket == "" {
					return 429
				}
				var applied obj
				code, _ := e.operate(context.WithValue(step, taskResultKey{}, &applied), c, actor, input{Action: "confirm", Ticket: ticket})
				if code == 200 {
					log("API 반영 완료 · 상태 확인 중")
					outcome := watchResource(step, c, p, applied, guard, func() (bool, error) {
						var requested bool
						err := db.QueryRowContext(step, "SELECT stop FROM helm_tasks WHERE id=? AND state='running'", id).Scan(&requested)
						return requested, err
					}, log)
					if outcome != "done" {
						state = outcome
						return 0
					}
				}
				return code
			}
			if code, _ := marketReview(step, cfg, b); code != 200 {
				return code
			}
			sink := &helmOutput{emit: log}
			defer sink.stop()
			code, _ := e.helm(context.WithValue(step, helmOutputKey{}, sink), actor, b, &p)
			return code
		}()
		if code == 0 {
			return
		}
		if p.method == "HELM" && e.record(actor, b, "apply", code) != nil {
			log("감사 기록 실패 · 릴리스를 확인하세요.")
			state = "interrupted"
			return
		}
		if code != 200 {
			log(fmt.Sprintf("HTTP %d · 대상 상태와 권한을 확인한 후 다시 검토하세요.", code))
			return
		}
		done++
		log("완료 · " + b.Namespace + "/" + b.Name)
		if _, err := db.Exec("UPDATE helm_tasks SET done=? WHERE id=?", done, id); err != nil {
			state = "interrupted"
			return
		}
	}
	state = "done"
	if incomplete {
		state = "partial"
	}
}

func backgroundAllowed(p change) bool {
	b := p.request
	if p.method == "HELM" {
		return b.Action == "install" || b.Action == "upgrade"
	}
	if p.method != "POST" && p.method != "PUT" && p.method != "PATCH" {
		return false
	}
	switch b.Action {
	case "create", "update", "scale", "apply", "restart", "rollback":
	default:
		return false
	}
	if b.Resource == "jobs" && b.Action == "create" && p.method == "POST" {
		return true
	}
	if b.Resource == "persistentvolumeclaims" || canRestore(p.resource) {
		return true
	}
	return strings.HasPrefix(p.resource.Version, "kubevirt.io/") || strings.HasPrefix(p.resource.Version, "snapshot.kubevirt.io/") || strings.HasPrefix(p.resource.Version, "backup.kubevirt.io/") || strings.HasPrefix(p.resource.Version, "velero.io/")
}
