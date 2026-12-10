package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"helm.sh/helm/v4/pkg/action"
	"helm.sh/helm/v4/pkg/chart"
	"helm.sh/helm/v4/pkg/chart/loader"
	helmkube "helm.sh/helm/v4/pkg/kube"
	"helm.sh/helm/v4/pkg/release"
	"helm.sh/helm/v4/pkg/storage/driver"
	"k8s.io/apimachinery/pkg/api/meta"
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
	return clientcmd.NewNonInteractiveClientConfig(api.Config{CurrentContext: "ki2", Clusters: map[string]*api.Cluster{"cluster": {Server: c.Host, CertificateAuthorityData: c.CAData}}, AuthInfos: map[string]*api.AuthInfo{"actor": {Token: c.BearerToken, ClientCertificateData: c.CertData, ClientKeyData: c.KeyData, Impersonate: c.Impersonate.UserName}}, Contexts: map[string]*api.Context{"ki2": {Cluster: "cluster", AuthInfo: "actor", Namespace: g.ns}}}, "ki2", &clientcmd.ConfigOverrides{}, nil)
}
func sdk(cfg *rest.Config, ns string) (*action.Configuration, error) {
	if cfg == nil || !origin(cfg.Host) || !namespaces.MatchString(ns) {
		return nil, errors.New("invalid target")
	}
	c := rest.CopyConfig(cfg)
	c.Timeout = 190 * time.Second
	driverName := env("KI2_HELM_DRIVER", "secret")
	if driverName != "configmap" && driverName != "secret" {
		return nil, errors.New("invalid driver")
	}
	a := action.NewConfiguration()
	return a, a.Init(getter{c, ns}, ns, driverName)
}
func catalogDir() string { return env("KI2_CATALOG_DIR", "server/catalog") }
func loadChart(id string) (chart.Charter, error) {
	if !namespaces.MatchString(id) {
		return nil, errors.New("chart id")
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
		return nil, err
	}
	return loader.Load(path)
}
func catalog() (int, obj) {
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
		ch, err := loadChart(d.Name())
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
		out = append(out, obj{"id": d.Name(), "name": a.Name(), "version": meta["version"], "description": meta["description"], "values": string(values)})
	}
	return 200, obj{"charts": out}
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
		out = append(out, obj{"name": r.Name(), "revision": r.Version(), "status": r.Status(), "chart": fmt.Sprint(c.Name(), "-", c.MetadataAsMap()["version"])})
	}
	return 200, obj{"items": out}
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
func renderChart(a *action.Configuration, ch chart.Charter, b input, values obj) (string, error) {
	i := action.NewInstall(a)
	i.ReleaseName = b.Name
	i.Namespace = b.Namespace
	i.DryRunStrategy = action.DryRunClient
	i.IsUpgrade = b.Action == "upgrade"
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
		i.CreateNamespace = bootstrap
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
		return catalog()
	}
	if !namespaces.MatchString(b.Namespace) || b.Action != "releases" && (!namespaces.MatchString(b.Name) || len(b.Name) > 53) {
		return upstream(400)
	}
	cfg, _ := ctx.Value(sdkKey{}).(*rest.Config)
	a, err := sdk(cfg, b.Namespace)
	if err != nil {
		return upstream(502)
	}
	if b.Action == "releases" || b.Action == "history" {
		return releaseInfo(a, b)
	}
	before, after, rev := "", "", ""
	if b.Action != "install" {
		current, err := getRelease(a, b.Name, 0)
		if err != nil {
			return helmErr(err)
		}
		before = current.Manifest()
		rev = strconv.Itoa(current.Version()) + ":" + hash(before)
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
		ch, err = loadChart(b.Chart)
		if err != nil {
			return upstream(400)
		}
		after, err = renderChart(action.NewConfiguration(), ch, b, values)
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
		return 200, obj{"ticket": id, "before": before, "after": after, "name": b.Name}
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
		_, err = u.Run(b.Name)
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
