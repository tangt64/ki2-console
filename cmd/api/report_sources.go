package main

import (
	"context"
	"os"
	"strings"
)

type reportSource struct {
	name, host, project string
	cveOnly             bool
	read                func(context.Context, string, string) (int, obj)
}

func configuredSources() []reportSource {
	host, project := os.Getenv("KI2_OCI_HOST"), os.Getenv("KI2_OCI_PROJECT")
	base := strings.TrimRight(os.Getenv("KI2_OCI_URL"), "/")
	if base == "" {
		base = "https://" + host
	}
	sources := []reportSource{{"OCI", host, project, false, func(ctx context.Context, repo, digest string) (int, obj) {
		return ociEvidence(ctx, base, repo, digest)
	}}}
	if dir := os.Getenv("KI2_REPORT_DIR"); dir != "" {
		sources = append(sources, reportSource{"Report store", os.Getenv("KI2_REPORT_HOST"), os.Getenv("KI2_REPORT_PROJECT"), false, func(ctx context.Context, repo, digest string) (int, obj) {
			return storedEvidence(dir, repo, digest)
		}})
	}
	return append(sources, harborSource())
}

func (c cluster) reports(ctx context.Context, ns string, usage *imageUsage) (int, obj) {
	var result obj
	origins := []string{}
	for _, src := range configuredSources() {
		if src.cveOnly && result["items"] != nil {
			continue
		}
		repo, ok := strings.CutPrefix(usage.Image, src.host+"/")
		if src.host == "" || !ok || !namespaces.MatchString(src.project) || !repositoryPath.MatchString(repo) || !strings.HasPrefix(repo, src.project+"/") {
			continue
		}
		permission := resource{ID: "imagereports", Version: "security.ki2.io/v1", Namespaced: true}
		if code := c.allowed(ctx, permission, input{Namespace: ns, Name: src.project}, "get"); code != 200 {
			return upstream(code)
		}
		code, data := src.read(ctx, repo, usage.Digest)
		if code != 200 {
			return code, data
		}
		origins = append(origins, src.name+" · "+str(data, "state", ""))
		if result == nil {
			result = obj{"state": data["state"]}
		}
		if result["items"] == nil && data["items"] != nil {
			for _, key := range []string{"items", "scanned", "state"} {
				result[key] = data[key]
			}
			result["scannerSource"] = src.name
		}
		if result["sbom"] == nil && data["sbom"] != nil {
			result["sbom"] = data["sbom"]
			result["sbomSource"] = src.name
			result["sbomState"] = data["sbomState"]
		} else if result["sbomState"] == nil && data["sbomState"] != nil {
			result["sbomState"] = data["sbomState"]
		}
		if result["items"] != nil && result["sbom"] != nil {
			break
		}
	}
	if result == nil {
		return 200, obj{"state": "연결된 보고서 저장소 없음"}
	}
	result["sources"] = origins
	return 200, result
}
