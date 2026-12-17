package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAIProfiles(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "profiles.json")
	key := filepath.Join(dir, "key")
	if err := os.WriteFile(key, []byte("private-example"), 0600); err != nil {
		t.Fatal(err)
	}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer private-example" {
			t.Error("wrong key")
		}
		if r.URL.Path == "/v1/models" {
			w.Write([]byte(`{"data":[{"id":"local"}]}`))
			return
		}
		if r.URL.Path != "/v1/chat/completions" {
			t.Error("wrong route")
		}
		w.Write([]byte(`{"choices":[{"message":{"content":"연결 확인"}}]}`))
	}))
	defer provider.Close()
	base := provider.URL + "/v1"
	allowed, _ := json.Marshal(map[string]string{base: key, "https://example.invalid/v1": ""})
	t.Setenv("KI2_AI_ENDPOINTS", string(allowed))
	t.Setenv("KI2_AI_ADMIN", "dev:admin")
	t.Setenv("KI2_AI_FILE", path)
	t.Setenv("KI2_DIAGNOSIS_LLM_API_KEY", "default-key")
	admin := context.WithValue(t.Context(), noticePrincipal{}, "dev:admin\x00kind")
	guest := context.WithValue(t.Context(), noticePrincipal{}, "dev:guest\x00kind")
	p := aiProfile{"테스트", base, "local"}
	call := func(ctx context.Context, op string, code int) obj {
		data, _ := json.Marshal(obj{"op": op, "profile": p})
		status, result := aiManage(ctx, string(data))
		if status != code {
			t.Fatalf("%s got %d want %d", op, status, code)
		}
		return result
	}
	for _, op := range []string{"models", "save", "select", "list", "test", "reset", "remove"} {
		call(guest, op, 403)
	}
	call(admin, "models", 200)
	call(admin, "test", 200)
	call(admin, "save", 200)
	call(admin, "select", 200)
	call(admin, "remove", 409)
	ctx, ok := aiSelect(admin)
	u, m := diagnosisEndpoint(ctx)
	if !ok || u == nil || u.String() != base+"/chat/completions" || m != "local" {
		t.Fatal("profile not restored")
	}
	data, err := os.ReadFile(path)
	if err != nil || strings.Contains(string(data), "private-example") || strings.Contains(string(data), key) {
		t.Fatal("credential exposed")
	}
	if _, ok := aiResolve(aiProfile{Base: base + "/other"}); ok {
		t.Fatal("path not restricted")
	}
	p.Base = "http://192.0.2.1/v1"
	call(admin, "models", 400)
	p.Base = "https://example.invalid/v1"
	call(admin, "save", 200)
	ctx, ok = aiSelect(admin)
	k, err := aiKey(ctx)
	if !ok || k != "" || err != nil {
		t.Fatal("default key leak")
	}
	t.Setenv("KI2_AI_ENDPOINTS", "{}")
	if _, ok = aiSelect(admin); ok {
		t.Fatal("removed endpoint used")
	}
	call(admin, "reset", 200)
	call(admin, "remove", 200)
}
