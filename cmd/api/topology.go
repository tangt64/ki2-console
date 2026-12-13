package main

import (
	"context"
	"sync"
)

type topologySource struct{ kind, path string }

var topologySources = []topologySource{
	{"Ingress", "/apis/networking.k8s.io/v1/namespaces/"},
	{"Service", "/api/v1/namespaces/"},
	{"EndpointSlice", "/apis/discovery.k8s.io/v1/namespaces/"},
	{"Pod", "/api/v1/namespaces/"},
	{"Deployment", "/apis/apps/v1/namespaces/"},
	{"ReplicaSet", "/apis/apps/v1/namespaces/"},
	{"StatefulSet", "/apis/apps/v1/namespaces/"},
	{"DaemonSet", "/apis/apps/v1/namespaces/"},
	{"Job", "/apis/batch/v1/namespaces/"},
	{"CronJob", "/apis/batch/v1/namespaces/"},
	{"PersistentVolumeClaim", "/api/v1/namespaces/"},
	{"NetworkPolicy", "/apis/networking.k8s.io/v1/namespaces/"},
}

var topologyPlural = map[string]string{
	"Ingress": "ingresses", "Service": "services", "EndpointSlice": "endpointslices", "Pod": "pods",
	"Deployment": "deployments", "ReplicaSet": "replicasets", "StatefulSet": "statefulsets", "DaemonSet": "daemonsets",
	"Job": "jobs", "CronJob": "cronjobs", "PersistentVolumeClaim": "persistentvolumeclaims", "NetworkPolicy": "networkpolicies",
}

func (c cluster) topology(ctx context.Context, ns string) (int, obj) {
	if !namespaces.MatchString(ns) {
		return upstream(400)
	}
	type result struct {
		source topologySource
		data   obj
		code   int
	}
	results := make([]result, len(topologySources))
	var group sync.WaitGroup
	slots := make(chan struct{}, 4)
	for i, source := range topologySources {
		group.Go(func() {
			select {
			case slots <- struct{}{}:
			case <-ctx.Done():
				results[i] = result{source: source, code: 504}
				return
			}
			defer func() { <-slots }()
			data, code := c.call(ctx, "GET", source.path+ns+"/"+topologyPlural[source.kind]+"?limit=100", nil)
			results[i] = result{source, data, code}
		})
	}
	group.Wait()
	resources := map[string][]obj{}
	issues := []obj{}
	for _, r := range results {
		if r.code != 200 || str(r.data, "metadata.continue", "") != "" {
			issues = append(issues, obj{"kind": r.source.kind, "status": r.code, "partial": r.code == 200})
		}
		if r.code != 200 {
			continue
		}
		for _, entry := range array(r.data, "items") {
			item := object(entry)
			if str(item, "metadata.namespace", "") == ns {
				resources[r.source.kind] = append(resources[r.source.kind], item)
			}
		}
	}
	nodes, edges, truncated := topologyGraph(ns, resources)
	return 200, obj{"nodes": nodes, "edges": edges, "issues": issues, "truncated": truncated}
}

func topologyGraph(ns string, resources map[string][]obj) ([]obj, []obj, bool) {
	nodes, edges := []obj{}, []obj{}
	byName, byUID := map[string]string{}, map[string]string{}
	seen := map[[3]string]bool{}
	truncated := false
	for _, source := range topologySources {
		if source.kind == "EndpointSlice" {
			continue
		}
		for _, item := range resources[source.kind] {
			name, uid := str(item, "metadata.name", ""), str(item, "metadata.uid", "")
			if name == "" || uid == "" {
				continue
			}
			if len(nodes) >= 250 {
				truncated = true
				continue
			}
			key := source.kind + "/" + name
			byName[key], byUID[uid] = key, key
			value := phase(topologyPlural[source.kind], item)
			nodes = append(nodes, obj{"id": key, "kind": source.kind, "resource": topologyPlural[source.kind], "name": name, "status": value})
		}
	}
	link := func(from, to, kind, state string) {
		key := [3]string{from, to, kind}
		if from == "" || to == "" || from == to || seen[key] {
			return
		}
		if len(edges) >= 600 {
			truncated = true
			return
		}
		seen[key] = true
		edges = append(edges, obj{"from": from, "to": to, "kind": kind, "state": state})
	}
	for _, source := range topologySources {
		for _, item := range resources[source.kind] {
			id := byUID[str(item, "metadata.uid", "")]
			for _, r := range array(item, "metadata.ownerReferences") {
				ref := object(r)
				link(byUID[str(ref, "uid", "")], id, "owner", "")
			}
			if source.kind == "Pod" {
				for _, v := range array(item, "spec.volumes") {
					claim := str(object(v), "persistentVolumeClaim.claimName", "")
					link(id, byName["PersistentVolumeClaim/"+claim], "volume", "")
				}
			}
			if source.kind == "Ingress" {
				backend := func(value obj) { link(id, byName["Service/"+str(value, "service.name", "")], "route", "") }
				backend(object(field(item, "spec.defaultBackend")))
				for _, r := range array(item, "spec.rules") {
					for _, p := range array(object(r), "http.paths") {
						backend(object(field(object(p), "backend")))
					}
				}
			}
		}
	}
	endpoints := map[[2]string]string{}
	for _, item := range resources["EndpointSlice"] {
		service, _ := object(field(item, "metadata.labels"))["kubernetes.io/service-name"].(string)
		for _, e := range array(item, "endpoints") {
			endpoint := object(e)
			if str(endpoint, "targetRef.kind", "") != "Pod" || str(endpoint, "targetRef.namespace", ns) != ns {
				continue
			}
			pod := byUID[str(endpoint, "targetRef.uid", "")]
			key := [2]string{byName["Service/"+service], pod}
			if key[0] == "" || pod == "" {
				continue
			}
			state := "ready"
			if field(endpoint, "conditions.terminating") == true {
				state = "terminating"
			} else if field(endpoint, "conditions.ready") == false || field(endpoint, "conditions.serving") == false {
				state = "not-ready"
			}
			if old := endpoints[key]; old == "" || state == "ready" || old == "terminating" {
				endpoints[key] = state
			}
		}
	}
	for _, from := range nodes {
		if from["kind"] != "Service" {
			continue
		}
		for _, to := range nodes {
			if to["kind"] != "Pod" {
				continue
			}
			pair := [2]string{from["id"].(string), to["id"].(string)}
			if state := endpoints[pair]; state != "" {
				link(pair[0], pair[1], "endpoint", state)
			}
		}
	}
	return nodes, edges, truncated
}
