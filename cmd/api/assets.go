package main

import (
	"bytes"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// Only these public files are loaded. Request paths never become filesystem paths.
type asset struct {
	mime string
	data []byte
}
type assets map[string]asset

func loadAssets() (assets, error) {
	files := assets{}
	for _, item := range []struct{ route, path, mime string }{
		{"/", "web/live.html", "text/html"},
		{"/web/yaml-editor.css", "web/yaml-editor.css", "text/css"},
		{"/web/yaml-editor.js", "web/yaml-editor.js", "application/javascript"},
		{"/web/live.js", "web/live.js", "application/javascript"},
		{"/web/vnc.js", "web/vnc.js", "application/javascript"},
		{"/web/xterm.js", "node_modules/@xterm/xterm/lib/xterm.js", "application/javascript"},
		{"/web/xterm.css", "node_modules/@xterm/xterm/css/xterm.css", "text/css"},
	} {
		data, err := os.ReadFile(item.path)
		if err != nil || len(data) == 0 {
			return nil, fmt.Errorf("missing web asset %s", item.path)
		}
		files[item.route] = asset{item.mime + "; charset=utf-8", data}
	}
	const root = "node_modules/@novnc/novnc/"
	for _, directory := range []string{"core", "vendor"} {
		err := filepath.WalkDir(root+directory, func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if !entry.Type().IsRegular() || filepath.Ext(path) != ".js" {
				return nil
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			relative, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			files["/web/novnc/"+filepath.ToSlash(relative)] = asset{"application/javascript; charset=utf-8", data}
			return nil
		})
		if err != nil {
			return nil, err
		}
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
