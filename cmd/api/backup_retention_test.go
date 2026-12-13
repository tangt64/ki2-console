package main

import (
	"slices"
	"testing"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func TestBackupRetentionProtectsTrackerFullVolumes(t *testing.T) {
	for _, tc := range []struct {
		name      string
		kind      string
		group     string
		forceFull bool
		eligible  bool
	}{
		{"scheduled full backup", "VirtualMachine", "kubevirt.io", true, true},
		{"tracker full backup", "VirtualMachineBackupTracker", "backup.kubevirt.io", true, false},
		{"full volume without full-only request", "VirtualMachine", "kubevirt.io", false, false},
		{"unrecognized group", "VirtualMachine", "other.example", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			item := unstructured.Unstructured{Object: obj{
				"metadata": obj{"name": "backup"},
				"spec": obj{
					"source":          obj{"name": "vm", "kind": tc.kind, "apiGroup": tc.group},
					"forceFullBackup": tc.forceFull,
				},
				"status": obj{
					"checkpointName":  "checkpoint",
					"includedVolumes": []any{obj{"volumeName": "root", "type": "Full"}},
				},
			}}
			var want []string
			if tc.eligible {
				want = []string{"vm/checkpoint/backup-root.qcow2"}
			}
			if got := backupFiles(item, "vm"); !slices.Equal(got, want) {
				t.Fatalf("eligible backup paths = %v, want %v", got, want)
			}
		})
	}
}
