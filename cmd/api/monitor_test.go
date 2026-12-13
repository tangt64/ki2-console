package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestMonitorScope(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path == "/apis/metrics.k8s.io/v1beta1/nodes" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if r.Method != "GET" || !strings.Contains(r.URL.Path, "/namespaces/team/") || r.URL.RawQuery != "limit=250" {
			t.Error(r.URL)
		}
		fmt.Fprint(w, `{"items":[{"metadata":{"name":"sample","namespace":"team","labels":{"app.kubernetes.io/name":"grafana"}},"status":{"conditions":[{"type":"Ready","status":"True"}]},"containers":[{"usage":{"cpu":"5000000n","memory":"1Gi"}},{"usage":{"cpu":"9000u","memory":"2048Ki"}}],"message":"private","spec":{"secret":"private"}}]}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	e := newEngine(io.Discard)
	var b input
	if json.Unmarshal([]byte(`{"action":"monitor","namespace":null}`), &b) == nil {
		t.Fatal("null scope")
	}
	if code, _ := c.monitor(t.Context(), "../team", true, ""); code != 400 || calls.Load() != 0 {
		t.Fatal("invalid scope")
	}
	if err := json.Unmarshal([]byte(`{"action":"monitor","namespace":"team"}`), &b); err != nil {
		t.Fatal(err)
	}
	code, out := e.operate(t.Context(), c, "user", b)
	if code != 200 || calls.Load() != 3 || out["nodes"] != nil || strings.Contains(string(wire(out)), "private") {
		t.Fatal(code, out)
	}
	b.IncludeNodes = true
	if status, combined := e.operate(t.Context(), c, "user", b); status != 200 || calls.Load() != 7 || combined["nodes"].(obj)["status"] != 403 || combined["pods"].(obj)["status"] != 200 {
		t.Fatal(status, combined)
	}
	pod := out["pods"].(obj)["items"].([]obj)[0]
	if pod["cpu"] != float64(14) || pod["memory"] != float64(1026) || out["addons"].(obj)["items"].([]obj)[0]["ready"] != true {
		t.Fatal(out)
	}
}
func TestMonitorEventUID(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		query := r.URL.Query()
		if query.Get("limit") != "250" {
			t.Error(r.URL)
		}
		if r.URL.Path == "/api/v1/namespaces/team/events" {
			if query.Get("fieldSelector") != "involvedObject.uid=pod-123" {
				t.Error(r.URL)
			}
		} else if query.Has("fieldSelector") {
			t.Error(r.URL)
		}
		fmt.Fprint(w, `{"items":[]}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	if code, _ := c.monitor(t.Context(), "team", false, "pod-123"); code != 200 || calls.Load() != 3 {
		t.Fatal(code, calls.Load())
	}
	if code, _ := c.monitor(t.Context(), "team", false, "pod-123,involvedObject.name=other"); code != 400 || calls.Load() != 3 {
		t.Fatal(code, calls.Load())
	}
}

func TestMonitorPartial(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apis/metrics.k8s.io/v1beta1/nodes":
			w.WriteHeader(403)
		case "/apis/metrics.k8s.io/v1beta1/pods":
			w.WriteHeader(404)
		case "/api/v1/events":
			fmt.Fprint(w, `{"metadata":{"continue":"opaque"},"items":[{"metadata":{"name":"a"},"eventTime":"2026-01-01"},{"metadata":{"name":"b"},"lastTimestamp":"2026-02-01"}]}`)
		case "/api/v1/pods":
			fmt.Fprint(w, `{"items":null}`)
		default:
			t.Error(r.URL)
		}
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	code, out := c.monitor(t.Context(), "", false, "")
	events := out["events"].(obj)
	if code != 200 || out["nodes"].(obj)["status"] != 403 || out["pods"].(obj)["status"] != 404 || out["addons"].(obj)["status"] != 502 || events["partial"] != true || events["items"].([]obj)[0]["time"] != "2026-02-01" {
		t.Fatal(out)
	}
}

func TestLokiSearchScope(t *testing.T) {
	t.Setenv("KI2_LOKI_NAMESPACE", "monitoring")
	t.Setenv("KI2_LOKI_SERVICE", "loki")
	allow := true
	calls := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews":
			if allow {
				fmt.Fprint(w, `{"status":{"allowed":true}}`)
			} else {
				fmt.Fprint(w, `{"status":{"allowed":false}}`)
			}
		case "/api/v1/namespaces/team/pods/app":
			fmt.Fprint(w, `{"metadata":{"name":"app","namespace":"team","uid":"123","resourceVersion":"1","creationTimestamp":"2026-01-01T00:00:00Z"},"spec":{"containers":[{"name":"web"}]}}`)
		case "/api/v1/namespaces/monitoring/services/http:loki:http/proxy/loki/api/v1/query_range":
			calls++
			want := `{namespace="team",pod="app",container="web"} |= "\"|~ wildcard"`
			if got := r.URL.Query().Get("query"); got != want {
				t.Errorf("query=%q expected=%q", got, want)
			}
			fmt.Fprint(w, `{"status":"success","data":{"result":[{"values":[["1796887273000000000","match"]]}]}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	c := cluster{upstream.Client(), upstream.URL}
	request := input{Resource: "pods", Namespace: "team", Name: "app", Container: "web", Input: `"|~ wildcard`}
	if status, result := c.searchPodLogs(t.Context(), request); status != 200 || len(result["items"].([]obj)) != 1 {
		t.Fatal(status, result)
	}
	allow = false
	if status, _ := c.searchPodLogs(t.Context(), request); status != 403 || calls != 1 {
		t.Fatal(status, calls)
	}
}

func TestPromAlertHistory(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		params := r.URL.Query()
		if r.URL.Path != "/api/v1/query_range" || params.Get("step") != "60s" || params.Get("limit") != "51" ||
			params.Get("query") != `max by (namespace, alertname, severity) (ALERTS{alertstate="firing",namespace="team"})` {
			t.Error(r.URL)
		}
		fmt.Fprint(w, `{"data":{"result":[{"metric":{"namespace":"outside","alertname":"SecretAlert"},"values":[[30,"1"]]},{"metric":{"namespace":"team","alertname":"Sample"},"values":[[12,"1"],[24,"0"],[18,"1"]]}]}}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	result := c.promAlertHistory(t.Context(), "/api/v1", "team")
	items := result["items"].([]obj)
	if result["status"] != 200 || len(items) != 1 || items[0]["name"] != "Sample" ||
		items[0]["first"] != float64(12) || items[0]["last"] != float64(18) {
		t.Fatal(result)
	}
}

func TestPrometheusServicePortName(t *testing.T) {
	t.Setenv("KI2_PROMETHEUS_NAMESPACE", "ki2-monitoring")
	t.Setenv("KI2_PROMETHEUS_SERVICE", "prometheus")
	t.Setenv("KI2_PROMETHEUS_PORT_NAME", "http-web")
	var requests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if !strings.HasPrefix(r.URL.Path, "/api/v1/namespaces/ki2-monitoring/services/http:prometheus:http-web/proxy/api/v1/") {
			t.Error(r.URL.Path)
		}
		fmt.Fprint(w, `{"status":"success","data":{"result":[],"alerts":[]}}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	if result := c.promUsage(t.Context(), "", false, false); result == nil || requests.Load() == 0 {
		t.Fatal("Prometheus was not queried", result)
	}
}

func TestPrometheusPodTotalsFallback(t *testing.T) {
	for _, tc := range []struct {
		name             string
		metrics, podList int
		metricsBody      string
		want             bool
	}{
		{"metrics API missing", 404, 200, "", true},
		{"metrics API empty", 200, 200, `{"items":[]}`, true},
		{"metrics API available", 200, 200, `{"items":[{"metadata":{"name":"test","namespace":"team"},"containers":[]}]}`, false},
		{"metrics API denied", 403, 200, "", false},
		{"Pod inventory denied", 404, 403, "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("KI2_PROMETHEUS_NAMESPACE", "monitoring")
			t.Setenv("KI2_PROMETHEUS_SERVICE", "prometheus")
			var count atomic.Int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/apis/metrics.k8s.io/v1beta1/namespaces/team/pods":
					w.WriteHeader(tc.metrics)
					fmt.Fprint(w, tc.metricsBody)
				case "/api/v1/namespaces/team/pods":
					w.WriteHeader(tc.podList)
					fmt.Fprint(w, `{"items":[]}`)
				case "/api/v1/namespaces/monitoring/services/http:prometheus:http/proxy/api/v1/query":
					query := r.URL.Query().Get("query")
					if strings.Contains(query, "container_cpu_usage_seconds_total") || strings.Contains(query, "container_memory_working_set_bytes") {
						count.Add(1)
						if !strings.Contains(query, `namespace="team"`) || !strings.Contains(query, `container!="POD"`) {
							t.Error(query)
						}
					}
					fmt.Fprint(w, `{"status":"success","data":{"result":[{"value":[1,"2"]}]}}`)
				default:
					fmt.Fprint(w, `{"items":[]}`)
				}
			}))
			defer srv.Close()
			e := newEngine(io.Discard)
			c := cluster{srv.Client(), srv.URL}
			status, result := e.operate(t.Context(), c, "user", input{Action: "monitor", Namespace: "team", IncludeNodes: true})
			if status != 200 {
				t.Fatal(status, result)
			}
			totals := object(result["prometheus"])
			if tc.want {
				if count.Load() != 2 || object(totals["cpu"])["value"] != float64(2) || object(totals["memory"])["value"] != float64(2) {
					t.Fatal(count.Load(), totals)
				}
			} else if count.Load() != 0 || totals["cpu"] != nil || totals["memory"] != nil {
				t.Fatal(count.Load(), totals)
			}
		})
	}
}

func TestMonitorPrometheusNodeUsage(t *testing.T) {
	for _, tc := range []struct {
		name               string
		metrics, inventory int
		want               bool
	}{
		{"fallback", 404, 200, true},
		{"empty", 200, 200, true},
		{"metrics denied", 403, 200, false},
		{"node inventory denied", 404, 403, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("KI2_PROMETHEUS_NAMESPACE", "monitoring")
			t.Setenv("KI2_PROMETHEUS_SERVICE", "prometheus")
			var hits atomic.Int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/apis/metrics.k8s.io/v1beta1/nodes":
					w.WriteHeader(tc.metrics)
				case "/api/v1/nodes":
					w.WriteHeader(tc.inventory)
					fmt.Fprint(w, `{"items":[{"metadata":{"name":"worker-one"}},{"metadata":{"name":"worker-two"}}]}`)
					return
				case "/api/v1/namespaces/monitoring/services/http:prometheus:http/proxy/api/v1/query":
					query := r.URL.Query().Get("query")
					if strings.Contains(query, "max by (instance)") {
						if !strings.Contains(query, "or on (instance)") || !strings.Contains(query, "node_uname_info") || !strings.Contains(query, "group_left(nodename)") {
							t.Error(query)
						}
						hits.Add(1)
						fmt.Fprint(w, `{"data":{"result":[{"metric":{"instance":"worker-one"},"value":[1,"99.994"]},{"metric":{"instance":"unknown"},"value":[1,"800"]}]}}`)
						return
					}
				}
				fmt.Fprint(w, `{"items":[]}`)
			}))
			defer srv.Close()
			e := newEngine(io.Discard)
			code, data := e.operate(t.Context(), cluster{srv.Client(), srv.URL}, "user", input{Action: "monitor", IncludeNodes: true})
			nodes := object(data["nodes"])
			if code != 200 || tc.want != (hits.Load() == 2) {
				t.Fatal(code, hits.Load(), nodes)
			}
			if !tc.want {
				if nodes["source"] != nil {
					t.Fatal(nodes)
				}
				return
			}
			items, _ := nodes["items"].([]obj)
			if nodes["source"] != "Prometheus" || nodes["partial"] != true || len(items) != 1 || items[0]["name"] != "worker-one" || items[0]["cpu"] != 99.99 || items[0]["memory"] != 99.99 {
				t.Fatal(nodes)
			}
		})
	}
}

func TestAlertDeliveryEntry(t *testing.T) {
	row := alertDeliveryEntry("1", `{"component":"dispatcher","receiver":"lab","integration":"slack[0]","msg":"Notify success","attempts":2,"alerts":"private"}`)
	if row["state"] != "delivered" || row["attempts"] != 2 || len(row) != 5 {
		t.Fatal(row)
	}
	row = alertDeliveryEntry("2", `{"component":"dispatcher","receiver":"lab","integration":"email[1]","msg":"Notify attempt failed, will retry later","attempts":1,"err":"private"}`)
	if row["state"] != "retrying" || len(row) != 5 {
		t.Fatal(row)
	}
	row = alertDeliveryEntry("4", `{"component":"dispatcher","receiver":"lab","integration":"webhook[2]","msg":"Notify failed","reason":"client_error","err":"private"}`)
	if row["state"] != "failed" || len(row) != 4 {
		t.Fatal(row)
	}
	if alertDeliveryEntry("3", `{"component":"dispatcher","msg":"Notify for alerts failed","err":"private"}`) != nil {
		t.Fatal("group errors must not be presented as channel results")
	}
}
