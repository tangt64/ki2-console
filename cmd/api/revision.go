package main

import (
	"context"
	"fmt"
	"strings"
	"time"
)

// Keep only previous workload specs in a bounded process-local journal.
// No Secrets, ConfigMap data, auth material from requests, or raw manifests in audit events.
type specRevision struct {
	key, id string
	at      time.Time
	spec    []byte
}

func canRestore(r resource) bool {
	switch r.ID {
	case "deployments", "statefulsets", "daemonsets", "replicasets", "cronjobs", "services", "ingresses", "networkpolicies":
		return true
	}
	return false
}

func revisionKey(actor, host string, r resource, m obj) string {
	return hash(strings.Join([]string{actor, host, r.ID, str(m, "metadata.namespace", ""), str(m, "metadata.name", ""), str(m, "metadata.uid", "")}, "\x00"))
}

func (e *engine) remember(actor, host string, r resource, m obj) {
	if !canRestore(r) || m["spec"] == nil || str(m, "metadata.uid", "") == "" {
		return
	}
	spec := wire(m["spec"])
	if len(spec) > 128<<10 {
		return
	}
	key := revisionKey(actor, host, r, m)
	v := specRevision{key, hash(key + str(m, "metadata.resourceVersion", "")), time.Now().UTC(), spec}
	e.mu.Lock()
	defer e.mu.Unlock()
	if len(e.revisions) >= 100 {
		e.revisions = e.revisions[:99]
	}
	e.revisions = append([]specRevision{v}, e.revisions...)
}

func (e *engine) previous(actor, host string, r resource, m obj, id string) (int, obj) {
	if !canRestore(r) {
		return upstream(400)
	}
	key := revisionKey(actor, host, r, m)
	rows := []obj{}
	e.mu.Lock()
	revisions := append([]specRevision(nil), e.revisions...)
	e.mu.Unlock()
	for _, v := range revisions {
		if v.key != key || time.Since(v.at) > 24*time.Hour {
			continue
		}
		if id == "" {
			rows = append(rows, obj{"id": v.id, "at": v.at, "subject": hash(actor)[:16]})
			continue
		}
		if id == v.id {
			var spec obj
			if decodeObject(v.spec, &spec) != nil {
				return upstream(422)
			}
			m["spec"] = spec
			return 200, obj{"yaml": clean(m)}
		}
	}
	if id != "" {
		return upstream(404)
	}
	return 200, obj{"items": rows}
}

func managedByGit(m obj) bool {
	meta := object(m["metadata"])
	for _, key := range []string{"labels", "annotations"} {
		for k := range object(meta[key]) {
			if strings.HasPrefix(k, "argocd.argoproj.io/") || strings.HasPrefix(k, "kustomize.toolkit.fluxcd.io/") || strings.HasPrefix(k, "helm.toolkit.fluxcd.io/") {
				return true
			}
		}
	}
	return false
}

func (c cluster) deletionImpact(ctx context.Context, r resource, b input) (string, string) {
	if b.Namespace == "" {
		return "클러스터 범위 삭제 · 종속 자원과 데이터 보존 정책을 확인하세요.", "Cluster-wide deletion. Check dependencies and data retention policies."
	}
	if topologyPlural[r.Kind] == "" {
		return "자동 영향 분석 미지원 · 참조 자원을 직접 확인하세요.", "Impact analysis unavailable for this type. Check references manually."
	}
	status, g := c.topology(ctx, b.Namespace)
	if status != 200 {
		return "연결 관계 조회 실패 · 삭제 영향 확인 필요", "Topology unavailable. Verify deletion impact manually."
	}
	return describeImpact(g, r.Kind+"/"+b.Name)
}

func describeImpact(g obj, target string) (string, string) {
	found := false
	for _, node := range g["nodes"].([]obj) {
		if node["id"] == target {
			found = true
			break
		}
	}
	denied := []string{}
	issues := g["issues"].([]obj)
	for _, issue := range issues {
		if issue["status"] == 403 {
			denied = append(denied, fmt.Sprint(issue["kind"]))
		}
	}
	refs := []string{}
	seen := map[string]bool{}
	for _, edge := range g["edges"].([]obj) {
		f, t := edge["from"].(string), edge["to"].(string)
		if t == target {
			f, t = t, f
		}
		if f == target && !seen[t] {
			refs = append(refs, t)
			seen[t] = true
		}
	}
	ko, en := "대상 자원을 지도에서 찾을 수 없어 연결 수를 확인할 수 없습니다.", "Target missing from topology. Dependency count unknown."
	partial := len(issues) > 0 || g["truncated"] == true
	if found && (!partial || len(refs) > 0) {
		ko = fmt.Sprintf("확인된 직접 연결 %d개", len(refs))
		en = fmt.Sprintf("Observed direct links: %d", len(refs))
		if len(refs) > 0 {
			names := " · " + strings.Join(refs[:min(5, len(refs))], ", ")
			ko += names
			en += names
		}
	} else if found {
		ko = "직접 연결 수를 확인할 수 없습니다."
		en = "Direct link count unknown."
	}
	if partial {
		ko += " · 일부만 조회됨"
		en += " · Partial results"
	}
	if len(denied) > 0 {
		names := strings.Join(denied, ", ")
		ko += " · 조회 권한 없음: " + names
		en += " · Access denied: " + names
	}
	return ko + " · 실제 연쇄 삭제 범위와 볼륨 보존 여부를 별도로 확인하세요.", en + " · Verify cascading deletion and volume retention separately."
}
