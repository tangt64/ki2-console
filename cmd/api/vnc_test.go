package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestVNCStreamAuthorization(t *testing.T) {
	var allowed atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Method != "POST" || req.URL.Path != "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews" {
			t.Errorf("unexpected request: %s %s", req.Method, req.URL.Path)
		}
		body, err := io.ReadAll(req.Body)
		var decision obj
		if err != nil || decodeObject(body, &decision) != nil {
			t.Error("invalid access review")
		}
		attributes := object(field(decision, "spec.resourceAttributes"))
		expected := obj{"namespace": "team", "name": "guest", "resource": "virtualmachineinstances", "subresource": "vnc", "verb": "get", "group": "subresources.kubevirt.io"}
		for key, want := range expected {
			if attributes[key] != want {
				t.Errorf("access review %s: got %v, want %v", key, attributes[key], want)
			}
		}
		w.Write(wire(obj{"status": obj{"allowed": allowed.Load()}}))
	}))
	defer server.Close()
	c := cluster{server.Client(), server.URL}
	request := input{Action: "vmvnc", Resource: "virtualmachineinstances", Namespace: "team", Name: "guest"}
	if c.podStreamAccess(t.Context(), request) != 403 {
		t.Fatal("denied VNC access was accepted")
	}
	allowed.Store(true)
	if c.podStreamAccess(t.Context(), request) != 200 {
		t.Fatal("approved VNC access was rejected")
	}
}

func TestVNCStreamBinaryInput(t *testing.T) {
	var pool streamPool
	defer pool.stop()
	stream, session := pool.reserve("owner", "vmvnc")
	stream.stdin = make(chan string, 1)
	request := input{ID: stream.id, Action: "poll", Input: "AAH//g=="}
	if status, _ := pool.control("other", request); status != 404 {
		t.Fatal("another user's stream was visible", status)
	}
	if status, _ := pool.control("owner", request); status != 200 {
		t.Fatal("binary input was rejected", status)
	}
	if text := <-stream.stdin; text != "\x00\x01\xff\xfe" {
		t.Fatalf("binary input was modified: %x", text)
	}
	request.Input = "invalid!"
	if status, _ := pool.control("owner", request); status != 400 {
		t.Fatal("invalid input encoding was accepted", status)
	}
	if status, _ := pool.control("owner", input{ID: stream.id, Action: "close"}); status != 200 || session.Err() == nil {
		t.Fatal("stream was not closed", status)
	}
}
