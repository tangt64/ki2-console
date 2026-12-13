package main

import (
	"context"
	"fmt"
	"net/url"
	"path"
	"slices"
	"strings"
)

// backupLayer represents a completed Push artifact whose identity and provenance
// have already been established by the caller. A QCOW2 backing path is not provenance.
type backupLayer struct {
	VM, VMUID, TrackerUID, PVCUID            string
	Backup, Checkpoint, Parent, Volume, Type string
}

// backupChainPaths resolves a single volume in base-to-tip order.
func backupChainPaths(tip backupLayer, parents map[string]backupLayer) ([]string, error) {
	return resolveBackupChain(tip, func(checkpoint string) (backupLayer, bool) {
		parent, ok := parents[checkpoint]
		return parent, ok
	})
}

func resolveBackupChain(tip backupLayer, find func(string) (backupLayer, bool)) ([]string, error) {
	const maxLayers = 32
	files := make([]string, 0, 1)
	seen := make(map[string]bool)
	for layer := tip; ; {
		for _, segment := range []string{layer.VM, layer.Backup, layer.Checkpoint, layer.Volume} {
			if !checkpointSegment.MatchString(segment) {
				return nil, fmt.Errorf("invalid backup file path")
			}
		}
		if seen[layer.Checkpoint] || len(files) >= maxLayers {
			return nil, fmt.Errorf("backup chain contains a cycle or exceeds %d layers", maxLayers)
		}
		seen[layer.Checkpoint] = true
		files = append(files, path.Join(layer.VM, layer.Checkpoint, layer.Backup+"-"+layer.Volume+".qcow2"))
		if layer.Type == "Full" && layer.Parent == "" {
			slices.Reverse(files)
			return files, nil
		}
		if layer.Type != "Incremental" || layer.Parent == "" ||
			layer.TrackerUID == "" || layer.VMUID == "" || layer.PVCUID == "" {
			return nil, fmt.Errorf("backup chain has no verified parent reference")
		}
		parent, ok := find(layer.Parent)
		if !ok || parent.Checkpoint != layer.Parent ||
			parent.VM != tip.VM || parent.VMUID != tip.VMUID ||
			parent.PVCUID != tip.PVCUID || parent.TrackerUID != tip.TrackerUID ||
			parent.Volume != tip.Volume {
			return nil, fmt.Errorf("backup parent is missing or belongs to a different source volume")
		}
		layer = parent
	}
}

// trackedBackupLayers validates the record and uses the volume types reported
// by KubeVirt. The recorded parent applies only to Incremental volumes.
func trackedBackupLayers(item obj) map[string]backupLayer {
	a := object(field(item, "metadata.annotations"))
	if a[backupVerifiedAnnotation] != "true" || a[backupPrunedAnnotation] == "true" ||
		str(item, "metadata.deletionTimestamp", "") != "" ||
		str(item, "spec.source.kind", "") != "VirtualMachineBackupTracker" ||
		str(item, "spec.source.apiGroup", "") != "backup.kubevirt.io" || str(item, "spec.mode", "") != "Push" {
		return nil
	}
	complete := false
	for _, value := range array(item, "status.conditions") {
		condition := object(value)
		if condition["type"] == "Complete" && condition["status"] == "True" {
			complete = true
			break
		}
	}
	annotation := func(key string) string { value, _ := a[key].(string); return value }
	layer := backupLayer{
		VM: annotation(backupVMNameAnnotation), VMUID: annotation(backupVMUIDAnnotation),
		TrackerUID: annotation(backupTrackerUIDAnnotation), PVCUID: annotation(backupPVCUIDAnnotation),
		Backup: str(item, "metadata.name", ""), Checkpoint: str(item, "status.checkpointName", ""),
	}
	if !complete || layer.VMUID == "" || layer.TrackerUID == "" || layer.PVCUID == "" {
		return nil
	}
	volumes := make(map[string]backupLayer)
	for _, value := range array(item, "status.includedVolumes") {
		v := object(value)
		layer.Volume, layer.Type = str(v, "volumeName", ""), str(v, "type", "")
		layer.Parent = ""
		if layer.Type == "Incremental" {
			layer.Parent = annotation(backupParentAnnotation)
		}
		if _, duplicate := volumes[layer.Volume]; duplicate {
			return nil
		}
		volumes[layer.Volume] = layer
	}
	return volumes
}

func (c cluster) trackedRestoreChains(ctx context.Context, r resource, ns string, current obj) map[string][]string {
	if object(field(current, "metadata.annotations"))[backupRetiringAnnotation] == "true" {
		return nil
	}
	tips := trackedBackupLayers(current)
	if len(tips) == 0 {
		return nil
	}
	pvc := str(current, "spec.pvcName", "")
	schedule, _ := object(field(current, "metadata.labels"))["ki2console.io/backup-schedule"].(string)
	if !checkpointSegment.MatchString(pvc) || !checkpointSegment.MatchString(schedule) {
		return nil
	}
	claim, code := c.call(ctx, "GET", builtIn("persistentvolumeclaims").path(ns)+"/"+url.PathEscape(pvc), nil)
	if code != 200 {
		return nil
	}
	indexed := object(field(current, "metadata.labels"))[backupCheckpointLabel] == backupCheckpointHash(str(current, "status.checkpointName", ""))
	candidates := make(map[string]map[string]backupLayer)
	sameSource := func(item obj) bool {
		return str(item, "metadata.namespace", "") == ns && str(item, "spec.pvcName", "") == pvc &&
			str(item, "spec.source.name", "") == str(current, "spec.source.name", "") &&
			object(field(item, "metadata.labels"))["ki2console.io/backup-schedule"] == schedule &&
			object(field(item, "metadata.annotations"))[backupRetiringAnnotation] != "true"
	}
	selector := "ki2console.io/backup-schedule=" + schedule
	if !indexed {
		// Earlier releases recorded parent names without a checkpoint index.
		query := url.Values{"labelSelector": {selector}, "limit": {"128"}}
		list, code := c.call(ctx, "GET", r.path(ns)+"?"+query.Encode(), nil)
		if code != 200 || str(list, "metadata.continue", "") != "" {
			return nil
		}
		for _, value := range array(list, "items") {
			item := object(value)
			if !sameSource(item) {
				continue
			}
			checkpoint := str(item, "status.checkpointName", "")
			if checkpoint == "" {
				continue
			}
			if _, duplicate := candidates[checkpoint]; duplicate {
				return nil
			}
			candidates[checkpoint] = trackedBackupLayers(item)
		}
	}
	lookup := func(checkpoint string) map[string]backupLayer {
		if volumes, ok := candidates[checkpoint]; ok || !indexed {
			return volumes
		}
		candidates[checkpoint] = nil
		query := url.Values{"labelSelector": {selector + "," + backupCheckpointLabel + "=" + backupCheckpointHash(checkpoint)}, "limit": {"2"}}
		list, code := c.call(ctx, "GET", r.path(ns)+"?"+query.Encode(), nil)
		if code != 200 || str(list, "metadata.continue", "") != "" {
			return nil
		}
		items := array(list, "items")
		if len(items) != 1 {
			return nil
		}
		item := object(items[0])
		if !sameSource(item) || str(item, "status.checkpointName", "") != checkpoint {
			return nil
		}
		layers := trackedBackupLayers(item)
		candidates[checkpoint] = layers
		return layers
	}
	chains := make(map[string][]string)
	for name, tip := range tips {
		if tip.PVCUID != str(claim, "metadata.uid", "") {
			continue
		}
		files, err := resolveBackupChain(tip, func(checkpoint string) (backupLayer, bool) {
			layer, ok := lookup(checkpoint)[name]
			return layer, ok
		})
		if err == nil {
			chains[name] = files
		}
	}
	return chains
}

// Validate again on confirmation because retention state and the mounted PVC
// identity can change while the user reviews a dry-run.
func (c cluster) validateTrackedRestore(ctx context.Context, ns string, job obj) int {
	a := object(field(job, "metadata.annotations"))
	resourceID, _ := a["ki2console.io/restore-backup-resource"].(string)
	if resourceID == "" {
		return 200
	}
	name, _ := a["ki2console.io/restore-backup-name"].(string)
	volume, _ := a["ki2console.io/restore-backup-volume"].(string)
	apiVersion, plural, ok := strings.Cut(strings.TrimPrefix(resourceID, "backup.kubevirt.io/"), "/")
	if !ok || !strings.HasPrefix(resourceID, "backup.kubevirt.io/") || !namespaces.MatchString(apiVersion) ||
		plural != "virtualmachinebackups" || !checkpointSegment.MatchString(name) || !checkpointSegment.MatchString(volume) {
		return 400
	}
	labels := object(field(job, "metadata.labels"))
	uid, _ := labels["ki2console.io/backup-uid"].(string)
	if labels["ki2console.io/workload"] != "vm-backup-restore" || uid == "" {
		return 400
	}
	resource := resource{ID: resourceID, Version: "backup.kubevirt.io/" + apiVersion, Kind: "VirtualMachineBackup", Namespaced: true}
	current, code := c.current(ctx, resource, input{Namespace: ns, Name: name})
	if code == 404 || code == 409 || (code == 200 && str(current, "metadata.uid", "") != uid) {
		return 409
	}
	if code != 200 {
		return code
	}
	chain := c.trackedRestoreChains(ctx, resource, ns, current)[volume]
	if len(chain) == 0 {
		return 409
	}
	backupClaim, givenChain := "", ""
	for _, v := range array(job, "spec.template.spec.volumes") {
		item := object(v)
		if str(item, "name", "") == "backup" && field(item, "persistentVolumeClaim.readOnly") == true {
			backupClaim = str(item, "persistentVolumeClaim.claimName", "")
		}
	}
	for _, entry := range array(job, "spec.template.spec.containers") {
		container := object(entry)
		if str(container, "name", "") != "restore" {
			continue
		}
		for _, value := range array(container, "env") {
			v := object(value)
			if str(v, "name", "") == "BACKUP_CHAIN" {
				givenChain = str(v, "value", "")
			}
		}
	}
	if backupClaim != str(current, "spec.pvcName", "") || givenChain != strings.Join(chain, "\n") {
		return 409
	}
	return 200
}
