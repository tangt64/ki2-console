package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestTektonWebhookGuard(t *testing.T) {
	hook := tkHooks[0]
	service := obj{"name": "tekton-operator-webhook", "namespace": "tekton-operator", "path": hook.path}
	item := obj{"metadata": obj{"uid": "old", "resourceVersion": "42", "ownerReferences": []any{obj{"kind": "Namespace", "name": "tekton-operator", "uid": "ns"}}, "labels": obj{"app": "tekton-operator", "name": "tekton-operator-webhook"}}, "webhooks": []any{obj{"clientConfig": obj{"service": service}}}}
	if !hook.matches(item, "ns") || hook.matches(item, "another") {
		t.Fatal("namespace ownership")
	}
	service["name"] = "unrelated"
	if hook.matches(item, "ns") {
		t.Fatal("foreign service")
	}
	service["name"] = "tekton-operator-webhook"
	var deleted atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != hook.url() {
			t.Error("unexpected path")
		}
		if r.Method == "DELETE" {
			var opts obj
			if json.NewDecoder(r.Body).Decode(&opts) != nil || str(opts, "preconditions.uid", "") != "old" || str(opts, "preconditions.resourceVersion", "") != "42" {
				t.Error("missing preconditions")
			}
			deleted.Add(1)
			w.WriteHeader(200)
			return
		}
		if deleted.Load() > 0 {
			http.NotFound(w, r)
			return
		}
		w.Write(wire(item))
	}))
	defer srv.Close()
	p := tkCleanup{namespaceUID: "ns", client: cluster{srv.Client(), srv.URL}}
	for _, uid := range []string{"", "different"} {
		if p.remove(t.Context(), hook.url(), uid, &hook) != 409 || deleted.Load() != 0 {
			t.Fatal("replacement removed")
		}
	}
	for range 2 {
		if p.remove(t.Context(), hook.url(), "old", &hook) != 200 {
			t.Fatal("cleanup")
		}
	}
	if deleted.Load() != 1 {
		t.Fatal("duplicate delete")
	}
}
