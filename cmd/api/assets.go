package main

import (
	"bytes"
	"fmt"
	"net/http"
	"os"
	"time"
)

// Only these four public files are loaded. Request paths never become filesystem paths.
type asset struct {
	mime string
	data []byte
}
type assets map[string]asset

func loadAssets() (assets, error) {
	files := assets{}
	for _, item := range []struct{ route, path, mime string }{
		{"/", "web/live.html", "text/html"},
		{"/web/live.js", "web/live.js", "application/javascript"},
		{"/web/xterm.js", "node_modules/@xterm/xterm/lib/xterm.js", "application/javascript"},
		{"/web/xterm.css", "node_modules/@xterm/xterm/css/xterm.css", "text/css"},
	} {
		data, err := os.ReadFile(item.path)
		if err != nil || len(data) == 0 {
			return nil, fmt.Errorf("missing web asset %s", item.path)
		}
		files[item.route] = asset{item.mime + "; charset=utf-8", data}
	}
	return files, nil
}

func (files assets) serve(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != "GET" && r.Method != "HEAD" {
		return false
	}
	if r.URL.Path == "/healthz" {
		reply(w, 200, obj{"mode": "live"})
		return true
	}
	file, ok := files[r.URL.Path]
	if !ok {
		return false
	}
	w.Header().Set("Content-Type", file.mime)
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(file.data))
	return true
}
