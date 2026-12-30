package main

import (
	"context"
	"io"
	"strings"
	"testing"
	"time"
)

func TestSpecJournal(t *testing.T) {
	e := newEngine(io.Discard)
	r := builtIn("deployments")
	m := obj{"metadata": obj{"uid": "abc", "name": "api", "namespace": "shop", "resourceVersion": "5", "labels": obj{"kustomize.toolkit.fluxcd.io/name": "prod"}}, "spec": obj{"replicas": 1}}
	if !managedByGit(m) {
		t.Fatal("gitops marker")
	}
	e.remember("one", "cluster", r, m)
	m["spec"] = obj{"replicas": 2}
	object(m["metadata"])["resourceVersion"] = "6"
	_, rows := e.previous("one", "cluster", r, m, "")
	id := rows["items"].([]obj)[0]["id"].(string)
	for _, pair := range [][2]string{{"two", "cluster"}, {"one", "other"}} {
		if code, _ := e.previous(pair[0], pair[1], r, m, id); code != 404 {
			t.Fatal("scope leak")
		}
	}
	code, res := e.previous("one", "cluster", r, m, id)
	if code != 200 || !strings.Contains(res["yaml"].(string), "replicas: 1") || str(m, "metadata.resourceVersion", "") != "6" {
		t.Fatal(res)
	}
	object(m["metadata"])["uid"] = "new"
	if code, _ = e.previous("one", "cluster", r, m, id); code != 404 {
		t.Fatal("recreated resource")
	}
	object(m["metadata"])["uid"] = "abc"
	e.revisions[0].at = time.Now().Add(-25 * time.Hour)
	if code, _ = e.previous("one", "cluster", r, m, id); code != 404 {
		t.Fatal("expired")
	}
	e.remember("one", "cluster", resource{ID: "secrets"}, m)
	if len(e.revisions) != 1 {
		t.Fatal("secret snapshot")
	}
	if ko, en := (cluster{}).deletionImpact(context.Background(), r, input{}); !strings.Contains(ko, "클러스터") || !strings.Contains(en, "Cluster-wide") {
		t.Fatal("scope warning")
	}
}

func TestPartialImpact(t *testing.T) {
	g := obj{"nodes": []obj{{"id": "Service/demo"}}, "edges": []obj{}, "issues": []obj{}}
	check := func(target, expected string) {
		t.Helper()
		ko, en := describeImpact(g, target)
		if !strings.Contains(en, expected) || (expected != "links: 0" && strings.Contains(ko, "연결 0개")) {
			t.Fatal(ko, en)
		}
	}
	check("Service/demo", "links: 0")
	check("Service/missing", "count unknown")
	g["truncated"] = true
	check("Service/demo", "count unknown")
	g["truncated"] = false
	g["issues"] = []obj{{"kind": "Ingress", "status": 403}}
	check("Service/demo", "count unknown")
	check("Service/demo", "Access denied: Ingress")
}
