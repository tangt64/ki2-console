package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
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
	ID, Container, Input                                     string
	Chart, Values, Cursor                                    string
	Action, Resource, Namespace, Name, YAML, Ticket, Version string
	Replicas                                                 *int32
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
	"pods": "Pod", "services": "Service", "persistentvolumeclaims": "PersistentVolumeClaim", "configmaps": "ConfigMap", "serviceaccounts": "ServiceAccount", "resourcequotas": "ResourceQuota", "deployments": "Deployment", "statefulsets": "StatefulSet", "daemonsets": "DaemonSet", "replicasets": "ReplicaSet", "jobs": "Job", "cronjobs": "CronJob", "ingresses": "Ingress", "networkpolicies": "NetworkPolicy", "namespaces": "Namespace", "nodes": "Node", "persistentvolumes": "PersistentVolume", "storageclasses": "StorageClass",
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
	req, e := http.NewRequestWithContext(ctx, method, c.host+path, bytes.NewReader(body))
	if e != nil {
		return nil, 502
	}
	req.Header.Set("Accept", "application/json")
	if method == "PATCH" {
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
		case 400, 401, 403, 404, 409, 422, 429:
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
	msg := map[int]string{400: "요청 내용을 확인하세요.", 401: "다시 로그인하세요.", 403: "권한이 없습니다.", 404: "대상을 찾을 수 없습니다.", 409: "자원 버전이나 필드 소유권이 충돌합니다. 다시 조회하세요.", 422: "Kubernetes 유효성 검사에 실패했습니다.", 429: "요청이 많습니다. 잠시 후 다시 시도하세요."}[code]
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
func resourcePhase(r resource, m obj) string {
	phase := str(m, "status.phase", str(m, "status.state", "—"))
	group, _, _ := strings.Cut(r.Version, "/")
	switch {
	case group == "tekton.dev" && (r.Kind == "PipelineRun" || r.Kind == "TaskRun"):
		for _, v := range array(m, "status.conditions") {
			c := object(v)
			if str(c, "type", "") == "Succeeded" {
				return str(c, "reason", phase)
			}
		}
	case group == "kubevirt.io" && r.Kind == "VirtualMachine":
		return str(m, "status.printableStatus", phase)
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
func (c cluster) inventory(ctx context.Context, r resource, b input) (int, obj) {
	if code := c.allowed(ctx, r, b, "list"); code != 200 {
		return upstream(code)
	}
	data, code := c.call(ctx, "GET", r.path(b.Namespace)+"?limit=100", nil)
	if code != 200 {
		return upstream(code)
	}
	items := array(data, "items")
	rows := []obj{}
	for _, x := range items[:min(len(items), 100)] {
		m := object(x)
		row := obj{"name": str(m, "metadata.name", ""), "phase": resourcePhase(r, m)}
		if r.Namespaced && b.Namespace == "" {
			row["namespace"] = str(m, "metadata.namespace", "")
		}
		rows = append(rows, row)
	}
	return 200, obj{"items": rows, "cursor": str(data, "metadata.resourceVersion", ""), "truncated": len(items) > 100 || str(data, "metadata.continue", "") != ""}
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
	case "Pod":
		m["spec"] = pod
	case "Deployment":
		m["spec"] = obj{"replicas": 1, "selector": obj{"matchLabels": obj{"app": "example"}}, "template": obj{"metadata": obj{"labels": obj{"app": "example"}}, "spec": pod}}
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
