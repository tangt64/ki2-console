package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"errors"
	yaml3 "go.yaml.in/yaml/v3"
	"k8s.io/apimachinery/pkg/util/validation"
	"k8s.io/client-go/rest"
	"sigs.k8s.io/yaml"
)

type input struct {
	HelmStream                                               bool
	ID, Container, Input                                     string
	Chart, Values, Cursor, Continue                          string
	Action, Resource, Namespace, Name, YAML, Ticket, Version string
	IncludeNodes                                             bool
	EventUID                                                 string
	Replicas, ExpectedReplicas                               *int32
	Revision                                                 any
}

// A JSON null namespace must not silently widen a scoped query.
func (b *input) UnmarshalJSON(raw []byte) error {
	type plain input
	var v struct {
		*plain
		Namespace json.RawMessage
	}
	v.plain = (*plain)(b)
	if err := json.Unmarshal(raw, &v); err != nil {
		return err
	}
	if v.Namespace != nil {
		if bytes.Equal(v.Namespace, []byte("null")) {
			return errors.New("invalid namespace")
		}
		return json.Unmarshal(v.Namespace, &b.Namespace)
	}
	return nil
}

type resource struct {
	ID         string `json:"id"`
	Version    string `json:"version"`
	Kind       string `json:"kind"`
	Namespaced bool   `json:"namespaced"`
}

var kinds = map[string]string{
	"pods": "Pod", "services": "Service", "persistentvolumeclaims": "PersistentVolumeClaim", "configmaps": "ConfigMap", "serviceaccounts": "ServiceAccount", "resourcequotas": "ResourceQuota", "limitranges": "LimitRange", "deployments": "Deployment", "statefulsets": "StatefulSet", "daemonsets": "DaemonSet", "replicasets": "ReplicaSet", "jobs": "Job", "cronjobs": "CronJob", "ingresses": "Ingress", "networkpolicies": "NetworkPolicy", "namespaces": "Namespace", "nodes": "Node", "persistentvolumes": "PersistentVolume", "storageclasses": "StorageClass",
}

func builtIn(id string) resource {
	v := "v1"
	if groups[id] != "" {
		v = groups[id] + "/v1"
	}
	return resource{id, v, kinds[id], !global[id]}
}
func (r resource) plural() string { return r.ID[strings.LastIndex(r.ID, "/")+1:] }
func (r resource) path(ns string) string {
	p := "/apis/" + r.Version
	if r.Version == "v1" {
		p = "/api/v1"
	}
	if ns != "" {
		p += "/namespaces/" + ns
	}
	return p + "/" + r.plural()
}

type cluster struct {
	h    *http.Client
	host string
}

func connect(c *rest.Config) (cluster, error) {
	if !origin(c.Host) {
		return cluster{}, errors.New("invalid API origin")
	}
	h, e := rest.HTTPClientFor(c)
	if e != nil {
		return cluster{}, e
	}
	return cluster{&http.Client{Transport: limited{h.Transport}, Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, strings.TrimSuffix(c.Host, "/")}, nil
}
func (c cluster) call(ctx context.Context, method, path string, body []byte) (obj, int) {
	return c.callWithAccept(ctx, method, path, body, "application/json")
}
func (c cluster) callWithAccept(ctx context.Context, method, path string, body []byte, accept string) (obj, int) {
	merge := method == "MERGE"
	if merge {
		method = "PATCH"
	}
	req, e := http.NewRequestWithContext(ctx, method, c.host+path, bytes.NewReader(body))
	if e != nil {
		return nil, 502
	}
	req.Header.Set("Accept", accept)
	if merge {
		req.Header.Set("Content-Type", "application/merge-patch+json")
	} else if method == "PATCH" {
		req.Header.Set("Content-Type", "application/apply-patch+yaml")
	} else if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	response, e := c.h.Do(req)
	if e != nil {
		return nil, 502
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		switch response.StatusCode {
		case 400, 401, 403, 404, 409, 410, 422, 429:
			return nil, response.StatusCode
		}
		return nil, 502
	}
	if method == "DELETE" {
		return obj{}, 200
	}
	b, e := io.ReadAll(response.Body)
	var value obj
	if e != nil || decodeObject(b, &value) != nil || value == nil {
		return nil, 502
	}
	return value, 200
}
func decodeObject(b []byte, m *obj) error {
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	if !json.Valid(b) {
		return errors.New("invalid JSON")
	}
	return d.Decode(m)
}
func wire(m any) []byte { b, _ := json.Marshal(m); return b }
func upstream(code int) (int, obj) {
	msg := map[int]string{400: "요청 내용을 확인하세요.", 401: "다시 로그인하세요.", 403: "권한이 없습니다.", 404: "대상을 찾을 수 없습니다.", 409: "자원 버전이나 필드 소유권이 충돌합니다. 다시 조회하세요.", 410: "목록 조회가 만료됐습니다. 처음부터 다시 조회하세요.", 422: "Kubernetes 유효성 검사에 실패했습니다.", 429: "요청이 많습니다. 잠시 후 다시 시도하세요."}[code]
	if msg == "" {
		msg = "Kubernetes 연결 또는 응답을 확인하세요."
	}
	return failure(code, msg)
}
func array(m obj, k string) []any { a, _ := field(m, k).([]any); return a }
func object(v any) obj            { x, _ := v.(obj); return x }
func validVersion(v string) bool {
	if v == "v1" {
		return true
	}
	group, version, ok := strings.Cut(v, "/")
	return ok && len(validation.IsDNS1123Subdomain(group)) == 0 && namespaces.MatchString(version)
}

var kindPattern = regexp.MustCompile("^[A-Za-z][A-Za-z0-9]*$")

func (c cluster) discover(ctx context.Context, v string) ([]resource, int) {
	if !validVersion(v) {
		return nil, 400
	}
	p := "/apis/" + v
	if v == "v1" {
		p = "/api/v1"
	}
	data, code := c.call(ctx, "GET", p, nil)
	if code != 200 {
		return nil, code
	}
	if data["groupVersion"] != v {
		return nil, 502
	}
	out := []resource{}
	for _, x := range array(data, "resources") {
		m := object(x)
		name := str(m, "name", "")
		kind := str(m, "kind", "")
		ns, valid := m["namespaced"].(bool)
		if !valid || !namespaces.MatchString(name) || !kindPattern.MatchString(kind) || name == "secrets" || strings.EqualFold(kind, "Secret") || !slices.Contains(array(m, "verbs"), any("list")) {
			continue
		}
		id := v + "/" + name
		if r := builtIn(name); r.Kind != "" && r.Version == v {
			if r.Kind != kind || r.Namespaced != ns {
				continue
			}
			id = name
		}
		out = append(out, resource{id, v, kind, ns})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Kind < out[j].Kind })
	return out, 200
}
func (c cluster) resolve(ctx context.Context, id string) (resource, int) {
	if kinds[id] != "" {
		return builtIn(id), 200
	}
	i := strings.LastIndex(id, "/")
	if i < 1 || !namespaces.MatchString(id[i+1:]) {
		return resource{}, 400
	}
	items, code := c.discover(ctx, id[:i])
	if code != 200 {
		return resource{}, code
	}
	for _, r := range items {
		if r.ID == id {
			return r, 200
		}
	}
	return resource{}, 404
}
func (c cluster) browse(ctx context.Context, b input) (int, obj) {
	if b.Version != "" {
		items, code := c.discover(ctx, b.Version)
		if code != 200 {
			return upstream(code)
		}
		return 200, obj{"items": items}
	}
	data, code := c.call(ctx, "GET", "/apis", nil)
	if code != 200 {
		return upstream(code)
	}
	versions := []string{"v1"}
	for _, g := range array(data, "groups") {
		for _, x := range array(object(g), "versions") {
			v := str(object(x), "groupVersion", "")
			if validVersion(v) {
				versions = append(versions, v)
			}
		}
	}
	sort.Strings(versions[1:])
	return 200, obj{"versions": slices.Compact(versions)}
}
func (c cluster) allowed(ctx context.Context, r resource, b input, verb string) int {
	group, _, ok := strings.Cut(r.Version, "/")
	if !ok {
		group = ""
	}
	a := obj{"group": group, "resource": r.plural(), "verb": verb}
	if b.Namespace != "" {
		a["namespace"] = b.Namespace
	}
	if b.Name != "" && verb != "list" && verb != "create" {
		a["name"] = b.Name
	}
	data, code := c.call(ctx, "POST", "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", wire(obj{"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": obj{"resourceAttributes": a}}))
	if code != 200 {
		return code
	}
	if field(data, "status.allowed") != true || field(data, "status.denied") == true || str(data, "status.evaluationError", "") != "" {
		return 403
	}
	return 200
}
func (c cluster) namespaceRules(ctx context.Context, namespace string) (int, obj) {
	if !namespaces.MatchString(namespace) {
		return upstream(400)
	}
	data, status := c.call(ctx, "POST", "/apis/authorization.k8s.io/v1/selfsubjectrulesreviews", wire(obj{
		"apiVersion": "authorization.k8s.io/v1",
		"kind":       "SelfSubjectRulesReview",
		"spec":       obj{"namespace": namespace},
	}))
	if status != 200 {
		return upstream(status)
	}
	if _, ok := data["status"].(obj); !ok {
		return upstream(502)
	}
	const max = 250
	rules := array(data, "status.resourceRules")
	items := []obj{}
	for _, value := range rules[:min(len(rules), max)] {
		rule := object(value)
		items = append(items, obj{
			"groups":    array(rule, "apiGroups"),
			"resources": array(rule, "resources"),
			"names":     array(rule, "resourceNames"),
			"verbs":     array(rule, "verbs"),
		})
	}
	incomplete := field(data, "status.incomplete") == true || str(data, "status.evaluationError", "") != "" || len(rules) > max
	return 200, obj{"namespace": namespace, "items": items, "incomplete": incomplete}
}

func resourcePhase(r resource, m obj) string {
	phase := str(m, "status.phase", str(m, "status.state", "—"))
	group, _, _ := strings.Cut(r.Version, "/")
	switch {
	case group == "autoscaling.k8s.io" && r.Kind == "VerticalPodAutoscaler":
		recommendations := []string{}
		for _, value := range array(m, "status.recommendation.containerRecommendations") {
			item := object(value)
			container := str(item, "containerName", "")
			cpu, memory := str(item, "target.cpu", ""), str(item, "target.memory", "")
			if container != "" && (cpu != "" || memory != "") {
				recommendations = append(recommendations, container+" · CPU "+cpu+" · 메모리 "+memory)
			}
			if len(recommendations) >= 5 {
				break
			}
		}
		if len(recommendations) == 0 {
			return "추천값 대기"
		}
		return strings.Join(recommendations, " / ")
	case group == "autoscaling" && r.Kind == "HorizontalPodAutoscaler":
		return fmt.Sprintf("%d / %d", num(m, "status.currentReplicas", 0), num(m, "status.desiredReplicas", 0))
	case group == "source.toolkit.fluxcd.io" || group == "kustomize.toolkit.fluxcd.io" || group == "helm.toolkit.fluxcd.io":
		if field(m, "spec.suspend") == true {
			return "동기화 중지"
		}
		for _, value := range array(m, "status.conditions") {
			condition := object(value)
			if str(condition, "type", "") != "Ready" {
				continue
			}
			if str(condition, "status", "") == "True" {
				return "Ready"
			}
			return str(condition, "reason", "준비 중")
		}
		return "동기화 대기"
	case group == "triggers.tekton.dev" && r.Kind == "EventListener":
		for _, value := range array(m, "status.conditions") {
			condition := object(value)
			if str(condition, "type", "") == "Ready" {
				if str(condition, "status", "") == "True" {
					return "Ready"
				}
				return str(condition, "reason", "준비 중")
			}
		}
		return "준비 중"
	case group == "tekton.dev" && (r.Kind == "PipelineRun" || r.Kind == "TaskRun"):
		for _, v := range array(m, "status.conditions") {
			c := object(v)
			if str(c, "type", "") == "Succeeded" {
				return str(c, "reason", phase)
			}
		}
	case group == "kubevirt.io" && r.Kind == "VirtualMachine":
		return str(m, "status.printableStatus", phase)
	case group == "snapshot.storage.k8s.io" && r.Kind == "VolumeSnapshot":
		if field(m, "status.readyToUse") == true {
			return "Ready"
		}
		if str(m, "status.error.message", "") != "" {
			return "스냅샷 오류"
		}
		return "스냅샷 준비 중"
	case group == "backup.kubevirt.io" && r.Kind == "VirtualMachineBackup":
		conditions := array(m, "status.conditions")
		for _, kind := range []string{"Complete", "Failed", "Progressing"} {
			for _, value := range conditions {
				condition := object(value)
				if str(condition, "type", "") == kind && str(condition, "status", "") == "True" {
					return str(condition, "reason", kind)
				}
			}
		}
		return "백업 대기"
	case group == "snapshot.kubevirt.io" && r.Kind == "VirtualMachineSnapshot":
		if field(m, "status.readyToUse") == true {
			return "Ready"
		}
	case group == "snapshot.kubevirt.io" && r.Kind == "VirtualMachineRestore":
		if field(m, "status.complete") == true {
			return "Completed"
		}
		for _, v := range array(m, "status.conditions") {
			condition := object(v)
			if str(condition, "type", "") == "Failure" && str(condition, "status", "") == "True" {
				return "Failed"
			}
		}
	}
	return phase
}
func (c cluster) secretMetadata(ctx context.Context, b input) (int, obj) {
	if (b.Namespace != "" && !namespaces.MatchString(b.Namespace)) ||
		(b.Name != "" && (b.Namespace == "" || len(validation.IsDNS1123Subdomain(b.Name)) != 0)) {
		return upstream(400)
	}
	r := resource{ID: "secrets", Version: "v1", Kind: "Secret", Namespaced: true}
	verb, kind, path := "list", "PartialObjectMetadataList", r.path(b.Namespace)+"?limit=100"
	if b.Name != "" {
		verb, kind, path = "get", "PartialObjectMetadata", r.path(b.Namespace)+"/"+b.Name
	}
	if status := c.allowed(ctx, r, b, verb); status != 200 {
		return upstream(status)
	}
	data, status := c.callWithAccept(ctx, "GET", path, nil, "application/json;as="+kind+";g=meta.k8s.io;v=v1")
	if status != 200 {
		return upstream(status)
	}
	if data["kind"] != kind || data["apiVersion"] != "meta.k8s.io/v1" {
		return upstream(502)
	}
	project := func(item obj) obj {
		return obj{"name": str(item, "metadata.name", ""), "namespace": str(item, "metadata.namespace", ""),
			"created": str(item, "metadata.creationTimestamp", ""), "phase": "등록됨"}
	}
	if b.Name != "" {
		return 200, obj{"item": project(data)}
	}
	items := []obj{}
	for _, entry := range array(data, "items") {
		items = append(items, project(object(entry)))
	}
	return 200, obj{"items": items, "truncated": str(data, "metadata.continue", "") != ""}
}

func (c cluster) inventory(ctx context.Context, r resource, b input) (int, obj) {
	if len(b.Continue) > 4096 {
		return upstream(400)
	}
	if code := c.allowed(ctx, r, b, "list"); code != 200 {
		return upstream(code)
	}
	query := url.Values{"limit": {"100"}}
	if b.Continue != "" {
		query.Set("continue", b.Continue)
	}
	data, code := c.call(ctx, "GET", r.path(b.Namespace)+"?"+query.Encode(), nil)
	if code != 200 {
		return upstream(code)
	}
	items := array(data, "items")
	rows := []obj{}
	domain := settingsForCluster(c.host).DNSDomain
	for _, x := range items[:min(len(items), 100)] {
		m := object(x)
		row := obj{"name": str(m, "metadata.name", ""), "phase": resourcePhase(r, m)}
		switch strings.SplitN(r.Version, "/", 2)[0] {
		case "source.toolkit.fluxcd.io":
			row["revision"] = str(m, "status.artifact.revision", "")
		case "kustomize.toolkit.fluxcd.io":
			row["revision"] = str(m, "status.lastAppliedRevision", "")
		case "helm.toolkit.fluxcd.io":
			for _, entry := range array(m, "status.history") {
				release := object(entry)
				if str(release, "status", "") == "deployed" {
					row["revision"] = str(release, "chartVersion", "")
					break
				}
			}
		}
		networkSummary(row, m, r.ID, domain)
		scalingSummary(row, m, r.Kind)
		if r.ID == "nodes" {
			row["phase"] = phase("nodes", m)
			addNodeSummary(row, m)
		}
		if r.Namespaced && b.Namespace == "" {
			row["namespace"] = str(m, "metadata.namespace", "")
		}
		rows = append(rows, row)
	}
	page := obj{"items": rows, "cursor": str(data, "metadata.resourceVersion", ""), "truncated": len(items) > 100}
	if next := str(data, "metadata.continue", ""); next != "" {
		page["continue"], page["truncated"] = next, true
	}
	return 200, page
}
func (c cluster) runPods(ctx context.Context, b input) (int, obj) {
	if !namespaces.MatchString(b.Namespace) || !namespaces.MatchString(b.Name) {
		return upstream(400)
	}
	run, status := c.resolve(ctx, b.Resource)
	if status != 200 {
		return upstream(status)
	}
	isJob := run.Kind == "Job" && run.Version == "batch/v1"
	isTektonRun := strings.HasPrefix(run.Version, "tekton.dev/") && slices.Contains([]string{"PipelineRun", "TaskRun"}, run.Kind)
	if !isJob && !isTektonRun {
		return upstream(400)
	}
	current, status := c.current(ctx, run, b)
	if status != 200 {
		return upstream(status)
	}
	pods := builtIn("pods")
	if status = c.allowed(ctx, pods, b, "list"); status != 200 {
		return upstream(status)
	}
	label := "tekton.dev/pipelineRun"
	if run.Kind == "TaskRun" {
		label = "tekton.dev/taskRun"
	}
	labelValue := b.Name
	if isJob {
		label = "batch.kubernetes.io/controller-uid"
		labelValue = str(current, "metadata.uid", "")
		if labelValue == "" || len(validation.IsValidLabelValue(labelValue)) != 0 {
			return upstream(502)
		}
	}
	q := url.Values{"labelSelector": {label + "=" + labelValue}, "limit": {"100"}}
	result, status := c.call(ctx, "GET", pods.path(b.Namespace)+"?"+q.Encode(), nil)
	if status != 200 {
		return upstream(status)
	}
	items := []obj{}
	for _, item := range array(result, "items") {
		pod := object(item)
		name := str(pod, "metadata.name", "")
		if isJob && !slices.ContainsFunc(array(pod, "metadata.ownerReferences"), func(value any) bool {
			owner := object(value)
			return owner["kind"] == "Job" && owner["apiVersion"] == "batch/v1" && owner["uid"] == labelValue && owner["name"] == b.Name && owner["controller"] == true
		}) {
			continue
		}
		if name != "" && str(pod, "metadata.namespace", "") == b.Namespace {
			items = append(items, obj{"name": name, "phase": phase("pods", pod)})
		}
	}
	return 200, obj{"items": items, "truncated": str(result, "metadata.continue", "") != ""}
}

func noAliases(n *yaml3.Node, depth int) bool {
	if depth > 100 || n.Kind == yaml3.AliasNode || n.Anchor != "" || n.Tag == "!!merge" {
		return false
	}
	for _, child := range n.Content {
		if !noAliases(child, depth+1) {
			return false
		}
	}
	return true
}
func parseManifest(s string, r resource, b *input) (obj, bool) {
	var doc, extra yaml3.Node
	d := yaml3.NewDecoder(strings.NewReader(s))
	if len(s) > 524288 || d.Decode(&doc) != nil || !noAliases(&doc, 0) || d.Decode(&extra) != io.EOF {
		return nil, false
	}
	raw, e := yaml.YAMLToJSONStrict([]byte(s))
	if e != nil {
		return nil, false
	}
	var m obj
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&m) != nil || m["apiVersion"] != r.Version || m["kind"] != r.Kind {
		return nil, false
	}
	meta := object(m["metadata"])
	name := str(meta, "name", "")
	if ns, ok := meta["namespace"]; ok && ns != b.Namespace || r.Namespaced && meta["namespace"] != b.Namespace {
		return nil, false
	}
	if b.Name == "" && (b.Action == "create" || b.Action == "apply") {
		b.Name = name
	}
	if name != b.Name || len(validation.IsDNS1123Subdomain(name)) != 0 {
		return nil, false
	}
	delete(m, "status")
	delete(meta, "managedFields")
	return m, true
}
func clean(m obj) string {
	if m == nil {
		return ""
	}
	var copy obj
	dec := json.NewDecoder(bytes.NewReader(wire(m)))
	dec.UseNumber()
	_ = dec.Decode(&copy)
	delete(copy, "status")
	meta := object(copy["metadata"])
	delete(meta, "managedFields")
	delete(object(meta["annotations"]), "kubectl.kubernetes.io/last-applied-configuration")
	b, _ := yaml.JSONToYAML(wire(copy))
	return string(b)
}
func (c cluster) studioTemplate(ctx context.Context, r resource, ns string) obj {
	m := templateObject(r, ns)
	result := obj{"kind": r.Kind, "yaml": clean(m), "manifest": m}
	group, version, grouped := strings.Cut(r.Version, "/")
	if !grouped || builtIn(r.plural()).ID == r.ID || r.Kind == "CustomResourceDefinition" {
		return result
	}
	def := resource{"apiextensions.k8s.io/v1/customresourcedefinitions", "apiextensions.k8s.io/v1", "CustomResourceDefinition", false}
	b := input{Name: r.plural() + "." + group}
	if code := c.allowed(ctx, def, b, "get"); code != 200 {
		return result
	}
	crd, code := c.current(ctx, def, b)
	if code != 200 {
		return result
	}
	for _, item := range array(crd, "spec.versions") {
		entry := object(item)
		if str(entry, "name", "") == version {
			result["resourceDescription"] = str(entry, "schema.openAPIV3Schema.description", "")
			if schema, ok := field(entry, "schema.openAPIV3Schema.properties.spec").(map[string]any); ok {
				result["specSchema"] = schema
			}
			break
		}
	}
	return result
}

func template(r resource, ns string) string { return clean(templateObject(r, ns)) }

func templateObject(r resource, ns string) obj {
	meta := obj{"name": "example"}
	if ns != "" {
		meta["namespace"] = ns
	}
	m := obj{"apiVersion": r.Version, "kind": r.Kind, "metadata": meta, "spec": obj{}}
	pod := obj{"containers": []any{obj{"name": "web", "image": "nginx:stable-alpine"}}}
	switch r.Kind {
	case "HelmRelease":
		if strings.HasPrefix(r.Version, "helm.toolkit.fluxcd.io/") {
			m["spec"] = obj{"interval": "10m", "chart": obj{"spec": obj{"chart": "", "version": "", "sourceRef": obj{"kind": "HelmRepository", "name": ""}}}}
		}
	case "HelmRepository":
		if strings.HasPrefix(r.Version, "source.toolkit.fluxcd.io/") {
			m["spec"] = obj{"type": "default", "url": "https://prometheus-community.github.io/helm-charts", "interval": "10m"}
		}
	case "AlertmanagerConfig":
		m["spec"] = obj{
			"route": obj{"receiver": "webhook"},
			"receivers": []obj{{"name": "webhook", "webhookConfigs": []obj{{
				"urlSecret": obj{"name": "alert-webhook", "key": "url"}, "sendResolved": true,
			}}}},
		}
	case "TriggerBinding":
		if strings.HasPrefix(r.Version, "triggers.tekton.dev/") {
			m["spec"] = obj{"params": []obj{{"name": "revision", "value": "$(body.after)"}}}
		}
	case "TriggerTemplate":
		if strings.HasPrefix(r.Version, "triggers.tekton.dev/") {
			m["spec"] = obj{
				"params": []obj{{"name": "revision"}},
				"resourcetemplates": []obj{{
					"apiVersion": "tekton.dev/v1", "kind": "PipelineRun",
					"metadata": obj{"generateName": "git-build-"},
					"spec": obj{
						"pipelineRef": obj{"name": "example-pipeline"},
						"params":      []obj{{"name": "revision", "value": "$(tt.params.revision)"}},
					},
				}},
			}
		}
	case "EventListener":
		if strings.HasPrefix(r.Version, "triggers.tekton.dev/") {
			m["spec"] = obj{"serviceAccountName": "tekton-listener", "triggers": []obj{{
				"name":     "github-push",
				"bindings": []obj{{"ref": "github-binding"}},
				"template": obj{"ref": "github-template"},
				"interceptors": []obj{
					{"ref": obj{"name": "github"}, "params": []obj{
						{"name": "secretRef", "value": obj{"secretName": "github-webhook", "secretKey": "token"}},
						{"name": "eventTypes", "value": []string{"push"}},
					}},
					{"ref": obj{"name": "cel"}, "params": []obj{
						{"name": "filter", "value": "body.ref == 'refs/heads/main' && (!has(body.deleted) || body.deleted == false) && has(body.after) && body.after.matches('^[0-9a-f]{40}([0-9a-f]{24})?$') && !body.after.matches('^0+$')"},
					}},
				},
			}}}
		}
	case "PrometheusRule":
		m["spec"] = obj{"groups": []obj{{"name": "example", "rules": []obj{{
			"alert": "ExampleAlert", "expr": "vector(0) > 0", "for": "5m",
			"labels": obj{"severity": "warning"}, "annotations": obj{"summary": "알림 요약"},
		}}}}}
	case "Role", "ClusterRole":
		delete(m, "spec")
		m["rules"] = []obj{{"apiGroups": []string{""}, "resources": []string{"pods"}, "verbs": []string{"get", "list"}}}
	case "RoleBinding", "ClusterRoleBinding":
		delete(m, "spec")
		roleKind := "Role"
		if r.Kind == "ClusterRoleBinding" {
			roleKind = "ClusterRole"
		}
		m["roleRef"] = obj{"apiGroup": "rbac.authorization.k8s.io", "kind": roleKind, "name": "view"}
		m["subjects"] = []obj{{"kind": "User", "name": "example-user", "apiGroup": "rbac.authorization.k8s.io"}}
	case "Pod":
		m["spec"] = pod
	case "Deployment", "StatefulSet", "ReplicaSet", "DaemonSet":
		labels := obj{"app": "example"}
		spec := obj{"selector": obj{"matchLabels": labels}, "template": obj{"metadata": obj{"labels": labels}, "spec": pod}}
		if r.Kind != "DaemonSet" {
			spec["replicas"] = 1
		}
		if r.Kind == "StatefulSet" {
			spec["serviceName"] = "example"
		}
		m["spec"] = spec
	case "Job", "CronJob":
		task := obj{"restartPolicy": "Never", "containers": []any{obj{"name": "task", "image": "busybox:1.36", "command": []string{"echo", "hello"}}}}
		job := obj{"template": obj{"spec": task}}
		m["spec"] = job
		if r.Kind == "CronJob" {
			m["spec"] = obj{"schedule": "0 * * * *", "suspend": true, "jobTemplate": obj{"spec": job}}
		}
	case "Ingress":
		m["spec"] = obj{"defaultBackend": obj{"service": obj{"name": "web", "port": obj{"number": 80}}}}
	case "NetworkPolicy":
		m["spec"] = obj{"podSelector": obj{"matchLabels": obj{"app": "example"}}, "policyTypes": []string{"Ingress"}}
	case "VolumeSnapshot":
		if r.Version == "snapshot.storage.k8s.io/v1" {
			m["spec"] = obj{"source": obj{"persistentVolumeClaimName": ""}, "volumeSnapshotClassName": ""}
		}
	case "VolumeSnapshotClass":
		if r.Version == "snapshot.storage.k8s.io/v1" {
			delete(m, "spec")
			m["driver"], m["deletionPolicy"] = "", "Retain"
		}
	case "PersistentVolumeClaim":
		m["spec"] = obj{"accessModes": []string{"ReadWriteOnce"}, "resources": obj{"requests": obj{"storage": "1Gi"}}}
	case "PersistentVolume":
		m["spec"] = obj{"accessModes": []string{"ReadWriteOnce"}, "capacity": obj{"storage": "1Gi"}, "persistentVolumeReclaimPolicy": "Retain", "csi": obj{"driver": "csi.example.org", "volumeHandle": "replace-with-existing-volume-id"}}
	case "StorageClass":
		delete(m, "spec")
		m["provisioner"] = "kubernetes.io/no-provisioner"
		m["volumeBindingMode"] = "WaitForFirstConsumer"
	case "ResourceQuota":
		m["spec"] = obj{"hard": obj{"pods": "10"}}
	case "LimitRange":
		m["spec"] = obj{"limits": []any{obj{"type": "Container", "defaultRequest": obj{"cpu": "100m", "memory": "128Mi"}, "default": obj{"cpu": "500m", "memory": "512Mi"}}}}
	case "Node":
		delete(m, "spec")
		meta["labels"] = obj{"role": "worker"}
	case "ConfigMap":
		delete(m, "spec")
		m["data"] = obj{"message": "hello"}
	case "Namespace", "ServiceAccount":
		delete(m, "spec")
	case "Service":
		m["spec"] = obj{"selector": obj{"app": "example"}, "ports": []any{obj{"port": 80, "targetPort": 80}}}
	case "CustomResourceDefinition":
		meta["name"] = "widgets.example.org"
		m["spec"] = obj{"group": "example.org", "scope": "Namespaced", "names": obj{"plural": "widgets", "singular": "widget", "kind": "Widget"}, "versions": []any{obj{"name": "v1", "served": true, "storage": true, "schema": obj{"openAPIV3Schema": obj{"type": "object", "properties": obj{"spec": obj{"type": "object", "properties": obj{"message": obj{"type": "string"}}}}}}}}}
	}
	return m
}
