package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	u "k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/rest"
)

var namespaces = regexp.MustCompile("^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$")
var groups = map[string]string{
	"pods": "", "services": "", "persistentvolumeclaims": "", "configmaps": "", "serviceaccounts": "", "resourcequotas": "", "limitranges": "",
	"deployments": "apps", "statefulsets": "apps", "daemonsets": "apps", "replicasets": "apps",
	"jobs": "batch", "cronjobs": "batch", "ingresses": "networking.k8s.io", "networkpolicies": "networking.k8s.io",
	"namespaces": "", "nodes": "", "persistentvolumes": "", "storageclasses": "storage.k8s.io",
}
var global = map[string]bool{"namespaces": true, "nodes": true, "persistentvolumes": true, "storageclasses": true}

type obj = map[string]any

func field(m obj, path string) any {
	v, _, _ := u.NestedFieldNoCopy(m, strings.Split(path, ".")...)
	return v
}
func str(m obj, path, def string) string {
	v, _ := field(m, path).(string)
	if v == "" {
		return def
	}
	return v
}
func num(m obj, path string, def int64) int64 {
	switch value := field(m, path).(type) {
	case int64:
		return value
	case json.Number:
		if parsed, err := value.Int64(); err == nil {
			return parsed
		}
	}
	return def
}
func phase(kind string, m obj) string {
	switch kind {
	case "deployments", "statefulsets", "replicasets":
		return fmt.Sprintf("%d/%d", num(m, "status.readyReplicas", 0), num(m, "spec.replicas", 1))
	case "daemonsets":
		return fmt.Sprintf("%d/%d", num(m, "status.numberReady", 0), num(m, "status.desiredNumberScheduled", 0))
	case "jobs", "nodes":
		items, _ := field(m, "status.conditions").([]any)
		for _, v := range items {
			c, _ := v.(obj)
			if c["status"] != "True" {
				continue
			}
			if kind == "nodes" && c["type"] == "Ready" {
				return "Ready"
			}
			if kind == "jobs" && (c["type"] == "Failed" || c["type"] == "Complete") {
				return c["type"].(string)
			}
		}
		if kind == "nodes" {
			return "NotReady"
		}
		if num(m, "status.active", 0) > 0 {
			return "Active"
		}
		return "Pending"
	case "cronjobs":
		if field(m, "spec.suspend") == true {
			return "Suspended"
		}
		return str(m, "spec.schedule", "Unknown")
	case "services", "ingresses":
		if kind == "services" && field(m, "spec.type") != "LoadBalancer" {
			return str(m, "spec.clusterIP", str(m, "spec.externalName", "Pending"))
		}
		items, _ := field(m, "status.loadBalancer.ingress").([]any)
		var out []string
		for _, v := range items {
			x, _ := v.(obj)
			if s := str(x, "hostname", str(x, "ip", "")); s != "" {
				out = append(out, s)
			}
		}
		if len(out) > 0 {
			return strings.Join(out, ", ")
		}
		return "Pending"
	case "networkpolicies":
		types, _, _ := u.NestedStringSlice(m, "spec", "policyTypes")
		if len(types) == 0 {
			return "Ingress"
		}
		return strings.Join(types, ", ")
	case "configmaps":
		a, _ := m["data"].(obj)
		b, _ := m["binaryData"].(obj)
		return fmt.Sprintf("%d keys", len(a)+len(b))
	case "serviceaccounts":
		if m["automountServiceAccountToken"] == false {
			return "Automount off"
		}
		return "Configured"
	case "limitranges":
		return fmt.Sprintf("%d limits", len(array(m, "spec.limits")))
	case "resourcequotas":
		a, _ := field(m, "status.hard").(obj)
		return fmt.Sprintf("%d limits", len(a))
	case "storageclasses":
		return str(m, "provisioner", "Unknown")
	}
	return str(m, "status.phase", "Unknown")
}
func origin(s string) bool {
	x, e := url.Parse(s)
	return e == nil && x.Scheme == "https" && x.Hostname() != "" && x.User == nil && (x.Path == "" || x.Path == "/") && !x.ForceQuery && x.RawQuery == "" && x.Fragment == ""
}

type limited struct{ http.RoundTripper }

func (l limited) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := l.RoundTripper.RoundTrip(r)
	if err == nil {
		resp.Body = http.MaxBytesReader(nil, resp.Body, 8<<20)
	}
	return resp, err
}
func kube(c *rest.Config) (dynamic.Interface, error) {
	if !origin(c.Host) {
		return nil, errors.New("invalid API origin")
	}
	h, e := rest.HTTPClientFor(c)
	if e != nil {
		return nil, e
	}
	// Never follow a cluster redirect or forward authentication to another origin.
	return dynamic.NewForConfigAndClient(c, &http.Client{Transport: limited{h.Transport}, Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }})
}
func failure(code int, msg string) (int, obj) { return code, obj{"error": msg} }
func list(ctx context.Context, client dynamic.Interface, kind, ns, domain string) (int, obj) {
	group, ok := groups[kind]
	if !ok {
		return failure(404, "resource")
	}
	ns = strings.TrimSpace(ns)
	attrs := obj{"group": group, "resource": kind, "verb": "list"}
	if ns != "" {
		if global[kind] || !namespaces.MatchString(ns) {
			return failure(400, "namespace")
		}
		attrs["namespace"] = ns
	}
	review := schema.GroupVersionResource{Group: "authorization.k8s.io", Version: "v1", Resource: "selfsubjectaccessreviews"}
	result, err := client.Resource(review).Create(ctx, &u.Unstructured{Object: obj{
		"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": obj{"resourceAttributes": attrs},
	}}, metav1.CreateOptions{})
	if apierrors.IsUnauthorized(err) {
		return failure(401, "authentication")
	}
	if err != nil {
		var transport *url.Error
		switch {
		case errors.Is(err, context.DeadlineExceeded), apierrors.IsTimeout(err), apierrors.IsServerTimeout(err):
			return failure(504, "authorization review timed out")
		case apierrors.IsServiceUnavailable(err):
			return failure(503, "authorization review unavailable")
		case errors.As(err, &transport), apierrors.IsInternalError(err):
			return failure(502, "authorization review connection failed")
		default:
			return failure(403, "denied")
		}
	}
	if field(result.Object, "status.allowed") != true || field(result.Object, "status.denied") == true || str(result.Object, "status.evaluationError", "") != "" {
		return failure(403, "denied")
	}
	gvr := schema.GroupVersionResource{Group: group, Version: "v1", Resource: kind}
	page, err := client.Resource(gvr).Namespace(ns).List(ctx, metav1.ListOptions{Limit: 100})
	if err != nil {
		code := 502
		switch {
		case apierrors.IsForbidden(err):
			code = 403
		case apierrors.IsUnauthorized(err):
			code = 401
		case apierrors.IsNotFound(err):
			code = 404
		}
		return failure(code, "list failed")
	}
	rows := make([]obj, 0, min(100, len(page.Items)))
	for _, item := range page.Items {
		if len(rows) == 100 {
			break
		}
		row := obj{"name": item.GetName(), "phase": phase(kind, item.Object)}
		networkSummary(row, item.Object, kind, domain)
		scalingSummary(row, item.Object, builtIn(kind).Kind)
		if kind == "nodes" {
			addNodeSummary(row, item.Object)
		}
		if ns == "" && !global[kind] {
			row["namespace"] = item.GetNamespace()
		}
		rows = append(rows, row)
	}
	resultPage := obj{"items": rows, "truncated": page.GetContinue() != "" || len(page.Items) > 100}
	if next := page.GetContinue(); next != "" {
		resultPage["continue"] = next
	}
	if page.GetResourceVersion() != "" {
		resultPage["cursor"] = page.GetResourceVersion()
	}
	return 200, resultPage
}

func addNodeSummary(row, manifest obj) {
	labels, _, _ := u.NestedStringMap(manifest, "metadata", "labels")
	_, control := labels["node-role.kubernetes.io/control-plane"]
	_, legacy := labels["node-role.kubernetes.io/master"]
	row["role"] = "worker"
	if control || legacy {
		row["role"] = "control-plane"
	}
	addresses, _, _ := u.NestedSlice(manifest, "status", "addresses")
	for _, value := range addresses {
		address, ok := value.(obj)
		if ok && address["type"] == "InternalIP" {
			row["internalIP"] = str(address, "address", "")
			break
		}
	}
}
