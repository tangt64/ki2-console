package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIndependentReports(t *testing.T) {
	d := "sha256:" + strings.Repeat("b", 64)
	dir := t.TempDir()
	for k, v := range map[string]string{"KI2_HARBOR_HOST": "", "KI2_OCI_HOST": "", "KI2_REPORT_DIR": dir, "KI2_REPORT_HOST": "example.org", "KI2_REPORT_PROJECT": "team", "KI2_OCI_AUTH_FILE": ""} {
		t.Setenv(k, v)
	}
	u := &imageUsage{Image: "example.org/team/myapp", Digest: d}
	doc := obj{"schema": "ki2.report/v1", "repository": "team/myapp", "digest": d, "scanned": "2026-12-14T00:00:00Z", "scanner": "example", "items": []obj{}, "sbom": obj{"spdxVersion": "SPDX-2.3", "packages": []obj{}}}
	allowed := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/selfsubjectaccessreviews") {
			w.Write(wire(obj{"status": obj{"allowed": allowed}}))
			return
		}
		http.NotFound(w, r)
	}))
	defer server.Close()
	c := cluster{server.Client(), server.URL}
	read := func() (int, obj) { return c.reports(t.Context(), "team", u) }
	if code, _ := read(); code != 403 {
		t.Fatal(code)
	}
	allowed = true
	if _, v := read(); v["items"] != nil {
		t.Fatal(v)
	}
	if err := os.MkdirAll(filepath.Join(dir, "team/myapp"), 0700); err != nil {
		t.Fatal(err)
	}
	save := func() {
		if e := os.WriteFile(filepath.Join(dir, "team/myapp", d[7:]+".json"), wire(doc), 0600); e != nil {
			t.Fatal(e)
		}
	}
	save()
	if code, v := read(); code != 200 || v["items"] == nil || v["sbom"] == nil {
		t.Fatal(code, v)
	}
	t.Setenv("KI2_OCI_HOST", "example.org")
	t.Setenv("KI2_OCI_PROJECT", "team")
	t.Setenv("KI2_OCI_URL", server.URL)
	if _, v := read(); v["scannerSource"] != "Report store" || len(v["sources"].([]string)) != 2 {
		t.Fatal(v)
	}
	doc["digest"] = "sha256:" + strings.Repeat("c", 64)
	save()
	if _, v := read(); v["items"] != nil {
		t.Fatal("unrelated report")
	}
}
