package main

import (
	"context"
	"encoding/json"
	"math"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"sync"
	"time"

	quantity "k8s.io/apimachinery/pkg/api/resource"
)

func grafanaDashboardURL() string {
	raw := os.Getenv("KI2_GRAFANA_DASHBOARD_URL")
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil {
		return ""
	}
	if u.Scheme == "https" || u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost") {
		return u.String()
	}
	return ""
}

func (c cluster) promAlerts(ctx context.Context, base, ns string) obj {
	data, status := c.call(ctx, "GET", base+"/alerts", nil)
	alerts := []obj{}
	if status != 200 {
		return obj{"status": status, "items": alerts}
	}
	partial := false
	for _, value := range array(data, "data.alerts") {
		alert := object(value)
		namespace := str(alert, "labels.namespace", "")
		if ns != "" && namespace != ns {
			continue
		}
		if len(alerts) >= 50 {
			partial = true
			break
		}
		alerts = append(alerts, obj{
			"name":      str(alert, "labels.alertname", ""),
			"namespace": namespace,
			"severity":  str(alert, "labels.severity", ""),
			"state":     str(alert, "state", ""),
			"time":      str(alert, "activeAt", ""),
		})
	}
	return obj{"status": status, "items": alerts, "partial": partial}
}

func (c cluster) promAlertHistory(ctx context.Context, base, ns string) obj {
	end := time.Now().UTC().Truncate(time.Minute)
	filter := `alertstate="firing"`
	if ns != "" {
		filter += ",namespace=" + strconv.Quote(ns)
	}
	query := "max by (namespace, alertname, severity) (ALERTS{" + filter + "})"
	params := url.Values{
		"query": {query}, "start": {end.Add(-time.Hour).Format(time.RFC3339)}, "end": {end.Format(time.RFC3339)},
		"step": {"60s"}, "limit": {"51"}, "timeout": {"4s"},
	}
	data, status := c.call(ctx, "GET", base+"/query_range?"+params.Encode(), nil)
	items := []obj{}
	partial := false
	if status == 200 {
		for _, value := range array(data, "data.result") {
			series := object(value)
			name, namespace := str(series, "metric.alertname", ""), str(series, "metric.namespace", "")
			if name == "" || (ns != "" && namespace != ns) {
				continue
			}
			values := array(series, "values")
			var first, last float64
			for _, point := range values {
				pair, ok := point.([]any)
				if !ok || len(pair) != 2 || pair[1] != "1" {
					continue
				}
				raw, ok := pair[0].(json.Number)
				stamp, err := raw.Float64()
				if !ok || err != nil || stamp <= 0 || math.IsInf(stamp, 0) || math.IsNaN(stamp) {
					continue
				}
				if first == 0 || stamp < first {
					first = stamp
				}
				last = math.Max(last, stamp)
			}
			if first != 0 {
				items = append(items, obj{"name": name, "namespace": namespace, "severity": str(series, "metric.severity", ""), "first": first, "last": last})
			}
		}
		partial = len(items) > 50 || len(array(data, "warnings")) > 0
		sort.SliceStable(items, func(i, j int) bool { return items[i]["last"].(float64) > items[j]["last"].(float64) })
		items = items[:min(50, len(items))]
	}
	return obj{"status": status, "items": items, "partial": partial}
}

func prometheusAPIPath() string {
	namespace, service := os.Getenv("KI2_PROMETHEUS_NAMESPACE"), os.Getenv("KI2_PROMETHEUS_SERVICE")
	if !namespaces.MatchString(namespace) || !namespaces.MatchString(service) {
		return ""
	}
	port := os.Getenv("KI2_PROMETHEUS_PORT_NAME")
	if port == "" {
		port = "http"
	}
	if !namespaces.MatchString(port) {
		return ""
	}
	return "/api/v1/namespaces/" + namespace + "/services/http:" + service + ":" + port + "/proxy/api/v1"
}

// Optional series use the caller's Kubernetes identity and the Service proxy ACL.
func (c cluster) promUsage(ctx context.Context, ns string, includeHistory, includePodTotals bool) obj {
	path := prometheusAPIPath()
	if path == "" {
		return nil
	}
	containerFilter := `namespace!="",pod!="",container!="",container!="POD"`
	podFilter := `namespace!="",pod!="",interface!="lo"`
	storageFilter := `namespace!="",persistentvolumeclaim!=""`
	if ns != "" {
		match := `namespace="` + ns + `",`
		containerFilter = match + `pod!="",container!="",container!="POD"`
		podFilter = match + `pod!="",interface!="lo"`
		storageFilter = match + `persistentvolumeclaim!=""`
	}
	queries := map[string]string{
		"rx":               "sum(rate(container_network_receive_bytes_total{" + podFilter + "}[5m]))",
		"tx":               "sum(rate(container_network_transmit_bytes_total{" + podFilter + "}[5m]))",
		"storage":          "sum(max by (namespace,persistentvolumeclaim) (kubelet_volume_stats_used_bytes{" + storageFilter + "}))",
		"storageRequested": "sum(max by (namespace,persistentvolumeclaim) (kube_persistentvolumeclaim_resource_requests_storage_bytes{" + storageFilter + "}))",
	}
	if includePodTotals {
		queries["cpu"] = "1000 * sum(max by (namespace,pod,container,id,cpu) (rate(container_cpu_usage_seconds_total{" + containerFilter + "}[5m])))"
		queries["memory"] = "sum(max by (namespace,pod,container,id) (container_memory_working_set_bytes{" + containerFilter + "})) / 1048576"
	}
	result := obj{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	wg.Go(func() {
		alerts := c.promAlerts(ctx, path, ns)
		mu.Lock()
		result["alerts"] = alerts
		mu.Unlock()
	})
	if includeHistory {
		wg.Go(func() {
			history := c.promAlertHistory(ctx, path, ns)
			mu.Lock()
			result["alertHistory"] = history
			mu.Unlock()
		})
	}
	for key, query := range queries {
		wg.Go(func() {
			data, code := c.call(ctx, "GET", path+"/query?"+url.Values{"query": {query}, "timeout": {"4s"}}.Encode(), nil)
			entry := obj{"status": code}
			if code == 200 {
				rows := array(data, "data.result")
				if len(rows) == 1 {
					samples := array(object(rows[0]), "value")
					if len(samples) == 2 {
						raw, _ := samples[1].(string)
						v, err := strconv.ParseFloat(raw, 64)
						if err == nil && !math.IsNaN(v) && !math.IsInf(v, 0) {
							entry["value"] = v
						}
					}
				}
			}
			mu.Lock()
			result[key] = entry
			mu.Unlock()
		})
	}
	wg.Wait()
	return result
}

var addonName = regexp.MustCompile("(?i)(^|-)(prometheus|grafana|loki|alertmanager|metrics-server|cert-manager|metallb|ingress-nginx|ki2|zot|tekton|virt-operator|virt-api|virt-handler|virt-controller|source-controller|kustomize-controller|helm-controller|notification-controller|image-automation-controller|image-reflector-controller|source-watcher)(-|$)")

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
	case "nodeInventory":
		return row
	case "events":
		row["name"] = str(x, "involvedObject.name", "")
		row["kind"] = str(x, "involvedObject.kind", "")
		row["uid"] = str(x, "involvedObject.uid", "")
		row["targetNamespace"] = str(x, "involvedObject.namespace", "")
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

func (c cluster) monitorList(ctx context.Context, kind, path, eventUID string) obj {
	query := url.Values{"limit": {"250"}}
	if kind == "events" && eventUID != "" {
		query.Set("fieldSelector", "involvedObject.uid="+eventUID)
	}
	data, status := c.call(ctx, "GET", path+"?"+query.Encode(), nil)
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

var eventUIDPattern = regexp.MustCompile("^[a-zA-Z0-9._-]{1,128}$")

func (c cluster) monitor(ctx context.Context, ns string, includeNodes bool, eventUID string) (int, obj) {
	if eventUID != "" && !eventUIDPattern.MatchString(eventUID) {
		return upstream(400)
	}
	scope := ""
	if ns != "" {
		if !namespaces.MatchString(ns) {
			return upstream(400)
		}
		scope = "/namespaces/" + ns
	}
	const metrics = "/apis/metrics.k8s.io/v1beta1"
	paths := map[string]string{"pods": metrics + scope + "/pods", "events": "/api/v1" + scope + "/events", "addons": "/api/v1" + scope + "/pods"}
	if ns == "" || includeNodes {
		paths["nodes"] = metrics + "/nodes"
	}
	out := obj{"nodes": nil}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for kind, path := range paths {
		wg.Go(func() {
			result := c.monitorList(ctx, kind, path, eventUID)
			mu.Lock()
			out[kind] = result
			mu.Unlock()
		})
	}
	wg.Wait()
	return 200, out
}

func (c cluster) promNodeUsage(ctx context.Context) obj {
	path := prometheusAPIPath()
	if path == "" {
		return nil
	}
	inventory := c.monitorList(ctx, "nodeInventory", "/api/v1/nodes", "")
	nodes, _ := inventory["items"].([]obj)
	if inventory["status"] != 200 || len(nodes) == 0 {
		return nil
	}
	// The standalone chart keeps the root cgroup, while kube-prometheus-stack
	// drops it by default. Node Exporter carries the hostname in node_uname_info.
	const selector = `id="/",metrics_path="/metrics/cadvisor"`
	const uname = `max by (instance,job,nodename) (node_uname_info{job="node-exporter",nodename!=""})`
	byHost := func(expr string) string {
		host := "max by (nodename) ((" + expr + ") * on (instance,job) group_left(nodename) (" +
			uname + " and on (instance,job) (count by (instance,job) (" + uname + ") == 1)))"
		return `label_replace(` + host + `, "instance", "$1", "nodename", "(.+)")`
	}
	queries := map[string]string{
		"cpu": "1000 * (max by (instance) (sum by (instance,job) (rate(container_cpu_usage_seconds_total{" + selector + "}[5m]))) or on (instance) " +
			byHost(`sum by (instance,job) (1 - rate(node_cpu_seconds_total{job="node-exporter",mode="idle"}[5m]))`) + ")",
		"memory": "(max by (instance) (container_memory_working_set_bytes{" + selector + "}) or on (instance) " +
			byHost(`node_memory_MemTotal_bytes{job="node-exporter"} - node_memory_MemAvailable_bytes{job="node-exporter"}`) + ") / 1048576",
	}
	allowed := make(map[string]obj, len(nodes))
	for _, node := range nodes {
		name := node["name"].(string)
		allowed[name] = obj{"name": name, "cpu": nil, "memory": nil}
	}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for kind, query := range queries {
		wg.Go(func() {
			data, status := c.call(ctx, "GET", path+"/query?"+url.Values{"query": {query}, "timeout": {"4s"}}.Encode(), nil)
			if status != 200 {
				return
			}
			for _, entry := range array(data, "data.result") {
				series := object(entry)
				node := allowed[str(series, "metric.instance", "")]
				sample := array(series, "value")
				if node == nil || len(sample) != 2 {
					continue
				}
				raw, _ := sample[1].(string)
				v, err := strconv.ParseFloat(raw, 64)
				if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
					continue
				}
				mu.Lock()
				node[kind] = math.Round(v*100) / 100
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	rows := []obj{}
	partial := inventory["partial"] == true
	for _, node := range nodes {
		row := allowed[node["name"].(string)]
		partial = partial || row["cpu"] == nil || row["memory"] == nil
		if row["cpu"] != nil || row["memory"] != nil {
			rows = append(rows, row)
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return obj{"status": 200, "items": rows, "source": "Prometheus", "partial": partial}
}
