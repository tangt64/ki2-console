package main

import "testing"

func TestPinnedPodImageUsage(t *testing.T) {
	ref := "registry.example.org/demo/web@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	images := map[string]*imageUsage{}
	for _, name := range []string{"operator-1", "operator-2", "web-1"} {
		collectUsage(obj{"metadata": obj{"namespace": "demo", "name": name}, "spec": obj{"containers": []any{obj{"name": "app", "image": ref}}}}, images)
	}
	if len(images) != 1 || images[ref] == nil || len(images[ref].Pods) != 3 {
		t.Fatal(images)
	}
	t.Log(images[ref].Pods)
}
