package main

import (
	"context"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"k8s.io/client-go/rest"
)

func TestBackgroundReports(t *testing.T) {
	const mime = "application/vnd.security.vulnerability.report; version=1.1"
	digest := "sha256:" + strings.Repeat("a", 64)
	var allowed atomic.Bool
	var reportCode atomic.Int32
	reportCode.Store(200)
	harbor := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || !strings.Contains(r.URL.Path, "/projects/demo/repositories/web/artifacts/"+digest) {
			t.Error(r.URL.Path)
		}
		if strings.HasSuffix(r.URL.Path, "/additions/vulnerabilities") {
			w.WriteHeader(int(reportCode.Load()))
			w.Write(wire(obj{mime: obj{"vulnerabilities": []obj{{"id": "CVE-EXAMPLE", "severity": "HIGH", "package": "example", "fix_version": "2"}}}}))
			return
		}
		w.Write(wire(obj{"digest": digest, "scan_overview": obj{mime: obj{"scan_status": "Success"}}}))
	}))
	defer harbor.Close()
	previous := http.DefaultTransport
	http.DefaultTransport = harbor.Client().Transport
	defer func() { http.DefaultTransport = previous }()
	host := strings.TrimPrefix(harbor.URL, "https://")
	t.Setenv("KI2_HARBOR_HOST", host)
	t.Setenv("KI2_HARBOR_PROJECT", "demo")
	t.Setenv("KI2_HARBOR_AUTH_FILE", "")
	key := host + "/demo/web@" + digest
	kube := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/selfsubjectaccessreviews") {
			w.Write(wire(obj{"status": obj{"allowed": allowed.Load()}}))
			return
		}
		if r.URL.Path != "/api/v1/namespaces/team/pods" {
			w.WriteHeader(403)
			return
		}
		cursor := "next"
		name := "first"
		if r.URL.Query().Get("continue") == "next" {
			cursor = ""
			name = "second"
		}
		w.Write(wire(obj{"metadata": obj{"continue": cursor}, "items": []obj{{"metadata": obj{"namespace": "team", "name": name}, "status": obj{"containerStatuses": []obj{{"imageID": "docker-pullable://" + key, "name": "app"}}}}}}))
	}))
	defer kube.Close()
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	cfg := &rest.Config{Host: kube.URL}
	cfg.CAData = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: kube.Certificate().Raw})
	ctx := context.WithValue(context.Background(), noticePrincipal{}, "tester")
	e := newEngine(io.Discard)
	e.state = nil
	cmd := taskCommand{Op: "reports", Namespace: "team", Images: []string{key}}
	start := func(want int) string {
		code, out := e.taskAPI(ctx, cfg, "tester", string(wire(cmd)))
		if code != want {
			t.Fatal(code, out)
		}
		return str(out, "id", "")
	}
	start(403)
	ctx = context.WithValue(ctx, taskGuard{}, func() bool { return true })
	cmd.Images = []string{key + "bad"}
	start(409)
	cmd.Images = []string{key, key}
	start(409)
	cmd.Images = []string{key}
	cmd.Namespace = "other"
	start(403)
	cmd.Namespace = "team"
	check := func(want string) {
		id := start(202)
		for i := 0; i < 150; i++ {
			time.Sleep(20 * time.Millisecond)
			code, out := e.taskAPI(ctx, cfg, "tester", `{"op":"list"}`)
			if code != 200 {
				t.Fatal(code)
			}
			for _, task := range out["items"].([]helmTask) {
				if task.ID != id || task.State == "running" {
					continue
				}
				if task.State != want {
					t.Fatal(task.State, want)
				}
				if want == "done" {
					_, lines := e.taskAPI(ctx, cfg, "tester", string(wire(taskCommand{Op: "logs", ID: id})))
					if !strings.Contains(string(wire(lines)), "High/Critical 1") {
						t.Fatal(lines)
					}
				}
				return
			}
		}
		t.Fatal("report timeout")
	}
	check("failed")
	allowed.Store(true)
	check("done")
	reportCode.Store(403)
	check("partial")
}
