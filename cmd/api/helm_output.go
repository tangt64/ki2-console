package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
)

type helmOutputKey struct{}
type helmOutput struct {
	mu    sync.Mutex
	emit  func(string)
	count int
}

func (h *helmOutput) send(s string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.emit == nil || h.count >= 500 {
		return
	}
	h.count++
	if h.count == 500 {
		s = "로그 500줄 제한 · 최종 결과는 계속 표시됩니다."
	}
	h.emit(s)
}
func (h *helmOutput) stop() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.emit = nil
}
func (h *helmOutput) Enabled(context.Context, slog.Level) bool { return true }
func (h *helmOutput) WithAttrs([]slog.Attr) slog.Handler       { return h }
func (h *helmOutput) WithGroup(string) slog.Handler            { return h }

// SDK messages can include rendered objects, hooks and credentials. Forward fixed events only.
func (h *helmOutput) Handle(_ context.Context, r slog.Record) error {
	switch r.Message {
	case "creating resource(s)", "using server-side apply for resource creation", "using client-side apply for resource creation", "checking resources for changes", "using server-side apply for resource update", "clearing discovery cache", "clearing REST mapper cache", "CRD is already present. Skipping", "deleting resource", "starting delete resource", "replace succeeded", "skipping delete due to annotation":
		h.send("Helm SDK · " + r.Message)
	}
	return nil
}

type helmTransport struct {
	next http.RoundTripper
	out  *helmOutput
}

var helmResourcePath = regexp.MustCompile(`^/(?:api/v1|apis/[a-z0-9.-]+/[a-z0-9]+)/(?:namespaces/[a-z0-9.-]+/)?([a-z0-9-]+)(?:/[a-z0-9.-]+)?$`)

func (t helmTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := t.next.RoundTrip(r)
	if err == nil && r.Method != "GET" && r.Method != "HEAD" {
		if m := helmResourcePath.FindStringSubmatch(r.URL.Path); m != nil && !strings.HasSuffix(m[1], "reviews") {
			t.out.send(fmt.Sprintf("Helm API · %s %s · HTTP %d", r.Method, m[1], resp.StatusCode))
		}
	}
	return resp, err
}
