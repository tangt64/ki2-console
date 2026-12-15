package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	app "k8s.io/api/apps/v1"
	core "k8s.io/api/core/v1"
	rbac "k8s.io/api/rbac/v1"
	"k8s.io/apimachinery/pkg/api/equality"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/apimachinery/pkg/util/validation"
	"os"
	"reflect"
	"regexp"
	ctrl "sigs.k8s.io/controller-runtime"
	"sigs.k8s.io/controller-runtime/pkg/cache"
	"sigs.k8s.io/controller-runtime/pkg/client"
	metrics "sigs.k8s.io/controller-runtime/pkg/metrics/server"
	"strings"
	"time"
)

//go:embed pod.json
var podJSON []byte

type reconciler struct {
	client.Client
	reader                                                         client.Reader
	ns, image, pull, state, user, release, access                  string
	reportClaim, reportAuthSecret, ociAuthSecret, harborAuthSecret string
	all                                                            bool
	integrationEnv                                                 []core.EnvVar
}

func consoleIntegrationEnv() []core.EnvVar {
	names := []string{"KI2_MARKET_MIRROR", "KI2_REPORT_HOST", "KI2_REPORT_PROJECT", "KI2_OCI_HOST", "KI2_OCI_URL", "KI2_OCI_PROJECT", "KI2_HARBOR_HOST", "KI2_HARBOR_PROJECT", "KI2_PROMETHEUS_NAMESPACE", "KI2_PROMETHEUS_SERVICE", "KI2_PROMETHEUS_PORT_NAME", "KI2_GRAFANA_DASHBOARD_URL", "KI2_LOKI_NAMESPACE", "KI2_LOKI_SERVICE", "KI2_ZOT_NAMESPACE", "KI2_ZOT_SERVICE", "KI2_ZOT_PORT", "KI2_HELM_OCI_CATALOG", "KI2_HELM_METALLB_ENABLED", "KI2_FLUX_SOURCE_NAMESPACE", "KI2_FLUX_SOURCE_SERVICE", "KI2_DIAGNOSIS_LLM_URL", "KI2_DIAGNOSIS_LLM_MODEL"}
	var result []core.EnvVar
	for _, name := range names {
		if value := os.Getenv(name); value != "" {
			result = append(result, core.EnvVar{Name: name, Value: value})
		}
	}
	if secret := os.Getenv("KI2_DIAGNOSIS_LLM_KEY_SECRET"); secret != "" {
		result = append(result, core.EnvVar{
			Name: "KI2_DIAGNOSIS_LLM_API_KEY",
			ValueFrom: &core.EnvVarSource{SecretKeyRef: &core.SecretKeySelector{
				LocalObjectReference: core.LocalObjectReference{Name: secret}, Key: "api-key",
			}},
		})
	}
	return result
}

func cr() *unstructured.Unstructured {
	o := &unstructured.Unstructured{}
	o.SetGroupVersionKind(schema.GroupVersionKind{Group: "console.ki2.example", Version: "v1alpha1", Kind: "KI2Console"})
	return o
}
func (r *reconciler) binding(ctx context.Context) error {
	if r.user == "" {
		return nil
	}
	if !regexp.MustCompile("^[1-9][0-9]*$").MatchString(r.user) || len(validation.IsDNS1123Label(r.access)) != 0 || r.release == "" {
		return errors.New("invalid access config")
	}
	key := client.ObjectKey{Namespace: r.access, Name: "ki2-portal-reader"}
	var x client.Object = &rbac.RoleBinding{}
	kind := "Role"
	if r.all {
		name := "ki2-reader-" + r.ns + "-" + r.release
		key = client.ObjectKey{Name: strings.TrimSuffix(name[:min(63, len(name))], "-")}
		x = &rbac.ClusterRoleBinding{}
		kind = "ClusterRole"
	}
	if err := r.reader.Get(ctx, key, x); err != nil {
		return err
	}
	if x.GetUID() == "" || x.GetDeletionTimestamp() != nil || x.GetLabels()["console.ki2.example/access"] != r.release || x.GetAnnotations()["meta.helm.sh/release-name"] != r.release || x.GetAnnotations()["meta.helm.sh/release-namespace"] != r.ns {
		return errors.New("unmanaged binding")
	}
	var ref rbac.RoleRef
	var subjects *[]rbac.Subject
	switch v := x.(type) {
	case *rbac.RoleBinding:
		ref = v.RoleRef
		subjects = &v.Subjects
	case *rbac.ClusterRoleBinding:
		ref = v.RoleRef
		subjects = &v.Subjects
	}
	if ref.Name != key.Name || ref.Kind != kind || ref.APIGroup != rbac.GroupName {
		return errors.New("unexpected role")
	}
	want := rbac.Subject{APIGroup: rbac.GroupName, Kind: "User", Name: "ki2:terminal-lab:" + r.user}
	if len(*subjects) == 1 && (*subjects)[0] == want {
		return nil
	}
	before := x.DeepCopyObject().(client.Object)
	*subjects = []rbac.Subject{want}
	return r.Patch(ctx, x, client.MergeFromWithOptions(before, client.MergeFromWithOptimisticLock{}))
}
func (r *reconciler) sync(ctx context.Context, parent *unstructured.Unstructured, count int32) (int32, error) {
	name := parent.GetName()
	if parent.GetNamespace() != r.ns || !strings.HasPrefix(name, "ki2-") || len(validation.IsDNS1123Label(name)) != 0 || parent.GetUID() == "" || count < 1 || count > 5 {
		return 0, errors.New("invalid instance")
	}
	if count > 1 && r.state == "" {
		return 0, errors.New("shared state required for replicas")
	}
	labels := map[string]string{"app.kubernetes.io/instance": name, "app.kubernetes.io/managed-by": "ki2-operator"}
	key := client.ObjectKeyFromObject(parent)
	var ready int32
	for _, o := range []client.Object{&app.Deployment{}, &core.Service{}} {
		err := r.reader.Get(ctx, key, o)
		fresh := apierrors.IsNotFound(err)
		if err != nil && !fresh {
			return 0, err
		}
		if !fresh && (!metav1.IsControlledBy(o, parent) || o.GetDeletionTimestamp() != nil) {
			return 0, errors.New("ownership conflict")
		}
		before := o.DeepCopyObject().(client.Object)
		o.SetName(name)
		o.SetNamespace(r.ns)
		if fresh {
			o.SetOwnerReferences([]metav1.OwnerReference{{APIVersion: parent.GetAPIVersion(), Kind: parent.GetKind(), Name: name, UID: parent.GetUID(), Controller: ptr(true)}})
		}
		l := o.GetLabels()
		if l == nil {
			l = map[string]string{}
		}
		for k, v := range labels {
			l[k] = v
		}
		o.SetLabels(l)
		switch v := o.(type) {
		case *app.Deployment:
			var pod core.PodSpec
			if err = json.Unmarshal(podJSON, &pod); err != nil {
				return 0, err
			}
			pod.Containers[0].Image = r.image
			pod.Containers[0].Env = append(pod.Containers[0].Env, r.integrationEnv...)
			if r.pull != "" {
				pod.ImagePullSecrets = []core.LocalObjectReference{{Name: r.pull}}
			}
			if r.reportClaim != "" {
				claim := &core.PersistentVolumeClaimVolumeSource{ClaimName: r.reportClaim, ReadOnly: true}
				pod.Volumes = append(pod.Volumes, core.Volume{Name: "image-reports", VolumeSource: core.VolumeSource{PersistentVolumeClaim: claim}})
				c := &pod.Containers[0]
				c.VolumeMounts = append(c.VolumeMounts, core.VolumeMount{Name: "image-reports", MountPath: "/image-reports", ReadOnly: true})
				c.Env = append(c.Env, core.EnvVar{Name: "KI2_REPORT_DIR", Value: "/image-reports"})
			}
			if r.reportAuthSecret != "" {
				secret := &core.SecretVolumeSource{SecretName: r.reportAuthSecret, Items: []core.KeyToPath{{Key: "auth", Path: "auth"}}}
				pod.Volumes = append(pod.Volumes, core.Volume{Name: "oci-read", VolumeSource: core.VolumeSource{Secret: secret}})
				c := &pod.Containers[0]
				c.VolumeMounts = append(c.VolumeMounts, core.VolumeMount{Name: "oci-read", MountPath: "/oci-read", ReadOnly: true})
				c.Env = append(c.Env, core.EnvVar{Name: "KI2_OCI_AUTH_FILE", Value: "/oci-read/auth"})
			}
			if r.harborAuthSecret != "" {
				secret := &core.SecretVolumeSource{SecretName: r.harborAuthSecret, Items: []core.KeyToPath{{Key: "auth", Path: "auth"}}}
				pod.Volumes = append(pod.Volumes, core.Volume{Name: "harbor-read", VolumeSource: core.VolumeSource{Secret: secret}})
				c := &pod.Containers[0]
				c.VolumeMounts = append(c.VolumeMounts, core.VolumeMount{Name: "harbor-read", MountPath: "/harbor-read", ReadOnly: true})
				c.Env = append(c.Env, core.EnvVar{Name: "KI2_HARBOR_AUTH_FILE", Value: "/harbor-read/auth"})
			}
			if r.ociAuthSecret != "" {
				pod.Volumes = append(pod.Volumes, core.Volume{Name: "helm-oci-auth", VolumeSource: core.VolumeSource{Secret: &core.SecretVolumeSource{SecretName: r.ociAuthSecret, Items: []core.KeyToPath{{Key: ".dockerconfigjson", Path: "config.json"}}}}})
				c := &pod.Containers[0]
				c.VolumeMounts = append(c.VolumeMounts, core.VolumeMount{Name: "helm-oci-auth", MountPath: "/helm-oci-auth", ReadOnly: true})
				c.Env = append(c.Env, core.EnvVar{Name: "KI2_HELM_OCI_AUTH_FILE", Value: "/helm-oci-auth/config.json"})
			}
			if r.state != "" {
				pod.Volumes = append(pod.Volumes, core.Volume{Name: "state", VolumeSource: core.VolumeSource{Secret: &core.SecretVolumeSource{SecretName: r.state, Items: []core.KeyToPath{{Key: "state.json", Path: "state.json"}}}}})
				c := &pod.Containers[0]
				c.VolumeMounts = append(c.VolumeMounts, core.VolumeMount{Name: "state", MountPath: "/state", ReadOnly: true})
				c.Env = append(c.Env, core.EnvVar{Name: "KI2_STATE_FILE", Value: "/state/state.json"})
			}
			v.Spec.Selector = &metav1.LabelSelector{MatchLabels: labels}
			v.Spec.Replicas = &count
			v.Spec.Template.Labels = labels

			v.Spec.Template.Spec = pod
		case *core.Service:
			v.Spec.Selector = labels
			v.Spec.Type = core.ServiceTypeClusterIP
			v.Spec.SessionAffinity = core.ServiceAffinityNone
			v.Spec.SessionAffinityConfig = nil
			if count > 1 {
				v.Spec.SessionAffinity = core.ServiceAffinityClientIP
				v.Spec.SessionAffinityConfig = &core.SessionAffinityConfig{ClientIP: &core.ClientIPConfig{TimeoutSeconds: ptr(int32(900))}}
			}
			port := core.ServicePort{Port: 80, Protocol: core.ProtocolTCP}
			port.TargetPort.IntVal = 8080
			v.Spec.Ports = []core.ServicePort{port}
		}
		if fresh {
			err = r.Create(ctx, o)
		} else {
			patch := client.MergeFromWithOptions(before, client.MergeFromWithOptimisticLock{})
			if d, ok := o.(*app.Deployment); ok {
				old := before.(*app.Deployment)

				if matches(old, d) {
					ready = available(old, count)
					continue
				}
			}
			if svc, ok := o.(*core.Service); ok && sameService(before.(*core.Service), svc) {
				continue
			}
			err = r.Patch(ctx, o, patch)
		}
		if err != nil {
			return 0, err
		}
		if d, ok := o.(*app.Deployment); ok {
			ready = available(d, count)
		}
	}
	return ready, nil
}
func matches(old, want *app.Deployment) bool {
	return reflect.DeepEqual(old.Labels, want.Labels) && reflect.DeepEqual(old.Spec.Template.Spec.ImagePullSecrets, want.Spec.Template.Spec.ImagePullSecrets) && equality.Semantic.DeepDerivative(want.Spec, old.Spec) && len(old.Spec.Template.Spec.Volumes) == len(want.Spec.Template.Spec.Volumes)
}
func sameService(old, want *core.Service) bool {
	return reflect.DeepEqual(old.Labels, want.Labels) && reflect.DeepEqual(old.Spec.Selector, want.Spec.Selector) && reflect.DeepEqual(old.Spec.Ports, want.Spec.Ports) && old.Spec.Type == want.Spec.Type && old.Spec.SessionAffinity == want.Spec.SessionAffinity && reflect.DeepEqual(old.Spec.SessionAffinityConfig, want.Spec.SessionAffinityConfig)
}
func ptr[T any](t T) *T { return &t }
func available(d *app.Deployment, n int32) int32 {
	if d.Generation > 0 && d.Status.ObservedGeneration == d.Generation && d.Status.UpdatedReplicas == n && d.Status.Replicas == n {
		return d.Status.AvailableReplicas
	}
	return 0
}
func (r *reconciler) Reconcile(ctx context.Context, q ctrl.Request) (ctrl.Result, error) {
	x := cr()
	if err := r.reader.Get(ctx, q.NamespacedName, x); err != nil {
		return ctrl.Result{}, client.IgnoreNotFound(err)
	}
	if x.GetDeletionTimestamp() != nil {
		return ctrl.Result{}, nil
	}
	n, ok, _ := unstructured.NestedInt64(x.Object, "spec", "replicas")
	if !ok {
		n = 1
	}
	ready, err := r.sync(ctx, x, int32(n))
	if err == nil {
		err = r.binding(ctx)
	}
	phase := "Pending"
	if err != nil {
		phase = "Error"
	} else if int64(ready) >= n {
		phase = "Ready"
	}
	state := map[string]any{"phase": phase, "available": int64(ready), "observedGeneration": x.GetGeneration()}
	if !reflect.DeepEqual(x.Object["status"], state) {
		old := x.DeepCopy()
		x.Object["status"] = state
		if e := r.Status().Patch(ctx, x, client.MergeFromWithOptions(old, client.MergeFromWithOptimisticLock{})); e != nil {
			return ctrl.Result{}, e
		}
	}
	return ctrl.Result{RequeueAfter: 2 * time.Minute}, err
}
func run() error {
	ns := os.Getenv("POD_NAMESPACE")
	if len(validation.IsDNS1123Label(ns)) != 0 || os.Getenv("CONSOLE_IMAGE") == "" {
		return errors.New("invalid operator config")
	}
	mgr, e := ctrl.NewManager(ctrl.GetConfigOrDie(), ctrl.Options{Cache: cache.Options{DefaultNamespaces: map[string]cache.Config{ns: {}}}, Metrics: metrics.Options{BindAddress: "0"}, HealthProbeBindAddress: "0", LeaderElection: true, LeaderElectionNamespace: ns, LeaderElectionID: "ki2-operator", LeaderElectionResourceLock: "leases", LeaseDuration: ptr(15 * time.Second), RenewDeadline: ptr(10 * time.Second), RetryPeriod: ptr(2 * time.Second)})
	if e != nil {
		return e
	}
	r := &reconciler{integrationEnv: consoleIntegrationEnv(), Client: mgr.GetClient(), reader: mgr.GetAPIReader(), ns: ns, image: os.Getenv("CONSOLE_IMAGE"), reportClaim: os.Getenv("KI2_REPORT_CLAIM"), reportAuthSecret: os.Getenv("KI2_OCI_AUTH_SECRET"), harborAuthSecret: os.Getenv("KI2_HARBOR_AUTH_SECRET"), ociAuthSecret: os.Getenv("KI2_HELM_OCI_AUTH_SECRET"), pull: os.Getenv("KI2_PULL_SECRET"), state: os.Getenv("KI2_STATE_SECRET"), user: os.Getenv("KI2_BIND_USER"), release: os.Getenv("KI2_RELEASE"), access: os.Getenv("KI2_ACCESS_NAMESPACE"), all: os.Getenv("KI2_ALL_NAMESPACES") == "true"}
	if e = ctrl.NewControllerManagedBy(mgr).For(cr()).Owns(&app.Deployment{}).Owns(&core.Service{}).Complete(r); e != nil {
		return e
	}
	return mgr.Start(ctrl.SetupSignalHandler())
}
func main() {
	if e := run(); e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
}
