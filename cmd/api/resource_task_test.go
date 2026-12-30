package main

import (
	"context"
	"encoding/pem"
	"fmt"
	"io"
	"k8s.io/client-go/rest"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestResourceTask(t *testing.T) {
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	var writes atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Header.Get("Impersonate-User") != "reader" || r.URL.Path != "/api/v1/namespaces/shop/services/web" {
			w.WriteHeader(403)
			return
		}
		if r.Method == "PUT" && r.URL.Query().Get("dryRun") == "" {
			writes.Add(1)
		}
		fmt.Fprint(w, `{"kind":"Service","apiVersion":"v1","metadata":{"uid":"u","name":"web","namespace":"shop","resourceVersion":"17"},"spec":{"type":"ClusterIP"}}`)
	}))
	defer srv.Close()
	cfg := &rest.Config{Host: srv.URL, Impersonate: rest.ImpersonationConfig{UserName: "reader"}}
	cfg.CAData = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw})
	ctx := context.WithValue(context.Background(), noticePrincipal{}, "reader")
	ctx = context.WithValue(ctx, taskGuard{}, func() bool { return true })
	e := newEngine(io.Discard)
	e.state = nil
	c, err := connect(cfg)
	if err != nil {
		t.Fatal(err)
	}
	b := input{Action: "read", Resource: "services", Namespace: "shop", Name: "web"}
	code, d := e.operate(ctx, c, "reader", b)
	if code != 200 {
		t.Fatal(code, d)
	}
	b.Action = "update"
	b.YAML = d["yaml"].(string)
	code, d = e.operate(ctx, c, "reader", b)
	if code != 200 {
		t.Fatal(code, d)
	}
	cmd := taskCommand{Op: "start", Tickets: []string{d["ticket"].(string)}}
	if code, out := e.taskAPI(ctx, cfg, "reader", string(wire(cmd))); code != 202 {
		t.Fatal(code, out)
	}
	for i := 0; i < 150; i++ {
		code, res := e.taskAPI(ctx, cfg, "reader", `{"op":"list"}`)
		if code != 200 {
			t.Fatal(code, res)
		}
		tasks := res["items"].([]helmTask)
		if len(tasks) == 1 && tasks[0].State != "running" {
			if tasks[0].State != "done" || writes.Load() != 1 {
				t.Fatal(tasks, writes.Load())
			}
			b.Action = "read"
			b.ID = "spec-history"
			status, history := e.operate(ctx, c, "reader", b)
			if status != 200 || len(history["items"].([]obj)) != 1 {
				t.Fatal(history)
			}
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("background task timeout")
}
