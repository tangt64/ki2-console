package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAccountPolicy(t *testing.T) {
	dir := t.TempDir()
	db, e := openAccounts(dir)
	if e != nil {
		t.Fatal(e)
	}
	if e = db.seed("owner", nil, "secret"); e != nil {
		t.Fatal(e)
	}
	owner, e := db.account("owner")
	if e != nil {
		t.Fatal(e)
	}
	change := func(a consoleAccount, raw string, status int) {
		w := httptest.NewRecorder()
		db.policyAPI(w, httptest.NewRequest("POST", "/console/policy", strings.NewReader(raw)), a)
		if w.Code != status {
			t.Fatalf("got %d expected %d", w.Code, status)
		}
	}
	const raw = `{"MinBytes":16,"Attempts":3,"LockMinutes":2,"SessionMinutes":30}`
	change(consoleAccount{}, raw, 403)
	change(owner, "{}", 400)
	change(owner, raw, 200)
	if p, err := db.policy(); err != nil || p.MaxSessions != 128 {
		t.Fatal("incorrect default limit")
	}
	withLimit := func(n string) string { return strings.TrimSuffix(raw, "}") + `,"MaxSessions":` + n + "}" }
	change(owner, withLimit("1"), 400)
	change(owner, withLimit("4097"), 400)
	change(owner, withLimit("10"), 200)
	change(owner, raw, 200)
	p, e := db.policy()
	if e != nil || p.Attempts != 3 {
		t.Fatal(e)
	}
	for n := int64(1); n <= 3; n++ {
		if db.recordAttempt(owner, false, p, n) {
			t.Fatal("invalid accepted")
		}
	}
	db.Close()
	db, e = openAccounts(dir)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	p, e = db.policy()
	if e != nil || p.MinBytes != 16 || p.SessionMinutes != 30 || p.MaxSessions != 10 {
		t.Fatal("policy lost")
	}
	if db.recordAttempt(owner, true, p, 122) || !db.recordAttempt(owner, true, p, 123) {
		t.Fatal("lockout window")
	}
	const secret = "weak-test-value"
	w := httptest.NewRecorder()
	db.manage(w, httptest.NewRequest("POST", "/", strings.NewReader(`{"Action":"create","Name":"reader","Password":"`+secret+`"}`)), owner)
	if w.Code != 400 {
		t.Fatal("weak credential")
	}
	w = httptest.NewRecorder()
	db.policyAPI(w, httptest.NewRequest("GET", "/", nil), owner)
	body := w.Body.String()
	if !strings.Contains(body, "login-locked") || !strings.Contains(body, "login-blocked") || strings.Contains(body, secret) {
		t.Fatal("audit output")
	}
}

func TestAccountExpiry(t *testing.T) {
	db, e := openAccounts(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if _, e = db.Exec("INSERT INTO accounts(name,source) VALUES('worker','local')"); e != nil {
		t.Fatal(e)
	}
	a, e := db.account("worker")
	if e != nil {
		t.Fatal(e)
	}
	for _, expiry := range []int64{1, 0} {
		body, _ := json.Marshal(obj{"Action": "profile", "Display": "운영팀", "Expires": expiry, "Name": a.Name, "ID": a.ID, "Version": a.Version})
		w := httptest.NewRecorder()
		db.manage(w, httptest.NewRequest("POST", "/", bytes.NewReader(body)), consoleAccount{Admin: true, Name: "owner"})
		if w.Code != 200 {
			t.Fatalf("profile %d", w.Code)
		}
		current, e := db.account("worker")
		if e != nil || current.ID != a.ID || current.Version != a.Version+1 || current.Display != "운영팀" || current.Disabled != (expiry > 0) {
			t.Fatal("invalid profile")
		}
		a = current
	}
}
