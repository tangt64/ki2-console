package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestMonitorScope(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != "GET" || !strings.Contains(r.URL.Path, "/namespaces/team/") || r.URL.RawQuery != "limit=250" {
			t.Error(r.URL)
		}
		fmt.Fprint(w, `{"items":[{"metadata":{"name":"sample","namespace":"team","labels":{"app.kubernetes.io/name":"grafana"}},"status":{"conditions":[{"type":"Ready","status":"True"}]},"containers":[{"usage":{"cpu":"5000000n","memory":"1Gi"}},{"usage":{"cpu":"9000u","memory":"2048Ki"}}],"message":"private","spec":{"secret":"private"}}]}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	e := newEngine(io.Discard)
	var b input
	if json.Unmarshal([]byte(`{"action":"monitor","namespace":null}`), &b) == nil {
		t.Fatal("null scope")
	}
	if code, _ := c.monitor(t.Context(), "../team"); code != 400 || calls.Load() != 0 {
		t.Fatal("invalid scope")
	}
	if err := json.Unmarshal([]byte(`{"action":"monitor","namespace":"team"}`), &b); err != nil {
		t.Fatal(err)
	}
	code, out := e.operate(t.Context(), c, "user", b)
	if code != 200 || calls.Load() != 3 || out["nodes"] != nil || strings.Contains(string(wire(out)), "private") {
		t.Fatal(code, out)
	}
	pod := out["pods"].(obj)["items"].([]obj)[0]
	if pod["cpu"] != float64(14) || pod["memory"] != float64(1026) || out["addons"].(obj)["items"].([]obj)[0]["ready"] != true {
		t.Fatal(out)
	}
}
func TestMonitorPartial(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apis/metrics.k8s.io/v1beta1/nodes":
			w.WriteHeader(403)
		case "/apis/metrics.k8s.io/v1beta1/pods":
			w.WriteHeader(404)
		case "/api/v1/events":
			fmt.Fprint(w, `{"metadata":{"continue":"opaque"},"items":[{"metadata":{"name":"a"},"eventTime":"2026-01-01"},{"metadata":{"name":"b"},"lastTimestamp":"2026-02-01"}]}`)
		case "/api/v1/pods":
			fmt.Fprint(w, `{"items":null}`)
		default:
			t.Error(r.URL)
		}
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	code, out := c.monitor(t.Context(), "")
	events := out["events"].(obj)
	if code != 200 || out["nodes"].(obj)["status"] != 403 || out["pods"].(obj)["status"] != 404 || out["addons"].(obj)["status"] != 502 || events["partial"] != true || events["items"].([]obj)[0]["time"] != "2026-02-01" {
		t.Fatal(out)
	}
}
