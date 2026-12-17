package main

import (
	"context"
	"encoding/json"
	quantity "k8s.io/apimachinery/pkg/api/resource"
	"k8s.io/apimachinery/pkg/util/validation"
	"k8s.io/client-go/rest"
	"net/url"
	"time"
)

func (c cluster) scaleInfo(ctx context.Context, cfg *rest.Config, b input) (int, obj) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	out := obj{}
	collector, _ := ctx.Value(collectorKey{}).(*scaleCollector)
	sampling := ctx.Value(collectPass{}) == true
	out["background"] = collector != nil
	values := obj{}
	key := "workers"
	if b.Action == "cluster-info" {
		version, code := c.call(ctx, "GET", "/version", nil)
		if code != 200 {
			return upstream(code)
		}
		out["version"] = str(version, "gitVersion", "—")
		out["platform"] = str(version, "platform", "—")
		nodes := c.lifecycleList(ctx, builtIn("nodes"))
		out["nodeStatus"] = nodes["status"]
		if nodes["status"] != 200 || nodes["partial"] == true {
			out["partial"] = nodes["partial"]
			return 200, out
		}
		endpoint, err := url.Parse(c.host)
		if err == nil {
			out["endpoint"] = endpoint.Scheme + "://" + endpoint.Host
		}
		total, control, ready := 0, 0, 0
		for _, node := range nodes["items"].([]obj) {
			if node["controlPlane"] == true {
				control++
				continue
			}
			total++
			if node["ready"] == true {
				ready++
			}
		}
		out["control"] = control
		usage, status := c.nodeUsage(ctx)
		out["metricStatus"] = status
		if status == 200 {
			out["usage"] = usage
		}
		values = obj{"전체 워커": total, "Ready": ready}
		for _, svc := range []input{{Name: "kubernetes", Namespace: "default"}, {Name: "kube-dns", Namespace: "kube-system"}} {
			r := builtIn("services")
			if c.allowed(ctx, r, svc, "get") != 200 {
				continue
			}
			item, status := c.call(ctx, "GET", r.path(svc.Namespace)+"/"+svc.Name, nil)
			if status == 200 {
				out[svc.Name] = str(item, "spec.clusterIP", "")
			}
		}
	} else {
		switch b.Resource {
		case "deployments", "replicasets", "statefulsets", "autoscaling/v2/horizontalpodautoscalers", "autoscaling.k8s.io/v1/verticalpodautoscalers":
		default:
			return upstream(400)
		}
		if !namespaces.MatchString(b.Namespace) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 {
			return upstream(400)
		}
		r, code := c.resolve(ctx, b.Resource)
		if code != 200 {
			return upstream(code)
		}
		if code = c.allowed(ctx, r, b, "get"); code != 200 {
			return upstream(code)
		}
		m, code := c.call(ctx, "GET", r.path(b.Namespace)+"/"+b.Name, nil)
		if code != 200 {
			return upstream(code)
		}
		uid := str(m, "metadata.uid", "")
		if uid == "" {
			return upstream(502)
		}
		key = hash(b.Resource + "/" + b.Namespace + "/" + b.Name + "/" + uid)
		switch r.Kind {
		case "HorizontalPodAutoscaler":
			if field(m, "status.currentReplicas") != nil && field(m, "status.desiredReplicas") != nil {
				values = obj{"현재": num(m, "status.currentReplicas", 0), "목표": num(m, "status.desiredReplicas", 0)}
			}
		case "VerticalPodAutoscaler":
			for _, v := range array(m, "status.recommendation.containerRecommendations") {
				row := object(v)
				name := str(row, "containerName", "")
				if q, err := quantity.ParseQuantity(str(row, "target.cpu", "")); err == nil {
					values[name+" CPU (m)"] = q.MilliValue()
				}
				if q, err := quantity.ParseQuantity(str(row, "target.memory", "")); err == nil {
					values[name+" 메모리 (MiB)"] = float64(q.Value()) / 1048576
				}
				if len(values) >= 20 {
					break
				}
			}
		default:
			values = obj{"목표": num(m, "spec.replicas", 1), "Ready": num(m, "status.readyReplicas", 0)}
		}
	}
	out["values"] = values
	if end, ok := ctx.Value(accessDeadlineKey{}).(time.Time); ok {
		if !time.Now().Before(end) {
			return upstream(403)
		}
		var cancelAccess context.CancelFunc
		ctx, cancelAccess = context.WithDeadline(ctx, end)
		defer cancelAccess()
	}
	if lease, _ := ctx.Value(leaseKey{}).(*streamLease); lease != nil {
		until, ok := lease.refresh()
		if !ok || (!until.IsZero() && !time.Now().Before(until)) {
			return upstream(403)
		}
	}
	owner, err := noticeOwner(ctx, cfg)
	if err == nil {
		now := time.Now().Unix()
		if key == "workers" && out["metricStatus"] == 200 {
			metrics := obj{}
			if scaleSamples(ctx, owner, "node-usage", object(out["usage"]), metrics, now) == nil {
				out["usageHistory"] = metrics["history"]
			} else {
				out["metricStatus"] = 503
			}
		}
		err = scaleSamples(ctx, owner, key, values, out, now)
		if err == nil && collector != nil && !sampling && key != "workers" {
			target, _ := json.Marshal(input{Action: "scale-history", Namespace: b.Namespace, Resource: b.Resource, Name: b.Name})
			_, err = savedTargets(ctx, owner, string(target), time.Now())
		}
	}
	if err != nil {
		out["unavailable"] = true
	}
	return 200, out
}

func scaleSamples(ctx context.Context, owner, key string, values, out obj, now int64) error {
	db, err := noticeDB()
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err = db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS scale_samples(owner TEXT,resource TEXT,at INTEGER,payload TEXT,PRIMARY KEY(owner,resource,at))`); err != nil {
		return err
	}
	if len(values) > 0 {
		raw, err := json.Marshal(values)
		if err != nil {
			return err
		}
		if _, err = db.ExecContext(ctx, `INSERT OR REPLACE INTO scale_samples VALUES(?,?,?,?)`, owner, key, now-now%15, string(raw)); err != nil {
			return err
		}
	}
	if _, err = db.ExecContext(ctx, "CREATE INDEX IF NOT EXISTS scale_expiry ON scale_samples(at)"); err != nil {
		return err
	}
	if _, err = db.ExecContext(ctx, "DELETE FROM scale_samples WHERE at<?", now-86400); err != nil {
		return err
	}
	if ctx.Value(collectPass{}) == true {
		return nil
	}
	rows, err := db.QueryContext(ctx, "SELECT at,payload FROM scale_samples WHERE owner=? AND resource=? ORDER BY at", owner, key)
	if err != nil {
		return err
	}
	defer rows.Close()
	samples := []obj{}
	for rows.Next() {
		var ts int64
		var raw string
		var v obj
		if err = rows.Scan(&ts, &raw); err != nil {
			return err
		}
		if err = json.Unmarshal([]byte(raw), &v); err != nil {
			return err
		}
		samples = append(samples, obj{"at": ts * 1000, "values": v})
	}
	out["history"] = samples
	return rows.Err()
}
