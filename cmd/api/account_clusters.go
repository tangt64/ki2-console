package main

import (
	"context"
	"crypto/x509"
	"errors"
	"k8s.io/client-go/rest"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

type standaloneTarget struct {
	config    rest.Config
	tokenPath string
}
type targetKey struct{}
type standaloneTargets map[string]standaloneTarget

var clusterKey = regexp.MustCompile("^[a-z0-9][a-z0-9-]{0,62}$")

// The operator mounts one Secret per cluster. Never accept endpoints or credentials from a request.
func loadTargets(root, token string) (standaloneTargets, error) {
	targets := standaloneTargets{"primary": {tokenPath: token}}
	if root == "" {
		return targets, nil
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() || !clusterKey.MatchString(name) || name == "primary" {
			return nil, errors.New("invalid cluster directory")
		}
		path := filepath.Join(root, name)
		raw, e := os.ReadFile(filepath.Join(path, "server"))
		server := strings.TrimSpace(string(raw))
		if e != nil || !origin(server) {
			return nil, errors.New("invalid cluster origin")
		}
		ca, e := os.ReadFile(filepath.Join(path, "ca.crt"))
		if e != nil || !x509.NewCertPool().AppendCertsFromPEM(ca) {
			return nil, errors.New("invalid cluster CA")
		}
		targets[name] = standaloneTarget{rest.Config{Host: server, TLSClientConfig: rest.TLSClientConfig{CAData: ca}}, filepath.Join(path, "token")}
	}
	return targets, nil
}

func (ts standaloneTargets) route(w http.ResponseWriter, r *http.Request, actor consoleAccount) (*http.Request, string, bool) {
	id := "primary"
	if path, found := strings.CutPrefix(r.URL.Path, "/console/clusters/"); found {
		key, rest, ok := strings.Cut(path, "/")
		if _, exists := ts[key]; !exists || !ok || key == "primary" {
			http.NotFound(w, r)
			return r, "", false
		}
		id = key
		r = r.Clone(context.WithValue(r.Context(), targetKey{}, ts[id].config))
		r.URL.Path = "/console/" + rest
		r.URL.RawPath = ""
	}
	if r.URL.Path == "/console/targets" {
		ids := []string{}
		for k := range ts {
			if k != "primary" {
				ids = append(ids, k)
			}
		}
		sort.Strings(ids)
		reply(w, 200, obj{"current": id, "clusters": append([]string{"primary"}, ids...), "admin": actor.Admin, "username": actor.Name})
		return r, "", false
	}
	return r, ts[id].tokenPath, true
}
