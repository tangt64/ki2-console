package main

import (
	"k8s.io/client-go/rest"
	"os"
	"testing"
)

func TestLiveImageReports(t *testing.T) {
	image := os.Getenv("KI2_TEST_IMAGE_REF")
	if image == "" {
		t.Skip("requires Kubernetes and read-only OCI report fixtures")
	}
	cfg := rest.Config{Host: os.Getenv("KI2_API"), TLSClientConfig: rest.TLSClientConfig{CAFile: os.Getenv("KI2_CA")}, BearerTokenFile: os.Getenv("KI2_TEST_TOKEN_FILE")}
	if !origin(cfg.Host) || cfg.CAFile == "" || cfg.BearerTokenFile == "" {
		t.Fatal("missing fixture config")
	}
	client, err := rest.HTTPClientFor(&cfg)
	if err != nil {
		t.Fatal(err)
	}
	c := cluster{client, cfg.Host}
	b := input{Namespace: os.Getenv("KI2_TEST_IMAGE_NAMESPACE")}
	code, data := c.imageSecurity(t.Context(), b)
	if code != 200 {
		t.Fatal("pod inventory", code)
	}
	usage := data["images"].(map[string]*imageUsage)[image]
	if usage == nil || len(usage.Pods) == 0 || usage.Digest == "" {
		t.Fatal("digest not running")
	}
	b.Input = image
	code, data = c.imageSecurity(t.Context(), b)
	if os.Getenv("KI2_TEST_EXPECT_DENIED") == "1" {
		if code != 403 || data["items"] != nil || data["sbom"] != nil {
			t.Fatal("report authorization", code)
		}
		return
	}
	if code != 200 || data["items"] == nil || data["sbom"] == nil {
		t.Fatal("reports", code, data["state"], data["sbomState"])
	}
	t.Logf("digest=%s pods=%v owners=%v findings=%d packages=%d", usage.Digest, usage.Pods, usage.Owners, len(data["items"].([]obj)), len(array(object(data["sbom"]), "packages")))
}
