package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"helm.sh/helm/v4/pkg/registry"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"helm.sh/helm/v4/pkg/action"
	"helm.sh/helm/v4/pkg/chart"
	"helm.sh/helm/v4/pkg/chart/common"
	"helm.sh/helm/v4/pkg/chart/loader"
	chartv2 "helm.sh/helm/v4/pkg/chart/v2"
	helmkube "helm.sh/helm/v4/pkg/kube"
	"helm.sh/helm/v4/pkg/release"
	"helm.sh/helm/v4/pkg/storage/driver"
	"k8s.io/apimachinery/pkg/api/meta"
	kubeyaml "k8s.io/apimachinery/pkg/util/yaml"
	"k8s.io/client-go/discovery"
	"k8s.io/client-go/discovery/cached/memory"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/restmapper"
	"k8s.io/client-go/tools/clientcmd"
	api "k8s.io/client-go/tools/clientcmd/api"
	"sigs.k8s.io/yaml"
)

// Match the Helm CLI field manager when adopting a CLI-managed release.
// Set once before serving requests. Never force ownership from other controllers.
func init() { helmkube.ManagedFieldsManager = "helm" }

type sdkKey struct{}
type getter struct {
	cfg *rest.Config
	ns  string
}

func (g getter) ToRESTConfig() (*rest.Config, error) { return rest.CopyConfig(g.cfg), nil }
func (g getter) ToDiscoveryClient() (discovery.CachedDiscoveryInterface, error) {
	d, err := discovery.NewDiscoveryClientForConfig(g.cfg)
	if err != nil {
		return nil, err
	}
	return memory.NewMemCacheClient(d), nil
}
func (g getter) ToRESTMapper() (meta.RESTMapper, error) {
	d, err := g.ToDiscoveryClient()
	if err != nil {
		return nil, err
	}
	return restmapper.NewDeferredDiscoveryRESTMapper(d), nil
}
func (g getter) ToRawKubeConfigLoader() clientcmd.ClientConfig {
	c := g.cfg
	return clientcmd.NewNonInteractiveClientConfig(api.Config{CurrentContext: "ki2", Clusters: map[string]*api.Cluster{"cluster": {Server: c.Host, CertificateAuthorityData: c.CAData}}, AuthInfos: map[string]*api.AuthInfo{"actor": {Token: c.BearerToken, ClientCertificateData: c.CertData, ClientKeyData: c.KeyData, Impersonate: c.Impersonate.UserName, ImpersonateGroups: c.Impersonate.Groups}}, Contexts: map[string]*api.Context{"ki2": {Cluster: "cluster", AuthInfo: "actor", Namespace: g.ns}}}, "ki2", &clientcmd.ConfigOverrides{}, nil)
}
func sdk(cfg *rest.Config, ns string, outputs ...*helmOutput) (*action.Configuration, error) {
	if cfg == nil || !origin(cfg.Host) || (ns != "" && !namespaces.MatchString(ns)) {
		return nil, errors.New("invalid target")
	}
	c := rest.CopyConfig(cfg)
	c.Timeout = 190 * time.Second
	driverName := env("KI2_HELM_DRIVER", "secret")
	if driverName != "configmap" && driverName != "secret" {
		return nil, errors.New("invalid driver")
	}
	a := action.NewConfiguration()
	if len(outputs) > 0 && outputs[0] != nil {
		h := outputs[0]
		a = action.NewConfiguration(action.ConfigurationSetLogger(h))
		c.Wrap(func(next http.RoundTripper) http.RoundTripper { return helmTransport{next, h} })
	}
	return a, a.Init(getter{c, ns}, ns, driverName)
}

var ociDigest = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)

func ociCatalogRefs() map[string]string {
	raw := os.Getenv("KI2_HELM_OCI_CATALOG")
	if raw == "" || len(raw) > 16384 {
		return nil
	}
	out := map[string]string{}
	if json.Unmarshal([]byte(raw), &out) != nil || len(out) > 8 {
		return nil
	}
	return out
}

// Helm Pull does not accept the caller context. Bind its HTTP requests to it.
type catalogOCITransport struct {
	ctx context.Context
	http.RoundTripper
}

func (t catalogOCITransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return t.RoundTripper.RoundTrip(r.WithContext(t.ctx))
}

func fetchOCIChart(ctx context.Context, ref string) (chart.Charter, error) {
	location, err := url.Parse(ref)
	if err != nil || location.Scheme != "oci" || location.Hostname() == "" || location.User != nil || location.RawQuery != "" || location.Fragment != "" {
		return nil, errors.New("invalid OCI chart reference")
	}
	_, digest, ok := strings.Cut(location.Path, "@")
	if !ok || !ociDigest.MatchString(digest) {
		return nil, errors.New("OCI chart must be pinned by digest")
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	defer transport.CloseIdleConnections()
	allowedCDN := map[string]string{"ghcr.io": "pkg-containers.githubusercontent.com", "quay.io": "cdn01.quay.io"}[location.Hostname()]
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	httpClient := &http.Client{Transport: catalogOCITransport{ctx, limited{transport}}, Timeout: 8 * time.Second, CheckRedirect: func(next *http.Request, previous []*http.Request) error {
		if allowedCDN == "" || len(previous) != 1 || previous[0].URL.Hostname() != location.Hostname() ||
			next.URL.Scheme != "https" || next.URL.Hostname() != allowedCDN || next.URL.User != nil ||
			(next.URL.Port() != "" && next.URL.Port() != "443") ||
			(next.Method != "GET" && next.Method != "HEAD") || !strings.Contains(previous[0].URL.Path, "/blobs/sha256:") {
			return http.ErrUseLastResponse
		}
		next.Header.Del("Authorization")
		next.Header.Del("Cookie")
		return nil
	}}
	options := []registry.ClientOption{registry.ClientOptHTTPClient(httpClient)}
	if file := os.Getenv("KI2_HELM_OCI_AUTH_FILE"); file != "" {
		options = append(options, registry.ClientOptCredentialsFile(file))
	}
	if location.Hostname() == "127.0.0.1" && os.Getenv("KI2_HELM_OCI_LOOPBACK_HTTP") == "true" {
		options = append(options, registry.ClientOptPlainHTTP())
	}
	client, err := registry.NewClient(options...)
	if err != nil {
		return nil, err
	}
	result, err := client.Pull(strings.TrimPrefix(ref, "oci://"))
	if err != nil {
		return nil, err
	}
	if result.Chart == nil || result.Manifest == nil || result.Manifest.Digest != digest || len(result.Chart.Data) > 8<<20 {
		return nil, errors.New("invalid OCI chart data")
	}
	return loader.LoadArchive(bytes.NewReader(result.Chart.Data))
}

const metalLBArchive = "https://github.com/metallb/metallb/releases/download/metallb-chart-0.16.2/metallb-0.16.2.tgz"
const metalLBArchiveSHA256 = "96667a810bdf9b9d1e6d320af16a4e66c63ba56301bc21005e645cd7a1c298a4"

func fetchMetalLBChart(ctx context.Context) (chart.Charter, error) {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: limited{transport}, Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, previous []*http.Request) error {
			if len(previous) != 1 || req.URL.Scheme != "https" || req.URL.Host != "release-assets.githubusercontent.com" || req.URL.User != nil {
				return http.ErrUseLastResponse
			}
			return nil
		},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, metalLBArchive, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("MetalLB chart download failed")
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if fmt.Sprintf("%x", sha256.Sum256(data)) != metalLBArchiveSHA256 {
		return nil, errors.New("MetalLB chart digest mismatch")
	}
	return loader.LoadArchive(bytes.NewReader(data))
}

func catalogDir() string { return env("KI2_CATALOG_DIR", "server/catalog") }
func loadChart(ctx context.Context, id string) (chart.Charter, error) {
	if !namespaces.MatchString(id) {
		return nil, errors.New("chart id")
	}
	if key, item, ok := marketFind(id); ok {
		return loadMarket(ctx, key, item)
	}
	path := filepath.Join(catalogDir(), id)
	err := filepath.WalkDir(path, func(_ string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if d.Type()&os.ModeSymlink != 0 {
			return errors.New("symlink")
		}
		return nil
	})
	if err != nil {
		if os.IsNotExist(err) {
			if ref := ociCatalogRefs()[id]; ref != "" {
				return fetchOCIChart(ctx, ref)
			}
			if id == "metallb" && os.Getenv("KI2_HELM_METALLB_ENABLED") == "true" {
				return fetchMetalLBChart(ctx)
			}
		}
		return nil, err
	}
	loaded, err := loader.Load(path)
	if err != nil || id != "vm-schedule" {
		return loaded, err
	}
	scheduleChart, ok := loaded.(*chartv2.Chart)
	if !ok {
		return nil, errors.New("invalid VM schedule chart")
	}
	if len(scheduleChart.Templates) == 0 {
		template, err := os.ReadFile(filepath.Join(catalogDir(), "..", "..", "deploy", "helm", "ki2-console", "templates", "snapshot-schedules.yaml"))
		if err != nil {
			return nil, err
		}
		scheduleChart.Templates = []*common.File{{Name: "templates/snapshot-schedules.yaml", Data: template}}
	}
	return scheduleChart, nil
}

var catalogDownloadSlots = make(chan struct{}, 4)

func remoteCatalogEntry(ctx context.Context, id, ref string) obj {
	var ch chart.Charter
	var err error
	source := "OCI"
	if ref == "" {
		ch, err = fetchMetalLBChart(ctx)
		source = "HTTPS"
	} else {
		ch, err = fetchOCIChart(ctx, ref)
	}
	if err != nil {
		return nil
	}
	a, err := chart.NewAccessor(ch)
	if err != nil {
		return nil
	}
	values, err := yaml.Marshal(a.Values())
	if err != nil {
		return nil
	}
	meta := a.MetadataAsMap()
	return obj{"id": id, "name": a.Name(), "version": meta["Version"], "description": meta["Description"], "values": string(values), "source": source}
}

func catalog(ctx context.Context) (int, obj) {
	dir := catalogDir()
	items, err := os.ReadDir(dir)
	if err != nil {
		return upstream(502)
	}
	out := []obj{}
	for _, d := range items {
		if !d.IsDir() || !namespaces.MatchString(d.Name()) {
			continue
		}
		ch, err := loadChart(ctx, d.Name())
		if err != nil {
			return upstream(422)
		}
		a, err := chart.NewAccessor(ch)
		if err != nil {
			return upstream(422)
		}
		meta := a.MetadataAsMap()
		values, err := os.ReadFile(filepath.Join(dir, d.Name(), "values.yaml"))
		if err != nil {
			return upstream(422)
		}
		out = append(out, obj{"id": d.Name(), "name": a.Name(), "version": meta["Version"], "description": meta["Description"], "values": string(values)})
	}
	refs := ociCatalogRefs()
	keys := make([]string, 0, len(refs))
	for id, ref := range refs {
		if ref != "" {
			keys = append(keys, id)
		}
	}
	sort.Strings(keys)
	if refs["metallb"] == "" && os.Getenv("KI2_HELM_METALLB_ENABLED") == "true" {
		keys = append(keys, "metallb")
	}

	// Download independently, then publish in catalog order.
	remote := make([]obj, len(keys))
	var downloads sync.WaitGroup
	for i, id := range keys {
		if !namespaces.MatchString(id) {
			continue
		}
		if _, err := os.Lstat(filepath.Join(dir, id)); !os.IsNotExist(err) {
			continue
		}
		select {
		case catalogDownloadSlots <- struct{}{}:
		case <-ctx.Done():
			downloads.Wait()
			return upstream(504)
		}
		downloads.Go(func() {
			defer func() { <-catalogDownloadSlots }()
			remote[i] = remoteCatalogEntry(ctx, id, refs[id])
		})
	}
	downloads.Wait()
	if ctx.Err() != nil {
		return upstream(504)
	}
	for _, entry := range remote {
		if entry != nil {
			out = append(out, entry)
		}
	}
	return 200, obj{"charts": out, "market": marketIndex, "mirror": os.Getenv("KI2_MARKET_MIRROR") != ""}
}
func helmAction(s string) bool {
	switch s {
	case "catalog", "releases", "history", "install", "upgrade", "uninstall", "helmRollback":
		return true
	}
	return false
}
func releaseInfo(a *action.Configuration, b input) (int, obj) {
	var rows []release.Releaser
	var err error
	if b.Action == "history" {
		h := action.NewHistory(a)
		h.Max = 256
		rows, err = h.Run(b.Name)
	} else {
		l := action.NewList(a)
		l.AllNamespaces = b.Namespace == ""
		l.Limit = 1000
		rows, err = l.Run()
	}
	if err != nil {
		return helmErr(err)
	}
	out := []obj{}
	for _, x := range rows {
		r, err := release.NewAccessor(x)
		if err != nil {
			return upstream(502)
		}
		c, err := chart.NewAccessor(r.Chart())
		if err != nil {
			return upstream(502)
		}
		out = append(out, obj{"namespace": r.Namespace(), "chartName": c.Name(), "name": r.Name(), "revision": r.Version(), "status": r.Status(), "chart": fmt.Sprint(c.Name(), "-", c.MetadataAsMap()["Version"])})
	}
	return 200, obj{"items": out, "truncated": b.Action == "releases" && len(rows) >= 1000}
}
func uninstallAction(a *action.Configuration) *action.Uninstall {
	u := action.NewUninstall(a)
	u.Timeout = 3 * time.Minute
	u.WaitStrategy = helmkube.LegacyStrategy
	return u
}
func helmErr(err error) (int, obj) {
	if errors.Is(err, driver.ErrReleaseNotFound) {
		return upstream(404)
	}
	s := strings.ToLower(err.Error())
	if strings.Contains(s, "forbidden") || strings.Contains(s, "unauthorized") {
		return upstream(403)
	}
	return failure(422, "Helm 작업에 실패했습니다. 차트와 권한, 릴리스 상태를 확인하세요.")
}
func getRelease(a *action.Configuration, name string, version int) (release.Accessor, error) {
	g := action.NewGet(a)
	g.Version = version
	rel, err := g.Run(name)
	if err != nil {
		return nil, err
	}
	return release.NewAccessor(rel)
}

// Redact only the display. Confirmation still compares the original manifest.
func helmPreview(manifest string) string {
	reader := kubeyaml.NewYAMLReader(bufio.NewReader(strings.NewReader(manifest)))
	var documents []string
	for {
		raw, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			documents = append(documents, "# 미리보기에서 해석할 수 없는 YAML을 숨겼습니다.")
			break
		}
		var resource obj
		if yaml.UnmarshalStrict(raw, &resource) != nil {
			documents = append(documents, "# 미리보기에서 해석할 수 없는 YAML을 숨겼습니다.")
			continue
		}
		if redactHelmSecret(resource) {
			raw, err = yaml.Marshal(resource)
			if err != nil {
				documents = append(documents, "# 미리보기에서 Secret이 포함된 YAML을 숨겼습니다.")
				continue
			}
		}
		if text := strings.TrimSpace(string(raw)); text != "" {
			documents = append(documents, text)
		}
	}
	return strings.Join(documents, "\n---\n")
}

func redactHelmSecret(resource obj) bool {
	kind := str(resource, "kind", "")
	if strings.EqualFold(kind, "Secret") {
		redacted := obj{"apiVersion": resource["apiVersion"], "kind": resource["kind"]}
		meta := object(resource["metadata"])
		redacted["metadata"] = obj{"name": meta["name"]}
		if ns := meta["namespace"]; ns != nil {
			object(redacted["metadata"])["namespace"] = ns
		}
		if secretType := resource["type"]; secretType != nil {
			redacted["type"] = secretType
		}
		for _, key := range []string{"data", "stringData"} {
			if entries := object(resource[key]); len(entries) > 0 {
				masked := obj{}
				for name := range entries {
					masked[name] = "[redacted]"
				}
				redacted[key] = masked
			}
		}
		clear(resource)
		for key, value := range redacted {
			resource[key] = value
		}
		return true
	}
	masked := false
	if strings.HasSuffix(kind, "List") {
		for _, item := range array(resource, "items") {
			masked = redactHelmSecret(object(item)) || masked
		}
	}
	return masked
}

func renderChart(a *action.Configuration, ch chart.Charter, b input, values obj) (string, error) {
	i := action.NewInstall(action.NewConfiguration())
	if a.RESTClientGetter != nil {
		client, err := a.RESTClientGetter.ToDiscoveryClient()
		if err != nil {
			return "", err
		}
		version, err := client.ServerVersion()
		if err != nil {
			return "", err
		}
		i.KubeVersion = &common.KubeVersion{Version: version.GitVersion, Major: version.Major, Minor: version.Minor}
		versions, err := action.GetVersionSet(client)
		if err != nil && !discovery.IsGroupDiscoveryFailedError(err) {
			return "", err
		}
		i.APIVersions = versions
	}
	i.ReleaseName = b.Name
	i.Namespace = b.Namespace
	i.DryRunStrategy = action.DryRunClient
	i.IsUpgrade = b.Action == "upgrade"
	i.IncludeCRDs = b.Action == "install"
	i.DisableOpenAPIValidation = true
	result, err := i.Run(ch, values)
	if err != nil {
		return "", err
	}
	info, err := release.NewAccessor(result)
	if err != nil {
		return "", err
	}
	return info.Manifest(), nil
}
func deployChart(ctx context.Context, a *action.Configuration, b input, ch chart.Charter, values obj, bootstrap bool) error {
	if b.Action == "install" {
		i := action.NewInstall(a)
		i.Namespace = b.Namespace
		i.ReleaseName = b.Name
		_, _, market := marketFind(b.Chart)
		i.CreateNamespace = bootstrap || market
		i.RollbackOnFailure = bootstrap
		i.WaitStrategy = helmkube.LegacyStrategy
		i.Timeout = 3 * time.Minute
		_, err := i.RunWithContext(ctx, ch, values)
		return err
	}
	u := action.NewUpgrade(a)
	u.Namespace = b.Namespace
	// Provisioning only supplies a subset of chart values. Preserve existing
	// operator-managed settings while accepting new chart defaults.
	u.ResetValues = !bootstrap
	u.ResetThenReuseValues = bootstrap
	u.RollbackOnFailure = bootstrap
	u.Timeout = 3 * time.Minute
	u.WaitStrategy = helmkube.LegacyStrategy
	if bootstrap {
		u.MaxHistory = 3
	}
	_, err := u.RunWithContext(ctx, b.Name, ch, values)
	return err
}
func (e *engine) helm(ctx context.Context, actor string, b input, approved *change) (int, obj) {
	if b.Action == "catalog" {
		return catalog(ctx)
	}
	allReleases := b.Action == "releases" && b.Namespace == ""
	if !allReleases && !namespaces.MatchString(b.Namespace) {
		return upstream(400)
	}
	if b.Action != "releases" && (!namespaces.MatchString(b.Name) || len(b.Name) > 53) {
		return upstream(400)
	}
	cfg, _ := ctx.Value(sdkKey{}).(*rest.Config)
	h, _ := ctx.Value(helmOutputKey{}).(*helmOutput)
	a, err := sdk(cfg, b.Namespace, h)
	if err != nil {
		return upstream(502)
	}
	if b.Action == "releases" || b.Action == "history" {
		return releaseInfo(a, b)
	}
	var storage string
	var cleanup *tkCleanup
	before, after, rev := "", "", ""
	if b.Action != "install" {
		current, err := getRelease(a, b.Name, 0)
		if err != nil {
			return helmErr(err)
		}
		before = current.Manifest()
		if b.Action == "uninstall" && b.Namespace == marketNamespace["tekton"] {
			meta, err := chart.NewAccessor(current.Chart())
			if err != nil {
				return upstream(502)
			}
			if meta.Name() == "tekton" && strings.Contains(before, "kind: TektonConfig") && strings.Contains(before, "name: tekton-operator-webhook") {
				client, err := connect(cfg)
				if err != nil {
					return upstream(502)
				}
				cleanup = &tkCleanup{client: client}
				if status := cleanup.prepare(ctx, b); status != 200 {
					return failure(status, "Tekton 삭제 권한과 웹훅·릴리스 소유권을 확인하세요.")
				}
				before = cleanup.note() + before
			}
		}
		rev = strconv.Itoa(current.Version()) + ":" + hash(before)
		if b.Action == "uninstall" {
			var identities string
			storage, identities = helmStorage(ctx, cfg, b.Namespace, current.Manifest())
			rev += hash(storage + identities)
		}
		if cleanup != nil {
			rev += hash(string(wire(cleanup.hooks)) + cleanup.namespaceUID + cleanup.serviceUID + cleanup.configUID + cleanup.targetUID)
		}
	}
	if approved != nil && rev != approved.rv {
		return upstream(409)
	}
	var ch chart.Charter
	var values obj
	var version int
	switch b.Action {
	case "install", "upgrade":
		if len(b.Values) > 524288 || yaml.UnmarshalStrict([]byte(b.Values), &values) != nil {
			return upstream(400)
		}
		if values == nil {
			values = obj{}
		}
		if key, _, ok := marketFind(b.Chart); ok {
			if key == "gitea" && str(values, "gitea.admin.existingSecret", "") == "" || key == "grafana" && str(values, "admin.existingSecret", "") == "" {
				return failure(400, "기존 관리자 인증 Secret을 지정하세요.")
			}
			if fixed := marketNamespace[key]; fixed != "" && fixed != b.Namespace {
				return failure(400, "공식 매니페스트의 네임스페이스를 확인하세요.")
			}
			if approved == nil {
				if code, msg := marketReview(ctx, cfg, b); code != 200 {
					return failure(code, msg)
				}
			}
		}
		ch, err = loadChart(ctx, b.Chart)
		if err != nil && strings.HasPrefix(b.Chart, "market-") {
			return failure(422, "배포 파일 다운로드 또는 무결성 검사 실패 · 공식 저장소와 미러 설정을 확인하세요.")
		}
		if err != nil {
			return upstream(400)
		}
		after, err = renderChart(a, ch, b, values)
		if err != nil {
			return helmErr(err)
		}
	case "helmRollback":
		version, err = strconv.Atoi(fmt.Sprint(b.Revision))
		if err != nil || version < 1 || strings.HasPrefix(rev, strconv.Itoa(version)+":") {
			return upstream(400)
		}
		target, err := getRelease(a, b.Name, version)
		if err != nil {
			return helmErr(err)
		}
		after = target.Manifest()
	case "uninstall":
	default:
		return upstream(400)
	}
	digest := hash(after)
	if approved == nil {
		id := e.save(change{actor: actor, method: "HELM", request: b, rv: rev, uid: digest, payload: []byte(b.Values)})
		if id == "" {
			return upstream(429)
		}
		return 200, obj{"ticket": id, "storage": storage, "before": helmPreview(before), "after": helmPreview(after), "name": b.Name}
	}
	if digest != approved.uid {
		return upstream(409)
	}
	if err = e.record(actor, b, "apply", 102); err != nil {
		return upstream(502)
	}
	switch b.Action {
	case "uninstall":
		u := uninstallAction(a)
		if cleanup != nil {
			if h != nil {
				h.send("Tekton · 하위 자원 및 소유 네임스페이스 정리 대기")
			}
			if status := cleanup.before(ctx); status != 200 {
				return failure(status, "Tekton 하위 자원 정리 미완료 · Operator를 유지합니다.")
			}
			u.DeletionPropagation = "foreground"
			if end, ok := ctx.Deadline(); ok {
				u.Timeout = min(u.Timeout, time.Until(end)-10*time.Second)
			}
		}
		_, err = u.Run(b.Name)
		if cleanup != nil && err == nil {
			if h != nil {
				h.send("Tekton · 서비스 종료 및 전용 웹훅 정리 확인")
			}
			if status := cleanup.after(ctx); status != 200 {
				return failure(status, "릴리스 삭제 후 Tekton 웹훅 정리 미완료 · 재설치 전에 소유권과 상태를 확인하세요.")
			}
		}
	case "helmRollback":
		r := action.NewRollback(a)
		r.Version = version
		r.Timeout = 3 * time.Minute
		r.WaitStrategy = helmkube.LegacyStrategy
		err = r.Run(b.Name)
	default:
		err = deployChart(ctx, a, b, ch, values, false)
	}
	if err != nil {
		return helmErr(err)
	}
	return 200, obj{"ok": true}
}

// This command is only available to the local provisioning process, never HTTP.
func bootstrap() error {
	var p struct {
		Server, Chart, Image, PullSecret        string
		CA, Cert, Key                           []byte
		UserID                                  int64
		AllNamespaces, ReconcileBinding, Alerts bool
	}
	if err := json.NewDecoder(io.LimitReader(os.Stdin, 1<<20)).Decode(&p); err != nil || p.UserID < 1 || !filepath.IsAbs(p.Chart) || len(p.CA) == 0 || len(p.Key) == 0 || len(p.Cert) == 0 || !strings.Contains(p.Image, "@sha256:") {
		return errors.New("invalid bootstrap")
	}
	cfg := &rest.Config{Host: p.Server, TLSClientConfig: rest.TLSClientConfig{CAData: p.CA, CertData: p.Cert, KeyData: p.Key}}
	b := input{Namespace: "ki2-system", Name: "ki2-console", Action: "upgrade"}
	a, err := sdk(cfg, b.Namespace)
	if err != nil {
		return err
	}
	ch, err := loader.Load(p.Chart)
	if err != nil {
		return err
	}
	if _, err = getRelease(a, b.Name, 0); errors.Is(err, driver.ErrReleaseNotFound) {
		b.Action = "install"
	} else if err != nil {
		return err
	}
	vals := obj{"image": p.Image, "registry": obj{"pullSecret": p.PullSecret}, "terminalLab": obj{"userId": strconv.FormatInt(p.UserID, 10), "allNamespaces": p.AllNamespaces, "reconcileBinding": p.ReconcileBinding}, "addons": obj{"alerts": p.Alerts}}
	return deployChart(context.Background(), a, b, ch, vals, true)
}
