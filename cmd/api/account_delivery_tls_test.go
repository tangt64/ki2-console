package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAccountMailTLS(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, "/send", 307)
			return
		}
		var msg map[string]string
		if r.URL.Path != "/send" || r.Method != "POST" || r.Header.Get("Authorization") != "Bearer fixture" || json.NewDecoder(r.Body).Decode(&msg) != nil || msg["text"] != "테스트" || msg["to"] != "reader@example.org" {
			w.WriteHeader(400)
			return
		}
		w.WriteHeader(202)
	}))
	defer srv.Close()
	ca := filepath.Join(t.TempDir(), "ca.crt")
	if err := os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	send := func(p deliveryProfile) error { return p.send(context.Background(), "reader@example.org", "테스트") }
	p := deliveryProfile{Mode: "webhook", URL: srv.URL + "/send", Token: "fixture"}
	if send(p) == nil {
		t.Fatal("untrusted CA accepted")
	}
	p.CAFile = ca
	if e := send(p); e != nil {
		t.Fatal(e)
	}
	p.URL = srv.URL + "/redirect"
	if send(p) == nil {
		t.Fatal("redirect accepted")
	}
	for _, mode := range []string{"tls", "starttls"} {
		t.Run(mode, func(t *testing.T) {
			l, e := net.Listen("tcp", "127.0.0.1:0")
			if e != nil {
				t.Fatal(e)
			}
			defer l.Close()
			got := make(chan string, 1)
			go func() {
				conn, e := l.Accept()
				if e != nil {
					return
				}
				defer conn.Close()
				conn.SetDeadline(time.Now().Add(6 * time.Second))
				cfg := &tls.Config{Certificates: srv.TLS.Certificates, MinVersion: tls.VersionTLS12}
				if mode == "tls" {
					conn = tls.Server(conn, cfg)
				}
				fmt.Fprint(conn, "220 test ready\r\n")
				s := bufio.NewScanner(conn)
				if mode == "starttls" {
					if !s.Scan() || !strings.HasPrefix(s.Text(), "EHLO ") {
						return
					}
					fmt.Fprint(conn, "250-test\r\n250 STARTTLS\r\n")
					if !s.Scan() || s.Text() != "STARTTLS" {
						return
					}
					fmt.Fprint(conn, "220 ready\r\n")
					conn = tls.Server(conn, cfg)
					s = bufio.NewScanner(conn)
				}
				for s.Scan() {
					line := s.Text()
					if line == "DATA" {
						fmt.Fprint(conn, "354 ready\r\n")
						for s.Scan() && s.Text() != "" {
						}
						var data string
						for s.Scan() && s.Text() != "." {
							data += s.Text()
						}
						b, _ := base64.StdEncoding.DecodeString(data)
						got <- string(b)
						fmt.Fprint(conn, "250 accepted\r\n")
						return
					}
					fmt.Fprint(conn, "250 ok\r\n")
				}
			}()
			if err := send(deliveryProfile{Mode: mode, Address: l.Addr().String(), From: "admin@example.org", CAFile: ca}); err != nil {
				t.Fatal(err)
			}
			if <-got != "테스트" {
				t.Fatal("incorrect SMTP content")
			}
		})
	}
}
