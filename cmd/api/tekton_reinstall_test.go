package main

import (
	"context"
	"io"
	"k8s.io/client-go/tools/clientcmd"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// Opt in only on a disposable local kind cluster.
func TestTektonImmediateReinstall(t *testing.T) {
	path := os.Getenv("KI2_TEST_TEKTON_KIND")
	if path == "" {
		t.Skip("dedicated kind only")
	}
	file, err := clientcmd.LoadFromFile(path)
	if err != nil || file.CurrentContext != "kind-ki2-helm-live" {
		t.Fatal("unexpected context")
	}
	cfg, err := clientcmd.BuildConfigFromFlags("", path)
	if err != nil || !strings.HasPrefix(cfg.Host, "https://127.0.0.1:") {
		t.Fatal("expected local endpoint")
	}
	ctx := context.WithValue(t.Context(), sdkKey{}, cfg)
	c, err := connect(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if _, status := c.call(ctx, "GET", "/api/v1/nodes/ki2-helm-live-control-plane", nil); status != 200 {
		t.Fatal("wrong node")
	}
	p := marketIndex["tekton"][0]
	raw, err := os.ReadFile(os.Getenv("KI2_TEST_TEKTON_FILE"))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/"+p.Digest {
			http.NotFound(w, r)
			return
		}
		w.Write(raw)
	}))
	defer server.Close()
	old := http.DefaultTransport
	http.DefaultTransport = server.Client().Transport
	defer func() { http.DefaultTransport = old }()
	t.Setenv("KI2_MARKET_MIRROR", server.URL)
	e := newEngine(io.Discard)
	defer e.streams.stop()
	run := func(action string) {
		t.Helper()
		b := input{Action: action, Namespace: "tekton-operator", Name: "tekton"}
		if action == "install" {
			b.Chart = p.ID
			b.Values = `{"profile":"lite"}`
		}
		code, d := e.operate(ctx, c, "tekton-test", b)
		if code != 200 {
			t.Fatalf("preview %s %d %v", action, code, d["error"])
		}
		h := &helmOutput{emit: func(line string) {
			if strings.HasPrefix(line, "Tekton") || strings.Contains(line, "tektonconfigs") || strings.Contains(line, "HTTP 5") {
				t.Log(line)
			}
		}}
		defer h.stop()
		tx, cancel := context.WithTimeout(context.WithValue(ctx, helmOutputKey{}, h), 210*time.Second)
		defer cancel()
		code, d = e.operate(tx, c, "tekton-test", input{Action: "confirm", Ticket: d["ticket"].(string)})
		if code != 200 {
			t.Fatalf("confirm %s %d %v", action, code, d["error"])
		}
		t.Log(action, "OK", time.Now().UTC())
	}
	if os.Getenv("KI2_TEST_TEKTON_SEED") == "1" {
		run("install")
		return
	}
	obj, status := c.call(ctx, "GET", "/apis/operator.tekton.dev/v1alpha1/tektonconfigs/config", nil)
	if status != 200 || str(obj, "spec.profile", "") != "lite" {
		t.Fatal("expected seeded lite config")
	}
	uid := str(obj, "metadata.uid", "")
	run("uninstall")
	run("install")
	deadline := time.Now().Add(240 * time.Second)
	for time.Now().Before(deadline) {
		current, status := c.call(ctx, "GET", "/apis/operator.tekton.dev/v1alpha1/tektonconfigs/config", nil)
		if status == 200 && str(current, "metadata.uid", "") != uid && str(current, "spec.profile", "") == "lite" {
			for _, v := range array(current, "status.conditions") {
				if object(v)["type"] == "Ready" && object(v)["status"] == "True" {
					t.Log("new TektonConfig ready")
					return
				}
			}
		}
		time.Sleep(3 * time.Second)
	}
	t.Fatal("new TektonConfig not ready")
}
