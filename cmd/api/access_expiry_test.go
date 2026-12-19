package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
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
