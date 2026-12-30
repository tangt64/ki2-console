package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestLocalDiagnosisKorean(t *testing.T) {
	if os.Getenv("KI2_TEST_LOCAL_MODEL") != "1" {
		t.Skip("requires local kiki-ops on loopback port 18897")
	}
	t.Setenv("KI2_DIAGNOSIS_LLM_URL", "http://127.0.0.1:18897/v1/chat/completions")
	t.Setenv("KI2_DIAGNOSIS_LLM_MODEL", "kiki-ops")
	t.Setenv("KI2_DIAGNOSIS_LLM_API_KEY", "")
	t.Setenv("KI2_DIAGNOSIS_LLM_API_KEY_FILE", "")
	t.Setenv("KI2_DIAGNOSIS_LLM_DISABLE_THINKING", "true")
	t.Setenv("KI2_LOCAL_LLM_TIMEOUT", "90s")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/namespaces/velero/pods/minio" {
			w.WriteHeader(403)
			return
		}
		fmt.Fprint(w, `{"metadata":{"namespace":"velero","name":"minio","uid":"sample","resourceVersion":"7"},"status":{"phase":"Pending","containerStatuses":[{"state":{"waiting":{"reason":"ImagePullBackOff"}}}]}}`)
	}))
	defer srv.Close()
	c := cluster{srv.Client(), srv.URL}
	req := input{Action: "diagnose-pod", Resource: "pods", Namespace: "velero", Name: "minio", Input: "현재 Pod 상태와 가장 먼저 점검할 사항을 한국어 두 문장으로 답하세요."}
	status, result := c.diagnosePod(t.Context(), req)
	answer := str(result, "answer", "")
	if status != 200 || !regexp.MustCompile("[가-힣]{2,}").MatchString(answer) || !strings.Contains(answer, "이미지") {
		t.Fatalf("status=%d result=%v", status, result)
	}
	t.Log(answer)
}
