package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func TestPipelineDraftValidation(t *testing.T) {
	for _, text := range []string{`{"name":"p","steps":[]}`, `{"name":"p","steps":[{"name":"a","image":"x","script":"run","privileged":true}]}`, `{"name":"p","steps":[{"name":"a","image":"x","script":"run"},{"name":"a","image":"x","script":"run"}]}`} {
		if code, _ := parsePipelinePlan(text); code != 422 {
			t.Fatal(code)
		}
	}
}

func TestLocalPipelineModel(t *testing.T) {
	if os.Getenv("KI2_TEST_LOCAL_MODEL") != "true" {
		t.Skip("opt-in local model")
	}
	kube := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews" {
			t.Error("unexpected operation")
		}
		w.Write(wire(obj{"status": obj{"allowed": true}}))
	}))
	defer kube.Close()
	c := cluster{kube.Client(), kube.URL}
	code, reply := c.pipelinePlan(t.Context(), input{Namespace: "default", Input: "busybox:1.37 이미지로 첫 단계에서 echo hello, 두 번째 단계에서 echo done을 실행하는 두 단계 파이프라인을 설계해줘."})
	if code != 200 {
		t.Fatal(code, reply)
	}
	steps := reply["steps"].([]pipelineStep)
	if len(steps) != 2 {
		t.Fatal(len(steps))
	}
	t.Log(reply["name"], steps[0].Name, steps[1].Name)
}
