package main

import (
	"bytes"
	"encoding/pem"
	"fmt"
	"io"
	"k8s.io/client-go/rest"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestGuard(t *testing.T) {
	for _, v := range []string{"http://localhost", "https://user@host", "https://host/a", "https://host?a", "https://host#b", "https://"} {
		if origin(v) {
			t.Error(v)
		}
	}
	h := gateway(rest.Config{}, nil, io.Discard)
	for _, x := range []struct {
		path, auth string
		code       int
	}{
		{"/api/v1/secrets", "Bearer abc", 404}, {"/api/v1/pods", "", 401}, {"/api/v1/pods", "Basic x", 401}, {"/api/v1/pods?namespace=x&namespace=y", "Bearer x", 400}, {"/api/v1/pods?namespace=%zz", "Bearer x", 400},
	} {
		r := httptest.NewRequest("GET", x.path, nil)
		r.Header.Set("Authorization", x.auth)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != x.code {
			t.Errorf("%s %d", x.path, w.Code)
		}
	}
	for _, k := range []string{"nodes", "namespaces", "persistentvolumes", "storageclasses", "pods"} {
		ns := "team"
		if k == "pods" {
			ns = "../team"
		}
		if code, _ := list(t.Context(), nil, k, ns, ""); code != 400 {
			t.Error(k)
		}
	}
}
func TestIdentity(t *testing.T) {
	var calls atomic.Int32
	api := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Header.Get("Impersonate-User") != "" {
			t.Error("forged identity")
		}
		token := r.Header.Get("Authorization")
		if r.Method == "POST" {
			if token == "Bearer invalid" {
				http.Error(w, "no", 401)
				return
			}
			if token == "Bearer unavailable" {
				http.Error(w, "unavailable", 503)
				return
			}
			if token == "Bearer redirect" {
				http.Redirect(w, r, "/unexpected", 307)
				return
			}
			fmt.Fprintf(w, `{"kind":"SelfSubjectAccessReview","apiVersion":"authorization.k8s.io/v1","status":{"allowed":%t,"evaluationError":"%s"}}`, token != "Bearer denied", map[bool]string{true: "indeterminate"}[token == "Bearer uncertain"])
			return
		}
		calls.Add(1)
		if token != "Bearer permitted" || r.URL.Path != "/api/v1/pods" || r.URL.Query().Get("limit") != "100" {
			t.Error("unexpected list")
		}
		fmt.Fprint(w, `{"apiVersion":"v1","kind":"PodList","metadata":{"continue":"next"},"items":[{"metadata":{"name":"p","namespace":"team"},"spec":{"private":"hidden"},"status":{"phase":"Running"}}]}`)
	}))
	defer api.Close()
	var audit bytes.Buffer
	h := gateway(rest.Config{Host: api.URL, TLSClientConfig: rest.TLSClientConfig{CAData: pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: api.Certificate().Raw})}}, nil, &audit)
	for token, want := range map[string]int{"denied": 403, "redirect": 403, "unavailable": 503, "uncertain": 403, "invalid": 401, "permitted": 200} {
		r := httptest.NewRequest("GET", "/api/v1/pods?namespace=", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("Impersonate-User", "admin")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("%s %d %s", token, w.Code, w.Body.String())
		}
		if want == 200 && (!strings.Contains(w.Body.String(), `"truncated":true`) || strings.Contains(w.Body.String(), "hidden")) {
			t.Error(w.Body.String())
		}
	}
	if calls.Load() != 1 || strings.Contains(audit.String(), "permitted") {
		t.Error("authorization or audit")
	}
}
