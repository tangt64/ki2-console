package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestLogLimitsAndExpiry(t *testing.T) {
	var p streamPool
	defer p.stop()
	s, ctx := p.reserve("a", "log")
	for i := 1; i < 4; i++ {
		p.reserve("a", "log")
	}
	if extra, _ := p.reserve("a", "log"); extra != nil {
		t.Fatal("user limit")
	}
	for i := 4; i < 64; i++ {
		if v, _ := p.reserve(fmt.Sprint(i), "log"); v == nil {
			t.Fatal(i)
		}
	}
	if extra, _ := p.reserve("extra", "log"); extra != nil {
		t.Fatal("pool limit")
	}
	p.mu.Lock()
	s.idle = time.Now().Add(-time.Second)
	p.mu.Unlock()
	p.expire(s)
	select {
	case <-ctx.Done():
	default:
		t.Fatal("idle stream still live")
	}
	s, ctx = p.reserve("b", "log")
	p.mu.Lock()
	s.deadline = time.Now()
	p.mu.Unlock()
	if code, _ := p.control("b", input{Action: "poll", ID: s.id}); code != 404 || ctx.Err() == nil {
		t.Fatal("absolute expiry")
	}
}
func TestLogDrain(t *testing.T) {
	var p streamPool
	defer p.stop()
	for _, size := range []int{0, 9, streamBuffer, streamBuffer + 1} {
		s, _ := p.reserve("a", "log")
		p.read(s, io.NopCloser(bytes.NewReader(bytes.Repeat([]byte("x"), size))))
		b := input{Action: "poll", ID: s.id}
		status, res := p.control("a", b)
		if status != 200 || res["done"] != true || len(res["output"].([]byte)) != min(size, streamBuffer) {
			t.Fatal(size, status)
		}
		if status, _ := p.control("a", b); status != 404 {
			t.Fatal("drained twice")
		}
	}
}
func TestLogAccess(t *testing.T) {
	e := newEngine(io.Discard)
	var authorizerError atomic.Bool
	defer e.streams.stop()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" {
			t.Error("followed despite denial")
		}
		if authorizerError.Load() {
			fmt.Fprint(w, `{"status":{"allowed":true,"evaluationError":"unknown"}}`)
			return
		}
		fmt.Fprint(w, `{"status":{"allowed":false}}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	b := input{Action: "log", Resource: "pods", Name: "p", Namespace: "team", Container: "main"}
	if code, _ := e.operate(t.Context(), c, "a", b); code != 403 {
		t.Fatal(code)
	}
	authorizerError.Store(true)
	if code, _ := e.operate(t.Context(), c, "a", b); code != 502 {
		t.Fatal(code)
	}
	for _, bad := range []string{"", "../pod", "a..b", "a?follow=true"} {
		b.Name = bad
		if code, _ := e.operate(t.Context(), c, "a", b); code != 400 {
			t.Fatal(code)
		}
	}
	if len(e.streams.active) != 0 {
		t.Fatal("reservation leak")
	}
}
func TestRecentLogs(t *testing.T) {
	e := newEngine(io.Discard)
	defer e.streams.stop()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "POST" {
			fmt.Fprint(w, `{"status":{"allowed":true}}`)
			return
		}
		q := r.URL.Query()
		if r.URL.Path != "/api/v1/namespaces/ns/pods/p/log" || q.Get("follow") != "false" || q.Get("tailLines") != "200" || q.Get("container") != "main" {
			t.Error(r.URL)
		}
		fmt.Fprint(w, "recent example\n")
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	code, out := e.operate(t.Context(), c, "a", input{Action: "log", ID: "recent", Resource: "pods", Name: "p", Namespace: "ns", Container: "main"})
	if code != 200 {
		t.Fatal(code, out)
	}
	outID := out["id"].(string)
	var data []byte
	for deadline := time.Now().Add(time.Second); time.Now().Before(deadline); {
		code, out = e.operate(t.Context(), c, "a", input{Action: "poll", ID: outID})
		if code != 200 {
			t.Fatal(code, out)
		}
		data = append(data, out["output"].([]byte)...)
		if out["done"] == true {
			if string(data) != "recent example\n" {
				t.Fatal(string(data))
			}
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("recent log did not finish")
}

func TestLogShutdown(t *testing.T) {
	e := newEngine(io.Discard)
	closed := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "POST" {
			fmt.Fprint(w, `{"status":{"allowed":true}}`)
			return
		}
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		close(closed)
	}))
	defer srv.Close()
	defer e.streams.stop()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	code, out := e.operate(ctx, cluster{srv.Client(), srv.URL}, "a", input{Action: "log", Resource: "pods", Name: "p", Namespace: "ns", Container: "main"})
	if code != 200 {
		t.Fatal(code, out)
	}
	cancel()
	e.streams.stop()
	select {
	case <-closed:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream still open")
	}
}
