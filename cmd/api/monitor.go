package main

import (
	"context"
	"math"
	"regexp"
	"sort"
	"sync"

	quantity "k8s.io/apimachinery/pkg/api/resource"
)

var addonName = regexp.MustCompile("(?i)(^|-)(prometheus|grafana|loki|alertmanager|metrics-server|cert-manager|metallb|ingress-nginx|ki2)(-|$)")

func metricTotal(items []any, key string, factor float64) any {
	if len(items) == 0 {
		return nil
	}
	total := 0.0
	for _, v := range items {
		row, _ := v.(obj)
		q, err := quantity.ParseQuantity(str(row, "usage."+key, ""))
		if err != nil || q.Sign() < 0 {
			return nil
		}
		total += q.AsApproximateFloat64()
	}
	n := math.Round(total*factor*100) / 100
	if math.IsInf(n, 0) || math.IsNaN(n) {
		return nil
	}
	return n
}

// Project only the fields the dashboard displays. Never forward raw events or Pod specs.
func monitorRow(kind string, x obj) obj {
	row := obj{"name": str(x, "metadata.name", "")}
	if ns := str(x, "metadata.namespace", ""); ns != "" {
		row["namespace"] = ns
	}
	switch kind {
	case "events":
		row["name"] = str(x, "involvedObject.name", "")
		row["kind"] = str(x, "involvedObject.kind", "")
		row["type"] = str(x, "type", "")
		row["reason"] = str(x, "reason", "")
		row["count"] = num(x, "count", 1)
		row["time"] = str(x, "lastTimestamp", str(x, "eventTime", str(x, "metadata.creationTimestamp", "")))
	case "addons":
		labels, _ := field(x, "metadata.labels").(obj)
		id, _ := labels["app.kubernetes.io/name"].(string)
		if id == "" {
			id = str(labels, "app", row["name"].(string))
		}
		if !addonName.MatchString(id) {
			return nil
		}
		conditions, _ := field(x, "status.conditions").([]any)
		row["ready"] = false
		for _, item := range conditions {
			c, _ := item.(obj)
			if c["type"] == "Ready" && c["status"] == "True" {
				row["ready"] = true
				break
			}
		}
	default:
		uses, ok := x["containers"].([]any)
		if !ok {
			uses = []any{x}
		}
		row["cpu"] = metricTotal(uses, "cpu", 1000)
		row["memory"] = metricTotal(uses, "memory", 1.0/1048576)
		row["time"] = x["timestamp"]
	}
	return row
}

func (c cluster) monitorList(ctx context.Context, kind, path string) obj {
	data, status := c.call(ctx, "GET", path+"?limit=250", nil)
	items, ok := data["items"].([]any)
	if status != 200 || !ok {
		if status == 200 {
			status = 502
		}
		return obj{"status": status, "items": []obj{}}
	}
	rows := []obj{}
	for _, item := range items[:min(250, len(items))] {
		x, ok := item.(obj)
		if !ok || str(x, "metadata.name", "") == "" {
			return obj{"status": 502, "items": []obj{}}
		}
		if row := monitorRow(kind, x); row != nil {
			rows = append(rows, row)
		}
	}
	if kind == "events" {
		sort.SliceStable(rows, func(i, j int) bool { return rows[i]["time"].(string) > rows[j]["time"].(string) })
	}
	return obj{"status": 200, "items": rows, "partial": len(items) > 250 || str(data, "metadata.continue", "") != ""}
}

func (c cluster) monitor(ctx context.Context, ns string) (int, obj) {
	scope := ""
	if ns != "" {
		if !namespaces.MatchString(ns) {
			return upstream(400)
		}
		scope = "/namespaces/" + ns
	}
	const metrics = "/apis/metrics.k8s.io/v1beta1"
	paths := map[string]string{"pods": metrics + scope + "/pods", "events": "/api/v1" + scope + "/events", "addons": "/api/v1" + scope + "/pods"}
	if ns == "" {
		paths["nodes"] = metrics + "/nodes"
	}
	out := obj{"nodes": nil}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for kind, path := range paths {
		wg.Go(func() {
			result := c.monitorList(ctx, kind, path)
			mu.Lock()
			out[kind] = result
			mu.Unlock()
		})
	}
	wg.Wait()
	return 200, out
}
