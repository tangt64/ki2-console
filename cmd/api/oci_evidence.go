package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const trivyType = "application/vnd.aquasec.trivy.report+json"
const spdxType = "application/spdx+json"

func ociEvidence(ctx context.Context, base, repo, digest string) (int, obj) {
	u, e := url.Parse(base)
	if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" || !(u.Scheme == "https" || u.Scheme == "http" && u.Hostname() == "127.0.0.1") || !runtimeDigest.MatchString(digest) || !repositoryPath.MatchString("oci/"+repo) {
		return upstream(400)
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	read := func(path, hash string) (obj, int) {
		if !runtimeDigest.MatchString(hash) {
			return nil, 502
		}
		ref := path + "/" + hash
		if path == "index" {
			ref = "manifests/" + strings.Replace(hash, ":", "-", 1)
		}
		req, err := http.NewRequestWithContext(ctx, "GET", base+"/v2/"+repo+"/"+ref, nil)
		if err != nil {
			return nil, 502
		}
		if path == "index" || path == "referrers" {
			req.Header.Set("Accept", "application/vnd.oci.image.index.v1+json")
		} else if path == "manifests" {
			req.Header.Set("Accept", "application/vnd.oci.image.manifest.v1+json")
		}
		if f := os.Getenv("KI2_OCI_AUTH_FILE"); f != "" {
			raw, err := os.ReadFile(f)
			user, password, ok := strings.Cut(strings.TrimSpace(string(raw)), ":")
			if err != nil || !ok || user == "" || password == "" {
				return nil, 503
			}
			req.SetBasicAuth(user, password)
		}
		resp, err := client.Do(req)
		if err != nil {
			return nil, 502
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, resp.StatusCode
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, (16<<20)+1))
		var doc obj
		if err != nil || len(raw) > 16<<20 || (path == "manifests" || path == "blobs") && fmt.Sprintf("sha256:%x", sha256.Sum256(raw)) != hash || json.Unmarshal(raw, &doc) != nil || doc == nil {
			return nil, 502
		}
		return doc, 200
	}
	refs, code := read("referrers", digest)
	// Tag discovery still requires subject and content verification below.
	if code == 404 || code == 405 {
		refs, code = read("index", digest)
		if code == 200 && (refs["schemaVersion"] != float64(2) || refs["mediaType"] != "application/vnd.oci.image.index.v1+json" || array(refs, "manifests") == nil) {
			code = 502
		}
	}
	if code != 200 {
		state := map[int]string{401: "OCI 인증 필요", 403: "OCI 권한 부족", 404: "Referrers 미지원 또는 이미지 없음", 405: "Referrers 미지원"}[code]
		if state == "" {
			state = "OCI 조회 실패"
		}
		return 200, obj{"state": state}
	}
	out := obj{"state": "검사 보고서 미생성", "sbomState": "SBOM 미생성"}
	seen := map[string]bool{}
	for _, raw := range array(refs, "manifests") {
		d := object(raw)
		mime := str(d, "artifactType", "")
		if mime != trivyType && mime != spdxType || seen[mime] {
			continue
		}
		seen[mime] = true
		field := "state"
		if mime == spdxType {
			field = "sbomState"
		}
		out[field] = "보고서 무결성 또는 형식 확인 실패"
		m, status := read("manifests", str(d, "digest", ""))
		layers := array(m, "layers")
		if status != 200 || str(m, "subject.digest", "") != digest || str(m, "artifactType", "") != mime || len(layers) != 1 {
			continue
		}
		layer := object(layers[0])
		if str(layer, "mediaType", "") != mime {
			continue
		}
		doc, status := read("blobs", str(layer, "digest", ""))
		if status != 200 {
			continue
		}
		if mime == spdxType {
			if strings.HasPrefix(str(doc, "spdxVersion", ""), "SPDX-") && array(doc, "packages") != nil {
				out["sbom"] = doc
				out[field] = "SPDX 확인"
			}
			continue
		}
		if doc["SchemaVersion"] != float64(2) || array(doc, "Results") == nil {
			continue
		}
		items := []obj{}
		for _, r := range array(doc, "Results") {
			for _, v := range array(object(r), "Vulnerabilities") {
				x := object(v)
				items = append(items, obj{"id": x["VulnerabilityID"], "package": x["PkgName"], "version": x["InstalledVersion"], "fix": x["FixedVersion"], "severity": x["Severity"]})
			}
		}
		out["items"] = items
		out["scanned"] = doc["CreatedAt"]
		out[field] = "Trivy · OCI 첨부 보고서 (서명 미검증)"
	}
	return 200, out
}
