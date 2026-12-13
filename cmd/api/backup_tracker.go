package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/fields"
	"k8s.io/apimachinery/pkg/types"
	"k8s.io/apimachinery/pkg/watch"
	"k8s.io/client-go/dynamic"
)

const (
	backupTrackerUIDAnnotation = "ki2console.io/backup-tracker-uid"
	backupParentAnnotation     = "ki2console.io/backup-parent-checkpoint"
	backupVMNameAnnotation     = "ki2console.io/backup-vm-name"
	backupVerifiedAnnotation   = "ki2console.io/backup-chain-verified"
	backupDepthAnnotation      = "ki2console.io/backup-chain-depth"
	backupCheckpointLabel      = "ki2console.io/backup-checkpoint"
)

type backupTrackerObservation struct {
	uid, parent string
	events      watch.Interface
}

func observeBackupTracker(ctx context.Context, trackers dynamic.ResourceInterface, tracker, vm string) (*backupTrackerObservation, error) {
	current, err := trackers.Get(ctx, tracker, metav1.GetOptions{})
	if err != nil {
		return nil, fmt.Errorf("read backup tracker: %w", err)
	}
	if str(current.Object, "spec.source.kind", "") != "VirtualMachine" ||
		str(current.Object, "spec.source.apiGroup", "") != "kubevirt.io" ||
		str(current.Object, "spec.source.name", "") != vm || current.GetUID() == "" || current.GetResourceVersion() == "" {
		return nil, fmt.Errorf("backup tracker does not identify this VM")
	}
	parent := str(current.Object, "status.latestCheckpoint.name", "")
	if parent != "" && !checkpointSegment.MatchString(parent) {
		return nil, fmt.Errorf("invalid parent checkpoint")
	}
	events, err := trackers.Watch(ctx, metav1.ListOptions{
		FieldSelector:   fields.OneTermEqualSelector("metadata.name", tracker).String(),
		ResourceVersion: current.GetResourceVersion(),
	})
	if err != nil {
		return nil, fmt.Errorf("watch backup tracker: %w", err)
	}
	return &backupTrackerObservation{uid: string(current.GetUID()), parent: parent, events: events}, nil
}

func (o *backupTrackerObservation) verify(ctx context.Context, checkpoint string) error {
	if !checkpointSegment.MatchString(checkpoint) || checkpoint == o.parent {
		return fmt.Errorf("backup did not produce a new checkpoint")
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	for {
		select {
		case <-ctx.Done():
			return fmt.Errorf("backup checkpoint was not observed: %w", ctx.Err())
		case event, ok := <-o.events.ResultChan():
			if !ok || event.Type == watch.Error || event.Type == watch.Deleted {
				return fmt.Errorf("backup tracker watch was interrupted")
			}
			item, ok := event.Object.(*unstructured.Unstructured)
			if !ok || string(item.GetUID()) != o.uid {
				return fmt.Errorf("backup tracker identity changed")
			}
			latest := str(item.Object, "status.latestCheckpoint.name", "")
			if latest == checkpoint {
				return nil
			}
			if latest != o.parent {
				return fmt.Errorf("another checkpoint intervened before this backup")
			}
		}
	}
}

func backupCheckpointHash(checkpoint string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(checkpoint)))[:32]
}

// A missing or untrusted head starts a new independent full backup.
func nextTrackedBackupDepth(ctx context.Context, backups dynamic.ResourceInterface, schedule, parent string, a map[string]string, fullEvery int) (int, error) {
	if parent == "" {
		return 0, nil
	}
	selector := fields.AndSelectors(fields.OneTermEqualSelector("ki2console.io/backup-schedule", schedule),
		fields.OneTermEqualSelector(backupCheckpointLabel, backupCheckpointHash(parent)))
	list, err := backups.List(ctx, metav1.ListOptions{LabelSelector: selector.String(), Limit: 2})
	if err != nil {
		return 0, fmt.Errorf("read parent backup: %w", err)
	}
	if list.GetContinue() != "" || len(list.Items) != 1 {
		return 0, nil
	}
	prior := list.Items[0]
	if str(prior.Object, "status.checkpointName", "") != parent || len(trackedBackupLayers(prior.Object)) == 0 {
		return 0, nil
	}
	previous := prior.GetAnnotations()
	for _, key := range []string{backupVMUIDAnnotation, backupPVCUIDAnnotation, backupTrackerUIDAnnotation} {
		if previous[key] != a[key] {
			return 0, nil
		}
	}
	depth, err := strconv.Atoi(previous[backupDepthAnnotation])
	if err != nil || depth < 0 || depth >= fullEvery-1 {
		return 0, nil
	}
	return depth + 1, nil
}

func markBackupChainVerified(ctx context.Context, backups dynamic.ResourceInterface, backup *unstructured.Unstructured, depth int) error {
	for _, v := range array(backup.Object, "status.includedVolumes") {
		if str(object(v), "type", "") == "Incremental" && depth == 0 {
			return fmt.Errorf("a full backup was requested but an incremental volume was reported")
		}
	}

	patch, err := json.Marshal(obj{"metadata": obj{
		"resourceVersion": backup.GetResourceVersion(),
		"annotations":     obj{backupVerifiedAnnotation: "true", backupDepthAnnotation: strconv.Itoa(depth)},
		"labels":          obj{backupCheckpointLabel: backupCheckpointHash(str(backup.Object, "status.checkpointName", ""))},
	}})
	if err != nil {
		return err
	}
	if _, err := backups.Patch(ctx, backup.GetName(), types.MergePatchType, patch, metav1.PatchOptions{}); err != nil {
		return fmt.Errorf("record verified backup checkpoint: %w", err)
	}
	return nil
}
