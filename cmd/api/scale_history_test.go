package main

import (
	"context"
	"io"
	"k8s.io/client-go/rest"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestScaleSamplesIsolation(t *testing.T) {
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	sample := func(user, resource string, at int64, write bool) int {
		data := obj{}
		if write {
			data["Ready"] = 2
		}
		out := obj{}
		if err := scaleSamples(t.Context(), user, resource, data, out, at); err != nil {
			t.Fatal(err)
		}
		return len(out["history"].([]obj))
	}
	if sample("a", "x", 300, true) != 1 || sample("a", "x", 301, true) != 1 || sample("a", "x", 330, true) != 2 || sample("b", "x", 330, false) != 0 || sample("a", "y", 330, false) != 0 || sample("a", "x", 86715, false) != 1 {
		t.Fatal("scope, bucket or retention")
	}
}
func TestScaleInfoScope(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/version":
			io.WriteString(w, `{"gitVersion":"v1.37.0"}`)
		case "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews":
			io.WriteString(w, `{"status":{"allowed":false}}`)
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	ctx := context.WithValue(t.Context(), noticePrincipal{}, "test")
	code, out := c.scaleInfo(ctx, &rest.Config{}, input{Action: "cluster-info"})
	if code != 200 || out["nodeStatus"] != 403 || out["version"] != "v1.37.0" || out["history"] != nil || out["endpoint"] != nil {
		t.Fatal(code, out)
	}
	for _, id := range []string{"deployments", "secrets", "../nodes"} {
		code, out = c.scaleInfo(ctx, &rest.Config{}, input{Action: "scale-history", Name: "web", Namespace: "team", Resource: id})
		if (code != 400 && code != 403) || out["history"] != nil {
			t.Fatal(code, out)
		}
	}
}
