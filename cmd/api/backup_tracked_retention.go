package main

import (
	"context"
	"fmt"
	"os"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/types"
	"k8s.io/client-go/dynamic"
)

const backupRetiringAnnotation = "ki2console.io/backup-files-retiring"
const backupPrunedLabel = "ki2console.io/backup-pruned"

type trackedRetentionTarget struct {
	item  unstructured.Unstructured
	files []string
}

func trackedRetentionTargets(items []unstructured.Unstructured, current string, keep, days int, now time.Time) ([]trackedRetentionTarget, error) {
	records := make(map[string]map[string]backupLayer)
	ready := []unstructured.Unstructured{}
	for _, item := range items {
		volumes := trackedBackupLayers(item.Object)
		if len(volumes) == 0 {
			continue
		}
		checkpoint := str(item.Object, "status.checkpointName", "")
		if _, exists := records[checkpoint]; exists {
			return nil, fmt.Errorf("duplicate backup checkpoint")
		}
		records[checkpoint] = volumes
		ready = append(ready, item)
	}
	expired := make(map[string]bool)
	for _, item := range snapshotRetentionTargets(ready, keep, days, now) {
		if item.GetName() != current && item.GetUID() != "" {
			expired[item.GetName()] = true
		}
	}
	// A backup already marked for removal is not a new restore point, but
	// remains in the graph until removal so an older attempt can be retried.
	for _, item := range ready {
		if item.GetName() != current && item.GetAnnotations()[backupRetiringAnnotation] == "true" {
			expired[item.GetName()] = true
		}
	}
	protected := make(map[string]bool)
	for _, item := range ready {
		if expired[item.GetName()] {
			continue
		}
		for volume, tip := range records[str(item.Object, "status.checkpointName", "")] {
			files, err := resolveBackupChain(tip, func(checkpoint string) (backupLayer, bool) {
				layer, ok := records[checkpoint][volume]
				return layer, ok
			})
			if err != nil {
				return nil, fmt.Errorf("resolve retained backup %s: %w", item.GetName(), err)
			}
			for _, file := range files {
				protected[file] = true
			}
		}
	}
	var targets []trackedRetentionTarget
	for _, item := range ready {
		if !expired[item.GetName()] {
			continue
		}
		var files []string
		for _, layer := range records[str(item.Object, "status.checkpointName", "")] {
			// Validate the path of this artifact without traversing its parent.
			layer.Parent, layer.Type = "", "Full"
			own, err := backupChainPaths(layer, nil)
			if err != nil {
				return nil, err
			}
			if protected[own[0]] {
				files = nil
				break
			}
			files = append(files, own[0])
		}
		if len(files) > 0 {
			targets = append(targets, trackedRetentionTarget{item: item, files: files})
		}
	}
	return targets, nil
}

func pruneTrackedBackupFiles(ctx context.Context, backups, jobs dynamic.ResourceInterface, root *os.Root, vm, pvc, id, current string, keep, days int) error {
	head, err := backups.Get(ctx, current, metav1.GetOptions{})
	if err != nil {
		return err
	}
	if len(trackedBackupLayers(head.Object)) == 0 {
		return fmt.Errorf("current tracked backup is not verified")
	}
	identity := head.GetAnnotations()
	items, err := backups.List(ctx, metav1.ListOptions{LabelSelector: "ki2console.io/backup-schedule=" + id + "," + backupPrunedLabel + "!=true", Limit: 500})
	if err != nil {
		return err
	}
	if items.GetContinue() != "" {
		return fmt.Errorf("backup retention list exceeded its limit")
	}
	var matching []unstructured.Unstructured
	for _, item := range items.Items {
		a := item.GetAnnotations()
		if item.GetLabels()["ki2console.io/backup-schedule"] == id &&
			str(item.Object, "spec.source.name", "") == str(head.Object, "spec.source.name", "") &&
			str(item.Object, "spec.pvcName", "") == pvc && a[backupVMNameAnnotation] == vm &&
			a[backupTrackerUIDAnnotation] == identity[backupTrackerUIDAnnotation] &&
			a[backupVMUIDAnnotation] == identity[backupVMUIDAnnotation] &&
			a[backupPVCUIDAnnotation] == identity[backupPVCUIDAnnotation] {
			matching = append(matching, item)
		}
	}
	targets, err := trackedRetentionTargets(matching, current, keep, days, time.Now())
	if err != nil || len(targets) == 0 {
		return err
	}
	active, err := activePVCBackupRestore(ctx, jobs, pvc)
	if err != nil || active {
		return err
	}
	for _, target := range targets {
		item := &target.item
		if item.GetAnnotations()[backupRetiringAnnotation] != "true" {
			item, err = patchBackupRetention(ctx, backups, item, obj{backupRetiringAnnotation: "true"})
			if err != nil {
				return err
			}
		}
		active, err = activePVCBackupRestore(ctx, jobs, pvc)
		if err != nil || active {
			return err
		}
		if err = removeBackupFiles(root, vm, target.files); err != nil {
			return err
		}
		if _, err = patchBackupRetention(ctx, backups, item, obj{backupPrunedAnnotation: "true", backupRetiringAnnotation: nil}); err != nil {
			return err
		}
	}
	return nil
}

func activePVCBackupRestore(ctx context.Context, jobs dynamic.ResourceInterface, pvc string) (bool, error) {
	list, err := jobs.List(ctx, metav1.ListOptions{LabelSelector: "ki2console.io/workload=vm-backup-restore", Limit: 200})
	if err != nil {
		return false, err
	}
	if list.GetContinue() != "" {
		return true, nil
	}
	for _, job := range list.Items {
		state := phase("jobs", job.Object)
		if state == "Complete" || state == "Failed" {
			continue
		}
		for _, v := range array(job.Object, "spec.template.spec.volumes") {
			if str(object(v), "persistentVolumeClaim.claimName", "") == pvc {
				return true, nil
			}
		}
	}
	return false, nil
}

func patchBackupRetention(ctx context.Context, backups dynamic.ResourceInterface, item *unstructured.Unstructured, annotations obj) (*unstructured.Unstructured, error) {
	metadata := obj{"resourceVersion": item.GetResourceVersion(), "annotations": annotations}
	if annotations[backupPrunedAnnotation] == "true" {
		metadata["labels"] = obj{backupPrunedLabel: "true"}
	}
	patch := obj{"metadata": metadata}
	return backups.Patch(ctx, item.GetName(), types.MergePatchType, wire(patch), metav1.PatchOptions{})
}
