package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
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
	if b.Action == "helmtasks" {
		code, data := e.taskAPI(ctx, &base, hash(base.Host+"|"+auth[0]+subject), b.Input)
		reply(w, code, data)
		return
	}
	if b.Action == "cluster-info" || b.Action == "scale-history" {
		code, data := c.scaleInfo(ctx, &base, b)
		reply(w, code, data)
		return
	}
	if b.Action == "notifications" {
		code, data := noticeAPI(ctx, &base, b.Input)
		reply(w, code, data)
		return
	}
	var sink *helmOutput
	if b.Action == "confirm" && b.HelmStream {
		w.Header().Set("Content-Type", "application/x-ndjson")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Accel-Buffering", "no")
		enc := json.NewEncoder(w)
		sink = &helmOutput{emit: func(line string) {
			_ = enc.Encode([]any{102, obj{"log": line}})
			_ = http.NewResponseController(w).Flush()
		}}
		ctx = context.WithValue(ctx, helmOutputKey{}, sink)
	}
	code, data := e.operate(ctx, c, hash(base.Host+"|"+auth[0]+subject), b)
	if sink != nil {
		sink.stop()
		_ = json.NewEncoder(w).Encode([]any{code, data})
		return
	}
	if code == statusClientClosedRequest && r.Context().Err() != nil {
		return
	}
	reply(w, code, data)
}

type accessDeadlineKey struct{}
