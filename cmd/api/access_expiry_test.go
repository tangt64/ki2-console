package main

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"k8s.io/client-go/tools/clientcmd"
)

func TestScopedStreamRevocation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "record.json")
	save := func(epoch string) {
		data, _ := json.Marshal(obj{"state": "ready", "uid": "one", "team": obj{"uid": "one", "users": []obj{
			{"id": 1, "key": "a", "active": true, "streamEpochs": obj{"blue": epoch}},
			{"id": 2, "key": "b", "active": true},
		}}})
		if err := os.WriteFile(path+".new", data, 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(path+".new", path); err != nil {
			t.Fatal(err)
		}
	}
	save("")
	var pool streamPool
	defer pool.stop()
	open := func(id int64, key, ns string) <-chan struct{} {
		lease := &streamLease{Path: path, UID: "one", Key: key, userID: id, namespace: ns}
		if _, ok := lease.refresh(); !ok {
			t.Fatal("initial read")
		}
		_, ctx := pool.reserveUntil(key, "log", time.Time{}, lease)
		return ctx.Done()
	}
	affected := open(1, "a", "blue")
	otherNS := open(1, "a", "green")
	otherUser := open(2, "b", "blue")
	save("removed")
	select {
	case <-affected:
	case <-time.After(time.Second):
		t.Fatal("not closed")
	}
	select {
	case <-otherNS:
		t.Fatal("other namespace closed")
	case <-otherUser:
		t.Fatal("other user closed")
	case <-time.After(leaseInterval):
	}
}

func TestAccessDeadlineWithoutPolling(t *testing.T) {
	var pool streamPool
	defer pool.stop()
	end := time.Now().Add(150 * time.Millisecond)
	for _, action := range []string{"exec", "log"} {
		s, ctx := pool.reserveUntil("member", action, end, nil)
		if code, _ := pool.control("member", input{Action: "poll", ID: s.id}); code != 200 {
			t.Fatal(code)
		}
		t.Cleanup(func() {
			if ctx.Err() == nil {
				t.Error("reader still running")
			}
		})
	}
	other, _ := pool.reserve("owner", "log")
	time.Sleep(time.Until(end) + 100*time.Millisecond)
	pool.mu.Lock()
	defer pool.mu.Unlock()
	if len(pool.active) != 1 || pool.active[other.id] != other {
		t.Fatal("incorrect expiry scope")
	}
}

// Opt-in fixture: a temporary kind namespace with the probe Pod and scoped Role.
func TestKindPortalAccessExpiry(t *testing.T) {
	for _, mode := range []string{"expiry", "extend-shorten", "revoke", "namespace"} {
		t.Run(mode, func(t *testing.T) { kindExpiry(t, mode) })
	}
}
func kindExpiry(t *testing.T, mode string) {
	ns := os.Getenv("KI2_EXPIRY_TEST_NS")
	if !strings.HasPrefix(ns, "ki2-expiry-") {
		t.Skip("requires kind fixture")
	}
	cfg, err := clientcmd.BuildConfigFromFlags("", os.Getenv("KUBECONFIG"))
	if err != nil || !strings.HasPrefix(cfg.Host, "https://127.0.0.1:") {
		t.Fatal("local kind only")
	}
	e := newEngine(io.Discard)
	defer e.streams.stop()
	end := time.Now().Add(6 * time.Second).UnixMilli()
	req := portalRequest{AccessUntil: &end, Actor: "expiry-test", UserID: 91421, Server: cfg.Host, CA: cfg.CAData, Cert: cfg.CertData, Key: cfg.KeyData}
	path := filepath.Join(t.TempDir(), "record.json")
	save := func(deadline any, removed bool, epoch string) {
		users := []obj{{"id": 91421, "key": "member", "active": true, "accessUntil": deadline, "streamEpochs": obj{ns: epoch}}}
		if removed {
			users = nil
		}
		data, err := json.Marshal(obj{"state": "ready", "uid": "fixture", "team": obj{"uid": "fixture", "users": users}})
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path+".tmp", data, 0600); err != nil {
			t.Fatal(err)
		}
		if err = os.Rename(path+".tmp", path); err != nil {
			t.Fatal(err)
		}
	}
	if mode != "expiry" {
		end = time.Now().Add(3 * time.Second).UnixMilli()
		save(end, false, "")
		req.Lease = &streamLease{Path: path, UID: "fixture", Key: "member"}
	}
	var ids []string
	for _, action := range []string{"exec", "log"} {
		req.Body = input{Action: action, Resource: "pods", Namespace: ns, Name: "probe", Container: "probe"}
		code, out := e.portal(req)
		if code != 200 {
			t.Fatalf("%s open %d %v", action, code, out)
		}
		id := out["id"].(string)
		ids = append(ids, id)
		req.Body = input{Action: "poll", ID: id}
		marker := "log-ready"
		if action == "exec" {
			req.Body.Input = "echo $((9123+123))\n"
			marker = "9246"
		}
		var data string
		for !strings.Contains(data, marker) {
			code, out = e.portal(req)
			if code != 200 || out["done"] == true || time.Now().UnixMilli() > end-1000 {
				t.Fatalf("%s output failed %d done=%v text=%q", action, code, out["done"], out["output"])
			}
			data += string(out["output"].([]byte))
			req.Body.Input = ""
			time.Sleep(50 * time.Millisecond)
		}
		t.Log(action, "output verified")
	}
	if mode != "expiry" {
		save(nil, false, "")
		req.AccessUntil = nil
		if mode == "extend-shorten" {
			time.Sleep(time.Until(time.UnixMilli(end)) + 350*time.Millisecond)
			for _, id := range ids {
				req.Body = input{Action: "poll", ID: id}
				if code, out := e.portal(req); code != 200 || out["done"] == true {
					t.Fatal("extension failed", code)
				}
			}
			t.Log("both original streams alive beyond original deadline")
			end = time.Now().Add(time.Second).UnixMilli()
			save(end, false, "")
		} else {
			end = time.Now().UnixMilli()
			if mode == "revoke" {
				save(nil, true, "")
			} else {
				save(nil, false, "revoked")
			}
		}
	}
	done := make(chan struct{})
	go func() { e.streams.workers.Wait(); close(done) }()
	select {
	case <-done:
		delta := time.Now().UnixMilli() - end
		if delta < 0 {
			t.Fatal("premature exit")
		}
		t.Logf("all stream workers stopped %d ms after expiry", delta)
	case <-time.After(time.Until(time.UnixMilli(end)) + 2*time.Second):
		t.Fatal("active network workers after expiry")
	}
	e.streams.mu.Lock()
	count := len(e.streams.active)
	e.streams.mu.Unlock()
	if count != 0 {
		t.Fatal("streams retained")
	}
	if code, _ := e.portal(req); (mode == "expiry" && code != 403) || (mode != "expiry" && code != 404) {
		t.Fatal(code)
	}
}
