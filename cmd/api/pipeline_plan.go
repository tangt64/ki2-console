package main

import (
	"context"
	"encoding/json"
	"strings"
	"time"
)

type pipelineStep struct {
	Name   string `json:"name"`
	Image  string `json:"image"`
	Script string `json:"script"`
}

func (c cluster) pipelinePlan(ctx context.Context, b input) (int, obj) {
	endpoint, model := diagnosisEndpoint(ctx)
	if endpoint == nil || (!aiConfigured(ctx) && endpoint.Hostname() != "127.0.0.1" && endpoint.Hostname() != "::1") {
		return failure(503, "로컬 LLM 연결을 설정하세요.")
	}
	prompt := strings.TrimSpace(b.Input)
	if !namespaces.MatchString(b.Namespace) || prompt == "" || len([]rune(prompt)) > 1500 || diagnosisCredential.MatchString(prompt) {
		return failure(400, "네임스페이스와 요청을 확인하고 인증 정보는 제외하세요.")
	}
	pipeline := resource{ID: "pipelines", Version: "tekton.dev/v1", Namespaced: true}
	if code := c.allowed(ctx, pipeline, input{Namespace: b.Namespace}, "create"); code != 200 {
		return upstream(code)
	}
	instruction := `Design a sequential Tekton pipeline. Reply only JSON {"name":"build-test","summary":"한국어 설계 설명","steps":[{"name":"test","image":"golang:1.25","script":"#!/bin/sh\nset -eu\ngo test ./..."}]}. Use 1-8 steps, unique lowercase DNS labels up to 50 characters, pinned image versions, executable scripts. Explain prerequisites including source checkout and shared workspace in Korean. Do not invent credentials, execute operations or claim success.`
	text := obj{"type": "string"}
	step := obj{"type": "object", "properties": obj{"name": text, "image": text, "script": text}, "required": []string{"name", "image", "script"}, "additionalProperties": false}
	schema := obj{"type": "object", "properties": obj{"name": text, "summary": text, "steps": obj{"type": "array", "minItems": 1, "maxItems": 8, "items": step}}, "required": []string{"name", "summary", "steps"}, "additionalProperties": false}
	payload := obj{"model": model, "temperature": 0, "max_tokens": 1100, "response_format": obj{"type": "json_schema", "json_schema": obj{"name": "pipeline", "strict": true, "schema": schema}}, "chat_template_kwargs": obj{"enable_thinking": false}, "messages": []obj{{"role": "system", "content": instruction}, {"role": "user", "content": prompt}}}
	code, result := askModel(ctx, endpoint, payload, 90*time.Second)
	if code != 200 {
		return code, result
	}
	return parsePipelinePlan(str(result, "answer", ""))
}

func parsePipelinePlan(answer string) (int, obj) {
	var plan struct {
		Name    string
		Summary string
		Steps   []pipelineStep
	}
	invalid := func() (int, obj) {
		return failure(422, "초안 형식이 올바르지 않습니다. 단계와 필요한 이미지를 구체적으로 입력해 다시 시도하세요.")
	}
	decoder := json.NewDecoder(strings.NewReader(answer))
	decoder.DisallowUnknownFields()
	if !json.Valid([]byte(answer)) || decoder.Decode(&plan) != nil || !namespaces.MatchString(plan.Name) || len(plan.Steps) < 1 || len(plan.Steps) > 8 {
		return invalid()
	}
	seen := map[string]bool{}
	for _, step := range plan.Steps {
		if !namespaces.MatchString(step.Name) || len(step.Name) > 50 || seen[step.Name] || step.Image == "" || len(step.Image) > 255 || strings.ContainsAny(step.Image, " \t\r\n") || strings.TrimSpace(step.Script) == "" || len(step.Script) > 8192 {
			return invalid()
		}
		seen[step.Name] = true
	}
	return 200, obj{"name": plan.Name, "summary": plan.Summary, "steps": plan.Steps}
}
