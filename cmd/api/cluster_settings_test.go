package main

import "testing"

func TestSettingsForClusterUsesExactOrigin(t *testing.T) {
	t.Setenv("KI2_CLUSTER_DOMAIN", "legacy.local")
	t.Setenv("KI2_PVC_INSPECTOR_IMAGE", "legacy/inspector:local")
	t.Setenv("KI2_CLUSTER_SETTINGS", `{"https://api.example:6443":{"dnsDomain":"lab.local","pvcInspectorImage":"registry.example/inspector:beta"},"https://api.example:6444":{"dnsDomain":"stage.local"}}`)
	if got := settingsForCluster("https://api.example:6443/"); got.DNSDomain != "lab.local" || got.PVCInspectorImage != "registry.example/inspector:beta" {
		t.Fatalf("lab: %+v", got)
	}
	if got := settingsForCluster("https://api.example:6444"); got.DNSDomain != "stage.local" || got.PVCInspectorImage != "" {
		t.Fatalf("stage: %+v", got)
	}
	if got := settingsForCluster("https://api.example:6445"); got != (clusterSettings{}) {
		t.Fatalf("unconfigured: %+v", got)
	}
	t.Setenv("KI2_CLUSTER_SETTINGS", "{invalid")
	if got := settingsForCluster("https://api.example:6443"); got != (clusterSettings{}) {
		t.Fatalf("invalid config: %+v", got)
	}
}
