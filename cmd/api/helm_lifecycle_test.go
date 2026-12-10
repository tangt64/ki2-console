package main

import (
	"helm.sh/helm/v4/pkg/action"
	"helm.sh/helm/v4/pkg/chart/common"
	"helm.sh/helm/v4/pkg/kube/fake"
	"helm.sh/helm/v4/pkg/storage"
	"helm.sh/helm/v4/pkg/storage/driver"
	"io"
	"testing"
)

func TestSDKLifecycle(t *testing.T) {
	t.Setenv("KI2_CATALOG_DIR", "../../server/catalog")
	a := &action.Configuration{Releases: storage.Init(driver.NewMemory()), KubeClient: &fake.FailingKubeClient{PrintingKubeClient: fake.PrintingKubeClient{Out: io.Discard}}, Capabilities: common.DefaultCapabilities}
	b := input{Name: "sample", Namespace: "qa"}
	for i, op := range []string{"install", "upgrade"} {
		b.Action = op
		ch, err := loadChart("settings")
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
	if _, err := action.NewUninstall(a).Run(b.Name); err != nil {
		t.Fatal(err)
	}
	if _, err := getRelease(a, b.Name, 0); err == nil {
		t.Fatal("release still exists")
	}
}
