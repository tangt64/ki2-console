//go:build kindintegration

package main

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"k8s.io/client-go/rest"
)

// Run only through tools/kind-revisions.sh with ephemeral credentials.
func TestKindRevisionMatrix(t *testing.T) {
	ns := os.Getenv("KI2_TEST_NS")
	u, err := url.Parse(os.Getenv("KI2_TEST_API"))
	if err != nil || u.Scheme != "https" || u.Hostname() != "127.0.0.1" || !strings.HasPrefix(ns, "ki2-journal-") {
		t.Fatal("requires a local kind sandbox")
	}
	ca, err := base64.StdEncoding.DecodeString(os.Getenv("KI2_TEST_CA"))
	if err != nil || len(ca) == 0 {
		t.Fatal("missing CA")
	}
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	cfg := &rest.Config{Host: u.String(), BearerToken: os.Getenv("KI2_TEST_EDITOR")}
	cfg.CAData = ca
	editor, err := connect(cfg)
	if err != nil {
		t.Fatal(err)
	}
	ro := rest.CopyConfig(cfg)
	ro.BearerToken = os.Getenv("KI2_TEST_READER")
	reader, err := connect(ro)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.WithValue(t.Context(), noticePrincipal{}, "editor")
	ctx = context.WithValue(ctx, taskGuard{}, func() bool { return true })
	e := newEngine(io.Discard)
	e.state = nil
	op := func(c cluster, actor string, b input, want int) obj {
		t.Helper()
		code, v := e.operate(ctx, c, actor, b)
		if code != want {
			t.Fatalf("%s %s %s %s got %d want %d: %v", actor, b.Resource, b.Action, b.ID, code, want, v["error"])
		}
		return v
	}
	apply := func(b input) {
		t.Helper()
		plan := op(editor, "editor", b, 200)
		if b.Action == "update" && !strings.Contains(fmt.Sprint(plan["scaleRisk"]), "GitOps") {
			t.Fatal("GitOps warning missing")
		}
		op(editor, "editor", input{Action: "confirm", Ticket: plan["ticket"].(string)}, 200)
	}
	read := func(b input) string {
		t.Helper()
		b.Action = "read"
		b.YAML = ""
		return op(editor, "editor", b, 200)["yaml"].(string)
	}
	pod := "{automountServiceAccountToken: false, nodeSelector: {ki2-test-never: " + ns + "}, containers: [{name: main, image: busybox:1.36, imagePullPolicy: Never}]}"
	for _, id := range []string{"deployments", "replicasets", "statefulsets", "daemonsets", "cronjobs", "services", "ingresses", "networkpolicies"} {
		r := builtIn(id)
		template := "{metadata: {labels: {app: " + id + ", color: violet}}, spec: " + pod + "}"
		spec := "selector: {matchLabels: {app: " + id + "}}, template: " + template
		switch id {
		case "statefulsets":
			spec = "serviceName: headless, replicas: 0, " + spec
		case "deployments", "replicasets":
			spec = "replicas: 0, " + spec
		case "cronjobs":
			spec = "schedule: '0 0 * * *', suspend: true, jobTemplate: {metadata: {labels: {color: violet}}, spec: {template: {spec: {restartPolicy: Never, automountServiceAccountToken: false, containers: [{name: main, image: busybox:1.36}]}}}}"
		case "services":
			spec = "selector: {color: violet}, ports: [{port: 80}]"
		case "ingresses":
			spec = "ingressClassName: ki2-test-unused, rules: [{host: violet.invalid, http: {paths: [{path: /, pathType: Prefix, backend: {service: {name: services, port: {number: 80}}}}]}}]"
		case "networkpolicies":
			spec = "podSelector: {matchLabels: {color: violet}}, policyTypes: [Ingress]"
		}
		b := input{Action: "create", Resource: id, Name: id, Namespace: ns, YAML: fmt.Sprintf("apiVersion: %s\nkind: %s\nmetadata: {name: %s, namespace: %s, labels: {kustomize.toolkit.fluxcd.io/name: fixture}}\nspec: {%s}\n", r.Version, r.Kind, id, ns, spec)}
		apply(b)
		b.Action = "update"
		for i := 0; i < 6; i++ {
			original := read(b)
			if !strings.Contains(original, "violet") {
				t.Fatal("no original", id)
			}
			b.YAML = strings.ReplaceAll(original, "violet", "yellow")
			// Controllers may update status between the GET and the dry run.
			readerCode, _ := e.operate(ctx, reader, "reader", b)
			if readerCode == 409 && i < 5 {
				time.Sleep(300 * time.Millisecond)
				continue
			}
			if readerCode != 403 {
				t.Fatal(id, "reader must be denied", readerCode)
			}
			code, plan := e.operate(ctx, editor, "editor", b)
			if code == 409 {
				time.Sleep(300 * time.Millisecond)
				continue
			}
			if code != 200 || !strings.Contains(fmt.Sprint(plan["scaleRisk"]), "GitOps") {
				t.Fatal(id, code, plan["error"])
			}
			status, _ := e.operate(ctx, editor, "editor", input{Action: "confirm", Ticket: plan["ticket"].(string)})
			if status == 409 {
				time.Sleep(300 * time.Millisecond)
				continue
			}
			if status != 200 {
				t.Fatal(id, status)
			}
			break
		}
		if !strings.Contains(read(b), "yellow") {
			t.Fatal(id, "update failed")
		}
		h := input{Action: "read", Resource: id, Name: id, Namespace: ns, ID: "spec-history"}
		history := op(editor, "editor", h, 200)["items"].([]obj)
		if len(history) != 1 {
			t.Fatal(id, "missing history")
		}
		h.Input = history[0]["id"].(string)
		op(reader, "reader", h, 404)
		for j := 0; j < 6; j++ {
			b.YAML = op(editor, "editor", h, 200)["yaml"].(string)
			code, v := e.operate(ctx, editor, "editor", b)
			if code == 200 {
				code, _ = e.operate(ctx, editor, "editor", input{Action: "confirm", Ticket: v["ticket"].(string)})
			}
			if code == 409 {
				time.Sleep(300 * time.Millisecond)
				continue
			}
			if code != 200 {
				t.Fatal(id, "restore", code)
			}
			break
		}
		if !strings.Contains(read(b), "violet") {
			t.Fatal(id, "restore mismatch")
		}
		t.Log(id, "updated, restored, foreign revision hidden, reader denied")
	}
	preview := input{Action: "delete", Namespace: ns, Resource: "services", Name: "services"}
	op(reader, "reader", preview, 403)
	ko, en := reader.deletionImpact(t.Context(), builtIn("services"), preview)
	if !strings.Contains(ko, "조회 권한 없음") || !strings.Contains(en, "count unknown") || strings.Contains(ko, "연결 0개") {
		t.Fatal(ko, en)
	}
	deletePlan := op(editor, "editor", preview, 200)
	warning := fmt.Sprint(deletePlan["scaleRisk"])
	english := fmt.Sprint(deletePlan["scaleRiskEn"])
	for _, part := range []string{"Access denied:", "Ingress/ingresses", "GitOps", "Partial results"} {
		if !strings.Contains(english, part) {
			t.Fatal(english)
		}
	}
	t.Log("get-only reader: unknown link count, partial editor: bilingual denial and visible links")
	if !strings.Contains(warning, "Ingress/ingresses") || !strings.Contains(warning, "일부만 조회됨") || !strings.Contains(warning, "GitOps") {
		t.Fatal(warning)
	}
	t.Log("delete preview: route, partial RBAC and GitOps detected; no deletion")
	b := input{Action: "update", Namespace: ns, Resource: "deployments", Name: "deployments"}
	b.YAML = strings.Replace(read(b), "replicas: 0", "replicas: 1", 1)
	plan := op(editor, "editor", b, 200)
	call := func(cmd taskCommand, want int) obj {
		t.Helper()
		code, res := e.taskAPI(ctx, cfg, "editor", string(wire(cmd)))
		if code != want {
			t.Fatal(cmd.Op, code)
		}
		return res
	}
	cmd := taskCommand{Op: "start", Tickets: []string{plan["ticket"].(string)}}
	id := call(cmd, 202)["id"].(string)
	for i := 0; i < 60; i++ {
		if strings.Contains(read(b), "replicas: 1") {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if !strings.Contains(read(b), "replicas: 1") {
		t.Fatal("not applied")
	}
	stop := taskCommand{Op: "stop", ID: id}
	wrong := context.WithValue(ctx, noticePrincipal{}, "reader")
	if code, _ := e.taskAPI(wrong, ro, "reader", string(wire(stop))); code != 409 {
		t.Fatal("foreign stop", code)
	}
	call(stop, 200)
	for i := 0; i < 80; i++ {
		task := call(taskCommand{Op: "list"}, 200)["items"].([]helmTask)[0]
		if task.State == "stopped" {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if call(taskCommand{Op: "list"}, 200)["items"].([]helmTask)[0].State != "stopped" || !strings.Contains(read(b), "replicas: 1") {
		t.Fatal("stop did not preserve change")
	}
	call(cmd, 409)
	b.YAML = strings.Replace(read(b), "replicas: 1", "replicas: 0", 1)
	apply(b)
	if !strings.Contains(read(b), "replicas: 0") {
		t.Fatal("new review failed")
	}
	t.Log("foreign stop rejected, stopped without undo, replay denied, fresh review succeeded")
}
