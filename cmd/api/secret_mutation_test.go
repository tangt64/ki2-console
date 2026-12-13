package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSecretDeleteDryRunUsesDeleteOptions(t *testing.T) {
	for _, dry := range []bool{true, false} {
		t.Run(fmt.Sprint(dry), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodPost {
					fmt.Fprint(w, `{"status":{"allowed":true}}`)
					return
				}
				var body obj
				if r.Method != http.MethodDelete || r.URL.Path != "/api/v1/namespaces/team/secrets/demo" ||
					r.URL.RawQuery != "" || json.NewDecoder(r.Body).Decode(&body) != nil {
					t.Error("unexpected delete request", r.Method, r.URL)
					return
				}
				if (len(array(body, "dryRun")) != 0) != dry || str(body, "preconditions.uid", "") != "id" ||
					str(body, "preconditions.resourceVersion", "") != "7" {
					t.Error(body)
				}
				w.WriteHeader(http.StatusOK)
			}))
			defer server.Close()
			plan := change{uid: "id", rv: "7", request: input{Action: "secretdelete", Name: "demo", Namespace: "team"}}
			if code := secretMutation(plan, nil, cluster{server.Client(), server.URL}, t.Context(), dry); code != 200 {
				t.Fatal(code)
			}
		})
	}
}
