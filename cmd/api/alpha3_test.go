package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"helm.sh/helm/v4/pkg/action"
)

func TestSharedStore(t *testing.T) {
	dsn := os.Getenv("KI2_TEST_PG")
	if dsn == "" {
		t.Skip("requires temporary PostgreSQL")
	}
	cfg := stateConfig{dsn, fmt.Sprintf("test-%d", time.Now().UnixNano()), bytes.Repeat([]byte{4}, 32)}
	makeEngine := func() *engine {
		s, err := openState(cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { s.db.Close() })
		e := newEngine(io.Discard)
		e.state = s
		return e
	}
	a, b := makeEngine(), makeEngine()
	var writes atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/api/v1/namespaces/team/configmaps" {
			t.Error(r.URL)
		}
		if r.URL.Query().Get("dryRun") != "All" {
			writes.Add(1)
		}
		io.Copy(w, r.Body)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	ctx := context.Background()
	code, out := a.operate(ctx, c, "alice", input{Action: "create", Resource: "configmaps", Namespace: "team", YAML: "apiVersion: v1\nkind: ConfigMap\nmetadata: {name: sample, namespace: team}\ndata: {foo: private-marker}"})
	if code != 200 {
		t.Fatal(code, out)
	}
	ticket := out["ticket"].(string)
	var ciphertext []byte
	if err := a.state.db.QueryRow("select payload from ki2_approvals where ticket=$1", hash(ticket)).Scan(&ciphertext); err != nil || bytes.Contains(ciphertext, []byte("private-marker")) {
		t.Fatal("storage", err)
	}
	confirm := input{Action: "confirm", Ticket: ticket}
	if code, _ := b.operate(ctx, c, "bob", confirm); code != 409 {
		t.Fatal("actor")
	}
	var wg sync.WaitGroup
	var wins atomic.Int32
	for i := range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			e := []*engine{a, b}[i%2]
			if code, _ := e.operate(ctx, c, "alice", confirm); code == 200 {
				wins.Add(1)
			}
		}()
	}
	wg.Wait()
	if writes.Load() != 1 || wins.Load() != 1 {
		t.Fatal("duplicates", writes.Load(), wins.Load())
	}
	for _, e := range []*engine{a, b} {
		_, out = e.operate(ctx, c, "alice", input{Action: "audit"})
		rows := out["items"].([]obj)
		if len(rows) != 14 || bytes.Contains(wire(rows), []byte("private-marker")) {
			t.Fatal("audit", len(rows))
		}
	}
	id := a.save(change{actor: "alice", method: "HELM", request: input{Action: "install", Values: "sensitive"}})
	if id == "" {
		t.Fatal("save")
	}
	if _, err := a.state.db.Exec("UPDATE ki2_approvals SET expires=clock_timestamp() WHERE ticket=$1", hash(id)); err != nil {
		t.Fatal(err)
	}
	if _, ok := b.take("alice", id); ok {
		t.Fatal("expired")
	}
}
func TestWatch(t *testing.T) {
	for _, event := range []string{"MODIFIED", "ADDED", "DELETED", "BOOKMARK", "GONE", "DENY", "MALFORMED"} {
		t.Run(event, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/api/v1/namespaces/alpha/pods" || r.URL.Query().Get("resourceVersion") != "42" || r.URL.Query().Get("watch") != "true" {
					t.Error(r.URL)
				}
				if event == "GONE" {
					w.WriteHeader(410)
					return
				}
				if event == "DENY" {
					w.WriteHeader(403)
					return
				}
				if event == "MALFORMED" {
					fmt.Fprint(w, `{"type":`)
					return
				}
				fmt.Fprintf(w, `{"type":"%s","object":{"metadata":{"resourceVersion":"43"},"spec":{"secret":"hidden"}}}`, event)
			}))
			defer srv.Close()
			c := cluster{srv.Client(), srv.URL}
			code, out := c.watch(t.Context(), builtIn("pods"), input{Cursor: "42", Namespace: "alpha"})
			if event == "DENY" {
				if code != 403 {
					t.Fatal(code)
				}
				return
			}
			if event == "MALFORMED" {
				if code != http.StatusBadGateway {
					t.Fatal(code)
				}
				return
			}
			if code != 200 || out["refresh"] != (event != "BOOKMARK") || bytes.Contains(wire(out), []byte("hidden")) {
				t.Fatal(code, out)
			}
			if event == "BOOKMARK" && out["cursor"] != "43" {
				t.Fatal(out)
			}
		})
	}
}
func TestWatchClientCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	started := make(chan struct{})
	stopped := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		close(started)
		<-r.Context().Done()
		close(stopped)
	}))
	defer srv.Close()
	go func() {
		select {
		case <-started:
			cancel()
		case <-ctx.Done():
		}
	}()
	c := cluster{srv.Client(), srv.URL}
	var audit bytes.Buffer
	e := newEngine(&audit)
	defer e.streams.stop()
	code, out := e.operate(ctx, c, "alice", input{Action: "watch", Resource: "pods", Cursor: "42"})
	if code != statusClientClosedRequest || audit.Len() != 0 {
		t.Fatalf("canceled watch: status %d, response %v, audit %s", code, out, &audit)
	}
	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("upstream watch was not canceled")
	}
}

func TestHelmCatalog(t *testing.T) {
	t.Setenv("KI2_CATALOG_DIR", "../../server/catalog")
	t.Setenv("KI2_HELM_OCI_CATALOG", "")
	t.Setenv("KI2_HELM_METALLB_ENABLED", "false")
	status, list := catalog(t.Context())
	if status != 200 || len(list["charts"].([]obj)) < 3 {
		t.Fatal(status, list)
	}
	if _, err := loadChart(t.Context(), "../web"); err == nil {
		t.Fatal("path escape")
	}
	for _, item := range list["charts"].([]obj) {
		id := item["id"].(string)
		c, err := loadChart(t.Context(), id)
		if err != nil {
			t.Fatal(err)
		}
		rendered, err := renderChart(action.NewConfiguration(), c, input{Name: "sample", Namespace: "test", Action: "install"}, obj{})
		if err != nil || !strings.Contains(rendered, "kind:") {
			t.Fatal(id, err, rendered)
		}
	}
}
