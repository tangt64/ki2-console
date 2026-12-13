package main

import (
	app "k8s.io/api/apps/v1"
	core "k8s.io/api/core/v1"
	"sigs.k8s.io/controller-runtime/pkg/client"
	"sigs.k8s.io/controller-runtime/pkg/client/fake"
	"testing"
)

func TestOwnedReconcile(t *testing.T) {
	t.Setenv("KI2_LOKI_SERVICE", "ki2-loki-gateway")
	t.Setenv("KI2_DIAGNOSIS_LLM_URL", "https://llm.example.test/v1/chat/completions")
	t.Setenv("KI2_DIAGNOSIS_LLM_MODEL", "test-model")
	t.Setenv("KI2_DIAGNOSIS_LLM_KEY_SECRET", "test-llm-key")
	t.Setenv("KI2_HELM_OCI_LOOPBACK_HTTP", "true")
	x := cr()
	x.SetNamespace("system")
	x.SetName("ki2-web")
	x.SetUID("owner")
	f := fake.NewClientBuilder().Build()
	r := reconciler{Client: f, reader: f, ns: "system", image: "registry.example/console:v1", pull: "pull", integrationEnv: consoleIntegrationEnv()}
	if _, err := r.sync(t.Context(), x, 2); err == nil {
		t.Fatal("shared state required")
	}
	r.state = "db-settings"
	r.ociAuthSecret = "oci-reader"
	if _, err := r.sync(t.Context(), x, 2); err != nil {
		t.Fatal(err)
	}
	key := client.ObjectKeyFromObject(x)
	var d app.Deployment
	var s core.Service
	if f.Get(t.Context(), key, &d) != nil || f.Get(t.Context(), key, &s) != nil {
		t.Fatal("missing children")
	}
	if *d.Spec.Replicas != 2 || *d.Spec.Template.Spec.AutomountServiceAccountToken || d.Spec.Template.Spec.ImagePullSecrets[0].Name != "pull" {
		t.Fatal("invalid pod")
	}
	ociVolumes, ociMounts := 0, 0
	for _, volume := range d.Spec.Template.Spec.Volumes {
		if volume.Name == "helm-oci-auth" && volume.Secret != nil && volume.Secret.SecretName == "oci-reader" && len(volume.Secret.Items) == 1 && volume.Secret.Items[0].Key == ".dockerconfigjson" {
			ociVolumes++
		}
	}
	for _, mount := range d.Spec.Template.Spec.Containers[0].VolumeMounts {
		if mount.Name == "helm-oci-auth" && mount.ReadOnly && mount.MountPath == "/helm-oci-auth" {
			ociMounts++
		}
	}
	if ociVolumes != 1 || ociMounts != 1 {
		t.Fatal("missing read-only OCI auth mount")
	}
	settings := map[string]string{}
	var llmKey *core.SecretKeySelector
	for _, v := range d.Spec.Template.Spec.Containers[0].Env {
		settings[v.Name] = v.Value
		if v.Name == "KI2_DIAGNOSIS_LLM_API_KEY" && v.ValueFrom != nil {
			llmKey = v.ValueFrom.SecretKeyRef
		}
	}
	if settings["KI2_LOKI_SERVICE"] != "ki2-loki-gateway" || settings["KI2_HELM_OCI_LOOPBACK_HTTP"] != "" || settings["KI2_HELM_OCI_AUTH_FILE"] != "/helm-oci-auth/config.json" {
		t.Fatal("integration environment mismatch", settings)
	}
	if settings["KI2_DIAGNOSIS_LLM_MODEL"] != "test-model" || settings["KI2_DIAGNOSIS_LLM_URL"] != "https://llm.example.test/v1/chat/completions" ||
		settings["KI2_DIAGNOSIS_LLM_API_KEY"] != "" || llmKey == nil || llmKey.Name != "test-llm-key" || llmKey.Key != "api-key" {
		t.Fatal("invalid LLM Secret reference")
	}
	if s.Spec.SessionAffinity != core.ServiceAffinityClientIP || *s.Spec.SessionAffinityConfig.ClientIP.TimeoutSeconds != 900 {
		t.Fatal("missing stream affinity")
	}
	rv := d.ResourceVersion
	if _, err := r.sync(t.Context(), x, 2); err != nil {
		t.Fatal(err)
	}
	if f.Get(t.Context(), key, &d) != nil || d.ResourceVersion != rv {
		t.Fatal("unnecessary update")
	}
	stale := d.DeepCopy()
	r.image = "registry.example/console:v2"
	if _, err := r.sync(t.Context(), x, 2); err != nil {
		t.Fatal(err)
	}
	old := stale.DeepCopy()
	stale.Spec.Replicas = ptr(int32(3))
	if err := f.Patch(t.Context(), stale, client.MergeFromWithOptions(old, client.MergeFromWithOptimisticLock{})); err == nil {
		t.Fatal("stale write")
	}
	if _, err := r.sync(t.Context(), x, 1); err != nil {
		t.Fatal(err)
	}
	var single core.Service
	if f.Get(t.Context(), key, &single) != nil || single.Spec.SessionAffinity != core.ServiceAffinityNone || single.Spec.SessionAffinityConfig != nil {
		t.Fatal("stale affinity")
	}
	x.SetUID("other")
	if _, err := r.sync(t.Context(), x, 2); err == nil {
		t.Fatal("owner collision")
	}
}
