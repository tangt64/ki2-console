package main

import (
	"context"
	"fmt"
	quantity "k8s.io/apimachinery/pkg/api/resource"
	"k8s.io/apimachinery/pkg/util/validation"
	"net/url"
	"time"
)

func nodeCapacity(m obj, key string, scale float64) any {
	q, err := quantity.ParseQuantity(str(m, "status.allocatable."+key, ""))
	if err != nil || q.Sign() <= 0 {
		return nil
	}
	return q.AsApproximateFloat64() * scale
}

func controlNode(n obj) bool {
	labels := object(field(n, "metadata.labels"))
	_, cp := labels["node-role.kubernetes.io/control-plane"]
	_, master := labels["node-role.kubernetes.io/master"]
	return cp || master
}

func (c cluster) manageNode(ctx context.Context, b input) (int, obj) {
	if b.Resource != "nodes" || b.Namespace != "" || len(validation.IsDNS1123Subdomain(b.Name)) != 0 || b.Version == "" || b.Input != b.Name {
		return upstream(400)
	}
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	path := "/api/v1/nodes/" + b.Name
	n, status := c.call(ctx, "GET", path, nil)
	if status != 200 {
		return upstream(status)
	}
	if str(n, "metadata.uid", "") != b.Version || field(n, "metadata.deletionTimestamp") != nil {
		return upstream(409)
	}
	if controlNode(n) {
		return failure(403, "제어 노드는 이 화면에서 변경할 수 없습니다.")
	}
	cordoned := field(n, "spec.unschedulable") == true
	switch b.Action {
	case "node-cordon", "node-uncordon":
		target := b.Action == "node-cordon"
		if target == cordoned {
			return upstream(409)
		}
		patch := obj{"metadata": obj{"resourceVersion": field(n, "metadata.resourceVersion")}, "spec": obj{"unschedulable": target}}
		_, status = c.call(ctx, "MERGE", path, wire(patch))
		if status != 200 {
			return upstream(status)
		}
		return 200, obj{"ok": true}
	case "node-drain":
		if !cordoned {
			return failure(409, "먼저 Cordon을 적용하세요.")
		}
	default:
		return upstream(400)
	}
	// Listing and eviction run with the same user's Kubernetes credentials.
	query := url.Values{"fieldSelector": {"spec.nodeName=" + b.Name}, "limit": {"500"}}
	data, status := c.call(ctx, "GET", "/api/v1/pods?"+query.Encode(), nil)
	if status != 200 {
		return upstream(status)
	}
	items, ok := data["items"].([]any)
	if !ok || str(data, "metadata.continue", "") != "" {
		return failure(409, "전체 Pod를 확인할 수 없어 중단했습니다.")
	}
	type eviction struct {
		path, id string
		body     []byte
	}
	var plan []eviction
	for _, raw := range items {
		p := object(raw)
		if str(p, "spec.nodeName", "") != b.Name {
			return upstream(409)
		}
		phase := str(p, "status.phase", "")
		if phase == "Succeeded" || phase == "Failed" {
			continue
		}
		if _, mirror := object(field(p, "metadata.annotations"))["kubernetes.io/config.mirror"]; mirror {
			continue
		}
		owner := ""
		for _, v := range array(p, "metadata.ownerReferences") {
			if object(v)["controller"] == true {
				owner = str(object(v), "kind", "")
			}
		}
		if owner == "DaemonSet" {
			continue
		}
		ns, name, uid := str(p, "metadata.namespace", ""), str(p, "metadata.name", ""), str(p, "metadata.uid", "")
		if !namespaces.MatchString(ns) || len(validation.IsDNS1123Subdomain(name)) != 0 || uid == "" {
			return upstream(409)
		}
		id := ns + "/" + name
		if field(p, "metadata.deletionTimestamp") != nil {
			return failure(409, id+" 종료 중 · 완료 후 다시 확인하세요.")
		}
		if owner != "ReplicaSet" && owner != "StatefulSet" && owner != "Job" && owner != "ReplicationController" {
			return failure(409, id+" · 관리 주체 확인 필요 · 강제 퇴거하지 않습니다.")
		}
		for _, v := range array(p, "spec.volumes") {
			if object(v)["emptyDir"] != nil || object(v)["hostPath"] != nil {
				return failure(409, id+" · 로컬 볼륨 보호로 중단했습니다.")
			}
		}
		body := wire(obj{"apiVersion": "policy/v1", "kind": "Eviction", "metadata": obj{"name": name, "namespace": ns}, "deleteOptions": obj{"preconditions": obj{"uid": uid}}})
		plan = append(plan, eviction{"/api/v1/namespaces/" + ns + "/pods/" + name + "/eviction", id, body})
	}
	accepted := 0
	for _, suffix := range []string{"?dryRun=All", ""} {
		if suffix == "" {
			current, code := c.call(ctx, "GET", path, nil)
			if code != 200 {
				return upstream(code)
			}
			if str(current, "metadata.uid", "") != b.Version || field(current, "spec.unschedulable") != true {
				return upstream(409)
			}
		}
		for _, item := range plan {
			_, code := c.call(ctx, "POST", item.path+suffix, item.body)
			if code != 200 {
				_, msg := upstream(code)
				reason := fmt.Sprint(msg["error"])
				if code == 429 {
					reason = "PDB 또는 API 요청 제한으로 퇴거 보류"
				}
				return failure(code, fmt.Sprintf("%s · %s · 퇴거 접수 %d/%d · Cordon 유지", item.id, reason, accepted, len(plan)))
			}
			if suffix == "" {
				accepted++
			}
		}
	}
	return 200, obj{"accepted": accepted}
}
