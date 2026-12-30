package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLifecycleAccessAndPagination(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews" && r.Method == "POST" {
			fmt.Fprint(w, `{"status":{"allowed":true}}`)
			return
		}
		if r.Method != "GET" {
			t.Errorf("unexpected request %s", r.Method)
			w.WriteHeader(405)
			return
		}
		switch r.URL.Path {
		case "/api/v1/nodes":
			fmt.Fprint(w, `{"items":[{"metadata":{"name":"cp","labels":{"node-role.kubernetes.io/control-plane":""}},"status":{"conditions":[{"type":"Ready","status":"True"}]}}]}`)
		case "/api/v1/pods":
			if r.URL.Query().Get("continue") == "a+b" {
				fmt.Fprint(w, `{"items":[{"metadata":{"name":"two"},"spec":{"nodeName":"w","volumes":[{"emptyDir":{}}],"containers":[{"env":[{"value":"private-value"}]}]}}]}`)
				return
			}
			fmt.Fprint(w, `{"metadata":{"continue":"a+b"},"items":[{"metadata":{"name":"one"}},{"status":{"phase":"Succeeded"}}]}`)
		case "/apis/policy/v1/poddisruptionbudgets":
			fmt.Fprint(w, `{"items":[{"metadata":{"generation":2},"status":{"observedGeneration":1,"disruptionsAllowed":1}},{"metadata":{"generation":2},"status":{"observedGeneration":2,"disruptionsAllowed":0}}]}`)
		case "/apis/velero.io/v1/backups":
			w.WriteHeader(404)
		default:
			w.WriteHeader(403)
		}
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	code, data := c.lifecycle(t.Context())
	if code != 200 || strings.Contains(string(wire(data)), "private-value") {
		t.Fatal("unexpected disclosure or status")
	}
	rows := func(k string) []obj { return object(data[k])["items"].([]obj) }
	pods := rows("pods")
	nodes := rows("nodes")
	pdb := rows("poddisruptionbudgets")
	if len(pods) != 2 || pods[1]["local"] != true || nodes[0]["controlPlane"] != true || nodes[0]["ready"] != true {
		t.Fatal(data)
	}
	if pdb[0]["allowed"] != nil || fmt.Sprint(pdb[1]["allowed"]) != "0" {
		t.Fatal(pdb)
	}
	if field(data, "persistentvolumes.status") != 403 || field(data, "backups.status") != 404 || field(data, "persistentvolumes.items") != nil {
		t.Fatal(data)
	}
}

func TestLifecycleReadyEvidence(t *testing.T) {
	for _, status := range []string{"True", "False", "Unknown", ""} {
		m := obj{"status": obj{"conditions": []any{obj{"type": "Ready", "status": status}}}}
		ready, known := lifecycleReady(m)
		if ready != (status == "True") || known != (status == "True" || status == "False") {
			t.Fatal(status, ready, known)
		}
	}
	if ready, known := lifecycleReady(obj{}); ready || known {
		t.Fatal("missing condition must remain unknown")
	}
}
