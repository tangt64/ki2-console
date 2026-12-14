package main

import (
	"context"
	"encoding/json"
	"k8s.io/client-go/rest"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

type loginSession struct {
	recovery bool
	id       int64
	time.Time
	name    string
	version int64
	started time.Time
	life    context.Context
	cancel  context.CancelFunc
}

func endSession(all map[string]loginSession, k string) {
	if a, ok := all[k]; ok {
		a.cancel()
		delete(all, k)
	}
}
func (s *accountStore) sessionAPI(w http.ResponseWriter, r *http.Request, a consoleAccount, current string, mu *sync.Mutex, all map[string]loginSession) {
	var req struct{ ID string }
	if r.Method == "POST" {
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 512)).Decode(&req) != nil || len(req.ID) != 64 {
			reply(w, 400, obj{"error": "세션을 선택하세요."})
			return
		}
	} else if r.Method != "GET" {
		reply(w, 405, obj{"error": "method"})
		return
	}
	list := []obj{}
	// Copy session metadata under the lock. Never expose the bearer cookie.
	mu.Lock()
	snapshot := make(map[string]loginSession, len(all))
	for key, v := range all {
		snapshot[key] = v
	}
	mu.Unlock()
	for key, v := range snapshot {
		if !a.Admin && a.ID != v.id {
			continue
		}
		account, err := s.account(v.name)
		if err != nil || account.Disabled || account.ID != v.id || account.Version != v.version || !v.After(time.Now()) {
			mu.Lock()
			endSession(all, key)
			mu.Unlock()
			continue
		}
		id := hash("session:" + key)
		if req.ID == id {
			mu.Lock()
			endSession(all, key)
			mu.Unlock()
			s.event(a.Name, "session-end", v.name)
			reply(w, 200, obj{"ok": true})
			return
		}
		list = append(list, obj{"id": id, "name": v.name, "current": key == current, "started": v.started, "expires": v.Time})
	}
	if req.ID != "" {
		reply(w, 404, obj{"error": "활성 세션을 찾을 수 없습니다."})
		return
	}
	reply(w, 200, obj{"sessions": list})
}
func (s *accountStore) reviewAccess(w http.ResponseWriter, r *http.Request, actor consoleAccount, cfg rest.Config, tokenPath string) {
	fail := func(status int, text string) { reply(w, status, obj{"error": text}) }
	if r.Method != "POST" {
		fail(405, "method")
		return
	}
	var q struct{ Name, Namespace, Group, Resource, Verb, Subresource, Object string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&q) != nil || !namespaces.MatchString(q.Resource) || !namespaces.MatchString(q.Verb) || q.Namespace != "" && !namespaces.MatchString(q.Namespace) || q.Subresource != "" && !namespaces.MatchString(q.Subresource) {
		fail(400, "조회 범위를 확인하세요.")
		return
	}
	if q.Name == "" {
		q.Name = actor.Name
	}
	if !actor.Admin && q.Name != actor.Name {
		fail(403, "본인만 조회할 수 있습니다.")
		return
	}
	target, err := s.account(q.Name)
	if err != nil || target.Disabled {
		fail(409, "활성 사용자만 조회할 수 있습니다.")
		return
	}
	if !target.Admin {
		r, err = s.withIdentity(r, target)
		if err != nil {
			fail(503, "그룹 조회 실패")
			return
		}
	}
	cfg, _ = scopedConfig(r, cfg)
	token, err := os.ReadFile(tokenPath)
	if err != nil || !bearer.MatchString("Bearer "+strings.TrimSpace(string(token))) {
		fail(503, "클러스터 인증 정보 오류")
		return
	}
	cfg.BearerToken = strings.TrimSpace(string(token))
	client, err := connect(&cfg)
	if err != nil {
		fail(503, "클러스터 연결 실패")
		return
	}
	attr := obj{"namespace": q.Namespace, "resource": q.Resource, "verb": q.Verb, "group": q.Group, "subresource": q.Subresource, "name": q.Object}
	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	data, code := client.call(ctx, "POST", "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", wire(obj{"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": obj{"resourceAttributes": attr}}))
	allowed, ok := field(data, "status.allowed").(bool)
	if code != 200 || !ok || str(data, "status.evaluationError", "") != "" {
		fail(502, "권한 판정 실패 · 클러스터 연결과 사용자 대행 권한을 확인하세요.")
		return
	}
	reply(w, 200, obj{"allowed": allowed && field(data, "status.denied") != true, "name": q.Name, "attributes": attr})
}
