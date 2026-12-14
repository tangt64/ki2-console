package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"k8s.io/client-go/rest"
)

func (e *engine) handle(w http.ResponseWriter, r *http.Request, base rest.Config) {
	reject := func(code int, reason string) { reply(w, code, obj{"error": reason}) }
	site := r.Header.Get("Sec-Fetch-Site")
	if r.Header.Get("X-KI2-Action") != "1" || !strings.EqualFold(strings.Split(r.Header.Get("Content-Type"), ";")[0], "application/json") || site != "" && site != "same-origin" || r.Header.Get("Upgrade") != "" {
		reject(403, "origin")
		return
	}
	auth := bearer.FindStringSubmatch(r.Header.Get("Authorization"))
	if len(auth) != 2 || len(r.Header.Values("Authorization")) != 1 {
		reject(401, "인증이 필요합니다.")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		reject(413, "size")
		return
	}
	var b input
	var values map[string]json.RawMessage
	if json.Unmarshal(raw, &values) != nil || json.Unmarshal(raw, &b) != nil || b.Action == "" || len(b.Action) > 32 {
		reject(400, "JSON")
		return
	}
	// Reject case variants to keep the Go and Node dispatchers in agreement.
	for key := range values {
		if key != strings.ToLower(key) {
			reject(400, "field")
			return
		}
	}
	if devEntry == nil || len(base.CertData) == 0 && base.BearerToken == "" {
		base.BearerToken = auth[1]
	}
	c, err := connect(&base)
	if err != nil {
		reject(502, "upstream")
		return
	}
	ctx, cancel := context.WithTimeout(context.WithValue(r.Context(), sdkKey{}, &base), 210*time.Second)
	defer cancel()
	_, subject := scopedConfig(r, base)
	code, data := e.operate(ctx, c, hash(base.Host+"|"+auth[0]+subject), b)
	if code == statusClientClosedRequest && r.Context().Err() != nil {
		return
	}
	reply(w, code, data)
}

var portalGroup = regexp.MustCompile("^ki2:terminal-lab:group:[a-z0-9][a-z0-9_-]{0,47}$")

func validPortalGroups(groups []string) bool {
	if len(groups) > 24 {
		return false
	}
	for _, group := range groups {
		if !portalGroup.MatchString(group) {
			return false
		}
	}
	return true
}

type portalRequest struct {
	Server, Actor string
	CA, Cert, Key []byte
	UserID        int64
	Groups        []string
	Body          input
}

func (e *engine) portal(p portalRequest) (int, obj) {
	if p.UserID < 1 || !validPortalGroups(p.Groups) || p.Actor == "" || len(p.CA) == 0 || len(p.Cert) == 0 || len(p.Key) == 0 {
		return upstream(400)
	}
	cfg := &rest.Config{Host: p.Server, TLSClientConfig: rest.TLSClientConfig{CAData: p.CA, CertData: p.Cert, KeyData: p.Key}, Impersonate: rest.ImpersonationConfig{UserName: fmt.Sprintf("ki2:terminal-lab:%d", p.UserID), Groups: p.Groups}}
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
