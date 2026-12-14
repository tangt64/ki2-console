package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestImageSecurity(t *testing.T) {
	const mime = "application/vnd.security.vulnerability.report; version=1.1"
	digest := "sha256:" + strings.Repeat("a", 64)
	allowed := false
	reportCode := 200
	harbor := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || !strings.Contains(r.URL.Path, "/projects/demo/repositories/web/artifacts/"+digest) {
			t.Error(r.URL.Path)
		}
		if strings.HasSuffix(r.URL.Path, "/additions/vulnerabilities") {
			w.WriteHeader(reportCode)
			w.Write(wire(obj{mime: obj{"vulnerabilities": []obj{{"id": "CVE-EXAMPLE", "severity": "HIGH", "package": "example", "fix_version": "2"}}}}))
			return
		}
		w.Write(wire(obj{"digest": digest, "scan_overview": obj{mime: obj{"scan_status": "Success"}}}))
	}))
	defer harbor.Close()
	previous := http.DefaultTransport
	http.DefaultTransport = harbor.Client().Transport
	defer func() { http.DefaultTransport = previous }()
	host := strings.TrimPrefix(harbor.URL, "https://")
	t.Setenv("KI2_HARBOR_HOST", host)
	t.Setenv("KI2_HARBOR_PROJECT", "demo")
	t.Setenv("KI2_HARBOR_AUTH_FILE", "")
	key := host + "/demo/web@" + digest
	kube := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/selfsubjectaccessreviews") {
			w.Write(wire(obj{"status": obj{"allowed": allowed}}))
			return
		}
		if r.URL.Path != "/api/v1/namespaces/team/pods" {
			w.WriteHeader(403)
			return
		}
		cursor := "next"
		name := "first"
		if r.URL.Query().Get("continue") == "next" {
			cursor = ""
			name = "second"
		}
		w.Write(wire(obj{"metadata": obj{"continue": cursor}, "items": []obj{{"metadata": obj{"namespace": "team", "name": name}, "status": obj{"containerStatuses": []obj{{"imageID": "docker-pullable://" + key, "name": "app"}}}}}}))
	}))
	defer kube.Close()
	c := cluster{kube.Client(), kube.URL}
	b := input{Namespace: "team"}
	code, data := c.imageSecurity(t.Context(), b)
	if code != 200 || len(data["images"].(map[string]*imageUsage)[key].Pods) != 2 {
		t.Fatal(code, data)
	}
	b.Input = key
	if code, _ := c.imageSecurity(t.Context(), b); code != 403 {
		t.Fatal(code)
	}
	allowed = true
	code, data = c.imageSecurity(t.Context(), b)
	if code != 200 || data["state"] != "검사 완료" || data["items"].([]obj)[0]["id"] != "CVE-EXAMPLE" {
		t.Fatal(code, data)
	}
	reportCode = 403
	if _, data := c.imageSecurity(t.Context(), b); data["state"] != "Harbor 접근 거부" || data["items"] != nil {
		t.Fatal(data)
	}
	b.Input += "bad"
	if code, _ := c.imageSecurity(t.Context(), b); code != 404 {
		t.Fatal(code)
	}
	if code, _ := c.imageSecurity(t.Context(), input{}); code != 403 {
		t.Fatal(code)
	}
}
