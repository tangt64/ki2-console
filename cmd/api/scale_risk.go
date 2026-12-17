package main

import (
	"context"
	"strings"
	"time"
)

func nodeSignals(n obj) []string {
	out := []string{}
	for _, v := range array(n, "status.conditions") {
		c := object(v)
		typ := str(c, "type", "")
		switch typ {
		case "MemoryPressure", "DiskPressure", "PIDPressure", "NetworkUnavailable":
			if c["status"] == "True" {
				out = append(out, typ)
			}
		case "Ready":
			if c["status"] != "True" {
				out = append(out, "NotReady")
			}
		}
	}
	return out
}

// Only utilization-based HPA metrics use the requests that VPA changes.
func scaleOverlap(h, v obj) []string {
	if str(h, "metadata.namespace", "") != str(v, "metadata.namespace", "") {
		return nil
	}
	a, b := object(field(h, "spec.scaleTargetRef")), object(field(v, "spec.targetRef"))
	group := func(m obj) string { x, _, _ := strings.Cut(str(m, "apiVersion", ""), "/"); return x }
	if a["kind"] != b["kind"] || a["name"] != b["name"] || str(a, "name", "") == "" || group(a) != group(b) || field(v, "spec.updatePolicy.updateMode") == "Off" {
		return nil
	}
	metrics := array(h, "spec.metrics")
	if len(metrics) == 0 {
		metrics = []any{obj{"type": "Resource", "resource": obj{"name": "cpu", "target": obj{"type": "Utilization"}}}}
	}
	var out []string
	seen := map[string]bool{}
	for _, raw := range metrics {
		m := object(raw)
		var r obj
		switch m["type"] {
		case "Resource":
			r = object(m["resource"])
		case "ContainerResource":
			r = object(m["containerResource"])
		default:
			continue
		}
		key := str(r, "name", "")
		if (key != "cpu" && key != "memory") || seen[key] || field(r, "target.type") != "Utilization" {
			continue
		}
		policies := array(v, "spec.resourcePolicy.containerPolicies")
		allowed := len(policies) == 0
		for _, p := range policies {
			policy := object(p)
			if name := str(r, "container", ""); name != "" && policy["containerName"] != "*" && policy["containerName"] != name {
				continue
			}
			if policy["mode"] == "Off" {
				continue
			}
			keys, ok := policy["controlledResources"].([]any)
			if !ok {
				allowed = true
			}
			for _, k := range keys {
				if k == key {
					allowed = true
				}
			}
		}
		if allowed {
			out = append(out, key)
			seen[key] = true
		}
	}
	return out
}

func (c cluster) scaleRisk(ctx context.Context, ns string, candidate obj) string {
	if ns != "" && !namespaces.MatchString(ns) {
		return "조회 범위를 확인하세요."
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var sets [2][]obj
	for i, r := range []resource{{"horizontalpodautoscalers", "autoscaling/v2", "HorizontalPodAutoscaler", true}, {"verticalpodautoscalers", "autoscaling.k8s.io/v1", "VerticalPodAutoscaler", true}} {
		if candidate != nil && candidate["kind"] == r.Kind {
			sets[i] = []obj{candidate}
			continue
		}
		data, code := c.call(ctx, "GET", r.path(ns)+"?limit=500", nil)
		if code == 404 {
			return r.Kind + " API 미설치 또는 미지원"
		}
		if code == 403 {
			return r.Kind + " 조회 권한 없음 · 충돌 확인 불가"
		}
		rows, ok := data["items"].([]any)
		if code != 200 || !ok || str(data, "metadata.continue", "") != "" || len(rows) > 500 {
			return r.Kind + " 전체 목록 확인 불가"
		}
		for _, raw := range rows {
			sets[i] = append(sets[i], object(raw))
		}
	}
	var warnings []string
	for _, h := range sets[0] {
		for _, v := range sets[1] {
			if keys := scaleOverlap(h, v); len(keys) > 0 {
				warnings = append(warnings, str(h, "metadata.namespace", ns)+" / "+str(h, "spec.scaleTargetRef.name", "")+" · HPA "+str(h, "metadata.name", "")+" ↔ VPA "+str(v, "metadata.name", "")+" · "+strings.Join(keys, ", "))
				if len(warnings) >= 12 {
					break
				}
			}
		}
		if len(warnings) >= 12 {
			break
		}
	}
	if len(warnings) == 0 {
		return "동일 대상의 요청량 충돌이 감지되지 않았습니다."
	}
	return "자동 확장 충돌 가능성 · VPA를 Off로 두거나 제어 리소스를 분리하세요. 최대 12건 표시\n" + strings.Join(warnings, "\n")
}
