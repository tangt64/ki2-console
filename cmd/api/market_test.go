package main

import (
	"context"
	"encoding/json"
	"helm.sh/helm/v4/pkg/action"
	"helm.sh/helm/v4/pkg/chart"
	"helm.sh/helm/v4/pkg/chart/common"
	"k8s.io/client-go/tools/clientcmd"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMarketIndex(t *testing.T) {
	seen := map[string]bool{}
	for key, versions := range marketIndex {
		if len(versions) < 2 {
			t.Error(key)
		}
		for _, p := range versions {
			k, _, ok := marketFind(p.ID)
			if !ok || k != key || seen[p.ID] || !strings.HasPrefix(p.URL, "https://") || !ociDigest.MatchString("sha256:"+p.Digest) || !namespaces.MatchString(p.ID) {
				t.Error(p.ID)
			}
			seen[p.ID] = true
			if _, err := marketParse(key, p, []byte("invalid")); err == nil {
				t.Fatal("digest")
			}
		}
	}
}
func TestMarketArchive(t *testing.T) {
	original := common.DefaultCapabilities.KubeVersion
	common.DefaultCapabilities.KubeVersion = common.KubeVersion{Version: "v1.37.0", Major: "1", Minor: "37"}
	defer func() { common.DefaultCapabilities.KubeVersion = original }()
	d := os.Getenv("KI2_TEST_MARKET")
	if d == "" {
		t.Skip("requires local official downloads")
	}
	for key, versions := range marketIndex {
		for _, p := range versions {
			t.Run(p.ID, func(t *testing.T) {
				raw, e := os.ReadFile(filepath.Join(d, hash(p.URL)))
				if e != nil {
					t.Fatal(e)
				}
				ch, e := marketParse(key, p, raw)
				if e != nil {
					t.Fatal(e)
				}
				a, e := chart.NewAccessor(ch)
				if e != nil || a.Name() != key {
					t.Fatal(key, e)
				}
				ns := marketNamespace[key]
				if ns == "" {
					ns = "market-test"
				}
				if os.Getenv("KI2_TEST_RENDER") == "" && marketNamespace[key] == "" {
					return
				}
				values := obj{}
				if key == "loki" {
					values = obj{"singleBinary": obj{"replicas": 1}, "read": obj{"replicas": 0}, "write": obj{"replicas": 0}, "backend": obj{"replicas": 0}, "loki": obj{"storage": obj{"type": "filesystem"}, "commonConfig": obj{"replication_factor": 1}, "schemaConfig": obj{"configs": []any{obj{"from": "2024-04-01", "store": "tsdb", "object_store": "filesystem", "schema": "v13", "index": obj{"prefix": "index_", "period": "24h"}}}}}}
				}
				if fixture := os.Getenv("KI2_MARKET_PRESETS"); fixture != "" {
					raw, err := os.ReadFile(filepath.Join(fixture, key+".preset"))
					if err != nil {
						t.Fatal(err)
					}
					values = obj{}
					if err = json.Unmarshal(raw, &values); err != nil {
						t.Fatal(err)
					}
				}
				text, e := renderChart(action.NewConfiguration(), ch, input{Action: "install", Name: key, Namespace: ns}, values)
				if e != nil || len(text) == 0 {
					t.Fatal(e)
				}
				if key == "tekton" && (!strings.Contains(text, `AUTOINSTALL_COMPONENTS: "false"`) || !strings.Contains(text, "pruner:\n    disabled: true")) {
					t.Fatal("Tekton must use the reviewed config and disable automatic pruning")
				}
				if marketNamespace[key] != "" && !strings.Contains(text, "kind: Deployment") {
					t.Fatal("missing controller")
				}
			})
		}
	}
}

func TestMarketLocalKind(t *testing.T) {
	path := os.Getenv("KI2_TEST_MARKET_KIND")
	if path == "" {
		t.Skip("dedicated local kind only")
	}
	file, e := clientcmd.LoadFromFile(path)
	if e != nil || file.CurrentContext != "kind-ki2-ci-1214" {
		t.Fatal("unexpected cluster")
	}
	cfg, e := clientcmd.BuildConfigFromFlags("", path)
	if e != nil || !strings.HasPrefix(cfg.Host, "https://127.0.0.1:") {
		t.Fatal("local only")
	}
	ctx := context.WithValue(context.Background(), sdkKey{}, cfg)
	engine := newEngine(os.Stdout)
	defer engine.streams.stop()
	ns := "ki2-market-smoke"
	c, e := connect(cfg)
	if e != nil {
		t.Fatal(e)
	}
	if _, status := c.call(ctx, "GET", "/api/v1/namespaces/"+ns, nil); status != 404 {
		t.Fatalf("expected fresh namespace, got %d", status)
	}
	apply := func(b input) {
		code, d := engine.operate(ctx, c, "market-test", b)
		if code != 200 || d["ticket"] == nil {
			t.Fatalf("review %s %d %v", b.Action, code, d["error"])
		}
		code, d = engine.operate(ctx, c, "market-test", input{Action: "confirm", Ticket: d["ticket"].(string)})
		if code != 200 {
			t.Fatalf("apply %s %d %v", b.Action, code, d["error"])
		}
	}
	b := input{Action: "install", Chart: marketIndex["zot"][0].ID, Name: "ki2-market-zot", Namespace: ns, Values: "service: {type: ClusterIP}\nreplicaCount: 0\npersistence: false"}
	apply(b)
	defer apply(input{Action: "uninstall", Name: b.Name, Namespace: ns})
	b.Action = "upgrade"
	b.Chart = marketIndex["zot"][1].ID
	apply(b)
	apply(input{Action: "helmRollback", Name: b.Name, Namespace: ns, Revision: "1"})
	code, data := engine.operate(ctx, c, "market-test", input{Action: "releases", Namespace: ns})
	if code != 200 || !strings.Contains(string(wire(data)), "ki2-market-zot") {
		t.Fatal("release not found")
	}
}
