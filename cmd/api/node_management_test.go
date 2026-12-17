package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNodeManagementGuardrails(t *testing.T) {
	for _, tc := range []struct {
		name, node, pod string
		want            int
	}{
		{"replacement", `{"metadata":{"uid":"replaced"}}`, "", 409},
		{"control plane", `{"metadata":{"uid":"u","labels":{"node-role.kubernetes.io/control-plane":""}}}`, "", 403},
		{"schedulable", `{"metadata":{"uid":"u"}}`, "", 409},
		{"unmanaged", "", `{}`, 409},
		{"local", "", `{"emptyDir":{}}`, 409},
		{"budget", "", `{"persistentVolumeClaim":{"claimName":"p"}}`, 429},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/api/v1/nodes/worker":
					if tc.node != "" {
						fmt.Fprint(w, tc.node)
						return
					}
					fmt.Fprint(w, `{"metadata":{"uid":"u"},"spec":{"unschedulable":true}}`)
				case "/api/v1/pods":
					if r.URL.Query().Get("fieldSelector") != "spec.nodeName=worker" {
						t.Error("missing filter")
					}
					owner := "ReplicaSet"
					if tc.name == "unmanaged" {
						owner = ""
					}
					fmt.Fprintf(w, `{"items":[{"metadata":{"name":"pod","namespace":"default","uid":"test","ownerReferences":[{"controller":true,"kind":"%s"}]},"spec":{"nodeName":"worker","volumes":[%s]}}]}`, owner, tc.pod)
				case "/api/v1/namespaces/default/pods/pod/eviction":
					if tc.name != "budget" || r.URL.Query().Get("dryRun") != "All" || r.Method != "POST" {
						t.Error("unexpected eviction")
					}
					w.WriteHeader(429)
				default:
					t.Error("unexpected mutation")
					w.WriteHeader(500)
				}
			}))
			defer srv.Close()
			c := cluster{srv.Client(), srv.URL}
			status, _ := c.manageNode(t.Context(), input{Action: "node-drain", Resource: "nodes", Name: "worker", Input: "worker", Version: "u"})
			if status != tc.want {
				t.Fatalf("status %d", status)
			}
		})
	}
}
