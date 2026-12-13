package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sync/atomic"
	"testing"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func TestSnapshotRetentionTargets(t *testing.T) {
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	snapshot := func(name string, age time.Duration) unstructured.Unstructured {
		item := unstructured.Unstructured{Object: map[string]any{}}
		item.SetName(name)
		item.SetCreationTimestamp(metav1.NewTime(now.Add(-age)))
		return item
	}
	for _, tc := range []struct {
		name       string
		keep, days int
		ready      []unstructured.Unstructured
		want       []string
	}{
		{name: "age only", days: 7, ready: []unstructured.Unstructured{snapshot("old", 8*24*time.Hour), snapshot("newest", time.Hour), snapshot("boundary", 7*24*time.Hour)}, want: []string{"old"}},
		{name: "protect newest even when expired", days: 1, ready: []unstructured.Unstructured{snapshot("older", 3*24*time.Hour), snapshot("newest", 2*24*time.Hour)}, want: []string{"older"}},
		{name: "count or age", keep: 2, days: 1, ready: []unstructured.Unstructured{snapshot("expired", 48*time.Hour), snapshot("extra", 50*time.Hour), snapshot("newest", time.Hour)}, want: []string{"expired", "extra"}},
		{name: "both limits disabled", ready: []unstructured.Unstructured{snapshot("newest", time.Hour), snapshot("older", 48*time.Hour)}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var got []string
			for _, item := range snapshotRetentionTargets(tc.ready, tc.keep, tc.days, now) {
				got = append(got, item.GetName())
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestRunPodsRestrictsJobLogsToControllerUID(t *testing.T) {
	for _, allowed := range []bool{true, false} {
		t.Run(fmt.Sprint(allowed), func(t *testing.T) {
			var listed atomic.Bool
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/apis/batch/v1/namespaces/team/jobs/restore":
					fmt.Fprint(w, `{"metadata":{"uid":"new","name":"restore","namespace":"team","resourceVersion":"12"}}`)
				case "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews":
					fmt.Fprintf(w, `{"status":{"allowed":%t}}`, allowed)
				case "/api/v1/namespaces/team/pods":
					listed.Store(true)
					if got := r.URL.Query().Get("labelSelector"); got != "batch.kubernetes.io/controller-uid=new" {
						t.Error(got)
					}

					pod := func(name, namespace, uid string, controller bool) obj {
						owner := obj{"apiVersion": "batch/v1", "kind": "Job", "name": "restore", "uid": uid, "controller": controller}
						return obj{"metadata": obj{"name": name, "namespace": namespace, "ownerReferences": []obj{owner}}}
					}
					if err := json.NewEncoder(w).Encode(obj{"items": []obj{
						pod("match", "team", "new", true), pod("previous", "team", "old", true),
						pod("other", "different", "new", true), pod("noncontroller", "team", "new", false),
					}}); err != nil {
						t.Error(err)
					}
				default:
					t.Errorf("unexpected request %s", r.URL.Path)
					w.WriteHeader(404)
				}
			}))
			defer srv.Close()
			c := cluster{srv.Client(), srv.URL}
			status, data := c.runPods(t.Context(), input{Resource: "jobs", Namespace: "team", Name: "restore"})
			if !allowed {
				if status != 403 || listed.Load() {
					t.Fatal(status, listed.Load())
				}
				return
			}
			items, _ := data["items"].([]obj)
			if status != 200 || len(items) != 1 || items[0]["name"] != "match" {
				t.Fatal(status, data)
			}
		})
	}
}
