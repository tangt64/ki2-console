package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
)

// The server sets the trust boundary. Browser profiles contain no credentials.
type aiProfile struct {
	Name  string `json:"name"`
	Base  string `json:"base"`
	Model string `json:"model"`
}
type aiState struct {
	Owner  string      `json:"owner"`
	Active string      `json:"active"`
	Items  []aiProfile `json:"items"`
}
type aiTarget struct {
	aiProfile
	keyFile string
}
type aiContext struct{}

var aiLock sync.Mutex

func aiOwner(ctx context.Context) string {
	p, _ := ctx.Value(noticePrincipal{}).(string)
	user, _, _ := strings.Cut(p, "\x00")
	if user == "" || user != os.Getenv("KI2_AI_ADMIN") || !filepath.IsAbs(os.Getenv("KI2_AI_FILE")) {
		return ""
	}
	return user
}
func aiRead(owner string) (aiState, error) {
	var state aiState
	b, err := os.ReadFile(os.Getenv("KI2_AI_FILE"))
	if errors.Is(err, os.ErrNotExist) {
		return aiState{Owner: owner}, nil
	}
	if err != nil || json.Unmarshal(b, &state) != nil || state.Owner != owner {
		return state, errors.New("invalid AI configuration")
	}
	return state, nil
}
func aiWrite(state aiState) error {
	path := os.Getenv("KI2_AI_FILE")
	f, err := os.CreateTemp(filepath.Dir(path), ".ai-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(state)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}
func aiValid(s string, n int) bool {
	return s != "" && len(s) <= n && strings.TrimSpace(s) == s && strings.IndexFunc(s, unicode.IsControl) < 0
}
func aiResolve(p aiProfile) (aiTarget, bool) {
	var allowed map[string]string
	if json.Unmarshal([]byte(os.Getenv("KI2_AI_ENDPOINTS")), &allowed) != nil {
		return aiTarget{}, false
	}
	path, ok := allowed[p.Base]
	u, err := url.Parse(p.Base)
	if !ok || err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || strings.ContainsAny(p.Base, "#\\") || strings.HasSuffix(p.Base, "/") || !aiValid(p.Base, 512) {
		return aiTarget{}, false
	}
	local := u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"
	if u.Scheme != "https" && !(local && u.Scheme == "http") {
		return aiTarget{}, false
	}
	if path != "" && !filepath.IsAbs(path) {
		return aiTarget{}, false
	}
	return aiTarget{p, path}, true
}
func aiConfigured(ctx context.Context) bool { _, ok := ctx.Value(aiContext{}).(aiTarget); return ok }
func aiSelect(ctx context.Context) (context.Context, bool) {
	owner := aiOwner(ctx)
	if owner == "" {
		return ctx, true
	}
	state, err := aiRead(owner)
	if err != nil {
		return ctx, false
	}
	if state.Active == "" {
		return ctx, true
	}
	for _, p := range state.Items {
		if p.Name == state.Active {
			t, ok := aiResolve(p)
			if !ok || !aiValid(p.Model, 128) {
				return ctx, false
			}
			return context.WithValue(ctx, aiContext{}, t), true
		}
	}
	return ctx, false
}
func aiManage(ctx context.Context, raw string) (int, obj) {
	owner := aiOwner(ctx)
	if owner == "" {
		return upstream(403)
	}
	var q struct {
		Op      string
		Profile aiProfile
	}
	if len(raw) > 4096 || json.Unmarshal([]byte(raw), &q) != nil {
		return upstream(400)
	}
	p := q.Profile
	p.Base = strings.TrimSuffix(strings.TrimSpace(p.Base), "/")
	t, valid := aiResolve(p)
	if q.Op == "models" || q.Op == "test" {
		if !valid {
			return failure(400, "허용된 서버 주소를 선택하세요.")
		}
		ctx = context.WithValue(ctx, aiContext{}, t)
		if q.Op == "models" {
			return aiModels(ctx, t)
		}
		if !aiValid(p.Model, 128) {
			return upstream(400)
		}
		u, _ := url.Parse(p.Base + "/chat/completions")
		return askModel(ctx, u, obj{"model": p.Model, "max_tokens": 80, "messages": []obj{{"role": "user", "content": "한국어로 연결 확인 인사를 한 문장으로 답하세요."}}}, 30*time.Second)
	}
	aiLock.Lock()
	defer aiLock.Unlock()
	state, err := aiRead(owner)
	if err != nil {
		return failure(503, "AI 서비스 설정 파일을 확인하세요.")
	}
	index := -1
	for i, v := range state.Items {
		if v.Name == p.Name {
			index = i
		}
	}
	switch q.Op {
	case "list":
	case "save":
		if !valid || !aiValid(p.Name, 80) || !aiValid(p.Model, 128) {
			return failure(400, "이름과 허용된 서버 주소, 모델을 확인하세요.")
		}
		if index < 0 {
			if len(state.Items) >= 32 {
				return upstream(400)
			}
			state.Items = append(state.Items, p)
		} else {
			state.Items[index] = p
		}
	case "select":
		if index < 0 {
			return upstream(404)
		}
		if _, ok := aiResolve(state.Items[index]); !ok {
			return upstream(400)
		}
		state.Active = p.Name
	case "reset":
		state.Active = ""
	case "remove":
		if index < 0 {
			return upstream(404)
		}
		if p.Name == state.Active {
			return failure(409, "다른 연결이나 기본 설정을 먼저 선택하세요.")
		}
		state.Items = append(state.Items[:index], state.Items[index+1:]...)
	default:
		return upstream(400)
	}
	if q.Op != "list" && aiWrite(state) != nil {
		return failure(503, "AI 설정 저장 경로를 확인하세요.")
	}
	var allowed map[string]string
	_ = json.Unmarshal([]byte(os.Getenv("KI2_AI_ENDPOINTS")), &allowed)
	bases := []string{}
	for base := range allowed {
		if _, ok := aiResolve(aiProfile{Base: base}); ok {
			bases = append(bases, base)
		}
	}
	sort.Strings(bases)
	return 200, obj{"items": state.Items, "active": state.Active, "bases": bases}
}
func aiModels(ctx context.Context, t aiTarget) (int, obj) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", t.Base+"/models", nil)
	if err != nil {
		return upstream(400)
	}
	key, err := aiKey(ctx)
	if err != nil {
		return failure(502, "서버 인증 설정을 확인하세요.")
	}
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return failure(502, "모델 서버에 연결할 수 없습니다.")
	}
	defer res.Body.Close()
	var list struct{ Data []struct{ ID string } }
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&list) != nil {
		return failure(502, "모델 목록을 조회하지 못했습니다. 모델 ID를 직접 입력할 수 있습니다.")
	}
	ids := []string{}
	for _, v := range list.Data {
		if aiValid(v.ID, 128) {
			ids = append(ids, v.ID)
		}
	}
	sort.Strings(ids)
	return 200, obj{"models": ids}
}
