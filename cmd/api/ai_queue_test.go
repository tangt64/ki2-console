package main

import (
	"context"
	"strings"
	"testing"
	"time"
)

func waitDepth(t *testing.T, q *aiQueue, n int) {
	t.Helper()
	until := time.Now().Add(2 * time.Second)
	for time.Now().Before(until) {
		if q.snapshot("", true)["queue"].(obj)["waiting"] == n {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("queue depth", n)
}
func TestAIQueuePolicy(t *testing.T) {
	q := newAIQueue()
	q.capacity = 1
	q.depth = 2
	q.limit = 2
	ctx := t.Context()
	done, _ := q.acquire(ctx, "a")
	events := make(chan string, 3)
	run := func(ctx context.Context, u string) {
		release, reason := q.acquire(ctx, u)
		if release == nil {
			events <- reason
			return
		}
		events <- u
		release()
	}
	go run(ctx, "b")
	waitDepth(t, q, 1)
	cancelCtx, cancel := context.WithCancel(ctx)
	go run(cancelCtx, "c")
	waitDepth(t, q, 2)
	if f, _ := q.acquire(ctx, "d"); f != nil {
		t.Fatal("queue overflow")
	}
	cancel()
	if !strings.Contains(<-events, "대기") {
		t.Fatal("cancel")
	}
	if q.snapshot("c", false)["used"] != 0 {
		t.Fatal("cancel charged")
	}
	go run(ctx, "a")
	waitDepth(t, q, 2)
	done()
	if <-events != "b" || <-events != "a" {
		t.Fatal("order")
	}
	if f, _ := q.acquire(ctx, "a"); f != nil {
		t.Fatal("limit")
	}
	q.mu.Lock()
	q.started["a"][0] = time.Now().Add(-61 * time.Second)
	q.mu.Unlock()
	f, _ := q.acquire(ctx, "a")
	if f == nil {
		t.Fatal("window")
	}
	f()
	if q.snapshot("b", false)["queue"] != nil {
		t.Fatal("global counters leaked")
	}
	if aiUser(context.WithValue(ctx, noticePrincipal{}, "dev:b\x00A")) != aiUser(context.WithValue(ctx, noticePrincipal{}, "dev:b\x00B")) {
		t.Fatal("cluster bypass")
	}
}
func TestAIQueueTimeout(t *testing.T) {
	q := newAIQueue()
	q.wait = 10 * time.Millisecond
	q.limit = 6
	q.capacity = 2
	f, _ := q.acquire(t.Context(), "a")
	defer f()
	if v, _ := q.acquire(t.Context(), "a"); v != nil {
		t.Fatal("parallel same user")
	}
	waitDepth(t, q, 0)
	if len(parseAIGPU("0, GPU, N/A, 20, 30")) != 0 || len(parseAIGPU("0, GPU, 0, 20, 30")) != 1 {
		t.Fatal("metrics")
	}
}
