package main

import (
	"context"
	"io"
	"k8s.io/client-go/rest"
	"testing"
	"time"
)

func TestHelmTaskIsolation(t *testing.T) {
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	e := newEngine(io.Discard)
	e.state = nil
	cfg := &rest.Config{Host: "https://test.invalid"}
	ctx := context.WithValue(context.Background(), noticePrincipal{}, "alice")
	gate := make(chan struct{})
	ctx = context.WithValue(ctx, taskGuard{}, func() bool { <-gate; return false })
	ticket := func() string {
		return e.save(change{actor: "a", method: "HELM", request: input{Action: "install", Name: "demo", Namespace: "test", Values: "private-value"}})
	}
	start := func(id string) int {
		code, _ := e.taskAPI(ctx, cfg, "a", string(wire(taskCommand{Op: "start", Tickets: []string{id}})))
		return code
	}
	id := ticket()
	if start(id) != 202 || start(id) != 409 || start(ticket()) != 409 {
		close(gate)
		t.Fatal("approval or lock")
	}
	close(gate)
	list := func(c context.Context) []helmTask {
		code, res := e.taskAPI(c, cfg, "a", `{"Op":"list"}`)
		if code != 200 {
			t.Fatal(code)
		}
		return res["items"].([]helmTask)
	}
	if len(list(context.WithValue(ctx, noticePrincipal{}, "bob"))) != 0 {
		t.Fatal("owner")
	}
	for i := 0; i < 100; i++ {
		if items := list(ctx); len(items) == 1 && items[0].State == "failed" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("revoked account")
}

func TestHelmWorkerRestart(t *testing.T) {
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	cfg := &rest.Config{Host: "https://test.invalid"}
	ctx := context.WithValue(context.Background(), noticePrincipal{}, "alice")
	owner, err := noticeOwner(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	db, err := noticeDB()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = taskTables(db); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UnixMilli()
	for id, hb := range map[string]int64{"lost": now - 100000, "live": now} {
		if _, err = db.Exec("INSERT INTO helm_tasks(id,owner,target,state,started,heartbeat,done,releases) VALUES(?,?,?,'running',?,?,1,?)", id, owner, id, now-120000, hb, `["one","two"]`); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.Exec("INSERT INTO helm_lines(task,line) VALUES('lost','one installed')"); err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		e := newEngine(io.Discard)
		code, res := e.taskAPI(ctx, cfg, "alice", `{"Op":"list"}`)
		if code != 200 {
			t.Fatal(code)
		}
		items := res["items"].([]helmTask)
		if len(items) != 2 {
			t.Fatal(items)
		}
		for _, item := range items {
			if item.StopRequested != (i == 1 && item.ID == "live") {
				t.Fatal("stop request persistence", item)
			}
			if item.State != map[string]string{"lost": "interrupted", "live": "running"}[item.ID] || item.Done != 1 {
				t.Fatal(item)
			}
		}
		if i == 0 {
			if code, _ := e.taskAPI(ctx, cfg, "alice", `{"Op":"stop","ID":"live"}`); code != 200 {
				t.Fatal(code)
			}
		}
		code, res = e.taskAPI(ctx, cfg, "alice", `{"Op":"logs","ID":"lost"}`)
		if code != 200 || string(wire(res["lines"])) != `["one installed"]` {
			t.Fatal(code, res)
		}
	}
}
