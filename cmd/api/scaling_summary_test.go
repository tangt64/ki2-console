package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestScalingCharts(t *testing.T) {
	row := obj{}
	scalingSummary(row, obj{"spec": obj{"maxReplicas": int64(5)}, "status": obj{"currentReplicas": int64(2), "desiredReplicas": int64(3)}}, "HorizontalPodAutoscaler")
	if num(row, "hpa.current", -1) != 2 || num(row, "hpa.desired", -1) != 3 || num(row, "hpa.max", -1) != 5 {
		t.Fatal(row)
	}
	rec := obj{"containerName": "app", "target": obj{"cpu": "250m", "memory": "256Mi"}, "upperBound": obj{"cpu": "1", "memory": "512Mi"}}
	scalingSummary(row, obj{"status": obj{"recommendation": obj{"containerRecommendations": []any{rec}}}}, "VerticalPodAutoscaler")
	bars := row["vpa"].([]obj)
	if len(bars) != 2 || bars[0]["ratio"] != 0.25 || bars[1]["ratio"] != 0.5 {
		t.Fatal(row)
	}
}
func TestReplicaStepGuards(t *testing.T) {
	for _, owned := range []bool{true, false} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "GET" {
				t.Error("unexpected mutation")
			}
			meta := obj{"name": "solo", "namespace": "demo", "resourceVersion": "9", "uid": "u"}
			if owned {
				meta["ownerReferences"] = []any{obj{"kind": "Deployment", "name": "web", "controller": true}}
			}
			m := obj{"apiVersion": "apps/v1", "kind": "ReplicaSet", "metadata": meta, "spec": obj{"replicas": 2}}
			row := obj{}
			scalingSummary(row, m, "ReplicaSet")
			if owned && row["scaleOwner"] != "Deployment/web" {
				t.Error(row)
			}
			w.Write(wire(m))
		}))
		n, old := int32(3), int32(1)
		if owned {
			old = 2
		}
		code, result := newEngine(io.Discard).operate(t.Context(), cluster{srv.Client(), srv.URL}, "user", input{Action: "scale", Resource: "replicasets", Namespace: "demo", Name: "solo", Replicas: &n, ExpectedReplicas: &old})
		srv.Close()
		if code != 409 {
			t.Fatal(code, result)
		}
	}
}
