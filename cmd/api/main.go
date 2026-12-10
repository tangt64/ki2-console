package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"k8s.io/client-go/rest"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"regexp"
	"strings"
	"syscall"
	"time"
)

var bearer = regexp.MustCompile("^Bearer ([a-zA-Z0-9._~+/=-]+)$")

func reply(w http.ResponseWriter, code int, data obj) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(data)
}
func gateway(base rest.Config, legacy http.Handler, audit io.Writer) http.Handler {
	return newEngine(audit).gateway(base, legacy, audit)
}
func (engine *engine) gateway(base rest.Config, legacy http.Handler, audit io.Writer) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		p := r.URL.Path
		if r.Method == "POST" && p == "/api/operations" && engine.handle(w, r, base, legacy) {
			return
		}
		if (r.Method == "POST" && p == "/api/operations") || (r.Method == "GET" && (p == "/" || p == "/web/live.js" || p == "/web/xterm.css" || p == "/web/xterm.js" || p == "/healthz")) {
			if r.Header.Get("Upgrade") != "" {
				reply(w, 400, obj{"error": "upgrade"})
				return
			}
			r.URL.RawPath = ""
			r.URL.RawQuery = ""
			r.URL.Scheme = ""
			r.URL.Host = ""
			legacy.ServeHTTP(w, r)
			return
		}
		if r.Method != "GET" {
			reply(w, 405, obj{"error": "method"})
			return
		}
		kind, ok := strings.CutPrefix(p, "/api/v1/")
		if _, known := groups[kind]; !ok || !known {
			reply(w, 404, obj{"error": "not found"})
			return
		}
		auth := bearer.FindStringSubmatch(r.Header.Get("Authorization"))
		if len(auth) != 2 || len(r.Header.Values("Authorization")) != 1 {
			reply(w, 401, obj{"error": "OIDC bearer required"})
			return
		}
		q, err := url.ParseQuery(r.URL.RawQuery)
		if err != nil || len(q["namespace"]) > 1 {
			reply(w, 400, obj{"error": "namespace"})
			return
		}
		ns := strings.TrimSpace(q.Get("namespace"))
		cfg := base
		cfg.BearerToken = auth[1]
		client, err := kube(&cfg)
		if err != nil {
			reply(w, 502, obj{"error": "upstream"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 24*time.Second)
		defer cancel()
		code, data := list(ctx, client, kind, ns)
		if code == 400 {
			ns = ""
		}
		if err = json.NewEncoder(audit).Encode(obj{"time": time.Now().UTC(), "action": "list " + kind, "namespace": ns, "status": code, "subject": fmt.Sprintf("%x", sha256.Sum256([]byte(auth[0])))[:16]}); err != nil {
			reply(w, 502, obj{"error": "audit"})
			return
		}
		reply(w, code, data)
	})
}

// Portal input is passed only on a private pipe, never on a public HTTP route.
func portalList() error {
	var in struct {
		Server, Resource, Namespace string
		CA, Cert, Key               []byte
		UserID                      int64
	}
	if err := json.NewDecoder(io.LimitReader(os.Stdin, 1<<20)).Decode(&in); err != nil || in.UserID < 1 || len(in.CA) == 0 || len(in.Cert) == 0 || len(in.Key) == 0 {
		return errors.New("invalid connection")
	}
	c, err := kube(&rest.Config{Host: in.Server, TLSClientConfig: rest.TLSClientConfig{CAData: in.CA, CertData: in.Cert, KeyData: in.Key}, Impersonate: rest.ImpersonationConfig{UserName: fmt.Sprintf("ki2:terminal-lab:%d", in.UserID)}})
	if err != nil {
		return errors.New("invalid client")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 24*time.Second)
	defer cancel()
	status, data := list(ctx, c, in.Resource, in.Namespace)
	return json.NewEncoder(os.Stdout).Encode([]any{status, data})
}
func env(key, def string) string {
	if s := os.Getenv(key); s != "" {
		return s
	}
	return def
}
func serve() error {
	cfg := rest.Config{Host: os.Getenv("KI2_API"), TLSClientConfig: rest.TLSClientConfig{CAFile: os.Getenv("KI2_CA")}}
	if !origin(cfg.Host) {
		return errors.New("KI2_API must be an HTTPS origin")
	}
	if cfg.CAFile != "" {
		b, e := os.ReadFile(cfg.CAFile)
		if e != nil || len(b) == 0 {
			return errors.New("invalid CA")
		}
		cfg.CAData = b
		cfg.CAFile = ""
	}
	var audit io.Writer = os.Stdout
	if path := os.Getenv("KI2_AUDIT_FILE"); path != "" {
		f, e := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
		if e != nil {
			return e
		}
		defer f.Close()
		audit = f
	}
	dir, e := os.MkdirTemp("", "ki2-legacy-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(dir)
	socket := dir + "/http.sock"
	child := exec.Command("node", "server/main.mjs")
	child.Env = append(os.Environ(), "KI2_INTERNAL_SOCKET="+socket)
	child.Stdout = os.Stdout
	child.Stderr = os.Stderr
	if e = child.Start(); e != nil {
		return e
	}
	done := make(chan struct{})
	go func() { child.Wait(); close(done) }()
	defer func() { child.Process.Kill(); <-done }()
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}
	defer transport.CloseIdleConnections()
	proxy := &httputil.ReverseProxy{Transport: transport, Rewrite: func(p *httputil.ProxyRequest) {
		p.SetURL(&url.URL{Scheme: "http", Host: "localhost"})
		for _, key := range []string{"Sec-Fetch-Site", "X-KI2-Action", "Content-Type", "Authorization"} {
			p.Out.Header.Del(key)
			for _, v := range p.In.Header.Values(key) {
				p.Out.Header.Add(key, v)
			}
		}
	}}
	engine := newEngine(audit)
	defer engine.streams.stop()
	srv := http.Server{Addr: net.JoinHostPort(env("BIND", "127.0.0.1"), env("PORT", "8080")), Handler: engine.gateway(cfg, proxy, audit), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	for i := 0; ; i++ {
		if _, err := os.Stat(socket); err == nil {
			break
		}
		if i >= 200 {
			return errors.New("legacy startup timeout")
		}
		select {
		case <-done:
			return errors.New("legacy startup failed")
		case <-ctx.Done():
			return nil
		case <-time.After(50 * time.Millisecond):
		}
	}
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	select {
	case <-done:
		return errors.New("legacy exited")
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}
	drain, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return srv.Shutdown(drain)
}
func main() {
	if len(os.Args) == 1 || os.Args[1] == "portal-ops" {
		if initState() != nil {
			log.Fatal("shared state initialization failed")
		}
	}
	var e error
	if len(os.Args) == 2 && os.Args[1] == "bootstrap" {
		if bootstrap() != nil {
			log.Fatal("Helm bootstrap failed")
		}
		return
	}
	if len(os.Args) == 2 && (os.Args[1] == "portal-ops" || os.Args[1] == "portal-watch") {
		e = portalOps()
	} else if len(os.Args) == 2 && os.Args[1] == "portal-list" {
		e = portalList()
	} else {
		e = serve()
	}
	if e != nil {
		log.Fatal(e)
	}
}
