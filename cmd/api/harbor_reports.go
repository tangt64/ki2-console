package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

func harborSource() reportSource {
	host, project := os.Getenv("KI2_HARBOR_HOST"), os.Getenv("KI2_HARBOR_PROJECT")
	return reportSource{"Harbor", host, project, true, func(ctx context.Context, repo, digest string) (int, obj) {
		return harborReport(ctx, host, project, strings.TrimPrefix(repo, project+"/"), digest)
	}}
}
func harborReport(ctx context.Context, host, project, repo, digest string) (int, obj) {
	if strings.ContainsAny(host, "/@?# ") {
		return upstream(400)
	}
	base := "https://" + host + "/api/v2.0/projects/" + project + "/repositories/" + url.PathEscape(url.PathEscape(repo)) + "/artifacts/" + digest
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	read := func(path string) (obj, int) {
		req, err := http.NewRequestWithContext(ctx, "GET", base+path, nil)
		if err != nil {
			return nil, 502
		}
		if file := os.Getenv("KI2_HARBOR_AUTH_FILE"); file != "" {
			raw, err := os.ReadFile(file)
			user, password, ok := strings.Cut(strings.TrimSpace(string(raw)), ":")
			if err != nil || !ok || user == "" || password == "" {
				return nil, 503
			}
			req.SetBasicAuth(user, password)
		}
		req.Header.Set("X-Accept-Vulnerabilities", "application/vnd.security.vulnerability.report; version=1.1")
		resp, err := client.Do(req)
		if err != nil {
			return nil, 502
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, resp.StatusCode
		}
		var data obj
		if json.NewDecoder(io.LimitReader(resp.Body, 16<<20)).Decode(&data) != nil {
			return nil, 502
		}
		return data, 200
	}
	unavailable := func(code int) (int, obj) {
		state := map[int]string{401: "Harbor 인증 필요", 403: "Harbor 접근 거부", 404: "이미지 또는 리포트 없음", 503: "Harbor 인증 설정 확인"}[code]
		if state == "" {
			state = "Harbor 응답 오류"
		}
		return 200, obj{"state": state}
	}
	artifact, code := read("?with_scan_overview=true")
	if code != 200 {
		return unavailable(code)
	}
	if str(artifact, "digest", "") != digest {
		return upstream(502)
	}
	const mime = "application/vnd.security.vulnerability.report; version=1.1"
	overview := object(object(artifact["scan_overview"])[mime])
	state := str(overview, "scan_status", "")
	if state == "" {
		return 200, obj{"state": "검사 결과 미확인"}
	}
	if state != "Success" {
		return 200, obj{"state": "검사 상태 · " + state}
	}
	report, code := read("/additions/vulnerabilities")
	if code != 200 {
		return unavailable(code)
	}
	entries, ok := object(report[mime])["vulnerabilities"].([]any)
	if !ok {
		return 200, obj{"state": "리포트 형식 확인 필요"}
	}
	rows := []obj{}
	for _, entry := range entries {
		item := object(entry)
		rows = append(rows, obj{"id": item["id"], "severity": item["severity"], "package": item["package"], "version": item["version"], "fix": item["fix_version"]})
	}
	return 200, obj{"state": "검사 완료", "scanned": overview["end_time"], "items": rows}
}
