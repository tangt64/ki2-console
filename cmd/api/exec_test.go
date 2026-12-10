package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestExecControls(t *testing.T) {
	var pool streamPool
	defer pool.stop()
	s, ctx := pool.reserve("owner", "exec")
	s.stdin = make(chan string, 1)
	b := input{Action: "poll", ID: s.id, Input: "test"}
	if legacyAction(b) || legacyAction(input{Action: "exec"}) {
		t.Fatal("exec sent to legacy backend")
	}
	if code, _ := pool.control("other", b); code != 404 || len(s.stdin) != 0 {
		t.Fatal("foreign input")
	}
	if code, _ := pool.control("owner", b); code != 200 {
		t.Fatal(code)
	}
	if code, _ := pool.control("owner", b); code != 429 {
		t.Fatal("queue limit")
	}
	if <-s.stdin != "test" {
		t.Fatal("input")
	}
	b.Input = strings.Repeat("x", 16385)
	if code, _ := pool.control("owner", b); code != 400 {
		t.Fatal("input limit")
	}
	pool.mu.Lock()
	s.idle = time.Now()
	pool.mu.Unlock()
	pool.expire(s)
	if ctx.Err() == nil {
		t.Fatal("not cancelled")
	}
}
func TestExecDenied(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" {
			t.Error("unexpected upgrade")
		}
		io.WriteString(w, `{"status":{"allowed":false}}`)
	}))
	defer srv.Close()
	e := newEngine(io.Discard)
	defer e.streams.stop()
	code, _ := e.operate(t.Context(), cluster{srv.Client(), srv.URL}, "owner", input{Action: "exec", Resource: "pods", Namespace: "alpha", Name: "one", Container: "main"})
	if code != 403 || len(e.streams.active) != 0 {
		t.Fatal(code)
	}
}
