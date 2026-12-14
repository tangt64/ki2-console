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
	"net/url"
	"os"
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
func gateway(base rest.Config, files assets, audit io.Writer) http.Handler {
	return newEngine(audit).gateway(base, files, audit)
}
func (engine *engine) gateway(base rest.Config, files assets, audit io.Writer) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		p := r.URL.Path
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
		if r.Method == "POST" && p == "/api/operations" {
			scoped, _ := scopedConfig(r, base)
			engine.handle(w, r, scoped)
			return
		}
		if r.Header.Get("Upgrade") != "" {
			reply(w, 400, obj{"error": "upgrade"})
			return
		}
		if files.serve(w, r) {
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
		cfg, subject := scopedConfig(r, base)
		if devEntry == nil || len(cfg.CertData) == 0 && cfg.BearerToken == "" {
			cfg.BearerToken = auth[1]
		}
		client, err := kube(&cfg)
		if err != nil {
			reply(w, 502, obj{"error": "upstream"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 24*time.Second)
		defer cancel()
		code, data := list(ctx, client, kind, ns, settingsForCluster(cfg.Host).DNSDomain)
		if code == 400 {
			ns = ""
		}
		if err = json.NewEncoder(audit).Encode(obj{"time": time.Now().UTC(), "action": "list " + kind, "namespace": ns, "status": code, "subject": fmt.Sprintf("%x", sha256.Sum256([]byte(auth[0]+subject)))[:16]}); err != nil {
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
		Groups                      []string
	}
	if err := json.NewDecoder(io.LimitReader(os.Stdin, 1<<20)).Decode(&in); err != nil || in.UserID < 1 || !validPortalGroups(in.Groups) || len(in.CA) == 0 || len(in.Cert) == 0 || len(in.Key) == 0 {
		return errors.New("invalid connection")
	}
	c, err := kube(&rest.Config{Host: in.Server, TLSClientConfig: rest.TLSClientConfig{CAData: in.CA, CertData: in.Cert, KeyData: in.Key}, Impersonate: rest.ImpersonationConfig{UserName: fmt.Sprintf("ki2:terminal-lab:%d", in.UserID), Groups: in.Groups}})
	if err != nil {
		return errors.New("invalid client")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 24*time.Second)
	defer cancel()
	status, data := list(ctx, c, in.Resource, in.Namespace, settingsForCluster(in.Server).DNSDomain)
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
	files, err := loadAssets()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	engine := newEngine(audit)
	defer engine.streams.stop()
	handler := engine.gateway(cfg, files, audit)
	if dir := os.Getenv("KI2_AUTH_SECRET_DIR"); dir != "" || os.Getenv("KI2_AUTH_BOOTSTRAP_DIR") != "" {
		page := files["/"]
		page.data = []byte(strings.Replace(string(page.data), "<body ", "<body data-password-auth=\"true\" ", 1))
		files["/"] = page
		handler, err = standaloneLogin(dir, os.Getenv("KI2_AUTH_PUBLIC_ORIGIN"), os.Getenv("KI2_AUTH_TOKEN_FILE"), handler, cfg)
		if err != nil {
			return err
		}
	}
	srv := http.Server{Addr: net.JoinHostPort(env("BIND", "127.0.0.1"), env("PORT", "8080")), Handler: handler, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}
	drain, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return srv.Shutdown(drain)
}

var devEntry func() error

func main() {
	if len(os.Args) == 2 && os.Args[1] == "setup-token" {
		if err := printSetupToken(); err != nil {
			log.Fatal(err)
		}
		return
	}
	if pvcInspectorCommand(os.Args[1:]) {
		return
	}

	if len(os.Args) == 2 && os.Args[1] == "snapshot-job" {
		if err := runSnapshotJob(); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "local-dev" && devEntry != nil {
		log.Fatal(devEntry())
	}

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
