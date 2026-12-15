package main

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHelmStreamFilter(t *testing.T) {
	lines := []string{}
	h := &helmOutput{emit: func(s string) { lines = append(lines, s) }}
	logger := slog.New(h)
	logger.Debug("creating resource(s)", "secret", "sensitive")
	logger.Error("untrusted sensitive message")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(201) }))
	defer srv.Close()
	req, _ := http.NewRequestWithContext(context.Background(), "POST", srv.URL+"/api/v1/namespaces/demo/secrets?fieldManager=sensitive", nil)
	resp, err := (helmTransport{http.DefaultTransport, h}).RoundTrip(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	h.stop()
	h.send("late")
	if len(lines) != 2 || strings.Contains(strings.Join(lines, " "), "sensitive") || !strings.Contains(lines[1], "secrets · HTTP 201") {
		t.Fatal(lines)
	}
}
