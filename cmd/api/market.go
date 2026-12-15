package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"helm.sh/helm/v4/pkg/chart"
	"helm.sh/helm/v4/pkg/chart/loader"
	"helm.sh/helm/v4/pkg/chart/loader/archive"
	v2loader "helm.sh/helm/v4/pkg/chart/v2/loader"
	kyaml "k8s.io/apimachinery/pkg/util/yaml"
	"k8s.io/client-go/rest"
	"sigs.k8s.io/yaml"
)

//go:embed market.json
var marketLock []byte

type marketPackage struct {
	ID      string `json:"id"`
	URL     string `json:"url"`
	Version string `json:"version"`
	Digest  string `json:"sha256"`
}

var marketIndex map[string][]marketPackage
var marketNamespace = map[string]string{"tekton": "tekton-operator", "flux": "flux-system", "local-path-provisioner": "local-path-storage", "cdi": "cdi", "kubevirt": "kubevirt"}

func init() {
	if err := json.Unmarshal(marketLock, &marketIndex); err != nil {
		panic(err)
	}
}
func marketFind(id string) (string, marketPackage, bool) {
	if strings.HasPrefix(id, "market-") {
		for k, vs := range marketIndex {
			for _, v := range vs {
				if v.ID == id {
					return k, v, true
				}
			}
		}
	}
	return "", marketPackage{}, false
}
func loadMarket(ctx context.Context, key string, p marketPackage) (chart.Charter, error) {
	target := p.URL
	if mirror := os.Getenv("KI2_MARKET_MIRROR"); mirror != "" {
		u, e := url.Parse(mirror)
		if e != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
			return nil, errors.New("invalid mirror")
		}
		target = u.JoinPath(p.Digest).String()
	}
	req, e := http.NewRequestWithContext(ctx, "GET", target, nil)
	if e != nil {
		return nil, e
	}
	client := http.Client{Timeout: 30 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) != 1 || via[0].URL.Host != "github.com" || r.URL.Host != "release-assets.githubusercontent.com" || r.URL.Scheme != "https" || r.URL.User != nil {
			return http.ErrUseLastResponse
		}
		return nil
	}}
	resp, e := client.Do(req)
	if e != nil {
		return nil, e
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, errors.New("market download")
	}
	raw, e := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if e != nil {
		return nil, e
	}
	return marketParse(key, p, raw)
}
func marketParse(key string, p marketPackage, raw []byte) (chart.Charter, error) {
	if fmt.Sprintf("%x", sha256.Sum256(raw)) != p.Digest {
		return nil, errors.New("market digest mismatch")
	}
	if strings.HasSuffix(p.URL, ".tgz") {
		return loader.LoadArchive(bytes.NewReader(raw))
	}
	// Keep CRDs outside the templates so Helm installs them before the controllers.
	files := []*archive.BufferedFile{{Name: "Chart.yaml", Data: []byte("apiVersion: v2\nname: " + key + "\nversion: " + strings.TrimPrefix(p.Version, "v") + "\n")}}
	docs := kyaml.NewYAMLReader(bufio.NewReader(bytes.NewReader(raw)))
	for n := 0; ; n++ {
		b, e := docs.Read()
		if e == io.EOF {
			break
		}
		if e != nil {
			return nil, e
		}
		var m obj
		if e = yaml.Unmarshal(b, &m); e != nil {
			return nil, e
		}
		kind := str(m, "kind", "")
		if kind == "" || kind == "Namespace" {
			continue
		}
		// The release owns TektonConfig. Avoid racing the operator's automatic "all" profile.
		if key == "tekton" && kind == "ConfigMap" && str(m, "metadata.name", "") == "tekton-config-defaults" {
			defaults := object(m["data"])
			if defaults == nil {
				return nil, errors.New("invalid Tekton defaults")
			}
			defaults["AUTOINSTALL_COMPONENTS"] = "false"
			b, e = yaml.Marshal(m)
			if e != nil {
				return nil, e
			}
		}
		path := fmt.Sprintf("resources/%03d.yaml", n)
		if kind == "CustomResourceDefinition" {
			path = "crds/" + path
		} else {
			files = append(files, &archive.BufferedFile{Name: "templates/" + path, Data: []byte(`{{ .Files.Get "` + path + `" }}`)})
		}
		files = append(files, &archive.BufferedFile{Name: path, Data: b})
	}
	if instance := marketInstances[key]; instance != "" {
		files = append(files, &archive.BufferedFile{Name: "templates/instance.yaml", Data: []byte(instance)})
	}
	return v2loader.LoadFiles(files)
}

var marketInstances = map[string]string{
	"tekton": `apiVersion: operator.tekton.dev/v1alpha1
kind: TektonConfig
metadata:
  name: config
spec:
  profile: {{ default "lite" .Values.profile | quote }}
  targetNamespace: tekton-pipelines
  {{- if not .Release.IsUpgrade }}
  pruner:
    disabled: true
  {{- end }}
`,
	"kubevirt": `apiVersion: kubevirt.io/v1
kind: KubeVirt
metadata:
  name: kubevirt
  namespace: kubevirt
spec:
  imagePullPolicy: IfNotPresent
`,
	"cdi": `apiVersion: cdi.kubevirt.io/v1beta1
kind: CDI
metadata:
  name: cdi
spec: {}
`,
}

func marketReview(ctx context.Context, cfg *rest.Config, b input) (int, string) {
	if cfg == nil {
		return 503, "클러스터 연결 설정 없음"
	}
	c, e := connect(cfg)
	if e != nil {
		return 502, "클러스터 연결 실패"
	}
	_, status := c.call(ctx, "GET", "/api/v1/namespaces/"+b.Namespace, nil)
	if status != 200 && status != 404 && status != 403 {
		return 502, "네임스페이스 상태 확인 실패"
	}
	can := func(ns, resource, verb string) bool {
		v, code := c.call(ctx, "POST", "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", wire(obj{"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": obj{"resourceAttributes": obj{"namespace": ns, "resource": resource, "verb": verb}}}))
		return code == 200 && field(v, "status.allowed") == true && field(v, "status.denied") != true && str(v, "status.evaluationError", "") == ""
	}
	if status == 404 && !can("", "namespaces", "create") {
		return 403, "대상 네임스페이스 생성 권한이 없습니다."
	}
	storage := env("KI2_HELM_DRIVER", "secret") + "s"
	for _, verb := range []string{"list", "create", "update"} {
		if !can(b.Namespace, storage, verb) {
			return 403, "Helm 릴리스 저장 권한을 확인하세요."
		}
	}
	return 200, ""
}
