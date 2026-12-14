package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"k8s.io/apimachinery/pkg/util/validation"
)

var diagnosisCredential = regexp.MustCompile("(?i)bearer\\s+|sk-[\\w-]{10,}|-----BEGIN |(?:password|token|api[_ -]?key)\\s*[:=]")
var diagnosisSlots = make(chan struct{}, 2)

func diagnosisEndpoint() (*url.URL, string) {
	u, err := url.Parse(os.Getenv("KI2_DIAGNOSIS_LLM_URL"))
	model := strings.TrimSpace(os.Getenv("KI2_DIAGNOSIS_LLM_MODEL"))
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || model == "" || len(model) > 128 {
		return nil, ""
	}
	loopback := u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"
	if u.Scheme != "https" && !(u.Scheme == "http" && loopback) {
		return nil, ""
	}
	return u, model
}

func diagnosisPodFacts(pod obj) string {
	phase := str(pod, "status.phase", "")
	switch phase {
	case "Pending", "Running", "Succeeded", "Failed", "Unknown":
	default:
		phase = "Unknown"
	}
	var restarts int64
	var reasons []string
	for _, list := range []string{"status.initContainerStatuses", "status.containerStatuses", "status.ephemeralContainerStatuses"} {
		for _, item := range array(pod, list) {
			container := object(item)
			number, _ := container["restartCount"].(json.Number)
			if count, err := number.Int64(); err == nil && count >= 0 && count <= 1<<31-1 {
				restarts += count
			}
			for _, path := range []string{"state.waiting.reason", "state.terminated.reason", "lastState.terminated.reason"} {
				reason := str(container, path, "")
				switch reason {
				case "CrashLoopBackOff", "ImagePullBackOff", "ErrImagePull", "InvalidImageName", "OOMKilled",
					"CreateContainerConfigError", "CreateContainerError", "RunContainerError", "ContainerCannotRun", "Error":
					if !slices.Contains(reasons, reason) {
						reasons = append(reasons, reason)
					}
				}
			}
		}
	}
	for _, item := range array(pod, "status.conditions") {
		condition := object(item)
		if condition["type"] == "PodScheduled" && condition["status"] == "False" && condition["reason"] == "Unschedulable" {
			reasons = append(reasons, "Unschedulable")
			break
		}
	}
	facts := "Pod 상태: " + phase + "\n컨테이너 재시작 합계: " + strconv.FormatInt(restarts, 10)
	if len(reasons) > 0 {
		slices.Sort(reasons)
		facts += "\n관측된 상태 사유: " + strings.Join(reasons, ", ")
	}
	return facts
}

func diagnosisAPIKey() (string, error) {
	key := os.Getenv("KI2_DIAGNOSIS_LLM_API_KEY")
	if path := os.Getenv("KI2_DIAGNOSIS_LLM_API_KEY_FILE"); path != "" {
		if !filepath.IsAbs(path) {
			return "", errors.New("invalid LLM key file path")
		}
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() {
			return "", errors.New("invalid LLM key file")
		}
		f, err := os.Open(path)
		if err != nil {
			return "", err
		}
		defer f.Close()
		data, err := io.ReadAll(io.LimitReader(f, 8193))
		key = strings.TrimSpace(string(data))
		if err != nil || len(data) > 8192 || key == "" {
			return "", errors.New("invalid LLM key file contents")
		}
	}
	if strings.ContainsAny(key, "\r\n") {
		return "", errors.New("invalid LLM key")
	}
	return key, nil
}

func (c cluster) diagnosePod(ctx context.Context, b input) (int, obj) {
	endpoint, model := diagnosisEndpoint()
	if endpoint == nil {
		return failure(404, "LLM 연동이 구성되지 않았습니다.")
	}
	question := strings.TrimSpace(b.Input)
	if !namespaces.MatchString(b.Namespace) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 ||
		question == "" || len([]rune(question)) > 500 || diagnosisCredential.MatchString(question) {
		return failure(400, "Pod와 질문을 확인하고 인증 정보는 제외하세요.")
	}
	pod, status := c.current(ctx, builtIn("pods"), b)
	if status != 200 {
		return upstream(status)
	}
	payload := obj{
		"model": model, "max_tokens": 240,
		"messages": []obj{
			{"role": "system", "content": "쿠버네티스 읽기 전용 장애 분석 도우미입니다. 관측 사실과 추정을 구분하고 다음 확인 절차를 한국어로 답하세요. 상태 정보가 부족하면 원인을 단정하지 마세요. 작업을 실행했다고 말하지 마세요."},
			{"role": "user", "content": diagnosisPodFacts(pod) + "\n질문: " + question},
		},
	}
	return askModel(ctx, endpoint, payload, 15*time.Second)
}

func askModel(ctx context.Context, endpoint *url.URL, payload obj, timeout time.Duration) (int, obj) {
	if os.Getenv("KI2_DIAGNOSIS_LLM_DISABLE_THINKING") == "true" && (endpoint.Hostname() == "127.0.0.1" || endpoint.Hostname() == "::1") {
		payload["chat_template_kwargs"] = obj{"enable_thinking": false}
	}
	body, _ := json.Marshal(payload)
	select {
	case diagnosisSlots <- struct{}{}:
		defer func() { <-diagnosisSlots }()
	default:
		return failure(429, "다른 LLM 질의가 진행 중입니다. 잠시 후 다시 시도하세요.")
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(body))
	if err != nil {
		return failure(502, "LLM 요청을 구성할 수 없습니다.")
	}
	req.Header.Set("Content-Type", "application/json")
	key, err := diagnosisAPIKey()
	if err != nil {
		return failure(502, "LLM 인증 설정을 확인하세요.")
	}
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return failure(504, "LLM 응답이 지연되었습니다.")
		}
		return failure(502, "LLM에 연결할 수 없습니다.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return failure(502, "LLM 제공자가 질의에 응답하지 못했습니다.")
	}
	var response struct {
		Choices []struct {
			Message struct{ Content string }
		}
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&response) != nil || len(response.Choices) == 0 {
		return failure(502, "LLM 응답을 읽을 수 없습니다.")
	}
	answer := strings.TrimSpace(response.Choices[0].Message.Content)
	if answer == "" {
		return failure(502, "LLM 응답이 비어 있습니다.")
	}
	return 200, obj{"answer": answer}
}
