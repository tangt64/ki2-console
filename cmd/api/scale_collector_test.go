package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestScaleObservationLimit(t *testing.T) {
	s := new(scaleCollector)
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	start := time.Unix(1000, 0)
	for i := 0; i < 34; i++ {
		if _, err := savedTargets(t.Context(), "alice", fmt.Sprint(i), start.Add(time.Second*time.Duration(i))); err != nil {
			t.Fatal(err)
		}
	}
	keys, err := savedTargets(t.Context(), "alice", "", start.Add(time.Minute))
	if err != nil || len(keys) != 32 || keys[31] != "2" {
		t.Fatal(keys, err)
	}
	for _, owner := range []string{"bob", "alice"} {
		now := start.Add(time.Minute)
		if owner == "alice" {
			now = now.Add(24 * time.Hour)
		}
		keys, err = savedTargets(t.Context(), owner, "", now)
		if err != nil || len(keys) != 0 {
			t.Fatal(owner, keys, err)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	s.run(ctx, cluster{}, nil)
}

func TestScaleNodeUsage(t *testing.T) {
	for _, tc := range []struct {
		code     int
		body     string
		expected int
	}{
		{200, `{"items":[{"usage":{"cpu":"250m","memory":"32Mi"}},{"usage":{"cpu":"150m","memory":"16Mi"}}]}`, 200},
		{200, `{"metadata":{"continue":"x"},"items":[{}]}`, 503},
		{200, `{"items":[{"usage":{"memory":"32Mi"}}]}`, 503},
		{403, `{}`, 403},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/apis/metrics.k8s.io/v1beta1/nodes" || r.Method != "GET" {
				t.Error(r.URL)
			}
			w.WriteHeader(tc.code)
			io.WriteString(w, tc.body)
		}))
		usage, code := (cluster{srv.Client(), srv.URL}).nodeUsage(t.Context())
		srv.Close()
		if code != tc.expected || code == 200 && (usage["노드 CPU (m)"] != 400.0 || usage["노드 메모리 (MiB)"] != 48.0) {
			t.Fatal(code, usage)
		}
	}
}
