package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"k8s.io/apimachinery/pkg/util/validation"
)

var secretObject = resource{ID: "secrets", Version: "v1", Kind: "Secret", Namespaced: true}

func secretInput(raw string) (map[string]string, bool) {
	var request struct {
		Nonce string
		Data  map[string]string
	}
	if len(raw) > 64<<10 || json.Unmarshal([]byte(raw), &request) != nil ||
		len(request.Nonce) != 36 || len(request.Data) == 0 || len(request.Data) > 32 {
		return nil, false
	}
	for key := range request.Data {
		if len(validation.IsConfigMapKey(key)) != 0 {
			return nil, false
		}
	}
	return request.Data, true
}

func (c cluster) secretPatch(ctx context.Context, method, path string, payload []byte, dry bool) int {
	if method != http.MethodDelete {
		path += "?fieldValidation=Strict"
		if dry {
			path += "&dryRun=All"
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, c.host+path, bytes.NewReader(payload))
	if err != nil {
		return 502
	}
	req.Header.Set("Accept", "application/json;as=PartialObjectMetadata;g=meta.k8s.io;v=v1")
	req.Header.Set("Content-Type", "application/json")
	if method == http.MethodPatch {
		req.Header.Set("Content-Type", "application/merge-patch+json")
	}
	response, err := c.h.Do(req)
	if err != nil {
		return 502
	}
	response.Body.Close()
	switch response.StatusCode {
	case 200, 201, 202:
		return 200
	case 400, 401, 403, 404, 409, 422, 429:
		return response.StatusCode
	default:
		return 502
	}
}

func secretMutation(plan change, values map[string]string, c cluster, ctx context.Context, dry bool) int {
	b := plan.request
	verb, method := "create", http.MethodPost
	path := secretObject.path(b.Namespace)
	payload := obj{"apiVersion": "v1", "kind": "Secret", "metadata": obj{"name": b.Name, "namespace": b.Namespace}, "type": "Opaque", "stringData": values}
	if b.Action == "secretdelete" {
		verb, method, path = "delete", http.MethodDelete, path+"/"+b.Name
		payload = obj{"apiVersion": "v1", "kind": "DeleteOptions", "preconditions": obj{"uid": plan.uid, "resourceVersion": plan.rv}}
		if dry {
			payload["dryRun"] = []string{"All"}
		}
	}
	if b.Action == "secretrotate" {
		verb, method, path = "patch", http.MethodPatch, path+"/"+b.Name
		payload = obj{"metadata": obj{"resourceVersion": plan.rv}, "stringData": values}
	}
	if status := c.allowed(ctx, secretObject, b, verb); status != 200 {
		return status
	}
	return c.secretPatch(ctx, method, path, wire(payload), dry)
}

func (e *engine) previewSecret(ctx context.Context, c cluster, actor string, b input) (string, int, obj) {
	values, ok := secretInput(b.YAML)
	if (!ok && b.Action != "secretdelete") || !namespaces.MatchString(b.Namespace) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 {
		status, out := failure(400, "Secret 이름, 네임스페이스와 키 입력을 확인하세요.")
		return "", status, out
	}
	b.Resource = "v1/secrets"
	plan := change{actor: actor, method: "SECRET", request: b, payload: []byte(hash(b.YAML))}
	if b.Action == "secretrotate" || b.Action == "secretdelete" {
		if status := c.allowed(ctx, secretObject, b, "get"); status != 200 {
			code, out := upstream(status)
			return "", code, out
		}
		path := secretObject.path(b.Namespace) + "/" + b.Name
		current, status := c.callWithAccept(ctx, "GET", path, nil, "application/json;as=PartialObjectMetadata;g=meta.k8s.io;v=v1")
		if status != 200 {
			code, out := upstream(status)
			return "", code, out
		}
		plan.rv = str(current, "metadata.resourceVersion", "")
		plan.uid = str(current, "metadata.uid", "")
		if plan.rv == "" || plan.uid == "" {
			code, out := upstream(502)
			return "", code, out
		}
	}
	if status := secretMutation(plan, values, c, ctx, true); status != 200 {
		code, out := upstream(status)
		return "", code, out
	}
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, "  - "+key)
	}
	sort.Strings(keys)
	after := fmt.Sprintf("kind: Secret\nnamespace: %s\nname: %s\nkeys:\n%s\n", b.Namespace, b.Name, strings.Join(keys, "\n"))
	ticket := e.save(plan)
	if ticket == "" {
		code, out := upstream(429)
		return "", code, out
	}
	before := ""
	if b.Action == "secretdelete" {
		before, after = fmt.Sprintf("kind: Secret\nnamespace: %s\nname: %s\n", b.Namespace, b.Name), ""
	}
	if b.Action == "secretrotate" {
		before = "이름이 같은 키를 교체합니다. 입력하지 않은 키는 유지합니다."
	}
	return ticket, 200, obj{"ticket": ticket, "before": before, "after": after, "name": b.Name}
}
