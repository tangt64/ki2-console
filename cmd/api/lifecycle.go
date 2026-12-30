package main

import (
	"context"
	"encoding/json"
	"net/http"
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
	out["apiCertificate"] = c.apiCertificate(ctx)
	if ctx.Err() == nil {
		ing := c.lifecycleList(ctx, resource{"ingresses", "networking.k8s.io/v1", "Ingress", true})
		if ing["status"] == 401 {
			return upstream(401)
		}
		if ing["status"] == 200 {
			certs := c.lifecycleList(ctx, resource{"certificates", "cert-manager.io/v1", "Certificate", true})
			if certs["status"] == 401 {
				return upstream(401)
			}
			out["ingressTLS"] = ingressTLS(ing, certs, time.Now())
		} else {
			out["ingressTLS"] = obj{"status": ing["status"]}
		}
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
				row["ready"], row["readyKnown"] = lifecycleReady(m)
			case "pods":
				if row["phase"] == "Succeeded" || row["phase"] == "Failed" {
					continue
				}
				row["ready"], row["readyKnown"] = lifecycleReady(m)
				row["dns"] = str(m, "metadata.labels.k8s-app", "") == "kube-dns"
				row["privileged"] = hasPrivilegedContainer(m)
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
			case "ingresses":
				refs := []string{}
				for _, t := range array(m, "spec.tls") {
					refs = append(refs, str(object(t), "secretName", ""))
				}
				row["refs"] = refs
			case "certificates":
				row["secret"] = str(m, "spec.secretName", "")
				row["expiry"] = str(m, "status.notAfter", "")
				for _, v := range array(m, "status.conditions") {
					if object(v)["type"] == "Ready" {
						row["ready"] = object(v)["status"] == "True"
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

// Only the verified API leaf expiry is exposed, never the certificate or its identity.
func (c cluster) apiCertificate(ctx context.Context) obj {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.host+"/version", nil)
	if err != nil {
		return obj{"status": 502}
	}
	res, err := c.h.Do(req)
	if err != nil {
		return obj{"status": 502}
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return obj{"status": res.StatusCode}
	}
	if res.TLS == nil || len(res.TLS.VerifiedChains) == 0 || len(res.TLS.PeerCertificates) == 0 {
		return obj{"status": 502}
	}
	expiry := res.TLS.PeerCertificates[0].NotAfter
	return obj{"status": 200, "expires": expiry.UTC().Format(time.RFC3339), "days": int(time.Until(expiry) / (24 * time.Hour))}
}

func lifecycleReady(m obj) (bool, bool) {
	for _, item := range array(m, "status.conditions") {
		cond := object(item)
		if cond["type"] == "Ready" {
			return cond["status"] == "True", cond["status"] == "True" || cond["status"] == "False"
		}
	}
	return false, false
}

func hasPrivilegedContainer(p obj) bool {
	for _, path := range []string{"spec.containers", "spec.initContainers", "spec.ephemeralContainers"} {
		for _, item := range array(p, path) {
			if field(object(item), "securityContext.privileged") == true {
				return true
			}
		}
	}
	return false
}

// Match only public cert-manager status. Never read TLS secrets or dial Ingress hosts.
func ingressTLS(ing, certs obj, now time.Time) obj {
	if ing["partial"] == true || certs["partial"] == true {
		return obj{"status": 206}
	}
	byName := map[string][]obj{}
	rows, _ := certs["items"].([]obj)
	for _, v := range rows {
		k := str(v, "namespace", "") + "/" + str(v, "secret", "")
		byName[k] = append(byName[k], v)
	}
	total, unknown, warn := 0, 0, 0
	findings := []obj{}
	add := func(route obj, index int, reason string, expiry string) {
		if len(findings) < 50 {
			findings = append(findings, obj{"namespace": route["namespace"], "ingress": route["name"], "index": index, "reason": reason, "expiry": expiry})
		}
	}
	routes, _ := ing["items"].([]obj)
	for _, route := range routes {
		refs, _ := route["refs"].([]string)
		for i, ref := range refs {
			total++
			matches := byName[str(route, "namespace", "")+"/"+ref]
			if ref == "" || len(matches) != 1 {
				add(route, i, "unknown", "")
				unknown++
				continue
			}
			v := matches[0]
			expiry, err := time.Parse(time.RFC3339, str(v, "expiry", ""))
			if err != nil {
				add(route, i, "no-expiry", "")
				unknown++
				continue
			}
			if v["ready"] != true || expiry.Before(now.Add(30*24*time.Hour)) {
				reason := "expiring"
				if v["ready"] != true {
					reason = "not-ready"
				}
				if !expiry.After(now) {
					reason = "expired"
				}
				add(route, i, reason, expiry.UTC().Format(time.RFC3339))
				warn++
			}
		}
	}
	return obj{"status": 200, "total": total, "unknown": unknown, "warning": warn, "certificateStatus": certs["status"], "findings": findings}
}
