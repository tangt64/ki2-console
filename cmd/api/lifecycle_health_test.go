package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestHealthPrivilegedContainers(t *testing.T) {
	for _, key := range []string{"containers", "initContainers", "ephemeralContainers"} {
		for _, flag := range []bool{true, false} {
			pod := obj{"spec": obj{key: []any{obj{"securityContext": obj{"privileged": flag}}}}}
			if hasPrivilegedContainer(pod) != flag {
				t.Errorf("%s privilege=%v", key, flag)
			}
		}
	}
}

func TestHealthAPICertificate(t *testing.T) {
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/version" {
			w.WriteHeader(404)
		}
	}))
	defer s.Close()
	c := cluster{h: s.Client(), host: s.URL}
	result := c.apiCertificate(context.Background())
	if result["status"] != 200 || result["expires"] == nil {
		t.Fatal(result)
	}
}

func TestIngressTLSCoverage(t *testing.T) {
	now := time.Now()
	ing := obj{"items": []obj{{"namespace": "a", "refs": []string{"one", "two", "missing", ""}}}}
	certs := obj{"status": 200, "items": []obj{
		{"namespace": "a", "secret": "one", "ready": true, "expiry": now.Add(31 * 24 * time.Hour).Format(time.RFC3339)},
		{"namespace": "a", "secret": "two", "ready": true, "expiry": now.Add(time.Hour).Format(time.RFC3339)},
		{"namespace": "b", "secret": "missing", "ready": true, "expiry": now.Format(time.RFC3339)},
	}}
	got := ingressTLS(ing, certs, now)
	if got["total"] != 4 || got["unknown"] != 2 || got["warning"] != 1 {
		t.Fatal(got)
	}
	issues := got["findings"].([]obj)
	if len(issues) != 3 || issues[0]["reason"] != "expiring" || issues[0]["index"] != 1 || issues[1]["expiry"] != "" {
		t.Fatal(issues)
	}
	if ingressTLS(ing, obj{"status": 403}, now)["unknown"] != 4 {
		t.Fatal("denial treated as healthy")
	}
}
