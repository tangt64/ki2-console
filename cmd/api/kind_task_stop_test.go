//go:build kindintegration

package main

import (
	"context"
	"encoding/base64"
	"io"
	"k8s.io/client-go/rest"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type pauseHelmWrite struct {
	http.RoundTripper
	once            *sync.Once
	writing, resume chan struct{}
}

func (p *pauseHelmWrite) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.Method == "POST" && strings.HasSuffix(r.URL.Path, "/configmaps") && r.URL.Query().Get("dryRun") == "" {
		p.once.Do(func() {
			close(p.writing)
			select {
			case <-p.resume:
			case <-r.Context().Done():
			}
		})
	}
	return p.RoundTripper.RoundTrip(r)
}

// Run with tools/kind-task-stop.sh. Pause only the first Helm storage write
// to make the stop request deterministic without mocking the Kubernetes API.
func TestKindStopBatch(t *testing.T) {
	ns := os.Getenv("KI2_TEST_NS")
	u, err := url.Parse(os.Getenv("KI2_TEST_API"))
	if err != nil || u.Scheme != "https" || u.Hostname() != "127.0.0.1" || !strings.HasPrefix(ns, "ki2-stop-") {
		t.Fatal("requires local kind")
	}
	ca, err := base64.StdEncoding.DecodeString(os.Getenv("KI2_TEST_CA"))
	if err != nil || len(ca) == 0 {
		t.Fatal("missing CA")
	}
	t.Setenv("KI2_HELM_DRIVER", "configmap")
	t.Setenv("KI2_CATALOG_DIR", "../../server/catalog")
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	cfg := &rest.Config{Host: u.String(), BearerToken: os.Getenv("KI2_TEST_EDITOR")}
	cfg.CAData = ca
	ctx := context.WithValue(t.Context(), noticePrincipal{}, "installer")
	ctx = context.WithValue(ctx, taskGuard{}, func() bool { return true })
	ctx = context.WithValue(ctx, sdkKey{}, cfg)
	e := newEngine(io.Discard)
	e.state = nil
	cmd := taskCommand{Op: "start"}
	for _, name := range []string{"first", "second"} {
		b := input{Action: "install", Name: name, Namespace: ns, Chart: "settings", Values: "message: first only"}
		code, data := e.helm(ctx, "installer", b, nil)
		if code != 200 {
			t.Fatal("preview", code, data["error"])
		}
		cmd.Tickets = append(cmd.Tickets, data["ticket"].(string))
	}
	writing, resume := make(chan struct{}), make(chan struct{})
	release := sync.OnceFunc(func() { close(resume) })
	defer release()
	once := new(sync.Once)
	cfg.Wrap(func(next http.RoundTripper) http.RoundTripper {
		return &pauseHelmWrite{once: once, RoundTripper: next, writing: writing, resume: resume}
	})
	call := func(c taskCommand, want int) obj {
		code, data := e.taskAPI(ctx, cfg, "installer", string(wire(c)))
		if code != want {
			t.Fatal(c.Op, code, data["error"])
		}
		return data
	}
	id := call(cmd, 202)["id"].(string)
	current := func() helmTask { return call(taskCommand{Op: "list"}, 200)["items"].([]helmTask)[0] }
	select {
	case <-writing:
	case <-time.After(30 * time.Second):
		t.Fatal("no Helm write", current())
	}
	call(taskCommand{Op: "stop", ID: id}, 200)
	if row := current(); row.State != "running" || !row.StopRequested || row.Done != 0 {
		t.Fatal(row)
	}
	release()
	for i := 0; i < 300; i++ {
		row := current()
		if row.State != "running" {
			if row.State != "stopped" || row.Done != 1 || !row.StopRequested {
				t.Fatal(row)
			}
			lines := call(taskCommand{Op: "logs", ID: id}, 200)["lines"].([]string)
			if len(lines) == 0 || !strings.Contains(lines[len(lines)-1], "1/2") {
				t.Fatal("missing stop log")
			}
			t.Log(row.State, row.Done, len(row.Releases), "log lines", len(lines))
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("batch still running")
}
