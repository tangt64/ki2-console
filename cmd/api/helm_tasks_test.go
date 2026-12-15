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
