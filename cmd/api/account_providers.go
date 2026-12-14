package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/go-ldap/ldap/v3"
	"golang.org/x/oauth2"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

type providerConfig struct {
	Issuer, ClientID, ClientSecret, LDAPURL, LDAPBaseDN, CAFile string
}
type grantState struct {
	nonce, verifier string
	expires         time.Time
}
type identityProviders struct {
	providerConfig
	tls      *tls.Config
	client   *http.Client
	redirect string
	mu       sync.Mutex
	states   map[string]grantState
}

func loadProviders(path, public string) (*identityProviders, error) {
	p := &identityProviders{redirect: public + "/oidc/callback", states: map[string]grantState{}}
	if path == "" {
		return p, nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if json.Unmarshal(raw, &p.providerConfig) != nil || p.Issuer == "" && p.LDAPURL == "" {
		return nil, errors.New("invalid authentication provider JSON")
	}
	valid := func(addr, scheme string) bool {
		u, e := url.Parse(addr)
		return e == nil && u.Scheme == scheme && u.Hostname() != "" && u.User == nil && u.RawQuery == "" && u.Fragment == ""
	}
	if p.Issuer != "" && (!valid(p.Issuer, "https") || p.ClientID == "" || p.ClientSecret == "") {
		return nil, errors.New("invalid OIDC provider")
	}
	if p.LDAPURL != "" {
		if !valid(p.LDAPURL, "ldaps") || p.LDAPBaseDN == "" {
			return nil, errors.New("invalid LDAPS configuration")
		}
		if _, err = ldap.ParseDN(p.LDAPBaseDN); err != nil {
			return nil, errors.New("invalid LDAP base")
		}
	}
	p.tls = &tls.Config{MinVersion: tls.VersionTLS12}
	if p.CAFile != "" {
		pem, e := os.ReadFile(p.CAFile)
		pool := x509.NewCertPool()
		if e != nil || !pool.AppendCertsFromPEM(pem) {
			return nil, errors.New("invalid provider CA")
		}
		p.tls.RootCAs = pool
	}
	p.client = &http.Client{Transport: &http.Transport{TLSClientConfig: p.tls}, Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return p, nil
}
func (p *identityProviders) directory(user, pass string) (string, error) {
	denied := errors.New("directory login failed")
	if p.LDAPURL == "" || !accountName.MatchString(user) || pass == "" || strings.ContainsRune(pass, 0) {
		return "", denied
	}
	endpoint, _ := url.Parse(p.LDAPURL)
	cfg := p.tls.Clone()
	cfg.ServerName = endpoint.Hostname()
	c, e := ldap.DialURL(p.LDAPURL, ldap.DialWithTLSConfig(cfg), ldap.DialWithDialer(&net.Dialer{Timeout: 6 * time.Second}))
	if e != nil {
		return "", denied
	}
	defer c.Close()
	c.SetTimeout(6 * time.Second)
	dn := "uid=" + ldap.EscapeDN(user) + "," + p.LDAPBaseDN
	if c.Bind(dn, pass) != nil {
		return "", denied
	}
	res, e := c.Search(ldap.NewSearchRequest(dn, ldap.ScopeBaseObject, ldap.NeverDerefAliases, 1, 5, false, "(objectClass=*)", []string{"entryUUID"}, nil))
	if e != nil || len(res.Entries) != 1 {
		return "", denied
	}
	id := res.Entries[0].GetAttributeValue("entryUUID")
	if id == "" {
		return "", denied
	}
	return externalName("ldap", user, p.LDAPURL, id), nil
}

var aliasPattern = regexp.MustCompile("[^a-zA-Z0-9_.-]")

func externalName(provider, label, issuer, id string) string {
	label = aliasPattern.ReplaceAllString(label, "-")
	if len(label) > 24 {
		label = label[:24]
	}
	return provider + ":" + label + ":" + hash(issuer + "|" + id)[:32]
}
func (s *accountStore) externalAccount(name string) (consoleAccount, bool) {
	if name == "" {
		return consoleAccount{}, false
	}
	parts := strings.Split(name, ":")
	if len(parts) != 3 || parts[0] != "oidc" && parts[0] != "ldap" {
		return consoleAccount{}, false
	}
	// Match on immutable external identity even after a display name change.
	var existing string
	err := s.QueryRow("SELECT name FROM accounts WHERE name LIKE ? AND source='local' AND password_hash IS NULL", parts[0]+":%:"+parts[2]).Scan(&existing)
	if err == nil {
		name = existing
	} else if errors.Is(err, sql.ErrNoRows) {
		if _, err = s.Exec("INSERT INTO accounts(name,source) VALUES(?,'local') ON CONFLICT(name) DO NOTHING", name); err != nil {
			return consoleAccount{}, false
		}
	}
	if err != nil {
		return consoleAccount{}, false
	}
	a, err := s.account(name)
	return a, err == nil && !a.Disabled && !a.Admin && a.Source == "local" && a.hash == nil
}
func (p *identityProviders) oidcFlow(w http.ResponseWriter, r *http.Request) (string, bool) {
	invalid := func() (string, bool) { return "", false }
	if p.Issuer == "" {
		return invalid()
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	ctx = oidc.ClientContext(ctx, p.client)
	provider, err := oidc.NewProvider(ctx, p.Issuer)
	if err != nil {
		return invalid()
	}
	ep := provider.Endpoint()
	if !strings.HasPrefix(ep.AuthURL, "https://") || !strings.HasPrefix(ep.TokenURL, "https://") {
		return invalid()
	}
	config := oauth2.Config{ClientID: p.ClientID, ClientSecret: p.ClientSecret, Endpoint: ep, RedirectURL: p.redirect, Scopes: []string{oidc.ScopeOpenID, "profile"}}
	cookie := func(value string, age int) {
		http.SetCookie(w, &http.Cookie{Name: "ki2-oidc-state", Value: value, Path: "/oidc", Secure: strings.HasPrefix(p.redirect, "https://"), HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: age})
	}
	if r.URL.Path == "/oidc/start" {
		state := oauth2.GenerateVerifier()
		grant := grantState{oauth2.GenerateVerifier(), oauth2.GenerateVerifier(), time.Now().Add(5 * time.Minute)}
		p.mu.Lock()
		for k, g := range p.states {
			if time.Now().After(g.expires) {
				delete(p.states, k)
			}
		}
		if len(p.states) >= 256 {
			p.mu.Unlock()
			return invalid()
		}
		p.states[state] = grant
		p.mu.Unlock()
		cookie(state, 300)
		http.Redirect(w, r, config.AuthCodeURL(state, oidc.Nonce(grant.nonce), oauth2.S256ChallengeOption(grant.verifier)), 303)
		return "", true
	}
	c, err := r.Cookie("ki2-oidc-state")
	q := r.URL.Query()
	if err != nil || c.Value == "" || c.Value != q.Get("state") || q.Get("code") == "" {
		return invalid()
	}
	p.mu.Lock()
	g, ok := p.states[c.Value]
	delete(p.states, c.Value)
	p.mu.Unlock()
	cookie("", -1)
	if !ok || time.Now().After(g.expires) {
		return invalid()
	}
	tok, e := config.Exchange(ctx, q.Get("code"), oauth2.VerifierOption(g.verifier))
	if e != nil {
		return invalid()
	}
	raw, _ := tok.Extra("id_token").(string)
	token, e := provider.Verifier(&oidc.Config{ClientID: p.ClientID}).Verify(ctx, raw)
	if e != nil || token.Nonce != g.nonce || token.Subject == "" {
		return invalid()
	}
	var claims struct {
		Username string `json:"preferred_username"`
		Party    string `json:"azp"`
	}
	if token.Claims(&claims) != nil || claims.Party != "" && claims.Party != p.ClientID || len(token.Audience) > 1 && claims.Party == "" {
		return invalid()
	}
	return externalName("oidc", claims.Username, p.Issuer, token.Subject), false
}
