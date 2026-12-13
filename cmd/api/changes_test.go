package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestStrictStudio(t *testing.T) {
	r := builtIn("configmaps")
	base := "apiVersion: v1\nkind: ConfigMap\nmetadata: {name: sample, namespace: team}\n"
	for _, s := range []string{base + "data: {x: a, x: b}", base + "---\n" + base, base + "data: &a {key: value}\nx: *a", strings.Replace(base, "team", "other", 1), strings.Replace(base, "sample", "../a", 1), strings.Replace(base, "ConfigMap", "Secret", 1)} {
		if _, ok := parseManifest(s, r, &input{Namespace: "team", Action: "create"}); ok {
			t.Fatal("invalid YAML accepted", s)
		}
	}
	for k := range kinds {
		r := builtIn(k)
		b := input{Action: "create"}
		if r.Namespaced {
			b.Namespace = "team"
		}
		if _, ok := parseManifest(template(r, b.Namespace), r, &b); !ok {
			t.Error(k)
		}
	}
}
func TestPlans(t *testing.T) {
	var live, dry, deleted, version atomic.Int32
	version.Store(1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		body, _ := io.ReadAll(r.Body)
		if r.URL.Path == "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews" {
			if !bytes.Contains(body, []byte(`"verb":"delete"`)) {
				t.Error("wrong review")
			}
			fmt.Fprint(w, `{"status":{"allowed":true}}`)
			return
		}
		if r.Method == "GET" {
			fmt.Fprintf(w, `{"kind":"ConfigMap","apiVersion":"v1","metadata":{"uid":"one","name":"sample","namespace":"team","resourceVersion":"%d","managedFields":[{}]},"status":{"private":"hidden"}}`, version.Load())
			return
		}
		if r.Method == "DELETE" {
			deleted.Add(1)
			if !bytes.Contains(body, []byte(`"preconditions":{"resourceVersion":"1","uid":"one"}`)) {
				t.Error(string(body))
			}
			w.WriteHeader(200)
			return
		}
		q := r.URL.Query()
		if q.Get("fieldValidation") != "Strict" {
			t.Error("missing validation")
		}
		if r.Method == "PATCH" && (q.Get("force") != "false" || q.Get("fieldManager") != "ki2-console" || r.Header.Get("Content-Type") != "application/apply-patch+yaml") {
			t.Error("unsafe apply")
		}
		if q.Get("dryRun") == "All" {
			dry.Add(1)
		} else {
			live.Add(1)
		}
		if bytes.Contains(body, []byte("reject-me")) {
			http.Error(w, "private", 422)
			return
		}
		w.Write(body)
	}))
	defer srv.Close()
	var log bytes.Buffer
	e := newEngine(&log)
	c := cluster{srv.Client(), srv.URL}
	call := func(actor string, b input) (int, obj) { return e.operate(context.Background(), c, actor, b) }
	b := input{Action: "read", Resource: "configmaps", Namespace: "team", Name: "sample"}
	code, out := call("a", b)
	if code != 200 || strings.Contains(out["yaml"].(string), "hidden") {
		t.Fatal(out)
	}
	b.YAML = out["yaml"].(string) + "data:\n  message: private\n"
	for _, action := range []string{"create", "update", "apply", "delete"} {
		b.Action = action
		old := live.Load() + deleted.Load()
		code, out = call("a", b)
		if code != 200 || live.Load()+deleted.Load() != old {
			t.Fatal(action, code, out)
		}
		confirm := input{Action: "confirm", Ticket: out["ticket"].(string)}
		if code, _ = call("b", confirm); code != 409 {
			t.Fatal("wrong user")
		}
		var wg sync.WaitGroup
		var wins atomic.Int32
		for range 5 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if code, _ := call("a", confirm); code == 200 {
					wins.Add(1)
				}
			}()
		}
		wg.Wait()
		if wins.Load() != 1 || live.Load()+deleted.Load() != old+1 {
			t.Fatal("replayed approval")
		}
	}
	if dry.Load() != 3 || deleted.Load() != 1 {
		t.Fatal(dry.Load(), deleted.Load())
	}
	b.Action = "update"
	_, plan := call("a", b)
	version.Store(2)
	if code, _ = call("a", input{Action: "confirm", Ticket: plan["ticket"].(string)}); code != 409 {
		t.Fatal(code)
	}
	if code, _ = call("a", b); code != 409 {
		t.Fatal(code)
	}
	version.Store(1)
	_, plan = call("a", b)
	id := plan["ticket"].(string)
	p := e.plans[id]
	p.expires = time.Now().Add(-time.Second)
	e.plans[id] = p
	if code, _ = call("a", input{Action: "confirm", Ticket: id}); code != 409 {
		t.Fatal("expired")
	}
	b.YAML = strings.Replace(b.YAML, "private", "reject-me", 1)
	if code, out = call("a", b); code != 422 || out["ticket"] != nil {
		t.Fatal(code, out)
	}
	if strings.Contains(log.String(), "private") || strings.Contains(log.String(), "go-") {
		t.Fatal("audit leak")
	}
	_, rows := call("a", input{Action: "audit"})
	if len(rows["items"].([]obj)) == 0 {
		t.Fatal("empty history")
	}
}
func TestDiscoverAndApplyCR(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apis":
			fmt.Fprint(w, `{"groups":[{"versions":[{"groupVersion":"example.org/v1"}]}]}`)
		case "/apis/example.org/v1":
			fmt.Fprint(w, `{"groupVersion":"example.org/v1","resources":[{"name":"widgets","namespaced":true,"kind":"Widget","verbs":["list","get","patch"]},{"name":"widgets/status","namespaced":true,"kind":"Widget","verbs":["list"]},{"name":"secrets","namespaced":true,"kind":"Secret","verbs":["list"]}]}`)
		case "/apis/apiextensions.k8s.io/v1/customresourcedefinitions/widgets.example.org":
			fmt.Fprint(w, `{"metadata":{"name":"widgets.example.org","uid":"crd1","resourceVersion":"3"},"spec":{"versions":[{"name":"v2","schema":{"openAPIV3Schema":{"properties":{"spec":{"type":"string"}}}}},{"name":"v1","schema":{"openAPIV3Schema":{"properties":{"spec":{"type":"object","properties":{"message":{"type":"string"}}}}}}}]}}`)
		case "/apis/example.org/v1/namespaces/team/widgets/example":
			if r.Method == "GET" {
				http.NotFound(w, r)
				return
			}
			if r.Method != "PATCH" {
				t.Error(r.Method)
			}
			io.Copy(w, r.Body)
		case "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews":
			fmt.Fprint(w, `{"status":{"allowed":true}}`)
		case "/apis/example.org/v1/widgets":
			fmt.Fprint(w, `{"items":[{"metadata":{"name":"example","namespace":"team"},"status":{"phase":"Ready"}}]}`)
		default:
			t.Error(r.URL)
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	e := newEngine(io.Discard)
	run := func(b input) obj {
		code, v := e.operate(t.Context(), c, "a", b)
		if code != 200 {
			t.Fatal(b.Action, code, v)
		}
		return v
	}
	if len(run(input{Action: "discover"})["versions"].([]string)) != 2 {
		t.Fatal("groups")
	}
	items := run(input{Action: "discover", Version: "example.org/v1"})["items"].([]resource)
	if len(items) != 1 {
		t.Fatal(items)
	}
	b := input{Action: "list", Resource: items[0].ID}
	if run(b)["items"].([]obj)[0]["namespace"] != "team" {
		t.Fatal("scope")
	}
	b.Action = "template"
	b.Namespace = "team"
	resultTemplate := run(b)
	if str(resultTemplate, "specSchema.properties.message.type", "") != "string" {
		t.Fatal("missing selected version's spec schema")
	}
	b.YAML = resultTemplate["yaml"].(string)
	b.Action = "apply"
	result := run(b)
	run(input{Action: "confirm", Ticket: result["ticket"].(string)})
	for _, id := range []string{"secrets", "example.org/v1/secrets", "../v1/widgets", "example.org/v1/widgets/status"} {
		if _, s := c.resolve(t.Context(), id); s == 200 {
			t.Fatal(id)
		}
	}
}

func TestDeploymentControls(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/replicasets") {
			fmt.Fprint(w, `{"items":[{"metadata":{"ownerReferences":[{"controller":true,"uid":"owner"}],"annotations":{"deployment.kubernetes.io/revision":"3"}},"spec":{"template":{"metadata":{"labels":{"pod-template-hash":"remove"}},"spec":{"containers":[{"name":"web","image":"old"}]}}}},{"metadata":{"ownerReferences":[{"controller":true,"uid":"other"}],"annotations":{"deployment.kubernetes.io/revision":"4"}}}]}`)
			return
		}
		if r.Method == "GET" {
			fmt.Fprint(w, `{"kind":"Deployment","apiVersion":"apps/v1","metadata":{"namespace":"team","name":"web","uid":"owner","resourceVersion":"8"},"spec":{"replicas":2,"template":{"spec":{"containers":[{"name":"web","image":"latest"}]}}}}`)
			return
		}
		if r.Method != "PUT" || r.URL.Query().Get("dryRun") != "All" {
			t.Error("unexpected live write")
		}
		io.Copy(w, r.Body)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	e := newEngine(io.Discard)
	n := int32(0)
	for action, want := range map[string]string{"scale": "replicas: 0", "restart": "restartedAt", "rollback": "image: old", "revisions": "3"} {
		code, out := e.operate(t.Context(), c, "user", input{Action: action, Resource: "deployments", Namespace: "team", Name: "web", Replicas: &n, Revision: "3"})
		if code != 200 {
			t.Fatal(action, out)
		}
		if action == "revisions" {
			if string(wire(out["revisions"])) != `["3"]` {
				t.Error(out)
			}
			continue
		}
		if after := out["after"].(string); !strings.Contains(after, want) || strings.Contains(after, "pod-template-hash") {
			t.Error(after)
		}
	}
}
func TestCRDTemplateAndForbiddenDelete(t *testing.T) {
	r := resource{"apiextensions.k8s.io/v1/customresourcedefinitions", "apiextensions.k8s.io/v1", "CustomResourceDefinition", false}
	b := input{Action: "create", Resource: r.ID}
	manifest, ok := parseManifest(template(r, ""), r, &b)
	if !ok || b.Name != "widgets.example.org" || field(manifest, "spec.scope") != "Namespaced" {
		t.Fatal("CRD")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			fmt.Fprint(w, `{"metadata":{"namespace":"team","uid":"one","name":"demo","resourceVersion":"8"}}`)
		case "POST":
			fmt.Fprint(w, `{"status":{"allowed":false}}`)
		default:
			t.Error("delete must never be sent")
		}
	}))
	defer srv.Close()
	e := newEngine(io.Discard)
	code, data := e.operate(t.Context(), cluster{srv.Client(), srv.URL}, "user", input{Resource: "pods", Action: "delete", Name: "demo", Namespace: "team"})
	if code != 403 || data["ticket"] != nil || len(e.plans) != 0 {
		t.Fatal(code, data)
	}
}

func TestNamespaceForm(t *testing.T) {
	const current = `{"apiVersion":"v1","kind":"Namespace","metadata":{"name":"team","resourceVersion":"7","uid":"id","labels":{"team":"ops"},"annotations":{"owner":"infra"}},"spec":{"finalizers":["kubernetes"]},"status":{"phase":"Active"}}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.URL.Path == "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews":
			fmt.Fprint(w, `{"status":{"allowed":true}}`)
		case r.Method == "GET" && r.URL.Path == "/api/v1/namespaces/team":
			fmt.Fprint(w, current)
		case r.Method == "PUT" && r.URL.Path == "/api/v1/namespaces/team" && r.URL.Query().Get("dryRun") == "All":
			_, _ = io.Copy(w, r.Body)
		default:
			t.Errorf("unexpected call %s %s", r.Method, r.URL.Path)
			w.WriteHeader(400)
		}
	}))
	defer srv.Close()
	e := newEngine(io.Discard)
	c := cluster{srv.Client(), srv.URL}
	b := input{Action: "read", Resource: "namespaces", Name: "team"}
	code, out := e.operate(context.Background(), c, "test", b)
	if code != 200 {
		t.Fatalf("read %d", code)
	}
	m := object(out["namespaceObject"])
	if str(m, "metadata.resourceVersion", "") != "7" || str(m, "metadata.annotations.owner", "") != "infra" || m["status"] != nil {
		t.Fatal("namespace form metadata")
	}
	b.Action = "update"
	b.YAML = string(wire(m))
	code, out = e.operate(context.Background(), c, "test", b)
	if code != 200 || out["ticket"] == nil {
		t.Fatalf("preview %d", code)
	}
	object(m["metadata"])["resourceVersion"] = "6"
	b.YAML = string(wire(m))
	code, _ = e.operate(context.Background(), c, "test", b)
	if code != 409 {
		t.Fatalf("stale form %d", code)
	}
}

func TestMigrationDetailsMatchesVMIUID(t *testing.T) {
	for _, tc := range []struct {
		name       string
		vmiUID     string
		status     int
		wantTarget string
	}{
		{"same-migration", "migration-1", 200, "worker-2"},
		{"newer-migration", "migration-2", 200, ""},
		{"vmi-rbac-denied", "migration-1", 403, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/apis/kubevirt.io/v1/namespaces/team/virtualmachineinstances/demo" {
					t.Errorf("unexpected request %s", r.URL.Path)
				}
				w.WriteHeader(tc.status)
				fmt.Fprintf(w, `{"kind":"VirtualMachineInstance","metadata":{"name":"demo","namespace":"team","uid":"vmi-one","resourceVersion":"1"},"status":{"migrationState":{"migrationUid":%q,"sourceNode":"other","targetNode":"worker-2"}}}`, tc.vmiUID)
			}))
			defer srv.Close()
			c := cluster{srv.Client(), srv.URL}
			data := c.migrationDetails(t.Context(), resource{Kind: "VirtualMachineInstanceMigration", Version: "kubevirt.io/v1"}, input{Namespace: "team"}, obj{
				"metadata": obj{"uid": "migration-1"},
				"spec":     obj{"vmiName": "demo"},
				"status":   obj{"phase": "Running", "migrationState": obj{"sourceNode": "worker-1"}},
			})
			if data["phase"] != "Running" || data["sourceNode"] != "worker-1" || data["targetNode"] != tc.wantTarget {
				t.Fatalf("unexpected migration details: %#v", data)
			}
		})
	}
}
