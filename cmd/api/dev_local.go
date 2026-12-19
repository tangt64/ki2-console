//go:build ki2dev

package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"golang.org/x/crypto/bcrypt"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/clientcmd"
	clientcmdapi "k8s.io/client-go/tools/clientcmd/api"
	"maps"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Local-only entry point. Only contexts named by the operator are exposed.
func init() { devEntry = serveLocal }
func serveLocal() error {
	const defaultPort = "18745"
	port, err := strconv.Atoi(env("KI2_DEV_PORT", defaultPort))
	if err != nil || port < 1 || port > 65535 {
		return fmt.Errorf("KI2_DEV_PORT must be between 1 and 65535")
	}
	portString := strconv.Itoa(port)
	host := "127.0.0.1:" + portString
	cookieName := "ki2local"
	// Browsers share cookies across ports on the same host.
	if portString != defaultPort {
		cookieName += "-" + portString
	}
	path := os.Getenv("KI2_DEV_CONFIG")
	if path == "" || os.Getenv("KI2_DEV_CONTEXTS") == "" {
		return fmt.Errorf("KI2_DEV_CONFIG and KI2_DEV_CONTEXTS required")
	}
	raw, err := clientcmd.LoadFromFile(path)
	if err != nil {
		return err
	}
	files, err := loadAssets()
	if err != nil {
		return err
	}
	files["/"] = asset{files["/"].mime, []byte(strings.Replace(string(files["/"].data), "> Console</div>", "> Console · DEV 실연결</div>", 1))}
	mux := http.NewServeMux()
	type connection struct {
		owner   string
		name    string
		handler http.Handler
		stop    func()
	}
	var mu sync.RWMutex
	connections := map[int]connection{}
	nextID := 0
	register := func(cfg rest.Config, name, owner, namespace string) (int, error) {
		mu.Lock()
		defer mu.Unlock()
		if len(connections) >= 16 {
			return 0, fmt.Errorf("최대 16개까지 연결할 수 있습니다.")
		}
		for _, current := range connections {
			if current.name == name && current.owner == owner {
				return 0, fmt.Errorf("같은 이름의 연결이 있습니다.")
			}
		}
		nextID++
		id := nextID
		ctx, cancel := context.WithCancel(context.Background())
		engine := newEngine(os.Stdout)
		pageFiles := files
		if namespace != "" {
			if !namespaces.MatchString(namespace) {
				return 0, fmt.Errorf("invalid context namespace")
			}
			pageFiles = maps.Clone(files)
			page := files["/"]
			page.data = []byte(strings.Replace(string(page.data), "<body ", "<body data-default-namespace=\""+namespace+"\" ", 1))
			pageFiles["/"] = page
		}
		var collector *scaleCollector
		if os.Getenv("KI2_SCALE_BACKGROUND") == "true" {
			c, err := connect(&cfg)
			if err != nil {
				cancel()
				return 0, err
			}
			collector = &scaleCollector{}
			background := context.WithValue(ctx, noticePrincipal{}, "dev:"+owner+"\x00"+name)
			go collector.run(context.WithValue(background, collectorKey{}, collector), c, &cfg)
		}
		handler := engine.gateway(cfg, pageFiles, os.Stdout)
		prefix := fmt.Sprintf("/api/infrastructure/clusters/%d/ki2", id)
		connections[id] = connection{name: name, owner: owner, stop: func() { cancel(); engine.streams.stop() }, handler: http.StripPrefix(prefix, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			request, cancelRequest := context.WithCancel(r.Context())
			if collector != nil {
				request = context.WithValue(request, collectorKey{}, collector)
			}
			stop := context.AfterFunc(ctx, cancelRequest)
			defer func() { stop(); cancelRequest() }()
			if ctx.Err() != nil {
				http.NotFound(w, r)
				return
			}
			r.Header.Set("Authorization", "Bearer "+hash(name))
			handler.ServeHTTP(w, r.WithContext(context.WithValue(request, noticePrincipal{}, "dev:"+owner+"\x00"+name)))
		}))}
		return id, nil
	}
	accounts, err := loadLocalAccounts()
	if err != nil {
		return err
	}
	for _, item := range strings.Split(os.Getenv("KI2_DEV_CONTEXTS"), ",") {
		name := strings.TrimSpace(item)
		cfg, err := localClusterConfig(raw, name, false)
		if err != nil {
			return err
		}
		for user, account := range accounts {
			if slices.Contains(account.Contexts, name) {
				if _, err = register(*cfg, name, user, raw.Contexts[name].Namespace); err != nil {
					return err
				}
			}
		}
	}
	mux.HandleFunc("/api/infrastructure/clusters", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.WriteHeader(405)
			return
		}
		mu.RLock()
		choices := []obj{}
		for id := 1; id <= nextID; id++ {
			if item, ok := connections[id]; ok && item.owner == localActor(r) {
				choices = append(choices, obj{"name": item.name, "id": id, "ki2Console": true})
			}
		}
		mu.RUnlock()
		reply(w, 200, obj{"clusters": choices})
	})
	mux.HandleFunc("/api/infrastructure/clusters/{id}/ki2/", func(w http.ResponseWriter, r *http.Request) {
		id, _ := strconv.Atoi(r.PathValue("id"))
		mu.RLock()
		entry, ok := connections[id]
		mu.RUnlock()
		if !ok || entry.owner != localActor(r) {
			http.NotFound(w, r)
			return
		}
		entry.handler.ServeHTTP(w, r)
	})
	mux.HandleFunc("/api/dev/connections", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.Header.Get("X-KI2-Action") != "1" {
			w.WriteHeader(405)
			return
		}
		var request struct {
			Config string `json:"config"`
			Name   string `json:"name"`
			Remove int    `json:"remove"`
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&request) != nil {
			reply(w, 400, obj{"error": "요청 또는 파일 크기를 확인하세요."})
			return
		}
		if request.Remove != 0 {
			mu.Lock()
			entry, ok := connections[request.Remove]
			ok = ok && entry.owner == localActor(r)
			if ok {
				delete(connections, request.Remove)
			}
			mu.Unlock()
			if !ok {
				http.NotFound(w, r)
				return
			}
			entry.stop()
			reply(w, 200, obj{"ok": true})
			return
		}
		config, err := clientcmd.Load([]byte(request.Config))
		if err != nil {
			reply(w, 400, obj{"error": "kubeconfig 형식을 확인하세요."})
			return
		}
		cfg, err := localClusterConfig(config, config.CurrentContext, true)
		if err != nil {
			reply(w, 400, obj{"error": err.Error()})
			return
		}
		name := strings.TrimSpace(request.Name)
		if name == "" {
			name = config.CurrentContext
		}
		if len(name) > 120 || strings.ContainsAny(name, "\r\n\t") {
			reply(w, 400, obj{"error": "표시 이름을 확인하세요."})
			return
		}
		id, err := register(*cfg, name, localActor(r), config.Contexts[config.CurrentContext].Namespace)
		if err != nil {
			reply(w, 409, obj{"error": err.Error()})
			return
		}
		reply(w, 201, obj{"id": id, "name": name})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		mu.RLock()
		first := 0
		for id := 1; id <= nextID; id++ {
			if item, ok := connections[id]; ok && item.owner == localActor(r) {
				first = id
				break
			}
		}
		mu.RUnlock()
		if first == 0 {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(files["/"].data)
			return
		}
		http.Redirect(w, r, fmt.Sprintf("/api/infrastructure/clusters/%d/ki2/", first), 302)
	})
	mux.HandleFunc("/web/", func(w http.ResponseWriter, r *http.Request) {
		if !files.serve(w, r) {
			http.NotFound(w, r)
		}
	})
	// Use a valid hash for unknown users so both failure paths perform bcrypt.
	dummyHash := ""
	for _, account := range accounts {
		dummyHash = account.Hash
		break
	}
	fmt.Println("http://" + host + "/  로컬 로그인")
	loginSlots := make(chan struct{}, 2)
	const sessionLifetime = 8 * time.Hour
	sessions := make(map[string]localSession)
	var authMu sync.Mutex
	return (&http.Server{Addr: host, ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		if r.Host != host || r.Method == "POST" && r.Header.Get("Origin") != "http://"+host {
			http.Error(w, "origin", 403)
			return
		}
		cookie, _ := r.Cookie(cookieName)
		var token string
		if cookie != nil {
			token = cookie.Value
		}
		if r.URL.Path == "/logout" && r.Method == "POST" {
			authMu.Lock()
			delete(sessions, token)
			authMu.Unlock()
			http.SetCookie(w, &http.Cookie{Name: cookieName, Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode})
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		if r.URL.Path == "/login" && r.Method == "POST" {
			r.Body = http.MaxBytesReader(w, r.Body, 1024)
			select {
			case loginSlots <- struct{}{}:
			default:
				writeLocalLogin(w, http.StatusTooManyRequests, "잠시 후 다시 로그인하세요.")
				return
			}
			username := r.PostFormValue("username")
			account, found := accounts[username]
			checkHash := account.Hash
			if !found {
				checkHash = dummyHash
			}
			passwordOK := bcrypt.CompareHashAndPassword([]byte(checkHash), []byte(r.PostFormValue("password"))) == nil
			<-loginSlots
			if !passwordOK || !found {
				writeLocalLogin(w, http.StatusUnauthorized, "아이디 또는 비밀번호를 확인하세요.")
				return
			}
			var secret [32]byte
			if _, err := rand.Read(secret[:]); err != nil {
				http.Error(w, "session unavailable", 500)
				return
			}
			next := hex.EncodeToString(secret[:])
			now := time.Now()
			authMu.Lock()
			delete(sessions, token)
			maps.DeleteFunc(sessions, func(_ string, session localSession) bool { return !session.expires.After(now) })
			if len(sessions) >= 128 {
				authMu.Unlock()
				http.Error(w, "too many sessions", 503)
				return
			}
			sessions[next] = localSession{username, now.Add(sessionLifetime)}
			authMu.Unlock()
			http.SetCookie(w, &http.Cookie{Name: cookieName, Value: next, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: int(sessionLifetime.Seconds())})
			// The root always shows login. Dispatch the authenticated root handler
			// internally to resolve this account's first cluster.
			loginRequest := r.Clone(context.WithValue(r.Context(), localActorKey{}, username))
			loginRequest.URL.Path = "/"
			mux.ServeHTTP(w, loginRequest)
			return
		}
		authMu.Lock()
		session := sessions[token]
		authMu.Unlock()
		if r.Method == "GET" && (r.URL.Path == "/" || r.URL.Path == "/login") {
			writeLocalLogin(w, http.StatusOK, "")
			return
		}
		if !session.expires.After(time.Now()) {
			if r.Method == "GET" && consoleRoute.MatchString(r.URL.Path) {
				writeLocalLogin(w, http.StatusOK, "")
				return
			}
			http.Error(w, "session", http.StatusUnauthorized)
			return
		}
		mux.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), localActorKey{}, session.user)))
	})}).ListenAndServe()
}

type localActorKey struct{}
type localSession struct {
	user    string
	expires time.Time
}
type localAccount struct {
	Hash     string   `json:"hash"`
	Contexts []string `json:"contexts"`
}

func localActor(r *http.Request) string {
	user, _ := r.Context().Value(localActorKey{}).(string)
	return user
}

func loadLocalAccounts() (map[string]localAccount, error) {
	accounts := map[string]localAccount{}
	configured := strings.Split(os.Getenv("KI2_DEV_CONTEXTS"), ",")
	for i := range configured {
		configured[i] = strings.TrimSpace(configured[i])
	}
	if raw := os.Getenv("KI2_DEV_ACCOUNTS"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &accounts); err != nil {
			return nil, fmt.Errorf("invalid KI2_DEV_ACCOUNTS")
		}
	} else {
		accounts[os.Getenv("KI2_DEV_LOGIN_USER")] = localAccount{Hash: os.Getenv("KI2_DEV_LOGIN_BCRYPT"), Contexts: configured}
	}
	if len(accounts) == 0 {
		return nil, fmt.Errorf("configure at least one local account")
	}
	for user, account := range accounts {
		cost, err := bcrypt.Cost([]byte(account.Hash))
		if !localUsername.MatchString(user) || err != nil || cost < 10 || cost > 14 || len(account.Contexts) == 0 {
			return nil, fmt.Errorf("invalid local account configuration")
		}
		for _, name := range account.Contexts {
			if !slices.Contains(configured, name) {
				return nil, fmt.Errorf("local account references an unconfigured context")
			}
		}
	}
	return accounts, nil
}

var localUsername = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`)
var consoleRoute = regexp.MustCompile(`^/api/infrastructure/clusters/[0-9]+/ki2/$`)

func localClusterConfig(raw *clientcmdapi.Config, name string, upload bool) (*rest.Config, error) {
	selected := raw.Contexts[name]
	if name == "" || selected == nil || raw.Clusters[selected.Cluster] == nil || raw.AuthInfos[selected.AuthInfo] == nil {
		return nil, fmt.Errorf("유효한 현재 컨텍스트, 클러스터 및 사용자가 필요합니다.")
	}
	cluster := raw.Clusters[selected.Cluster].DeepCopy()
	actor := raw.AuthInfos[selected.AuthInfo].DeepCopy()
	endpoint, err := url.Parse(cluster.Server)
	if err != nil || endpoint.Scheme != "https" || endpoint.Hostname() == "" || endpoint.User != nil || endpoint.RawQuery != "" || endpoint.Fragment != "" || cluster.InsecureSkipTLSVerify || cluster.ProxyURL != "" {
		return nil, fmt.Errorf("인증서 검증이 가능한 HTTPS API 주소를 지정하세요.")
	}
	if actor.Exec != nil || actor.AuthProvider != nil || actor.TokenFile != "" || actor.Username != "" || actor.Password != "" || actor.Impersonate != "" || actor.ImpersonateUID != "" || len(actor.ImpersonateGroups) > 0 || len(actor.ImpersonateUserExtra) > 0 {
		return nil, fmt.Errorf("정적 토큰 또는 클라이언트 인증서만 사용할 수 있습니다.")
	}
	if upload && (cluster.CertificateAuthority != "" || actor.ClientCertificate != "" || actor.ClientKey != "") {
		return nil, fmt.Errorf("업로드 파일에는 인증서와 키 데이터를 내장해야 합니다.")
	}
	one := clientcmdapi.Config{Clusters: map[string]*clientcmdapi.Cluster{selected.Cluster: cluster}, AuthInfos: map[string]*clientcmdapi.AuthInfo{selected.AuthInfo: actor}, Contexts: map[string]*clientcmdapi.Context{name: selected.DeepCopy()}, CurrentContext: name}
	if err := clientcmdapi.FlattenConfig(&one); err != nil {
		return nil, fmt.Errorf("TLS 파일을 읽을 수 없습니다.")
	}
	cfg, err := clientcmd.NewNonInteractiveClientConfig(one, name, &clientcmd.ConfigOverrides{}, nil).ClientConfig()
	if err != nil || (cfg.BearerToken == "" && (len(cfg.CertData) == 0 || len(cfg.KeyData) == 0)) {
		return nil, fmt.Errorf("유효한 접속 인증 정보가 필요합니다.")
	}
	return cfg, nil
}
