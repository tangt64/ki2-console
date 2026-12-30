package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestOCIReports(t *testing.T) {
	t.Setenv("KI2_OCI_AUTH_FILE", "")
	subject := "sha256:" + strings.Repeat("a", 64)
	files := map[string]string{}
	put := func(path, data string) string {
		h := fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(data)))
		files[path+h] = data
		return h
	}
	blob := put("blobs/", `{"SchemaVersion":2,"Results":[{"Vulnerabilities":[{"VulnerabilityID":"example","PkgName":"demo"}]}]}`)
	manifest := put("manifests/", fmt.Sprintf(`{"subject":{"digest":%q},"artifactType":%q,"layers":[{"mediaType":%q,"digest":%q}]}`, subject, trivyType, trivyType, blob))
	files["referrers/"+subject] = fmt.Sprintf(`{"manifests":[{"digest":%q,"artifactType":%q}]}`, manifest, trivyType)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, files[strings.TrimPrefix(r.URL.Path, "/v2/demo/app/")])
	}))
	defer server.Close()
	_, v := ociEvidence(t.Context(), server.URL, "demo/app", subject)
	if len(v["items"].([]obj)) != 1 {
		t.Fatal(v)
	}
	files["blobs/"+blob] = "{}"
	_, v = ociEvidence(t.Context(), server.URL, "demo/app", subject)
	if v["items"] != nil {
		t.Fatal("tampering")
	}
}
func TestKindEvidence(t *testing.T) {
	d := os.Getenv("KI2_DEMO_DIGEST")
	if d == "" {
		t.Skip()
	}
	t.Setenv("KI2_OCI_HOST", "127.0.0.1:31500")
	t.Setenv("KI2_OCI_PROJECT", "demo")
	t.Setenv("KI2_OCI_URL", "http://127.0.0.1:15490")
	key := "127.0.0.1:31500/demo/hello@" + d
	allowed := false
	kube := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/selfsubjectaccessreviews") {
			w.Write(wire(obj{"status": obj{"allowed": allowed}}))
			return
		}
		if r.URL.Path != "/api/v1/namespaces/team/pods" {
			w.WriteHeader(403)
			return
		}
		w.Write(wire(obj{"items": []obj{{"metadata": obj{"namespace": "team", "name": "demo"}, "status": obj{"containerStatuses": []obj{{"imageID": key, "name": "app"}}}}}}))
	}))
	defer kube.Close()
	c := cluster{kube.Client(), kube.URL}
	b := input{Namespace: "team", Input: key}
	if code, _ := c.imageSecurity(t.Context(), b); code != 403 {
		t.Fatal(code)
	}
	allowed = true
	code, v := c.imageSecurity(t.Context(), b)
	if code != 200 {
		t.Fatal(code)
	}
	if v["items"] == nil || v["sbom"] == nil {
		t.Fatal(v["state"], v["sbomState"])
	}
	t.Log(len(v["items"].([]obj)), len(array(object(v["sbom"]), "packages")))
}

func TestImagePlatforms(t *testing.T) {
	images := map[string]*imageUsage{}
	for _, arch := range []string{"a", "b"} {
		container := obj{"name": "app", "image": "example.org/demo/app:latest"}
		status := obj{"name": "app", "imageID": "example.org/demo/app@sha256:" + strings.Repeat(arch, 64)}
		collectUsage(obj{"metadata": obj{"name": arch, "namespace": "team"}, "spec": obj{"containers": []any{container}}, "status": obj{"containerStatuses": []any{status}}}, images)
	}
	if len(images) != 2 {
		t.Fatal("merged different runtime digests")
	}
}

func TestOCIDiscoveryFallback(t *testing.T) {
	t.Setenv("KI2_OCI_AUTH_FILE", "")
	digest := "sha256:" + strings.Repeat("a", 64)
	var indexReads int
	status := 404
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v2/demo/app/referrers/" + digest:
			w.WriteHeader(status)
		case "/v2/demo/app/manifests/sha256-" + strings.Repeat("a", 64):
			indexReads++
			fmt.Fprint(w, `{"schemaVersion":2,"mediaType":"application/vnd.oci.image.index.v1+json","manifests":[]}`)
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer provider.Close()
	for _, code := range []int{404, 405, 401, 403} {
		status = code
		before := indexReads
		_, res := ociEvidence(t.Context(), provider.URL, "demo/app", digest)
		if code == 404 || code == 405 {
			if indexReads != before+1 || res["state"] != "검사 보고서 미생성" {
				t.Fatal(code, res)
			}
		} else if indexReads != before {
			t.Fatal("unexpected discovery after authorization error")
		}
	}
}
