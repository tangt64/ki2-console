package main

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"path"
	"regexp"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/types"
	"k8s.io/client-go/dynamic"
)

const backupPrunedAnnotation = "ki2console.io/backup-files-pruned"

var checkpointSegment = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,252}$")

func backupFiles(item unstructured.Unstructured, vm string) []string {
	// A full disk exported through a tracker may be the base of later incremental backups.
	if str(item.Object, "spec.source.kind", "") != "VirtualMachine" ||
		str(item.Object, "spec.source.apiGroup", "") != "kubevirt.io" ||
		object(item.Object["spec"])["forceFullBackup"] != true {
		return nil
	}
	files := []string{}
	for _, entry := range array(item.Object, "status.includedVolumes") {
		volume := object(entry)
		full := backupLayer{
			VM: vm, Backup: item.GetName(), Checkpoint: str(item.Object, "status.checkpointName", ""),
			Volume: str(volume, "volumeName", ""), Type: str(volume, "type", ""),
		}
		chain, err := backupChainPaths(full, nil)
		if err != nil {
			return nil
		}
		files = append(files, chain...)
	}
	return files
}

func pruneBackupFiles(ctx context.Context, backups, jobs dynamic.ResourceInterface, root *os.Root, vm, pvc, id, current string, keep, days int) error {
	items, err := backups.List(ctx, metav1.ListOptions{LabelSelector: "ki2console.io/backup-schedule=" + id, Limit: 500})
	if err != nil {
		return err
	}
	if items.GetContinue() != "" {
		return fmt.Errorf("backup retention list exceeded its limit")
	}
	ready := []unstructured.Unstructured{}
	for _, item := range items.Items {
		if item.GetDeletionTimestamp() != nil || item.GetAnnotations()[backupPrunedAnnotation] == "true" ||
			item.GetLabels()["ki2console.io/backup-schedule"] != id ||
			str(item.Object, "spec.source.name", "") != vm || str(item.Object, "spec.pvcName", "") != pvc ||
			str(item.Object, "spec.mode", "") != "Push" || len(backupFiles(item, vm)) == 0 {
			continue
		}
		for _, entry := range array(item.Object, "status.conditions") {
			condition := object(entry)
			if condition["type"] == "Complete" && condition["status"] == "True" {
				ready = append(ready, item)
				break
			}
		}
	}
	for _, item := range snapshotRetentionTargets(ready, keep, days, time.Now()) {
		if item.GetName() == current || item.GetUID() == "" {
			continue
		}
		restores, err := jobs.List(ctx, metav1.ListOptions{
			LabelSelector: "ki2console.io/workload=vm-backup-restore,ki2console.io/backup-uid=" + string(item.GetUID()), Limit: 100,
		})
		if err != nil {
			return err
		}
		active := restores.GetContinue() != ""
		for _, restore := range restores.Items {
			state := phase("jobs", restore.Object)
			active = active || (state != "Complete" && state != "Failed")
		}
		if active {
			continue
		}
		files := backupFiles(item, vm)
		if err := removeBackupFiles(root, vm, files); err != nil {
			return err
		}
		patch := obj{"metadata": obj{"resourceVersion": item.GetResourceVersion(), "annotations": obj{backupPrunedAnnotation: "true"}}}
		if _, err := backups.Patch(ctx, item.GetName(), types.MergePatchType, wire(patch), metav1.PatchOptions{}); err != nil {
			return err
		}
	}
	return nil
}

func removeBackupFiles(root *os.Root, vm string, files []string) error {
	dir := path.Dir(files[0])
	for _, parent := range []string{vm, dir} {
		info, err := root.Lstat(parent)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return fmt.Errorf("backup path is not a directory")
		}
	}
	for _, file := range files {
		info, err := root.Lstat(file)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("backup file is not regular")
		}
	}
	for _, file := range files {
		if err := root.Remove(file); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	if entries, err := fs.ReadDir(root.FS(), dir); err == nil && len(entries) == 0 {
		_ = root.Remove(dir)
	}
	return nil
}
