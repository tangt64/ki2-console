package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"go.yaml.in/yaml/v3"
	"k8s.io/apimachinery/pkg/util/version"
)

var helmIndexFilename = regexp.MustCompile(`^index(?:-[0-9a-f]{64})?\.yaml$`)

func (c cluster) helmRepositoryCharts(ctx context.Context, b input) (int, obj) {
	if !namespaces.MatchString(b.Namespace) || !namespaces.MatchString(b.Name) || len(b.Input) > 128 {
		return upstream(400)
	}
	r, status := c.resolve(ctx, b.Resource)
	if status != 200 {
		return upstream(status)
	}
	if r.Kind != "HelmRepository" || !r.Namespaced || !strings.HasPrefix(r.Version, "source.toolkit.fluxcd.io/") {
		return upstream(400)
	}
	repo, status := c.current(ctx, r, b)
	if status != 200 {
		return upstream(status)
	}
	if str(repo, "spec.type", "default") == "oci" {
		return c.zotHelmChartVersions(ctx, str(repo, "spec.url", ""), strings.TrimSpace(b.Input))
	}
	directory := "helmrepository/" + b.Namespace + "/" + b.Name + "/"
	file, expectedDirectory := strings.CutPrefix(str(repo, "status.artifact.path", ""), directory)
	digest := str(repo, "status.artifact.digest", "")
	if !expectedDirectory || !helmIndexFilename.MatchString(file) || !ociDigest.MatchString(digest) {
		return failure(404, "Flux가 아직 저장소 인덱스를 준비하지 않았습니다.")
	}
	namespace := env("KI2_FLUX_SOURCE_NAMESPACE", "flux-system")
	service := env("KI2_FLUX_SOURCE_SERVICE", "source-controller")
	if !namespaces.MatchString(namespace) || !namespaces.MatchString(service) {
		return upstream(502)
	}
	path := "/api/v1/namespaces/" + namespace + "/services/http:" + service + ":http/proxy/" + directory + file
	req, err := http.NewRequestWithContext(ctx, "GET", c.host+path, nil)
	if err != nil {
		return upstream(502)
	}
	res, err := c.h.Do(req)
	if err != nil {
		return upstream(502)
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 200:
	case 401, 403, 404, 429:
		return upstream(res.StatusCode)
	default:
		return upstream(502)
	}
	raw, err := io.ReadAll(http.MaxBytesReader(nil, res.Body, 24<<20))
	if err != nil || fmt.Sprintf("sha256:%x", sha256.Sum256(raw)) != digest {
		return failure(502, "Flux 인덱스의 크기나 다이제스트를 확인하세요.")
	}
	return searchHelmIndex(raw, strings.ToLower(strings.TrimSpace(b.Input)))
}

func (c cluster) zotHelmChartVersions(ctx context.Context, rawURL, chart string) (int, obj) {
	namespace, service, port, status := registryEndpoint()
	base, err := url.Parse(rawURL)
	if status != 200 || err != nil || base.Scheme != "oci" || base.User != nil || base.RawQuery != "" || base.Fragment != "" {
		return failure(422, "구성된 Zot 저장소에서만 OCI 검색을 지원합니다. 차트 이름과 버전을 직접 입력할 수 있습니다.")
	}
	host := service + "." + namespace
	if base.Port() != port || (base.Hostname() != host && base.Hostname() != host+".svc" && base.Hostname() != host+".svc.cluster.local") {
		return failure(422, "구성된 Zot 서비스와 일치하지 않습니다. 차트 이름과 버전을 직접 입력할 수 있습니다.")
	}
	if chart == "" {
		return 200, obj{"items": []obj{}, "hint": "OCI 차트 이름을 정확히 입력하세요."}
	}
	if !repositorySegment.MatchString(chart) {
		return failure(400, "OCI 차트 이름을 확인하세요.")
	}
	repository := strings.TrimPrefix(strings.TrimSuffix(base.Path, "/")+"/"+chart, "/")
	if len(repository) > 255 {
		return upstream(400)
	}
	for _, part := range strings.Split(repository, "/") {
		if !repositorySegment.MatchString(part) {
			return upstream(400)
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	path := registryPath(namespace, service, port) + repository
	data, status := c.call(ctx, "GET", path+"/tags/list?n=100", nil)
	if status == 404 {
		return 200, obj{"items": []obj{}, "hint": "일치하는 OCI 차트가 없습니다."}
	}
	if status != 200 {
		return upstream(status)
	}
	type candidate struct {
		tag, display string
		version      *version.Version
	}
	var candidates []candidate
	raw := array(data, "tags")
	for _, entry := range raw[:min(100, len(raw))] {
		tag, _ := entry.(string)
		if !registryTag.MatchString(tag) {
			continue
		}
		label := strings.Replace(tag, "_", "+", 1)
		if v, err := version.ParseSemantic(label); err == nil {
			candidates = append(candidates, candidate{tag, label, v})
		}
	}
	slices.SortStableFunc(candidates, func(a, b candidate) int {
		if a.version.LessThan(b.version) {
			return 1
		}
		if b.version.LessThan(a.version) {
			return -1
		}
		return strings.Compare(a.display, b.display)
	})
	const limit = 12
	versions := []string{}
	for _, v := range candidates[:min(limit, len(candidates))] {
		manifest, _, _, status := c.registryManifest(ctx, path, v.tag)
		if status == 404 {
			continue
		}
		if status != 200 {
			return upstream(status)
		}
		if str(manifest, "config.mediaType", "") != "application/vnd.cncf.helm.config.v1+json" {
			continue
		}
		for _, layer := range array(manifest, "layers") {
			if str(object(layer), "mediaType", "") == "application/vnd.cncf.helm.chart.content.v1.tar+gzip" {
				versions = append(versions, v.display)
				break
			}
		}
	}
	items := []obj{}
	if len(versions) > 0 {
		items = append(items, obj{"name": chart, "versions": versions})
	}
	return 200, obj{"items": items, "partial": len(raw) >= 100 || len(candidates) > limit}
}

func searchHelmIndex(raw []byte, query string) (int, obj) {
	var index struct {
		APIVersion string `yaml:"apiVersion"`
		Entries    map[string][]struct {
			Version     string `yaml:"version"`
			Description string `yaml:"description"`
		} `yaml:"entries"`
	}
	if yaml.Unmarshal(raw, &index) != nil || index.APIVersion != "v1" || index.Entries == nil {
		return failure(502, "Flux가 수집한 Helm 인덱스를 읽지 못했습니다.")
	}
	names := make([]string, 0, len(index.Entries))
	for name, entries := range index.Entries {
		if len(name) > 128 || len(entries) == 0 || !(strings.Contains(strings.ToLower(name), query) ||
			strings.Contains(strings.ToLower(entries[0].Description), query)) {
			continue
		}
		names = append(names, name)
	}
	sort.Strings(names)
	items := make([]obj, 0, min(100, len(names)))
	for _, name := range names[:min(100, len(names))] {
		entries := index.Entries[name]
		versions := make([]string, 0, min(40, len(entries)))
		seen := map[string]bool{}
		for _, entry := range entries {
			if entry.Version == "" || len(entry.Version) > 128 || seen[entry.Version] {
				continue
			}
			seen[entry.Version] = true
			versions = append(versions, entry.Version)
			if len(versions) == 40 {
				break
			}
		}
		items = append(items, obj{"name": name, "versions": versions})
	}
	return 200, obj{"items": items, "partial": len(names) > 100}
}
