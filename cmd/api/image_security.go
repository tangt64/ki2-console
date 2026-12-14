package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

var harborPath = regexp.MustCompile("^[a-z0-9]+([._-]+[a-z0-9]+)*(/[a-z0-9]+([._-]+[a-z0-9]+)*)+$")
var runtimeDigest = regexp.MustCompile("^sha256:[0-9a-f]{64}$")

type imageUsage struct {
	Image  string   `json:"image"`
	Digest string   `json:"digest"`
	Pods   []string `json:"pods"`
}

func collectUsage(pod obj, images map[string]*imageUsage) {
	ns, name := str(pod, "metadata.namespace", ""), str(pod, "metadata.name", "")
	for _, pair := range [][2]string{{"containers", "containerStatuses"}, {"initContainers", "initContainerStatuses"}, {"ephemeralContainers", "ephemeralContainerStatuses"}} {
		refs := map[string]string{}
		for _, raw := range array(pod, "spec."+pair[0]) {
			container := object(raw)
			refs[str(container, "name", "")] = str(container, "image", "")
		}
		for _, raw := range array(pod, "status."+pair[1]) {
			status := object(raw)
			container := str(status, "name", "")
			id := str(status, "imageID", "")
			if _, rest, ok := strings.Cut(id, "://"); ok {
				id = rest
			}
			if _, digest, ok := strings.Cut(id, "@"); ok && runtimeDigest.MatchString(digest) {
				refs[container] = id
			} else if refs[container] == "" {
				refs[container] = str(status, "image", "")
			}
		}
		for container, ref := range refs {
			if ref == "" {
				continue
			}
			repo, digest, ok := strings.Cut(ref, "@")
			if !ok || !runtimeDigest.MatchString(digest) {
				repo = ref
				digest = ""
			} else if pos := strings.LastIndex(repo, ":"); pos > strings.LastIndex(repo, "/") {
				repo = repo[:pos]
			}
			key := repo + "@" + digest
			if images[key] == nil {
				images[key] = &imageUsage{Image: repo, Digest: digest}
			}
			images[key].Pods = append(images[key].Pods, ns+"/"+name+" · "+container)
		}
	}
}

func (c cluster) imageSecurity(ctx context.Context, b input) (int, obj) {
	if b.Namespace != "" && !namespaces.MatchString(b.Namespace) {
		return upstream(400)
	}
	images := map[string]*imageUsage{}
	cursor := ""
	for {
		page, code := c.call(ctx, "GET", builtIn("pods").path(b.Namespace)+"?limit=100&continue="+url.QueryEscape(cursor), nil)
		if code != 200 {
			return upstream(code)
		}
		for _, raw := range array(page, "items") {
			collectUsage(object(raw), images)
		}
		cursor = str(page, "metadata.continue", "")
		if cursor == "" {
			break
		}
	}
	if b.Input == "" {
		return 200, obj{"images": images}
	}
	usage := images[b.Input]
	if usage == nil {
		return upstream(404)
	}
	if usage.Digest == "" {
		return 200, obj{"state": "다이제스트 확인 불가"}
	}
	host, project := os.Getenv("KI2_HARBOR_HOST"), os.Getenv("KI2_HARBOR_PROJECT")
	if host == "" || !namespaces.MatchString(project) {
		return 200, obj{"state": "Harbor 연결 미설정"}
	}
	repo, ok := strings.CutPrefix(usage.Image, host+"/")
	if !ok || !harborPath.MatchString(repo) || !strings.HasPrefix(repo, project+"/") {
		return 200, obj{"state": "연결된 Harbor 프로젝트 외부 이미지"}
	}
	permission := resource{ID: "imagereports", Version: "security.ki2.io/v1", Namespaced: true}
	if code := c.allowed(ctx, permission, input{Namespace: b.Namespace, Name: project}, "get"); code != 200 {
		return upstream(code)
	}
	return harborReport(ctx, host, project, strings.TrimPrefix(repo, project+"/"), usage.Digest)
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
