package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"net/url"
	"os"
	"sort"
	"strconv"
	"time"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/apimachinery/pkg/util/validation"
	"k8s.io/apimachinery/pkg/util/wait"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/rest"
)

const snapshotScheduleLabel = "ki2console.io/snapshot-schedule"
const backupVMUIDAnnotation = "ki2console.io/backup-vm-uid"
const backupPVCUIDAnnotation = "ki2console.io/backup-pvc-uid"

func runSnapshotJob() error {
	ns, vm := os.Getenv("KI2_SNAPSHOT_NAMESPACE"), os.Getenv("KI2_SNAPSHOT_VM")
	job, schedule := os.Getenv("KI2_SNAPSHOT_JOB"), os.Getenv("KI2_SNAPSHOT_SCHEDULE")
	version := os.Getenv("KI2_SNAPSHOT_VERSION")
	backupPVC := os.Getenv("KI2_BACKUP_PVC")
	keep, err := strconv.Atoi(env("KI2_SNAPSHOT_KEEP", "0"))
	keepDays, daysErr := strconv.Atoi(env("KI2_SNAPSHOT_KEEP_DAYS", "0"))
	if !namespaces.MatchString(ns) || len(validation.IsDNS1123Subdomain(vm)) != 0 ||
		!namespaces.MatchString(job) || !namespaces.MatchString(schedule) ||
		(version != "v1" && version != "v1beta1") || err != nil || keep < 0 || keep > 200 || daysErr != nil || keepDays < 0 || keepDays > 3650 {
		return fmt.Errorf("invalid snapshot job settings")
	}
	timeout := 10 * time.Minute
	if backupPVC != "" {
		if len(validation.IsDNS1123Subdomain(backupPVC)) != 0 {
			return fmt.Errorf("invalid backup job settings")
		}
		timeout = 2 * time.Hour
	}
	cfg, err := rest.InClusterConfig()
	if err != nil {
		return err
	}
	client, err := kube(cfg)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	vms := client.Resource(schema.GroupVersionResource{Group: "kubevirt.io", Version: "v1", Resource: "virtualmachines"}).Namespace(ns)
	source, err := vms.Get(ctx, vm, metav1.GetOptions{})
	if err != nil {
		return fmt.Errorf("read source VM: %w", err)
	}
	id := fmt.Sprintf("%x", sha256.Sum256([]byte(schedule+":"+string(source.GetUID()))))[:32]
	if backupPVC != "" {
		backups := client.Resource(schema.GroupVersionResource{Group: "backup.kubevirt.io", Version: version, Resource: "virtualmachinebackups"})
		var claims, trackers dynamic.ResourceInterface
		if os.Getenv("KI2_BACKUP_RECORD_SOURCE") == "true" {
			claims = client.Resource(schema.GroupVersionResource{Version: "v1", Resource: "persistentvolumeclaims"}).Namespace(ns)
		}
		trackerName := os.Getenv("KI2_BACKUP_TRACKER")
		fullEvery := 16
		if trackerName != "" {
			var err error
			fullEvery, err = strconv.Atoi(env("KI2_BACKUP_FULL_EVERY", "16"))
			if err != nil || fullEvery < 2 || fullEvery > 32 {
				return fmt.Errorf("invalid full backup interval")
			}
			if claims == nil || len(validation.IsDNS1123Subdomain(trackerName)) != 0 {
				return fmt.Errorf("invalid backup tracker settings")
			}
			trackers = client.Resource(schema.GroupVersionResource{Group: "backup.kubevirt.io", Version: version, Resource: "virtualmachinebackuptrackers"}).Namespace(ns)
		}
		if err := runScheduledBackup(ctx, backups, vms, claims, trackers, source, ns, job, id, version, backupPVC, trackerName, fullEvery); err != nil || (keep == 0 && keepDays == 0) {
			return err
		}
		root, err := os.OpenRoot("/backup-retention")
		if err != nil {
			return err
		}
		defer root.Close()
		jobs := client.Resource(schema.GroupVersionResource{Group: "batch", Version: "v1", Resource: "jobs"}).Namespace(ns)
		if trackers != nil {
			return pruneTrackedBackupFiles(ctx, backups.Namespace(ns), jobs, root, vm, backupPVC, id, job, keep, keepDays)
		}
		return pruneBackupFiles(ctx, backups.Namespace(ns), jobs, root, vm, backupPVC, id, job, keep, keepDays)
	}
	snapshots := client.Resource(schema.GroupVersionResource{Group: "snapshot.kubevirt.io", Version: version, Resource: "virtualmachinesnapshots"}).Namespace(ns)
	snapshot := &unstructured.Unstructured{Object: obj{
		"apiVersion": "snapshot.kubevirt.io/" + version,
		"kind":       "VirtualMachineSnapshot",
		"metadata":   obj{"name": job, "labels": obj{snapshotScheduleLabel: id}},
		"spec":       obj{"source": obj{"apiGroup": "kubevirt.io", "kind": "VirtualMachine", "name": vm}},
	}}
	if _, err = snapshots.Create(ctx, snapshot, metav1.CreateOptions{}); err != nil && !apierrors.IsAlreadyExists(err) {
		return fmt.Errorf("create snapshot: %w", err)
	}
	err = wait.PollUntilContextCancel(ctx, 5*time.Second, true, func(ctx context.Context) (bool, error) {
		current, err := snapshots.Get(ctx, job, metav1.GetOptions{})
		if err != nil {
			return false, err
		}
		if current.GetLabels()[snapshotScheduleLabel] != id || str(current.Object, "spec.source.name", "") != vm {
			return false, fmt.Errorf("snapshot name is already in use")
		}
		if str(current.Object, "status.phase", "") == "Failed" {
			return false, fmt.Errorf("snapshot failed")
		}
		return field(current.Object, "status.readyToUse") == true, nil
	})
	if err != nil || (keep == 0 && keepDays == 0) {
		return err
	}
	list, err := snapshots.List(ctx, metav1.ListOptions{LabelSelector: snapshotScheduleLabel + "=" + id, Limit: 500})
	if err != nil {
		return err
	}
	if list.GetContinue() != "" {
		return fmt.Errorf("snapshot retention limit exceeded")
	}
	ready := make([]unstructured.Unstructured, 0, len(list.Items))
	for _, item := range list.Items {
		if item.GetDeletionTimestamp() == nil && str(item.Object, "spec.source.name", "") == vm &&
			field(item.Object, "status.readyToUse") == true {
			ready = append(ready, item)
		}
	}
	for _, item := range snapshotRetentionTargets(ready, keep, keepDays, time.Now()) {
		uid, revision := item.GetUID(), item.GetResourceVersion()
		if err := snapshots.Delete(ctx, item.GetName(), metav1.DeleteOptions{Preconditions: &metav1.Preconditions{UID: &uid, ResourceVersion: &revision}}); err != nil && !apierrors.IsNotFound(err) {
			return fmt.Errorf("prune snapshot: %w", err)
		}
	}
	return nil
}

func snapshotRetentionTargets(ready []unstructured.Unstructured, keep, keepDays int, now time.Time) []unstructured.Unstructured {
	var targets []unstructured.Unstructured
	sort.Slice(ready, func(i, j int) bool {
		a, b := ready[i].GetCreationTimestamp(), ready[j].GetCreationTimestamp()
		if a.Equal(&b) {
			return ready[i].GetName() > ready[j].GetName()
		}
		return a.After(b.Time)
	})
	cutoff := now.UTC().AddDate(0, 0, -keepDays)
	for index, item := range ready {
		created := item.GetCreationTimestamp()
		exceedsCount := keep > 0 && index >= keep
		exceedsAge := keepDays > 0 && !created.IsZero() && created.Before(&metav1.Time{Time: cutoff})
		if index == 0 || (!exceedsCount && !exceedsAge) {
			continue
		}
		targets = append(targets, item)
	}
	return targets
}

func runScheduledBackup(ctx context.Context, client dynamic.NamespaceableResourceInterface, vms, claims, trackers dynamic.ResourceInterface, source *unstructured.Unstructured, ns, job, id, version, pvc, trackerName string, fullEvery int) error {
	volumes, _, _ := unstructured.NestedSlice(source.Object, "spec", "template", "spec", "volumes")
	for _, entry := range volumes {
		volume := object(entry)
		if str(volume, "persistentVolumeClaim.claimName", "") == pvc || str(volume, "dataVolume.name", "") == pvc {
			return fmt.Errorf("backup PVC matches a source disk")
		}
	}
	backups := client.Namespace(ns)
	backup := &unstructured.Unstructured{Object: obj{
		"apiVersion": "backup.kubevirt.io/" + version,
		"kind":       "VirtualMachineBackup",
		"metadata":   obj{"name": job, "labels": obj{"ki2console.io/backup-schedule": id}},
		"spec": obj{
			"source": obj{"apiGroup": "kubevirt.io", "kind": "VirtualMachine", "name": source.GetName()},
			"mode":   "Push", "pvcName": pvc, "forceFullBackup": true,
		},
	}}
	var sourceClaimUID string
	if claims != nil {
		claim, err := claims.Get(ctx, pvc, metav1.GetOptions{})
		if err != nil {
			return fmt.Errorf("read backup PVC: %w", err)
		}
		sourceClaimUID = string(claim.GetUID())
		if source.GetUID() == "" || sourceClaimUID == "" {
			return fmt.Errorf("backup source VM or PVC has no UID")
		}
		backup.SetAnnotations(map[string]string{
			backupVMUIDAnnotation: string(source.GetUID()), backupPVCUIDAnnotation: sourceClaimUID,
		})
	}
	if os.Getenv("KI2_BACKUP_SKIP_QUIESCE") == "true" {
		backup.Object["spec"].(obj)["skipQuiesce"] = true
	}
	sourceName := source.GetName()
	var tracker *backupTrackerObservation
	depth := 0
	if trackers != nil {
		var err error
		tracker, err = observeBackupTracker(ctx, trackers, trackerName, sourceName)
		if err != nil {
			return err
		}
		defer tracker.events.Stop()
		sourceName = trackerName
		spec := backup.Object["spec"].(obj)
		spec["source"] = obj{"apiGroup": "backup.kubevirt.io", "kind": "VirtualMachineBackupTracker", "name": trackerName}
		annotations := backup.GetAnnotations()
		annotations[backupTrackerUIDAnnotation] = tracker.uid
		annotations[backupParentAnnotation] = tracker.parent
		annotations[backupVMNameAnnotation] = source.GetName()
		depth, err = nextTrackedBackupDepth(ctx, backups, id, tracker.parent, annotations, fullEvery)
		if err != nil {
			return err
		}
		spec["forceFullBackup"] = depth == 0
		backup.SetAnnotations(annotations)
	}
	created, err := backups.Create(ctx, backup, metav1.CreateOptions{})
	if err != nil && (tracker != nil || !apierrors.IsAlreadyExists(err)) {
		return fmt.Errorf("create backup: %w", err)
	}
	return wait.PollUntilContextCancel(ctx, 5*time.Second, true, func(ctx context.Context) (bool, error) {
		current, err := backups.Get(ctx, job, metav1.GetOptions{})
		if err != nil {
			return false, err
		}
		if claims != nil && (current.GetAnnotations()[backupVMUIDAnnotation] != string(source.GetUID()) ||
			current.GetAnnotations()[backupPVCUIDAnnotation] != sourceClaimUID) {
			return false, fmt.Errorf("backup name is already in use by a different VM or PVC")
		}
		if current.GetLabels()["ki2console.io/backup-schedule"] != id ||
			str(current.Object, "spec.source.name", "") != sourceName || str(current.Object, "spec.pvcName", "") != pvc {
			return false, fmt.Errorf("backup name is already in use")
		}
		for _, entry := range array(current.Object, "status.conditions") {
			condition := object(entry)
			if str(condition, "status", "") != "True" {
				continue
			}
			switch str(condition, "type", "") {
			case "Complete":
				if claims != nil {
					vmNow, err := vms.Get(ctx, source.GetName(), metav1.GetOptions{})
					if err != nil {
						return false, fmt.Errorf("verify source VM: %w", err)
					}
					claimNow, err := claims.Get(ctx, pvc, metav1.GetOptions{})
					if err != nil {
						return false, fmt.Errorf("verify backup PVC: %w", err)
					}
					if vmNow.GetUID() != source.GetUID() || string(claimNow.GetUID()) != sourceClaimUID {
						return false, fmt.Errorf("backup VM or PVC was replaced")
					}
				}
				if tracker != nil {
					if current.GetUID() != created.GetUID() || current.GetDeletionTimestamp() != nil ||
						current.GetAnnotations()[backupTrackerUIDAnnotation] != tracker.uid ||
						current.GetAnnotations()[backupParentAnnotation] != tracker.parent ||
						current.GetAnnotations()[backupVMNameAnnotation] != source.GetName() {
						return false, fmt.Errorf("backup was replaced")
					}
					if err := tracker.verify(ctx, str(current.Object, "status.checkpointName", "")); err != nil {
						return false, err
					}
					return true, markBackupChainVerified(ctx, backups, current, depth)
				}
				return true, nil
			case "Failed", "Failure":
				return false, fmt.Errorf("backup failed: %s", str(condition, "reason", "unknown"))
			}
		}
		return false, nil
	})
}

func (c cluster) snapshotSchedules(ctx context.Context, b input) (int, obj) {
	if !namespaces.MatchString(b.Namespace) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 {
		return upstream(400)
	}
	if b.ID == "backuptrackers" {
		tracker, code := c.resolve(ctx, "backup.kubevirt.io/v1beta1/virtualmachinebackuptrackers")
		if code != 200 {
			return upstream(code)
		}
		if code := c.allowed(ctx, tracker, b, "list"); code != 200 {
			return upstream(code)
		}
		data, code := c.call(ctx, "GET", tracker.path(b.Namespace)+"?limit=100", nil)
		if code != 200 {
			return upstream(code)
		}
		items := []obj{}
		for _, entry := range array(data, "items") {
			item := object(entry)
			if str(item, "metadata.namespace", "") == b.Namespace &&
				str(item, "metadata.deletionTimestamp", "") == "" &&
				str(item, "spec.source.apiGroup", "") == "kubevirt.io" &&
				str(item, "spec.source.kind", "") == "VirtualMachine" &&
				str(item, "spec.source.name", "") == b.Name {
				items = append(items, obj{"name": str(item, "metadata.name", "")})
			}
		}
		return 200, obj{"items": items, "partial": str(data, "metadata.continue", "") != ""}
	}
	r := builtIn("cronjobs")
	if code := c.allowed(ctx, r, b, "list"); code != 200 {
		return upstream(code)
	}
	selector := "vm-snapshot"
	if b.ID == "backup" {
		selector = "vm-backup"
	}
	data, code := c.call(ctx, "GET", r.path(b.Namespace)+"?limit=100&labelSelector=ki2console.io%2Fworkload%3D"+selector, nil)
	if code != 200 {
		return upstream(code)
	}
	items := []obj{}
	for _, value := range array(data, "items") {
		item := object(value)
		annotations := object(object(item["metadata"])["annotations"])
		if annotations["ki2console.io/source-vm"] != b.Name {
			continue
		}
		items = append(items, obj{"name": str(item, "metadata.name", ""), "lastSuccessfulTime": str(item, "status.lastSuccessfulTime", "")})
	}
	return 200, obj{"items": items, "partial": str(data, "metadata.continue", "") != ""}
}

func (c cluster) backupRestoreJobs(ctx context.Context, b input, uid string) obj {
	items := []obj{}
	if uid == "" || len(validation.IsValidLabelValue(uid)) != 0 {
		return obj{"status": 422, "items": items}
	}
	r := builtIn("jobs")
	if status := c.allowed(ctx, r, b, "list"); status != 200 {
		return obj{"status": status, "items": items}
	}
	selector := "ki2console.io/workload=vm-backup-restore,ki2console.io/backup-uid=" + uid
	params := url.Values{"labelSelector": {selector}, "limit": {"100"}}
	data, status := c.call(ctx, "GET", r.path(b.Namespace)+"?"+params.Encode(), nil)
	if status == 200 {
		for _, entry := range array(data, "items") {
			job := object(entry)
			labels := object(object(job["metadata"])["labels"])
			if labels["ki2console.io/backup-uid"] != uid {
				continue
			}
			items = append(items, obj{
				"name": str(job, "metadata.name", ""), "phase": phase("jobs", job),
				"created": str(job, "metadata.creationTimestamp", ""), "finished": str(job, "status.completionTime", ""),
			})
		}
		sort.SliceStable(items, func(i, j int) bool { return items[i]["created"].(string) > items[j]["created"].(string) })
	}
	return obj{"status": status, "items": items, "partial": str(data, "metadata.continue", "") != ""}
}
