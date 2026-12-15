package main

import (
	"encoding/json"
	"io"
	"os"
	"strings"
	"time"
)

// Read only trusted, publisher-managed snapshots. Never derive a network address from a Pod.
func storedEvidence(dir, repo, digest string) (int, obj) {
	if !runtimeDigest.MatchString(digest) || !repositoryPath.MatchString(repo) {
		return upstream(400)
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return 200, obj{"state": "보고서 저장소 접근 실패"}
	}
	defer root.Close()
	f, err := root.Open(repo + "/" + strings.TrimPrefix(digest, "sha256:") + ".json")
	if os.IsNotExist(err) {
		return 200, obj{"state": "저장된 보고서 없음"}
	}
	if err != nil {
		return 200, obj{"state": "보고서 읽기 실패"}
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, (16<<20)+1))
	var doc obj
	invalid := obj{"state": "보고서 형식 또는 이미지 식별자 불일치"}
	if err != nil || len(raw) > 16<<20 || json.Unmarshal(raw, &doc) != nil || doc["schema"] != "ki2.report/v1" || doc["digest"] != digest || doc["repository"] != repo {
		return 200, invalid
	}
	if _, err := time.Parse(time.RFC3339, str(doc, "scanned", "")); err != nil {
		return 200, invalid
	}
	rows, ok := doc["items"].([]any)
	if !ok || str(doc, "scanner", "") == "" {
		return 200, invalid
	}
	findings := []obj{}
	for _, entry := range rows {
		v := object(entry)
		if str(v, "id", "") == "" || str(v, "package", "") == "" || str(v, "severity", "") == "" {
			return 200, invalid
		}
		findings = append(findings, obj{"id": v["id"], "package": v["package"], "severity": v["severity"], "version": v["version"], "fix": v["fix"]})
	}
	result := obj{"state": "저장된 검사 결과 · " + str(doc, "scanner", ""), "scanned": doc["scanned"], "items": findings}
	if s := object(doc["sbom"]); strings.HasPrefix(str(s, "spdxVersion", ""), "SPDX-") && array(s, "packages") != nil {
		result["sbom"] = s
		result["sbomState"] = "SPDX 확인"
	}
	return 200, result
}
