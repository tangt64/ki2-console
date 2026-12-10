package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"k8s.io/client-go/rest"
	"net/http"
	"net/http/httputil"
	"os"
	"sort"
	"strings"
	"time"
)

func legacyAction(b input) bool {
	switch b.Action {
	case "poll", "close":
		return !strings.HasPrefix(b.ID, "go-log-") && !strings.HasPrefix(b.ID, "go-exec-")
	case "confirm":
		return !strings.HasPrefix(b.Ticket, "go-")
	}
	return false
}
func (e *engine) handle(w http.ResponseWriter, r *http.Request, base rest.Config, legacy http.Handler) bool {
	reject := func(code int, reason string) bool { reply(w, code, obj{"error": reason}); return true }
	site := r.Header.Get("Sec-Fetch-Site")
	if r.Header.Get("X-KI2-Action") != "1" || !strings.EqualFold(strings.Split(r.Header.Get("Content-Type"), ";")[0], "application/json") || site != "" && site != "same-origin" || r.Header.Get("Upgrade") != "" {
		return reject(403, "origin")
	}
	auth := bearer.FindStringSubmatch(r.Header.Get("Authorization"))
	if len(auth) != 2 || len(r.Header.Values("Authorization")) != 1 {
		return reject(401, "인증이 필요합니다.")
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		return reject(413, "size")
	}
	var b input
	var values map[string]json.RawMessage
	if json.Unmarshal(raw, &values) != nil || json.Unmarshal(raw, &b) != nil || b.Action == "" || len(b.Action) > 32 {
		return reject(400, "JSON")
	}
	// Reject case variants to keep the Go and Node dispatchers in agreement.
	for key := range values {
		if key != strings.ToLower(key) {
			return reject(400, "field")
		}
	}
	if legacyAction(b) {
		r.Body = io.NopCloser(bytes.NewReader(raw))
		r.ContentLength = int64(len(raw))
		return false
	}
	base.BearerToken = auth[1]
	c, err := connect(&base)
	if err != nil {
		return reject(502, "upstream")
	}
	ctx, cancel := context.WithTimeout(context.WithValue(r.Context(), sdkKey{}, &base), 210*time.Second)
	defer cancel()
	code, data := e.operate(ctx, c, hash(base.Host+"|"+auth[0]), b)
	if b.Action == "audit" && code == 200 {
		mergeHistory(ctx, legacy, auth[0], data)
	}
	reply(w, code, data)
	return true
}

type portalRequest struct {
	Server, Actor string
	CA, Cert, Key []byte
	UserID        int64
	Body          input
}

func (e *engine) portal(p portalRequest) (int, obj) {
	if p.UserID < 1 || p.Actor == "" || len(p.CA) == 0 || len(p.Cert) == 0 || len(p.Key) == 0 {
		return upstream(400)
	}
	cfg := &rest.Config{Host: p.Server, TLSClientConfig: rest.TLSClientConfig{CAData: p.CA, CertData: p.Cert, KeyData: p.Key}, Impersonate: rest.ImpersonationConfig{UserName: fmt.Sprintf("ki2:terminal-lab:%d", p.UserID)}}
	c, err := connect(cfg)
	if err != nil {
		return upstream(502)
	}
	ctx, cancel := context.WithTimeout(context.WithValue(context.Background(), sdkKey{}, cfg), 210*time.Second)
	defer cancel()
	return e.operate(ctx, c, hash(fmt.Sprintf("%d:%s:%s", p.UserID, p.Server, p.Actor)), p.Body)
}
func portalOps() error {
	engine := newEngine(os.Stderr)
	defer engine.streams.stop()
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 65536), 2<<20)
	enc := json.NewEncoder(os.Stdout)
	for scanner.Scan() {
		var p portalRequest
		code, data := failure(400, "JSON")
		if json.Unmarshal(scanner.Bytes(), &p) == nil {
			code, data = engine.portal(p)
		}
		if err := enc.Encode([]any{code, data}); err != nil {
			return err
		}
	}
	return scanner.Err()
}

// Read only the legacy operations history through the existing private socket.
// Never forward user-supplied JSON, URLs or impersonation headers here.
func mergeHistory(ctx context.Context, legacy http.Handler, authorization string, data obj) {
	proxy, ok := legacy.(*httputil.ReverseProxy)
	if !ok || proxy.Transport == nil {
		return
	}
	req, err := http.NewRequestWithContext(ctx, "POST", "http://localhost/api/operations", strings.NewReader(`{"action":"audit"}`))
	if err != nil {
		return
	}
	req.Header.Set("Authorization", authorization)
	req.Header.Set("X-KI2-Action", "1")
	req.Header.Set("Content-Type", "application/json")
	res, err := proxy.Transport.RoundTrip(req)
	if err != nil {
		data["partial"] = true
		return
	}
	defer res.Body.Close()
	var old struct{ Items []obj }
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&old) != nil {
		data["partial"] = true
		return
	}
	entries := append(data["items"].([]obj), old.Items...)
	stamp := func(i int) int64 {
		switch v := entries[i]["time"].(type) {
		case int64:
			return v
		case float64:
			return int64(v)
		}
		return 0
	}
	sort.SliceStable(entries, func(i, j int) bool { return stamp(i) > stamp(j) })
	data["items"] = entries[:min(len(entries), 100)]
}
