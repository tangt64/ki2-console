package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestDiagnosisUsesAuthorizedPodSummary(t *testing.T) {
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var body obj
		if json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Error("invalid request")
		}
		if r.Header.Get("Authorization") != "Bearer provider-test-key" || body["model"] != "test-model" {
			t.Error("wrong provider settings")
		}
		msg := object(array(body, "messages")[1])["content"].(string)
		if !strings.Contains(msg, "Pod 상태: Running") || !strings.Contains(msg, "컨테이너 재시작 합계: 2") ||
			!strings.Contains(msg, "진단해 주세요") || !strings.Contains(msg, "CrashLoopBackOff, OOMKilled") || strings.Contains(msg, "test-pod") ||
			strings.Contains(msg, "private-value") || strings.Contains(msg, "private-log") || strings.Contains(msg, "custom-private-reason") {
			t.Error("wrong disclosure scope")
		}
		fmt.Fprint(w, "{\"choices\":[{\"message\":{\"content\":\"확인할 지표입니다.\"}}]}")
	}))
	defer provider.Close()
	t.Setenv("KI2_DIAGNOSIS_LLM_URL", provider.URL+"/v1/chat/completions")
	t.Setenv("KI2_DIAGNOSIS_LLM_MODEL", "test-model")
	t.Setenv("KI2_DIAGNOSIS_LLM_API_KEY", "provider-test-key")
	t.Setenv("KI2_DIAGNOSIS_LLM_API_KEY_FILE", "")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/namespaces/team/pods/test-pod" {
			w.WriteHeader(403)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, "{\"metadata\":{\"name\":\"test-pod\",\"uid\":\"pod-1\",\"namespace\":\"team\",\"resourceVersion\":\"7\",\"annotations\":{\"secret\":\"private-value\"}},\"status\":{\"phase\":\"Running\",\"containerStatuses\":[{\"restartCount\":2,\"state\":{\"waiting\":{\"reason\":\"CrashLoopBackOff\",\"message\":\"private-log\"}},\"lastState\":{\"terminated\":{\"reason\":\"OOMKilled\"}}},{\"restartCount\":0,\"state\":{\"waiting\":{\"reason\":\"custom-private-reason\"}}}]}}")
	}))
	defer server.Close()
	c := cluster{server.Client(), server.URL}
	b := input{Action: "diagnose-pod", Resource: "pods", Namespace: "other", Name: "test-pod", Input: "진단해 주세요"}
	if status, _ := c.diagnosePod(t.Context(), b); status != 403 || calls.Load() != 0 {
		t.Fatalf("forbidden request: status=%d calls=%d", status, calls.Load())
	}
	b.Namespace = "team"
	b.Input = "password: secret"
	if status, _ := c.diagnosePod(t.Context(), b); status != 400 || calls.Load() != 0 {
		t.Fatalf("credential-like question: status=%d calls=%d", status, calls.Load())
	}
	b.Input = "진단해 주세요"
	if status, result := c.diagnosePod(t.Context(), b); status != 200 || result["answer"] != "확인할 지표입니다." || calls.Load() != 1 {
		t.Fatalf("allowed request: status=%d calls=%d", status, calls.Load())
	}
	b.Action = "guide"
	if status, _ := c.guide(t.Context(), builtIn("pods"), b); status != 200 || calls.Load() != 2 {
		t.Fatalf("guide summary: status=%d calls=%d", status, calls.Load())
	}
	b.Namespace = "other"
	if status, _ := c.guide(t.Context(), builtIn("pods"), b); status != 403 || calls.Load() != 2 {
		t.Fatalf("guide RBAC: status=%d calls=%d", status, calls.Load())
	}
	b.Input = "token: private"
	if status, _ := c.guide(t.Context(), builtIn("pods"), b); status != 400 || calls.Load() != 2 {
		t.Fatal("guide forwarded credential")
	}
	t.Setenv("KI2_DIAGNOSIS_LLM_URL", "https://external.invalid/v1/chat/completions")
	if status, _ := c.guide(t.Context(), builtIn("pods"), b); status != 503 {
		t.Fatal("guide accepted external endpoint")
	}
}
