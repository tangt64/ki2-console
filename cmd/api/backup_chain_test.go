package main

import (
	"context"
	"encoding/json"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sync/atomic"
	"testing"
	"time"
)

func TestBackupChainPaths(t *testing.T) {
	base := backupLayer{VM: "vm", VMUID: "vm-uid", TrackerUID: "tracker-uid", PVCUID: "pvc-uid",
		Backup: "base", Checkpoint: "a", Volume: "root", Type: "Full"}
	middle, tip := base, base
	middle.Backup, middle.Checkpoint, middle.Parent, middle.Type = "middle", "b", "a", "Incremental"
	tip.Backup, tip.Checkpoint, tip.Parent, tip.Type = "tip", "c", "b", "Incremental"
	parents := map[string]backupLayer{"a": base, "b": middle}
	want := []string{"vm/a/base-root.qcow2", "vm/b/middle-root.qcow2", "vm/c/tip-root.qcow2"}
	got, err := backupChainPaths(tip, parents)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("paths = %v, err = %v", got, err)
	}
	cases := map[string]func(*backupLayer, map[string]backupLayer){
		"missing":           func(_ *backupLayer, p map[string]backupLayer) { delete(p, "a") },
		"different tracker": func(_ *backupLayer, p map[string]backupLayer) { v := p["a"]; v.TrackerUID = "other"; p["a"] = v },
		"different disk":    func(_ *backupLayer, p map[string]backupLayer) { v := p["a"]; v.Volume = "other"; p["a"] = v },
		"different PVC":     func(_ *backupLayer, p map[string]backupLayer) { v := p["a"]; v.PVCUID = "other"; p["a"] = v },
		"cycle":             func(_ *backupLayer, p map[string]backupLayer) { v := p["b"]; v.Parent = "b"; p["b"] = v },
		"unsafe path":       func(v *backupLayer, _ map[string]backupLayer) { v.Backup = "../foreign" },
		"unknown identity":  func(v *backupLayer, _ map[string]backupLayer) { v.VMUID = "" },
	}
	for name, alter := range cases {
		t.Run(name, func(t *testing.T) {
			v, p := tip, map[string]backupLayer{"a": base, "b": middle}
			alter(&v, p)
			if got, err := backupChainPaths(v, p); err == nil || got != nil {
				t.Fatalf("paths = %v, err = %v", got, err)
			}
		})
	}
}

func TestTrackedRestoreChainsRequiresMatchingLivePVC(t *testing.T) {
	backup := func(name, checkpoint, parent, kind string) obj {
		return obj{
			"metadata": obj{"name": name, "namespace": "lab", "labels": obj{"ki2console.io/backup-schedule": "record"},
				"annotations": obj{backupVerifiedAnnotation: "true", backupParentAnnotation: parent, backupTrackerUIDAnnotation: "tracker-uid",
					backupVMNameAnnotation: "vm", backupVMUIDAnnotation: "vm-uid", backupPVCUIDAnnotation: "pvc-uid"}},
			"spec": obj{"mode": "Push", "pvcName": "store", "source": obj{"kind": "VirtualMachineBackupTracker", "apiGroup": "backup.kubevirt.io", "name": "tracker"}},
			"status": obj{"checkpointName": checkpoint, "includedVolumes": []any{obj{"volumeName": "root", "type": kind}},
				"conditions": []any{obj{"type": "Complete", "status": "True"}}},
		}
	}
	base, delta := backup("full", "parent", "", "Full"), backup("delta", "child", "parent", "Incremental")
	for _, tc := range []struct {
		name, uid string
		list      []any
		want      bool
		indexed   bool
	}{
		{"valid", "pvc-uid", []any{base, delta}, true, false},
		{"indexed", "pvc-uid", []any{base}, true, true},
		{"PVC replaced", "replacement", []any{base, delta}, false, false},
		{"parent missing", "pvc-uid", []any{delta}, false, false},
		{"parent ambiguous", "pvc-uid", []any{base, base, delta}, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var retiring atomic.Bool
			var writes atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/apis/backup.kubevirt.io/v1beta1/namespaces/lab/virtualmachinebackups/delta":
					item := backup("delta", "child", "parent", "Incremental")
					metadata := object(item["metadata"])
					metadata["uid"], metadata["resourceVersion"] = "delta-uid", "100"
					if retiring.Load() {
						object(metadata["annotations"])[backupRetiringAnnotation] = "true"
					}
					_ = json.NewEncoder(w).Encode(item)
				case "/apis/batch/v1/namespaces/lab/jobs":
					writes.Add(1)
					_ = json.NewEncoder(w).Encode(obj{"ok": true})
				case "/api/v1/namespaces/lab/persistentvolumeclaims/store":
					_ = json.NewEncoder(w).Encode(obj{"metadata": obj{"uid": tc.uid}})
				case "/apis/backup.kubevirt.io/v1beta1/namespaces/lab/virtualmachinebackups":
					label := "ki2console.io/backup-schedule=record"
					if tc.indexed {
						label += "," + backupCheckpointLabel + "=" + backupCheckpointHash("parent")
					}
					if r.URL.Query().Get("labelSelector") != label {
						t.Error("unexpected backup filter")
					}
					_ = json.NewEncoder(w).Encode(obj{"items": tc.list})
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			c := cluster{h: server.Client(), host: server.URL}
			r := resource{Version: "backup.kubevirt.io/v1beta1", Kind: "VirtualMachineBackup", ID: "backup.kubevirt.io/v1beta1/virtualmachinebackups", Namespaced: true}
			tip := delta
			if tc.indexed {
				tip = backup("delta", "child", "parent", "Incremental")
				object(field(tip, "metadata.labels"))[backupCheckpointLabel] = backupCheckpointHash("child")
			}
			got := c.trackedRestoreChains(context.Background(), r, "lab", tip)["root"]
			if tc.want && !reflect.DeepEqual(got, []string{"vm/parent/full-root.qcow2", "vm/child/delta-root.qcow2"}) {
				t.Fatalf("chain = %v", got)
			}
			if !tc.want && got != nil {
				t.Fatalf("unexpected chain = %v", got)
			}
			if tc.name == "valid" {
				job := obj{
					"metadata": obj{
						"labels":      obj{"ki2console.io/workload": "vm-backup-restore", "ki2console.io/backup-uid": "delta-uid"},
						"annotations": obj{"ki2console.io/restore-backup-resource": r.ID, "ki2console.io/restore-backup-name": "delta", "ki2console.io/restore-backup-volume": "root"},
					},
					"spec": obj{"template": obj{"spec": obj{
						"volumes":    []any{obj{"name": "backup", "persistentVolumeClaim": obj{"readOnly": true, "claimName": "store"}}},
						"containers": []any{obj{"name": "restore", "env": []any{obj{"name": "BACKUP_CHAIN", "value": "vm/parent/full-root.qcow2\nvm/child/delta-root.qcow2"}}}},
					}}},
				}
				request := change{resource: builtIn("jobs"), method: "POST", path: builtIn("jobs").path("lab"), request: input{Namespace: "lab"}, payload: wire(job)}
				if _, code := request.send(context.Background(), c, true); code != 200 {
					t.Fatalf("restore preview status=%d", code)
				}
				retiring.Store(true)
				if _, code := request.send(context.Background(), c, false); code != 409 || writes.Load() != 1 {
					t.Fatalf("stale restore sent, status=%d writes=%d", code, writes.Load())
				}
			}
		})
	}
}

func TestTrackedRetentionKeepsAncestorsUntilReplacement(t *testing.T) {
	now := time.Now().UTC()
	entry := func(name, checkpoint, parent, kind string, age time.Duration) unstructured.Unstructured {
		return unstructured.Unstructured{Object: obj{
			"metadata": obj{"name": name, "uid": name, "creationTimestamp": now.Add(-age).Format(time.RFC3339),
				"annotations": obj{backupVerifiedAnnotation: "true", backupVMNameAnnotation: "vm", backupParentAnnotation: parent,
					backupVMUIDAnnotation: "vm-uid", backupPVCUIDAnnotation: "pvc-uid", backupTrackerUIDAnnotation: "tracker-uid"}},
			"spec":   obj{"mode": "Push", "source": obj{"kind": "VirtualMachineBackupTracker", "apiGroup": "backup.kubevirt.io"}},
			"status": obj{"checkpointName": checkpoint, "includedVolumes": []any{obj{"volumeName": "root", "type": kind}}, "conditions": []any{obj{"type": "Complete", "status": "True"}}},
		}}
	}
	base := entry("base", "a", "", "Full", 3*time.Hour)
	delta := entry("delta", "b", "a", "Incremental", 2*time.Hour)
	rotated := entry("rotated", "c", "", "Full", time.Hour)
	if targets, err := trackedRetentionTargets([]unstructured.Unstructured{base, delta}, "delta", 1, 0, now); err != nil || len(targets) != 0 {
		t.Fatalf("retained incremental must protect its base: %v, %v", targets, err)
	}
	targets, err := trackedRetentionTargets([]unstructured.Unstructured{base, delta, rotated}, "rotated", 1, 0, now)
	if err != nil || len(targets) != 2 {
		t.Fatalf("expired chain: %v, %v", targets, err)
	}
	if _, err := trackedRetentionTargets([]unstructured.Unstructured{delta}, "delta", 1, 0, now); err == nil {
		t.Fatal("retention should fail when a retained chain is incomplete")
	}
}
