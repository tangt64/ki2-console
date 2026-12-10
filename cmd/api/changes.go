package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"k8s.io/apimachinery/pkg/util/validation"
	"sort"
	"strings"
	"sync"
	"time"
)

type change struct {
	actor                 string
	expires               time.Time
	request               input
	resource              resource
	method, path, uid, rv string
	payload               []byte
}
type engine struct {
	streams streamPool
	state   *sharedState
	mu      sync.Mutex
	plans   map[string]change
	history map[string][]obj
	writer  io.Writer
}

func newEngine(w io.Writer) *engine {
	return &engine{state: shared, plans: map[string]change{}, history: map[string][]obj{}, writer: w}
}
func hash(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func (e *engine) record(actor string, b input, stage string, code int) error {
	event := obj{"time": time.Now().UnixMilli(), "action": b.Action, "stage": stage, "status": code, "subject": hash(actor)[:16]}
	if namespaces.MatchString(b.Namespace) {
		event["namespace"] = b.Namespace
	}
	if len(validation.IsDNS1123Subdomain(b.Name)) == 0 {
		event["name"] = b.Name
	}
	if kinds[b.Resource] != "" || validID(b.Resource) {
		event["resource"] = b.Resource
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := json.NewEncoder(e.writer).Encode(event); err != nil {
		return err
	}
	if e.state != nil {
		return e.state.record(actor, event)
	}
	if _, ok := e.history[actor]; !ok && len(e.history) >= 512 {
		for k := range e.history {
			delete(e.history, k)
			break
		}
	}
	rows := e.history[actor]
	e.history[actor] = append([]obj{event}, rows[:min(len(rows), 99)]...)
	return nil
}
func validID(s string) bool {
	i := strings.LastIndex(s, "/")
	return i > 0 && validVersion(s[:i]) && namespaces.MatchString(s[i+1:])
}
func (e *engine) save(plan change) string {
	e.mu.Lock()
	defer e.mu.Unlock()
	for k, p := range e.plans {
		if !time.Now().Before(p.expires) {
			delete(e.plans, k)
		}
	}
	total := len(plan.payload)
	for _, v := range e.plans {
		total += len(v.payload)
	}
	if len(e.plans) >= 128 || total > 24<<20 {
		return ""
	}
	raw := make([]byte, 24)
	rand.Read(raw)
	id := "go-" + hex.EncodeToString(raw)
	plan.expires = time.Now().Add(120 * time.Second)
	plan.request.YAML = ""
	if e.state != nil {
		if err := e.state.save(plan, id); err != nil {
			return ""
		}
		return id
	}
	e.plans[id] = plan
	time.AfterFunc(120*time.Second, func() { e.mu.Lock(); defer e.mu.Unlock(); delete(e.plans, id) })
	return id
}
func (e *engine) take(actor, id string) (change, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.state != nil {
		return e.state.take(actor, id)
	}
	p, ok := e.plans[id]
	if !ok || p.actor != actor {
		return change{}, false
	}
	delete(e.plans, id)
	return p, time.Now().Before(p.expires)
}
func (c cluster) current(ctx context.Context, r resource, b input) (obj, int) {
	m, code := c.call(ctx, "GET", r.path(b.Namespace)+"/"+b.Name, nil)
	if code == 200 && (str(m, "metadata.uid", "") == "" || str(m, "metadata.resourceVersion", "") == "" || str(m, "metadata.name", "") != b.Name || str(m, "metadata.namespace", "") != b.Namespace) {
		return nil, 409
	}
	return m, code
}
func (p change) send(ctx context.Context, c cluster, dry bool) (obj, int) {
	path := p.path
	if p.method != "DELETE" {
		path += "?fieldValidation=Strict"
		if p.method == "PATCH" {
			path += "&fieldManager=ki2-console&force=false"
		}
		if dry {
			path += "&dryRun=All"
		}
	}
	return c.call(ctx, p.method, path, p.payload)
}
func (e *engine) operate(ctx context.Context, c cluster, actor string, b input) (code int, out obj) {
	if actor == "" {
		return upstream(401)
	}
	if b.Action == "audit" {
		if e.state != nil {
			rows, err := e.state.history(actor)
			if err != nil {
				return failure(503, "공유 감사 저장소 연결 실패")
			}
			return 200, obj{"items": rows}
		}
		e.mu.Lock()
		defer e.mu.Unlock()
		return 200, obj{"items": append([]obj{}, e.history[actor]...)}
	}
	if len(b.Action) > 32 || len(b.Resource) > 400 || len(b.Name) > 253 || len(b.Namespace) > 63 {
		return upstream(400)
	}
	stage := ""
	var issued string
	defer func() {
		if (b.Action == "watch" || b.Action == "poll") && code == 200 {
			return
		}
		if e.record(actor, b, stage, code) != nil {
			if (b.Action == "log" || b.Action == "exec") && code == 200 {
				e.streams.control(actor, input{Action: "close", ID: out["id"].(string)})
			}
			if issued != "" {
				e.take(actor, issued)
			}
			if stage == "apply" && code == 200 {
				code, out = failure(502, "적용은 완료됐지만 감사 기록 저장에 실패했습니다. 다시 조회하세요.")
			} else {
				code, out = failure(502, "감사 기록 저장 실패")
			}
		}
	}()
	if b.Action == "confirm" {
		p, ok := e.take(actor, b.Ticket)
		if !ok {
			return failure(409, "비교가 만료되었거나 유효하지 않습니다.")
		}
		b = p.request
		stage = "apply"
		if p.method == "HELM" {
			return e.helm(ctx, actor, b, &p)
		}
		r, s := c.resolve(ctx, b.Resource)
		if s != 200 {
			return upstream(s)
		}
		if r != p.resource {
			return upstream(409)
		}
		if p.method != "POST" {
			now, status := c.current(ctx, r, b)
			if p.uid == "" && status != 404 {
				return upstream(409)
			}
			if p.uid != "" {
				if status != 200 {
					return upstream(status)
				}
				if str(now, "metadata.uid", "") != p.uid || str(now, "metadata.resourceVersion", "") != p.rv {
					return upstream(409)
				}
			}
		}
		if err := e.record(actor, b, stage, 102); err != nil {
			return failure(502, "감사 기록 저장 실패")
		}
		if _, s = p.send(ctx, c, false); s != 200 {
			return upstream(s)
		}
		return 200, obj{"ok": true}
	}
	switch b.Action {
	case "log", "exec":
		return e.openStream(ctx, c, actor, b)
	case "poll", "close":
		return e.streams.control(actor, b)
	}
	if b.Action == "monitor" {
		return c.monitor(ctx, b.Namespace)
	}
	if helmAction(b.Action) {
		if b.Action != "catalog" && b.Action != "releases" && b.Action != "history" {
			stage = "preview"
		}
		return e.helm(ctx, actor, b, nil)
	}
	if b.Action == "watch" {
		r, s := c.resolve(ctx, b.Resource)
		if s != 200 {
			return upstream(s)
		}
		if b.Namespace != "" && (!r.Namespaced || !namespaces.MatchString(b.Namespace)) {
			return upstream(400)
		}
		return c.watch(ctx, r, b)
	}
	if b.Action == "discover" {
		return c.browse(ctx, b)
	}
	r, s := c.resolve(ctx, b.Resource)
	if s != 200 {
		return upstream(s)
	}
	if b.Namespace != "" && (!r.Namespaced || !namespaces.MatchString(b.Namespace)) || r.Namespaced && b.Namespace == "" && b.Action != "list" {
		return failure(400, "네임스페이스를 확인하세요.")
	}
	if b.Action == "list" {
		return c.inventory(ctx, r, b)
	}
	if b.Action == "template" {
		return 200, c.studioTemplate(ctx, r, b.Namespace)
	}
	var desired, current obj
	switch b.Action {
	case "create", "update", "apply":
		var ok bool
		desired, ok = parseManifest(b.YAML, r, &b)
		if !ok {
			return failure(400, "단일 YAML 문서의 중복 키, 종류, 이름 및 네임스페이스를 확인하세요.")
		}
	case "read", "delete", "restart", "scale", "rollback", "revisions":
	default:
		return upstream(400)
	}
	if len(validation.IsDNS1123Subdomain(b.Name)) != 0 {
		return upstream(400)
	}
	if b.Action != "create" {
		current, s = c.current(ctx, r, b)
		if s != 200 && !(s == 404 && b.Action == "apply") {
			return upstream(s)
		}
	}
	uid, rv := str(current, "metadata.uid", ""), str(current, "metadata.resourceVersion", "")
	if b.Action == "read" {
		names := []string{}
		for _, v := range array(current, "spec.containers") {
			names = append(names, str(object(v), "name", ""))
		}
		result := obj{"yaml": clean(current), "containers": names}
		isPipeline := r.Kind == "Pipeline" && strings.HasPrefix(r.Version, "tekton.dev/")
		isVM := r.Kind == "VirtualMachine" && strings.HasPrefix(r.Version, "kubevirt.io/")
		if b.Resource == "namespaces" || isPipeline || isVM {
			delete(current, "status")
			delete(object(current["metadata"]), "managedFields")
			if isVM {
				delete(object(object(current["metadata"])["annotations"]), "kubectl.kubernetes.io/last-applied-configuration")
				result["vmObject"] = current
			} else if isPipeline {
				result["pipelineObject"] = current
			} else {
				result["namespaceObject"] = current
			}
		}
		return 200, result
	}
	if b.Action == "update" || b.Action == "apply" {
		meta := object(desired["metadata"])
		if v, ok := meta["uid"]; ok && v != uid {
			return upstream(409)
		}
		if v, ok := meta["resourceVersion"]; ok && v != rv {
			return upstream(409)
		}
		if b.Action == "update" && meta["resourceVersion"] != rv {
			return upstream(409)
		}
		if b.Action == "apply" && current != nil {
			meta["resourceVersion"] = rv
		}
	}
	before := clean(current)
	if b.Action == "restart" || b.Action == "scale" || b.Action == "rollback" || b.Action == "revisions" {
		if b.Resource != "deployments" {
			return upstream(400)
		}
		desired = current
		delete(desired, "status")
		delete(object(desired["metadata"]), "managedFields")
		spec := object(desired["spec"])
		if spec == nil {
			return upstream(409)
		}
		switch b.Action {
		case "scale":
			if b.Replicas == nil || *b.Replicas < 0 {
				return upstream(400)
			}
			spec["replicas"] = *b.Replicas
		case "restart":
			tpl := object(spec["template"])
			if tpl == nil {
				return upstream(409)
			}
			meta := ensure(tpl, "metadata")
			ensure(meta, "annotations")["kubectl.kubernetes.io/restartedAt"] = time.Now().UTC().Format(time.RFC3339Nano)
		default:
			sets, st := c.call(ctx, "GET", builtIn("replicasets").path(b.Namespace), nil)
			if st != 200 {
				return upstream(st)
			}
			revisions := []string{}
			var chosen obj
			for _, v := range array(sets, "items") {
				rs := object(v)
				rev := revision(rs)
				if rev == "" || rev == revision(current) {
					continue
				}
				for _, o := range array(rs, "metadata.ownerReferences") {
					if object(o)["controller"] == true && object(o)["uid"] == uid {
						revisions = append(revisions, rev)
						if rev == fmt.Sprint(b.Revision) {
							chosen = object(field(rs, "spec.template"))
						}
						break
					}
				}
			}
			sort.Slice(revisions, func(i, j int) bool {
				a, b := revisions[i], revisions[j]
				return len(a) > len(b) || len(a) == len(b) && a > b
			})
			if b.Action == "revisions" {
				return 200, obj{"revisions": revisions}
			}
			if chosen == nil {
				return upstream(400)
			}
			delete(object(field(chosen, "metadata.labels")), "pod-template-hash")
			spec["template"] = chosen
		}
	}
	stage = "preview"
	p := change{actor: actor, resource: r, request: b, uid: uid, rv: rv, method: "PUT", path: r.path(b.Namespace) + "/" + b.Name, payload: wire(desired)}
	switch b.Action {
	case "create":
		p.method = "POST"
		p.path = r.path(b.Namespace)
	case "apply":
		p.method = "PATCH"
	case "delete":
		if st := c.allowed(ctx, r, b, "delete"); st != 200 {
			return upstream(st)
		}
		p.method = "DELETE"
		p.payload = wire(obj{"apiVersion": "v1", "kind": "DeleteOptions", "preconditions": obj{"uid": uid, "resourceVersion": rv}})
	}
	after := ""
	if p.method != "DELETE" {
		dry, st := p.send(ctx, c, true)
		if st != 200 {
			return upstream(st)
		}
		after = clean(dry)
	}
	issued = e.save(p)
	if issued == "" {
		return upstream(429)
	}
	return 200, obj{"ticket": issued, "before": before, "after": after, "name": b.Name}
}
func ensure(m obj, k string) obj {
	v := object(m[k])
	if v == nil {
		v = obj{}
		m[k] = v
	}
	return v
}
func revision(m obj) string {
	v, _ := object(field(m, "metadata.annotations"))["deployment.kubernetes.io/revision"].(string)
	return v
}
