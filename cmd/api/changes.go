package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	quantity "k8s.io/apimachinery/pkg/api/resource"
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
	streams   streamPool
	state     *sharedState
	mu        sync.Mutex
	plans     map[string]change
	history   map[string][]obj
	revisions []specRevision
	writer    io.Writer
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
func (c cluster) pvcCapacity(ctx context.Context, manifest obj) obj {
	class := str(manifest, "spec.storageClassName", "")
	result := obj{
		"class":     class,
		"requested": str(manifest, "spec.resources.requests.storage", ""),
		"actual":    str(manifest, "status.capacity.storage", ""),
		"phase":     str(manifest, "status.phase", ""),
		"expand":    false,
	}
	conditions := []string{}
	for _, value := range array(manifest, "status.conditions") {
		condition := object(value)
		if condition["status"] == "True" {
			conditions = append(conditions, str(condition, "type", ""))
		}
	}
	result["conditions"] = conditions
	if class == "" || len(validation.IsDNS1123Subdomain(class)) != 0 {
		return result
	}
	sc := builtIn("storageclasses")
	data, status := c.call(ctx, "GET", sc.path("")+"/"+class, nil)
	result["classStatus"] = status
	if status == 200 {
		result["expand"] = data["allowVolumeExpansion"] == true
	}
	return result
}

func (c cluster) migrationDetails(ctx context.Context, r resource, b input, migration obj) obj {
	source := str(migration, "spec.vmiName", "")
	uid := str(migration, "metadata.uid", "")
	state := object(object(migration["status"])["migrationState"])
	if (str(state, "sourceNode", "") == "" || str(state, "targetNode", "") == "" || (str(migration, "status.phase", "") == "Failed" && str(state, "failureReason", "") == "")) &&
		uid != "" && len(validation.IsDNS1123Subdomain(source)) == 0 {
		instance := resource{ID: r.Version + "/virtualmachineinstances", Version: r.Version, Kind: "VirtualMachineInstance", Namespaced: true}
		if vmi, status := c.current(ctx, instance, input{Name: source, Namespace: b.Namespace}); status == 200 {
			live := object(object(vmi["status"])["migrationState"])
			if str(live, "migrationUid", "") == uid {
				copy := obj{}
				for _, key := range []string{"sourceNode", "targetNode", "startTimestamp", "endTimestamp", "failureReason"} {
					copy[key] = str(state, key, str(live, key, ""))
				}
				state = copy
			}
		}
	}
	conditions := []obj{}
	for _, entry := range array(migration, "status.conditions") {
		item := object(entry)
		conditions = append(conditions, obj{
			"type": str(item, "type", ""), "status": str(item, "status", ""),
			"reason": str(item, "reason", ""), "message": str(item, "message", ""),
		})
	}
	return obj{
		"vmi": source, "phase": resourcePhase(r, migration),
		"sourceNode": str(state, "sourceNode", ""), "targetNode": str(state, "targetNode", ""),
		"started": str(state, "startTimestamp", ""), "finished": str(state, "endTimestamp", ""),
		"failureReason": str(state, "failureReason", ""), "conditions": conditions,
	}
}

func (c cluster) current(ctx context.Context, r resource, b input) (obj, int) {
	m, code := c.call(ctx, "GET", r.path(b.Namespace)+"/"+b.Name, nil)
	if code == 200 && (str(m, "metadata.uid", "") == "" || str(m, "metadata.resourceVersion", "") == "" || str(m, "metadata.name", "") != b.Name || str(m, "metadata.namespace", "") != b.Namespace) {
		return nil, 409
	}
	return m, code
}
func (p change) send(ctx context.Context, c cluster, dry bool) (obj, int) {
	if p.resource.ID == "jobs" && p.method != "DELETE" {
		var job obj
		if decodeObject(p.payload, &job) != nil {
			return nil, 400
		}
		if code := c.validateTrackedRestore(ctx, p.request.Namespace, job); code != 200 {
			return nil, code
		}
	}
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
	ctx = context.WithValue(ctx, aiActorKey{}, actor)
	if b.Action == "ai-usage" {
		admin := aiOwner(ctx) != ""
		stats := modelQueue.snapshot(aiUser(ctx), admin)
		if admin {
			stats["gpu"] = aiGPUs(ctx)
		}
		return 200, stats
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
		if b.Action == "watch" && (code == 200 || code == statusClientClosedRequest) || b.Action == "poll" && code == 200 {
			return
		}
		if e.record(actor, b, stage, code) != nil {
			if (b.Action == "log" || b.Action == "exec" || b.Action == "vmconsole" || b.Action == "vmvnc") && code == 200 {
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
		submitted := b.YAML
		b = p.request
		stage = "apply"
		if p.method == "SECRET" {
			values, valid := secretInput(submitted)
			if (b.Action != "secretdelete" && !valid) || hash(submitted) != string(p.payload) {
				return upstream(409)
			}
			if err := e.record(actor, b, stage, 102); err != nil {
				return failure(502, "감사 기록 저장 실패")
			}
			if status := secretMutation(p, values, c, ctx, false); status != 200 {
				return upstream(status)
			}
			return 200, obj{"ok": true}
		}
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
		var original obj
		if p.method != "POST" {
			now, status := c.current(ctx, r, b)
			original = now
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
		applied, s := p.send(ctx, c, false)
		if s != 200 {
			return upstream(s)
		}
		if dest, ok := ctx.Value(taskResultKey{}).(*obj); ok {
			*dest = applied
		}
		if original != nil && p.method != "DELETE" {
			e.remember(actor, c.host, r, original)
		}
		return 200, obj{"ok": true}
	}
	if b.Action == "guide" || b.Action == "pipelineplan" || b.Action == "monitor" || b.Action == "diagnose-pod" {
		selected, ok := aiSelect(ctx)
		if !ok && b.Action != "monitor" {
			return failure(503, "선택한 AI 연결을 확인하세요.")
		}
		if ok {
			ctx = selected
		}
	}
	switch b.Action {
	case "ai-capability":
		return 200, obj{"manage": aiOwner(ctx) != ""}
	case "ai-services":
		return aiManage(ctx, b.Input)
	case "repositorycharts":
		return c.helmRepositoryCharts(ctx, b)
	case "pipelineplan":
		return c.pipelinePlan(ctx, b)
	case "imagesecurity":
		return c.imageSecurity(ctx, b)
	case "registry", "registrytags", "registrydetail":
		return c.registryInventory(ctx, b)
	case "secretcreate", "secretrotate", "secretdelete":
		stage = "preview"
		issued, code, out = e.previewSecret(ctx, c, actor, b)
		return code, out
	case "secretmetadata":
		return c.secretMetadata(ctx, b)
	case "pvcbrowse":
		if err := e.record(actor, b, "inspection", 102); err != nil {
			return failure(502, "감사 기록 저장 실패")
		}
		return c.pvcBrowse(ctx, b)
	case "servicebackends", "pvcpods":
		return c.relatedResource(ctx, b)
	case "node-cordon", "node-uncordon", "node-drain":
		if err := e.record(actor, b, "node-review", 102); err != nil {
			return failure(502, "감사 기록 저장 실패")
		}
		stage = "apply"
		return c.manageNode(ctx, b)
	case "scale-risk":
		return 200, obj{"report": c.scaleRisk(ctx, b.Namespace, nil)}
	case "cluster-preflight":
		return c.lifecycle(ctx)
	case "topologyflows":
		return c.topologyFlows(ctx, b.Namespace)
	case "topology":
		return c.topology(ctx, b.Namespace)
	case "snapshotschedules":
		return c.snapshotSchedules(ctx, b)
	case "namespacerules":
		return c.namespaceRules(ctx, b.Namespace)
	case "runpods":
		return c.runPods(ctx, b)
	case "searchlogs":
		return c.searchPodLogs(ctx, b)
	case "log", "exec", "vmconsole", "vmvnc":
		return e.openStream(ctx, c, actor, b)
	case "poll", "close":
		return e.streams.control(actor, b)
	}
	if b.Action == "diagnose-pod" {
		return c.diagnosePod(ctx, b)
	}
	if b.Action == "monitor" {
		code, data := c.monitor(ctx, b.Namespace, b.IncludeNodes, b.EventUID)
		if endpoint, _ := diagnosisEndpoint(ctx); code == 200 && endpoint != nil {
			data["diagnosisLLM"] = true
		}
		if code == 200 && b.IncludeNodes {
			if dashboard := grafanaDashboardURL(); dashboard != "" {
				data["grafanaDashboard"] = dashboard
			}
			nodes := object(data["nodes"])
			nodeRows, _ := nodes["items"].([]obj)
			if nodes["status"] == 404 || (nodes["status"] == 200 && len(nodeRows) == 0) {
				if usage := c.promNodeUsage(ctx); usage != nil {
					data["nodes"] = usage
				}
			}
			pods := object(data["pods"])
			rows, _ := pods["items"].([]obj)
			podMetricsMissing := pods["status"] == 404 || (pods["status"] == 200 && len(rows) == 0)
			includePodTotals := podMetricsMissing && object(data["addons"])["status"] == 200
			if series := c.promUsage(ctx, b.Namespace, b.ID == "alert-history", includePodTotals); series != nil {
				data["prometheus"] = series
			}
		}
		return code, data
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
	if b.Namespace != "" && (!r.Namespaced || !namespaces.MatchString(b.Namespace)) || r.Namespaced && b.Namespace == "" && b.Action != "list" && b.Action != "permissions" {
		return failure(400, "네임스페이스를 확인하세요.")
	}
	if b.Action == "list" {
		return c.inventory(ctx, r, b)
	}
	if b.Action == "permissions" {
		if b.Name != "" && len(validation.IsDNS1123Subdomain(b.Name)) != 0 {
			return upstream(400)
		}
		verbs := []string{"list", "get", "create", "update", "patch", "delete"}
		if r.Namespaced && b.Namespace == "" {
			verbs = []string{"list"}
		}
		if b.ID == "create" {
			if r.Namespaced && b.Namespace == "" {
				return upstream(400)
			}
			verbs = []string{"create"}
		}
		items := make([]obj, len(verbs))
		var checks sync.WaitGroup
		for i, verb := range verbs {
			checks.Go(func() {
				items[i] = obj{"verb": verb, "status": c.allowed(ctx, r, b, verb)}
			})
		}
		checks.Wait()
		return 200, obj{"kind": r.Kind, "namespace": b.Namespace, "name": b.Name, "items": items}
	}
	if b.Action == "guide" {
		return c.guide(ctx, r, b)
	}
	if b.Action == "template" {
		template := c.studioTemplate(ctx, r, b.Namespace)
		if b.ID == "form" {
			template["access"] = c.allowed(ctx, r, b, "create")
		}
		return 200, template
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
	if b.Action == "create" && r.Kind == "VirtualMachineInstanceMigration" && strings.HasPrefix(r.Version, "kubevirt.io/") {
		source := str(desired, "spec.vmiName", "")
		if len(validation.IsDNS1123Subdomain(source)) != 0 {
			return failure(400, "유효한 원본 VM 인스턴스 이름을 지정하세요.")
		}
		instance := resource{ID: r.Version + "/virtualmachineinstances", Version: r.Version, Kind: "VirtualMachineInstance", Namespaced: true}
		vmi, status := c.current(ctx, instance, input{Name: source, Namespace: b.Namespace})
		switch status {
		case 404:
			return failure(409, "실행 중인 원본 VM 인스턴스를 찾을 수 없습니다.")
		case 200:
		default:
			return upstream(status)
		}
		if str(vmi, "status.phase", "") != "Running" {
			return failure(409, "원본 VM 인스턴스가 Running 상태여야 합니다.")
		}
		for _, entry := range array(vmi, "status.conditions") {
			condition := object(entry)
			if condition["type"] == "LiveMigratable" && condition["status"] == "False" {
				reason := str(condition, "reason", "")
				if len(reason) > 100 {
					reason = ""
				}
				if reason != "" {
					reason = " · " + reason
				}
				return failure(409, "KubeVirt가 이 인스턴스를 라이브 마이그레이션 불가로 판정했습니다."+reason)
			}
		}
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
		if b.ID == "spec-history" {
			return e.previous(actor, c.host, r, current, b.Input)
		}
		result := obj{"yaml": clean(current), "containers": names}
		if b.Resource == "pods" && b.ID == "stream-access" {
			result["streamAccess"] = c.streamAccess(ctx, b)
		}
		if b.Resource == "pods" && lokiConfigured() {
			result["loki"] = true
		}
		if b.ID == "migration-details" && r.Kind == "VirtualMachineInstanceMigration" && strings.HasPrefix(r.Version, "kubevirt.io/") {
			result["migration"] = c.migrationDetails(ctx, r, b, current)
		}
		if r.Kind == "VirtualMachineBackup" && strings.HasPrefix(r.Version, "backup.kubevirt.io/") {
			volumes := []obj{}
			for _, entry := range array(current, "status.includedVolumes") {
				volume := object(entry)
				volumes = append(volumes, obj{"name": str(volume, "volumeName", ""), "type": str(volume, "type", "")})
			}
			conditions := []obj{}
			for _, entry := range array(current, "status.conditions") {
				condition := object(entry)
				conditions = append(conditions, obj{
					"type": str(condition, "type", ""), "status": str(condition, "status", ""),
					"reason": str(condition, "reason", ""), "time": str(condition, "lastTransitionTime", ""),
				})
			}
			if b.ID == "backup-details" {
				result["restoreJobs"] = c.backupRestoreJobs(ctx, b, uid)
			}
			backup := obj{
				"filesPruned":   object(object(current["metadata"])["annotations"])[backupPrunedAnnotation] == "true",
				"filesRetiring": object(object(current["metadata"])["annotations"])[backupRetiringAnnotation] == "true",
				"uid":           uid,
				"source":        str(current, "spec.source.name", ""), "sourceKind": str(current, "spec.source.kind", ""), "mode": str(current, "spec.mode", ""),
				"pvc": str(current, "spec.pvcName", ""), "checkpoint": str(current, "status.checkpointName", ""),
				"started": str(current, "status.startTimestamp", ""), "phase": resourcePhase(r, current),
				"volumes": volumes, "conditions": conditions,
			}
			if b.ID == "backup-details" {
				if chains := c.trackedRestoreChains(ctx, r, b.Namespace, current); len(chains) != 0 {
					backup["restoreChains"] = chains
				}
			}
			result["backup"] = backup
		}
		if b.Resource == "persistentvolumeclaims" && b.ID == "resize" {
			result["capacity"] = c.pvcCapacity(ctx, current)
		}
		isFlux := (r.Kind == "HelmRelease" && strings.HasPrefix(r.Version, "helm.toolkit.fluxcd.io/")) ||
			(r.Kind == "Kustomization" && strings.HasPrefix(r.Version, "kustomize.toolkit.fluxcd.io/")) ||
			((r.Kind == "GitRepository" || r.Kind == "OCIRepository" || r.Kind == "HelmRepository") && strings.HasPrefix(r.Version, "source.toolkit.fluxcd.io/"))
		isAlertConfig := (r.Kind == "PrometheusRule" || r.Kind == "AlertmanagerConfig") && strings.HasPrefix(r.Version, "monitoring.coreos.com/")
		isSnapshot := r.Version == "snapshot.storage.k8s.io/v1" && r.Kind == "VolumeSnapshot"
		isSnapshotClass := r.Version == "snapshot.storage.k8s.io/v1" && r.Kind == "VolumeSnapshotClass"
		if isSnapshot && b.ID == "snapshot-restore" {
			info := obj{"ready": field(current, "status.readyToUse") == true, "size": str(current, "status.restoreSize", "")}
			source := str(current, "spec.source.persistentVolumeClaimName", "")
			if source != "" && len(validation.IsDNS1123Subdomain(source)) == 0 {
				claim, status := c.current(ctx, builtIn("persistentvolumeclaims"), input{Name: source, Namespace: b.Namespace})
				if status == 200 {
					info["class"] = str(claim, "spec.storageClassName", "")
					info["volumeMode"] = str(claim, "spec.volumeMode", "")
				}
			}
			result["snapshot"] = info
		}
		isEventListener := r.Kind == "EventListener" && strings.HasPrefix(r.Version, "triggers.tekton.dev/")
		if _, known := groups[b.Resource]; known || (b.ID == "form" && (isFlux || isAlertConfig || isEventListener || isSnapshot || isSnapshotClass || strings.HasPrefix(r.Version, "rbac.authorization.k8s.io/"))) {
			delete(current, "status")
			delete(object(current["metadata"]), "managedFields")
			delete(object(object(current["metadata"])["annotations"]), "kubectl.kubernetes.io/last-applied-configuration")
			result["manifest"] = current
			if b.ID == "form" || b.ID == "resize" {
				result["access"] = c.allowed(ctx, r, b, "update")
			}
		}
		isPipeline := r.Kind == "Pipeline" && strings.HasPrefix(r.Version, "tekton.dev/")
		isVM := r.Kind == "VirtualMachine" && strings.HasPrefix(r.Version, "kubevirt.io/")
		if isVM {
			result["backupTracking"] = str(current, "status.changedBlockTracking.state", "")
		}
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
				if b.ID == "namespace-form" {
					result["access"] = c.allowed(ctx, r, b, "update")
				}
			}
		}
		return 200, result
	}
	if b.Action == "update" && b.ID == "resize" && b.Resource == "persistentvolumeclaims" {
		capacity := c.pvcCapacity(ctx, current)
		if capacity["phase"] != "Bound" || capacity["expand"] != true {
			return failure(409, "이 PVC의 StorageClass가 확장을 허용하는지 확인하세요.")
		}
		previous, oldErr := quantity.ParseQuantity(str(current, "spec.resources.requests.storage", ""))
		next, newErr := quantity.ParseQuantity(str(desired, "spec.resources.requests.storage", ""))
		if oldErr != nil || newErr != nil || next.Cmp(previous) <= 0 {
			return failure(400, "현재 요청 용량보다 큰 값을 입력하세요.")
		}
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
	gitManaged := managedByGit(current)
	before := clean(current)
	if b.Action == "restart" || b.Action == "scale" || b.Action == "rollback" || b.Action == "revisions" {
		stateful := b.Resource == "statefulsets" && (b.Action == "scale" || b.Action == "restart")
		daemon := b.Resource == "daemonsets" && b.Action == "restart"
		standalone := b.Resource == "replicasets" && b.Action == "scale"
		if standalone && controllerName(current) != "" {
			return failure(409, "상위 컨트롤러에서 복제본을 조정하세요.")
		}
		if b.Resource != "deployments" && !stateful && !daemon && !standalone {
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
			if b.ExpectedReplicas != nil && int64(*b.ExpectedReplicas) != num(current, "spec.replicas", 1) {
				return failure(409, "복제본 수가 변경됐습니다. 새로고침 후 다시 시도하세요.")
			}
			spec["replicas"] = *b.Replicas
		case "restart":
			if str(spec, "updateStrategy.type", "") == "OnDelete" {
				return failure(409, "OnDelete 전략에서는 템플릿을 변경해도 Pod가 자동 재시작되지 않습니다.")
			}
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
	risk := ""
	after := ""
	if p.method != "DELETE" {
		dry, st := p.send(ctx, c, true)
		if st != 200 {
			return upstream(st)
		}
		after = clean(dry)
		if (r.Kind == "HorizontalPodAutoscaler" && r.Version == "autoscaling/v2") || (r.Kind == "VerticalPodAutoscaler" && r.Version == "autoscaling.k8s.io/v1") {
			risk = c.scaleRisk(ctx, b.Namespace, dry)
		}
	}
	riskEN := risk
	if gitManaged {
		riskEN = strings.TrimSpace(riskEN + " GitOps markers detected. Direct changes may be reverted during synchronization.")
		risk = strings.TrimSpace(risk + " GitOps 관리 표시가 있습니다. 직접 변경하면 다음 동기화에서 되돌아갈 수 있습니다.")
	}
	if p.method == "DELETE" {
		ko, en := c.deletionImpact(ctx, r, b)
		risk = strings.TrimSpace(risk + " " + ko)
		riskEN = strings.TrimSpace(riskEN + " " + en)
	}
	issued = e.save(p)
	if issued == "" {
		return upstream(429)
	}
	return 200, obj{"ticket": issued, "before": before, "after": after, "name": b.Name, "scaleRisk": risk, "scaleRiskEn": riskEN}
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
