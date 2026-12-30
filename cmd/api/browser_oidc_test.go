package main

import (
	"context"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// Integration fixture runs a separate TLS provider and returns only the callback URI.
func TestBrowserOIDCProvider(t *testing.T) {
	cfg := os.Getenv("KI2_TEST_BROWSER_OIDC_CONFIG")
	driver := os.Getenv("KI2_TEST_BROWSER_OIDC_DRIVER")
	if cfg == "" || driver == "" {
		t.Skip("requires an isolated browser OIDC fixture")
	}
	h := externalHandler(t, cfg)
	start := httptest.NewRecorder()
	h.ServeHTTP(start, httptest.NewRequest("GET", "/oidc/start", nil))
	if start.Code != 303 {
		t.Fatalf("start status %d", start.Code)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", driver)
	cmd.Stdin = strings.NewReader(start.Header().Get("Location"))
	cmd.Stderr = os.Stderr
	data, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	callback, err := url.Parse(strings.TrimSpace(string(data)))
	if err != nil || callback.Scheme != "https" || callback.Host != "console.invalid" || callback.Path != "/oidc/callback" || callback.Query().Get("code") == "" {
		t.Fatal("missing authorization callback")
	}
	req := httptest.NewRequest("GET", callback.RequestURI(), nil)
	req.AddCookie(start.Result().Cookies()[0])
	assertExternalSession(t, h, req, "oidc:")
	retry := httptest.NewRecorder()
	h.ServeHTTP(retry, req)
	for _, c := range retry.Result().Cookies() {
		if c.Name == "__Host-ki2-standalone" && c.Value != "" {
			t.Fatal("replayed authorization issued a session")
		}
	}
	if retry.Header().Get("Location") == "/console/" {
		t.Fatal("callback replay accepted")
	}
}
