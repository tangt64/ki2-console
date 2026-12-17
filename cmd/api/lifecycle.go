package main

import (
	"context"
	"encoding/json"
	"net/url"
	"time"
)

// Each collection uses the signed-in user's credentials and cluster-wide list permission.
// No arbitrary paths, kubeconfigs or raw manifests are returned to the client.
func (c cluster) lifecycle(ctx context.Context) (int, obj) {
	ctx, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	out := obj{}
	for _, r := range []resource{
		builtIn("nodes"), builtIn("pods"),
		{"poddisruptionbudgets", "policy/v1", "PodDisruptionBudget", true},
		builtIn("persistentvolumeclaims"), builtIn("persistentvolumes"),
		{"backups", "velero.io/v1", "Backup", true},
		{"schedules", "velero.io/v1", "Schedule", true}, {"restores", "velero.io/v1", "Restore", true},
	} {
		data := c.lifecycleList(ctx, r)
		if data["status"] == 401 {
			return upstream(401)
		}
		out[r.ID] = data
	}
	if field(out, "nodes.status") == 200 {
		out["nodeUsage"] = c.monitorList(ctx, "nodes", "/apis/metrics.k8s.io/v1beta1/nodes", "")
	}
	return 200, out
}

func (c cluster) lifecycleList(ctx context.Context, r resource) obj {
	if code := c.allowed(ctx, r, input{}, "list"); code != 200 {
		return obj{"status": code}
	}
	rows := []obj{}
	query := url.Values{"limit": {"100"}}
	for page := 0; page < 20; page++ {
		data, code := c.call(ctx, "GET", r.path("")+"?"+query.Encode(), nil)
		if code != 200 {
			return obj{"status": code}
		}
		items, ok := data["items"].([]any)
		if !ok {
			return obj{"status": 502}
		}
		for _, v := range items {
			m := object(v)
			row := obj{"name": str(m, "metadata.name", ""), "namespace": str(m, "metadata.namespace", ""), "phase": str(m, "status.phase", "Unknown")}
			switch r.ID {
			case "nodes":
				labels := object(field(m, "metadata.labels"))
				_, cp := labels["node-role.kubernetes.io/control-plane"]
				_, master := labels["node-role.kubernetes.io/master"]
				row["controlPlane"] = cp || master
				row["signals"] = nodeSignals(m)
				row["uid"] = str(m, "metadata.uid", "")
				row["cpuLimit"] = nodeCapacity(m, "cpu", 1000)
				row["memLimit"] = nodeCapacity(m, "memory", 1.0/1048576)
				row["version"] = str(m, "status.nodeInfo.kubeletVersion", "—")
				row["cordoned"] = field(m, "spec.unschedulable") == true
				row["ready"] = false
				for _, item := range array(m, "status.conditions") {
					cond := object(item)
					if cond["type"] == "Ready" {
						row["ready"] = cond["status"] == "True"
					}
				}
			case "pods":
				if row["phase"] == "Succeeded" || row["phase"] == "Failed" {
					continue
				}
				row["node"] = str(m, "spec.nodeName", "")
				for _, o := range array(m, "metadata.ownerReferences") {
					if object(o)["controller"] == true {
						row["owner"] = str(object(o), "kind", "")
					}
				}
				for _, vol := range array(m, "spec.volumes") {
					if object(vol)["emptyDir"] != nil || object(vol)["hostPath"] != nil {
						row["local"] = true
					}
				}
			case "poddisruptionbudgets":
				gen, ok := field(m, "metadata.generation").(json.Number)
				if ok && gen == field(m, "status.observedGeneration") {
					if n, ok := field(m, "status.disruptionsAllowed").(json.Number); ok {
						row["allowed"] = n
					}
				}
			case "persistentvolumes":
				row["policy"] = str(m, "spec.persistentVolumeReclaimPolicy", "Unknown")
			case "schedules":
				row["schedule"] = str(m, "spec.schedule", "")
			case "backups", "restores":
				row["errors"] = field(m, "status.errors")
				row["warnings"] = field(m, "status.warnings")
				row["completed"] = str(m, "status.completionTimestamp", "")
			}
			rows = append(rows, row)
		}
		next := str(data, "metadata.continue", "")
		if next == "" {
			return obj{"status": 200, "items": rows}
		}
		query.Set("continue", next)
	}
	return obj{"status": 200, "partial": true, "items": rows}
}
