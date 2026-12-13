package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestHelmRepositoryChartAccess(t *testing.T) {
	t.Setenv("KI2_FLUX_SOURCE_NAMESPACE", "gitops")
	t.Setenv("KI2_FLUX_SOURCE_SERVICE", "artifacts")
	const apiVersion = "source.toolkit.fluxcd.io/v1"
	const indexPath = "helmrepository/apps/sample/index.yaml"
	const index = "apiVersion: v1\nentries:\n  settings:\n    - {version: '1.2.3', description: Configuration, urls: ['https://private.example/chart.tgz']}\n    - {version: '1.2.3'}\n"
	digest := fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(index)))
	for _, tc := range []struct {
		name, path, digest                        string
		repoStatus, proxyStatus, want, proxyCalls int
	}{
		{"permitted", indexPath, digest, 200, 200, 200, 1},
		{"repository forbidden", indexPath, digest, 403, 200, 403, 0},
		{"proxy forbidden", indexPath, digest, 200, 403, 403, 1},
		{"other namespace path", "helmrepository/other/sample/index.yaml", digest, 200, 200, 404, 0},
		{"incorrect digest", indexPath, fmt.Sprintf("sha256:%064d", 0), 200, 200, 502, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			proxyCalls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				switch req.URL.Path {
				case "/apis/" + apiVersion:
					fmt.Fprintf(w, `{"groupVersion":%q,"resources":[{"name":"helmrepositories","kind":"HelmRepository","namespaced":true,"verbs":["list"]}]}`, apiVersion)
				case "/apis/" + apiVersion + "/namespaces/apps/helmrepositories/sample":
					w.WriteHeader(tc.repoStatus)
					fmt.Fprintf(w, `{"metadata":{"name":"sample","namespace":"apps","uid":"one","resourceVersion":"7"},"status":{"artifact":{"path":%q,"digest":%q}}}`, tc.path, tc.digest)
				case "/api/v1/namespaces/gitops/services/http:artifacts:http/proxy/" + indexPath:
					proxyCalls++
					w.WriteHeader(tc.proxyStatus)
					fmt.Fprint(w, index)
				default:
					t.Errorf("unexpected request: %s", req.URL.Path)
					http.NotFound(w, req)
				}
			}))
			defer server.Close()
			c := cluster{server.Client(), server.URL}
			status, data := c.helmRepositoryCharts(t.Context(), input{Resource: apiVersion + "/helmrepositories", Namespace: "apps", Name: "sample", Input: "configuration"})
			if status != tc.want || proxyCalls != tc.proxyCalls {
				t.Fatalf("status=%d proxy calls=%d response=%v", status, proxyCalls, data)
			}
			if status == 200 {
				expected := []obj{{"name": "settings", "versions": []string{"1.2.3"}}}
				if !reflect.DeepEqual(data["items"], expected) {
					t.Fatalf("unexpected projection: %v", data["items"])
				}
			}
		})
	}
}

func TestZotHelmChartVersions(t *testing.T) {
	t.Setenv("KI2_ZOT_NAMESPACE", "registry")
	t.Setenv("KI2_ZOT_SERVICE", "zot")
	t.Setenv("KI2_ZOT_PORT", "5000")
	const repo = "/api/v1/namespaces/registry/services/http:zot:5000/proxy/v2/charts/settings"
	for _, tc := range []struct {
		name, url, chart                  string
		tagsStatus, wantStatus, wantCalls int
	}{
		{"helm layers and sorted versions", "oci://zot.registry.svc:5000/charts", "settings", 200, 200, 4},
		{"need exact name", "oci://zot.registry.svc:5000/charts", "", 200, 200, 0},
		{"forbidden service proxy", "oci://zot.registry.svc:5000/charts", "settings", 403, 403, 1},
		{"external registry", "oci://elsewhere:5000/charts", "settings", 200, 422, 0},
		{"invalid chart segment", "oci://zot.registry.svc:5000/charts", "../settings", 200, 400, 0},
		{"invalid repository segment", "oci://zot.registry.svc:5000/charts/..", "settings", 200, 400, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				switch r.URL.Path {
				case repo + "/tags/list":
					w.WriteHeader(tc.tagsStatus)
					fmt.Fprint(w, `{"tags":["1.9.0","latest","1.10.0_build","2.0.0"]}`)
				case repo + "/manifests/2.0.0":
					fmt.Fprint(w, `{"config":{"mediaType":"application/vnd.oci.image.config.v1+json"}}`)
				case repo + "/manifests/1.9.0", repo + "/manifests/1.10.0_build":
					fmt.Fprint(w, `{"config":{"mediaType":"application/vnd.cncf.helm.config.v1+json"},"layers":[{"mediaType":"application/vnd.cncf.helm.chart.content.v1.tar+gzip"}]}`)
				default:
					t.Errorf("unexpected request: %s", r.URL.Path)
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			c := cluster{server.Client(), server.URL}
			status, data := c.zotHelmChartVersions(t.Context(), tc.url, tc.chart)
			if status != tc.wantStatus || calls != tc.wantCalls {
				t.Fatalf("status=%d calls=%d response=%#v", status, calls, data)
			}
			if tc.wantCalls == 4 {
				want := []obj{{"name": "settings", "versions": []string{"1.10.0+build", "1.9.0"}}}
				if !reflect.DeepEqual(data["items"], want) {
					t.Fatalf("versions: %#v", data["items"])
				}
			}
		})
	}
}
