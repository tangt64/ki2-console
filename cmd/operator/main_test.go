package main

import (
	app "k8s.io/api/apps/v1"
	core "k8s.io/api/core/v1"
	"sigs.k8s.io/controller-runtime/pkg/client"
	"sigs.k8s.io/controller-runtime/pkg/client/fake"
	"testing"
)

func TestOwnedReconcile(t *testing.T) {
	x := cr()
	x.SetNamespace("system")
	x.SetName("ki2-web")
	x.SetUID("owner")
	f := fake.NewClientBuilder().Build()
	r := reconciler{Client: f, reader: f, ns: "system", image: "registry.example/console:v1", pull: "pull"}
	if _, err := r.sync(t.Context(), x, 2); err == nil {
		t.Fatal("shared state required")
	}
	r.state = "db-settings"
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
