package main

import (
	"io"
	"k8s.io/client-go/rest"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLocalGroupGateway(t *testing.T) {
	s, e := openAccounts(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if _, e = s.Exec("INSERT INTO accounts(name,source) VALUES('developer','local')"); e != nil {
		t.Fatal(e)
	}
	a, e := s.account("developer")
	if e != nil {
		t.Fatal(e)
	}
	if s.changeGroup("group-create", "system:masters", 0, 0) == nil {
		t.Fatal("reserved name")
	}
	change := func(action, name string, id int64) {
		if err := s.changeGroup(action, name, id, a.ID); err != nil {
			t.Fatal(err)
		}
	}
	change("group-create", "viewers", 0)
	gs, e := s.groups()
	if e != nil || len(gs) != 1 {
		t.Fatal(gs, e)
	}
	g := gs[0]
	change("join", "", g.ID)
	change("group-rename", "readers", g.ID)
	subject := s.subject("user", a.ID)
	backend := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Impersonate-User") != subject || strings.Join(r.Header.Values("Impersonate-Group"), ",") != g.Subject {
			t.Error("incorrect impersonation")
		}
		w.Header().Set("Content-Type", "application/json")
		if strings.HasSuffix(r.URL.Path, "/selfsubjectaccessreviews") {
			io.WriteString(w, `{"apiVersion":"authorization.k8s.io/v1","kind":"SelfSubjectAccessReview","status":{"allowed":true}}`)
			return
		}
		io.WriteString(w, `{"apiVersion":"v1","kind":"PodList","metadata":{},"items":[]}`)
	}))
	defer backend.Close()
	engine := newEngine(io.Discard)
	defer engine.streams.stop()
	handler := engine.gateway(rest.Config{Host: backend.URL, TLSClientConfig: rest.TLSClientConfig{Insecure: true}}, assets{}, io.Discard)
	for _, method := range []string{"GET", "POST"} {
		path := "/api/v1/pods"
		if method == "POST" {
			path = "/api/operations"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(`{"action":"list","resource":"pods"}`))
		r.Header.Set("X-KI2-Action", "1")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer example")
		r.Header.Set("Impersonate-User", "untrusted")
		r, e = s.withIdentity(r, a)
		if e != nil {
			t.Fatal(e)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("%s %d %s", method, w.Code, w.Body.String())
		}
	}
	change("group-delete", "readers", g.ID)
	current, e := s.account(a.Name)
	if e != nil || current.Version != a.Version+2 {
		t.Fatal("version")
	}
	id, e := s.identity(current)
	if e != nil || len(id.Groups) != 0 {
		t.Fatal("membership persisted")
	}
	change("group-create", "readers", 0)
	gs, e = s.groups()
	if e != nil || gs[0].Subject == g.Subject {
		t.Fatal("recycled subject")
	}
}
