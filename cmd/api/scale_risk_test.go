package main

import "testing"

func TestScaleRiskPolicy(t *testing.T) {
	target := obj{"kind": "Deployment", "name": "app", "apiVersion": "apps/v1"}
	h := obj{"metadata": obj{"namespace": "a"}, "spec": obj{"scaleTargetRef": target}}
	v := obj{"metadata": obj{"namespace": "a"}, "spec": obj{"targetRef": target}}
	if x := scaleOverlap(h, v); len(x) != 1 || x[0] != "cpu" {
		t.Fatal(x)
	}
	spec := object(v["spec"])
	spec["resourcePolicy"] = obj{"containerPolicies": []any{obj{"containerName": "*", "controlledResources": []any{"memory"}}}}
	if len(scaleOverlap(h, v)) != 0 {
		t.Fatal("split policies")
	}
	delete(spec, "resourcePolicy")
	spec["updatePolicy"] = obj{"updateMode": "Off"}
	if len(scaleOverlap(h, v)) != 0 {
		t.Fatal("recommendation only")
	}
	delete(spec, "updatePolicy")
	object(h["metadata"])["namespace"] = "b"
	if len(scaleOverlap(h, v)) != 0 {
		t.Fatal("cross namespace")
	}
	object(h["metadata"])["namespace"] = "a"
	object(h["spec"])["metrics"] = []any{obj{"type": "Resource", "resource": obj{"name": "memory", "target": obj{"type": "AverageValue"}}}}
	if len(scaleOverlap(h, v)) != 0 {
		t.Fatal("absolute metric")
	}
}
func TestPressureSignals(t *testing.T) {
	signals := nodeSignals(obj{"status": obj{"conditions": []any{obj{"type": "DiskPressure", "status": "True"}, obj{"type": "PIDPressure", "status": "False"}, obj{"type": "Ready", "status": "Unknown"}}}})
	if len(signals) != 2 || signals[0] != "DiskPressure" || signals[1] != "NotReady" {
		t.Fatal(signals)
	}
}
