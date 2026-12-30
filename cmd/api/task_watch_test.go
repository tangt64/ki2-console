package main

import (
	"context"
	"strings"
	"testing"
)

func TestTaskReadiness(t *testing.T) {
	for _, tc := range []struct{ kind, raw, state string }{
		{"Service", "{}", "accepted"},
		{"Deployment", `{"metadata":{"generation":3},"status":{"observedGeneration":2}}`, "waiting"},
		{"Deployment", `{"metadata":{"generation":3},"spec":{"replicas":1},"status":{"observedGeneration":3,"replicas":1,"readyReplicas":1,"updatedReplicas":0}}`, "waiting"},
		{"Deployment", `{"metadata":{"generation":3},"spec":{"replicas":1},"status":{"observedGeneration":3,"replicas":1,"readyReplicas":1,"updatedReplicas":1}}`, "done"},
		{"Deployment", `{"metadata":{"generation":3},"spec":{"replicas":0},"status":{"observedGeneration":3}}`, "done"},
		{"PersistentVolumeClaim", `{"spec":{"resources":{"requests":{"storage":"2Gi"}}},"status":{"phase":"Bound","capacity":{"storage":"1Gi"}}}`, "waiting"},
		{"PersistentVolumeClaim", `{"spec":{"resources":{"requests":{"storage":"2Gi"}}},"status":{"phase":"Bound","capacity":{"storage":"2048Mi"}}}`, "done"},
		{"VirtualMachineInstanceMigration", `{"status":{"phase":"Failed"}}`, "failed"},
		{"VirtualMachineBackup", `{"status":{"conditions":[{"type":"Progressing","status":"True"}]}}`, "waiting"},
		{"VirtualMachineBackup", `{"status":{"conditions":[{"type":"Complete","status":"True"}]}}`, "done"},
		{"VirtualMachineBackup", `{"status":{"conditions":[{"type":"Failed","status":"True"}]}}`, "failed"},
		{"VirtualMachineRestore", `{"status":{"conditions":[{"type":"Failure","status":"True"}]}}`, "failed"},
		{"Job", `{"status":{"active":1}}`, "waiting"},
		{"Job", `{"status":{"conditions":[{"type":"Complete","status":"True"}]}}`, "done"},
		{"Job", `{"status":{"conditions":[{"type":"Failed","status":"True"}]}}`, "failed"},
		{"Backup", `{"status":{"phase":"PartiallyFailed"}}`, "failed"},
		{"VirtualMachineSnapshot", `{"status":{"readyToUse":true}}`, "done"},
	} {
		var m obj
		if decodeObject([]byte(tc.raw), &m) != nil {
			t.Fatal(tc.raw)
		}
		if got := taskReadiness(tc.kind, m); got.state != tc.state {
			t.Fatal(tc, got)
		}
	}
}
func TestTaskWatchStop(t *testing.T) {
	for _, allow := range []bool{true, false} {
		got := watchResource(context.Background(), cluster{}, change{resource: builtIn("deployments")}, obj{"metadata": obj{"uid": "x"}}, func() bool { return allow }, func() (bool, error) { return true, nil }, func(string) {})
		if allow && got != "stopped" || !allow && got != "interrupted" {
			t.Fatal(got)
		}
	}
}

func TestBackupProgressHint(t *testing.T) {
	var m obj
	if err := decodeObject([]byte(`{"status":{"conditions":[{"type":"Progressing","status":"True","message":"vm example has no ChangedBlockTracking, cannot start backup"}]}}`), &m); err != nil {
		t.Fatal(err)
	}
	result := taskReadiness("VirtualMachineBackup", m)
	if result.state != "waiting" || !strings.Contains(result.detail, "CBT") || strings.Contains(result.detail, "example") {
		t.Fatal(result)
	}
}
