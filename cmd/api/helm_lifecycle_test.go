package main

import (
	"context"
	"encoding/json"
	"helm.sh/helm/v4/pkg/action"
	"helm.sh/helm/v4/pkg/chart/common"
	chartv2 "helm.sh/helm/v4/pkg/chart/v2"
	helmkube "helm.sh/helm/v4/pkg/kube"
	"helm.sh/helm/v4/pkg/kube/fake"
	"helm.sh/helm/v4/pkg/storage"
	"helm.sh/helm/v4/pkg/storage/driver"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHelmCLIFieldManager(t *testing.T) {
	if helmkube.ManagedFieldsManager != "helm" {
		t.Fatal("CLI/SDK field manager mismatch")
	}
}

func TestSDKLifecycle(t *testing.T) {
	t.Setenv("KI2_CATALOG_DIR", "../../server/catalog")
	a := &action.Configuration{Releases: storage.Init(driver.NewMemory()), KubeClient: &fake.FailingKubeClient{PrintingKubeClient: fake.PrintingKubeClient{Out: io.Discard}}, Capabilities: common.DefaultCapabilities}
	b := input{Name: "sample", Namespace: "qa"}
	for i, op := range []string{"install", "upgrade"} {
		b.Action = op
		ch, err := loadChart(t.Context(), "settings")
		if err != nil {
			t.Fatal(err)
		}
		if err = deployChart(t.Context(), a, b, ch, obj{}, false); err != nil {
			t.Fatal(op, err)
		}
		r, err := getRelease(a, b.Name, 0)
		if err != nil || r.Version() != i+1 {
			t.Fatal(op, err)
		}
	}
	for _, operation := range []string{"releases", "history"} {
		request := b
		request.Action = operation
		status, response := releaseInfo(a, request)
		if status != http.StatusOK {
			t.Fatalf("%s: status %d", operation, status)
		}
		items := response["items"].([]obj)
		if len(items) == 0 || items[0]["chart"] != "ki2-settings-0.1.0" {
			t.Fatalf("%s: incorrect release chart version: %v", operation, items)
		}
	}
	rb := action.NewRollback(a)
	rb.Version = 1
	if err := rb.Run(b.Name); err != nil {
		t.Fatal(err)
	}
	b.Action = "history"
	code, out := releaseInfo(a, b)
	if code != 200 || len(out["items"].([]obj)) != 3 {
		t.Fatal(code, out)
	}
	u := uninstallAction(a)
	if u.WaitStrategy != helmkube.LegacyStrategy {
		t.Fatal("uninstall requires an explicit waiter")
	}
	if _, err := u.Run(b.Name); err != nil {
		t.Fatal(err)
	}
	if _, err := getRelease(a, b.Name, 0); err == nil {
		t.Fatal("release still exists")
	}
}

func TestBootstrapPreservesValues(t *testing.T) {
	t.Setenv("KI2_CATALOG_DIR", "../../server/catalog")
	a := &action.Configuration{Releases: storage.Init(driver.NewMemory()), KubeClient: &fake.FailingKubeClient{PrintingKubeClient: fake.PrintingKubeClient{Out: io.Discard}}, Capabilities: common.DefaultCapabilities}
	for i, step := range []struct {
		op     string
		values obj
		want   string
	}{{"install", obj{"message": "existing-user-value"}, "existing-user-value"}, {"upgrade", obj{}, "existing-user-value"}, {"upgrade", obj{"message": "explicit-override"}, "explicit-override"}} {
		chart, err := loadChart(t.Context(), "settings")
		if err != nil {
			t.Fatal(err)
		}
		b := input{Name: "config", Namespace: "qa", Action: step.op}
		if err := deployChart(t.Context(), a, b, chart, step.values, i > 0); err != nil {
			t.Fatal(err)
		}
		r, err := getRelease(a, b.Name, 0)
		if err != nil || !strings.Contains(r.Manifest(), step.want) {
			t.Fatalf("values lost on step %d: %v", i, err)
		}
	}
}

func TestHelmPreviewShowsCRDsOnlyOnInstall(t *testing.T) {
	t.Setenv("KI2_CATALOG_DIR", "../../server/catalog")
	loaded, err := loadChart(t.Context(), "settings")
	if err != nil {
		t.Fatal(err)
	}
	ch := loaded.(*chartv2.Chart)
	ch.Files = append(ch.Files, &common.File{
		Name: "crds/widgets.yaml",
		Data: []byte("apiVersion: apiextensions.k8s.io/v1\nkind: CustomResourceDefinition\nmetadata:\n  name: widgets.verify.example.test\n"),
	})
	for _, operation := range []string{"install", "upgrade"} {
		preview, err := renderChart(action.NewConfiguration(), ch, input{
			Action: operation, Namespace: "qa", Name: "sample",
		}, obj{})
		if err != nil {
			t.Fatalf("%s: %v", operation, err)
		}
		if strings.Contains(preview, "name: widgets.verify.example.test") != (operation == "install") {
			t.Fatalf("%s: unexpected CRD preview", operation)
		}
		if !strings.Contains(preview, "kind: ConfigMap") {
			t.Fatalf("%s: chart template missing", operation)
		}
	}
}

func TestCanceledCatalogSkipsLocalIO(t *testing.T) {
	t.Setenv("KI2_CATALOG_DIR", t.TempDir()+"/absent")
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if status, _ := catalog(ctx); status != http.StatusGatewayTimeout {
		t.Fatalf("canceled request must stop before opening catalog: %d", status)
	}
}

func TestRemoteCatalogCancelsDownloads(t *testing.T) {
	t.Run("registry-only", func(t *testing.T) { checkCatalogCancel(t, t.TempDir()) })
	t.Run("with-bundled-charts", func(t *testing.T) { checkCatalogCancel(t, "../../server/catalog") })
}

func checkCatalogCancel(t *testing.T, dir string) {
	started := make(chan struct{}, 8)
	stopped := make(chan struct{}, 8)
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		started <- struct{}{}
		<-r.Context().Done()
		stopped <- struct{}{}
	}))
	defer server.Close()
	t.Setenv("KI2_CATALOG_DIR", dir)
	t.Setenv("KI2_HELM_OCI_AUTH_FILE", "")
	t.Setenv("KI2_HELM_OCI_LOOPBACK_HTTP", "true")
	t.Setenv("KI2_HELM_METALLB_ENABLED", "false")
	refs := map[string]string{}
	for _, id := range []string{"one", "two", "three", "four", "five", "six"} {
		refs[id] = "oci://" + strings.TrimPrefix(server.URL, "http://") + "/" + id + "@sha256:" + strings.Repeat("a", 64)
	}
	encoded, err := json.Marshal(refs)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("KI2_HELM_OCI_CATALOG", string(encoded))
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	result := make(chan int, 1)
	go func() {
		status, _ := catalog(ctx)
		result <- status
	}()
	for n := range 4 {
		select {
		case <-started:
		case <-time.After(3 * time.Second):
			t.Fatalf("only %d of four downloads started, %d slots active", n, len(catalogDownloadSlots))
		}
	}
	if active := len(catalogDownloadSlots); active != 4 {
		t.Fatalf("want four admitted downloads, got %d", active)
	}
	cancel()
	select {
	case status := <-result:
		if status != http.StatusGatewayTimeout {
			t.Fatalf("canceled catalog status %d", status)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("catalog did not finish after cancellation")
	}
	for range 4 {
		select {
		case <-stopped:
		case <-time.After(3 * time.Second):
			t.Fatal("registry request did not stop after cancellation")
		}
	}
	if active := len(catalogDownloadSlots); active != 0 {
		t.Fatalf("downloads still admitted after cancellation: %d", active)
	}
}

func TestHelmPreviewRedactsSecretDocuments(t *testing.T) {
	const manifest = `---
apiVersion: v1
kind: ConfigMap
metadata:
  name: keep-me
data:
  example: public-config
---
apiVersion: v1
kind: Secret
metadata:
  name: hidden
  namespace: qa
  annotations:
    example: annotation-sensitive
type: Opaque
data:
  token: encoded-sensitive
stringData:
  password: plain-sensitive
---
apiVersion: v1
kind: List
items:
- apiVersion: v1
  kind: Secret
  metadata:
    name: nested
  data:
    key: nested-sensitive
- apiVersion: v1
  kind: ConfigMap
  metadata:
    name: nested-config
---
kind: Secret
data: [invalid-sensitive
`
	preview := helmPreview(manifest)
	if strings.Contains(preview, "-sensitive") {
		t.Fatal("Secret value or invalid YAML reached the Helm preview")
	}
	for _, expected := range []string{"public-config", "name: keep-me", "name: hidden", "namespace: qa", "token:", "password:", "name: nested", "name: nested-config"} {
		if !strings.Contains(preview, expected) {
			t.Fatalf("missing preview context %q", expected)
		}
	}
	if count := strings.Count(preview, "[redacted]"); count != 3 {
		t.Fatalf("expected three redacted values, got %d", count)
	}
}
