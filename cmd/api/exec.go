package main

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gorilla/websocket"
	"k8s.io/client-go/rest"
	ws "k8s.io/client-go/transport/websocket"
)

// Only the fixed Kubernetes exec endpoint is reachable. The same REST configuration
// authenticates both the access review and WebSocket (including portal impersonation).
func (p *streamPool) terminal(ctx, session context.Context, s *podStream, b input) (int, obj) {
	cfg, _ := ctx.Value(sdkKey{}).(*rest.Config)
	if cfg == nil || !origin(cfg.Host) {
		return upstream(502)
	}
	rt, holder, err := ws.RoundTripperFor(rest.CopyConfig(cfg))
	if err != nil {
		return upstream(502)
	}
	q := url.Values{"container": {b.Container}, "command": {"/bin/sh"}, "stdin": {"true"}, "stdout": {"true"}, "tty": {"true"}}
	path := "/api/v1/namespaces/" + b.Namespace + "/pods/" + b.Name + "/exec?" + q.Encode()
	protocol := "v4.channel.k8s.io"
	graphical := b.Action == "vmvnc"
	vm := b.Action == "vmconsole" || graphical
	if vm {
		subresource := "/console"
		if graphical {
			subresource = "/vnc?preserveSession=true"
		}
		path = "/apis/subresources.kubevirt.io/v1/namespaces/" + b.Namespace + "/virtualmachineinstances/" + b.Name + subresource
		protocol = "plain.kubevirt.io"
	}
	handshake, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	detach := context.AfterFunc(session, cancel)
	defer detach()
	req, err := http.NewRequestWithContext(handshake, "GET", strings.TrimSuffix(cfg.Host, "/")+path, nil)
	if err != nil {
		return upstream(502)
	}
	conn, err := ws.Negotiate(rt, holder, req, protocol)
	if err != nil {
		if vm {
			return failure(422, "실행 중인 VM 인스턴스와 콘솔 권한을 확인하세요.")
		}
		return failure(422, "컨테이너 상태와 접속 권한을 확인하세요.")
	}
	conn.SetReadLimit(streamBuffer)
	if (!vm && writeFrame(conn, 4, `{"Width":80,"Height":24}`) != nil) || handshake.Err() != nil {
		conn.Close()
		return upstream(502)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.active[s.id] != s {
		conn.Close()
		return upstream(502)
	}
	s.idle = time.Now().Add(streamIdle)
	s.stdin = make(chan string, 8)
	// Close interrupts blocked network I/O on expiry, explicit close, or shutdown.
	context.AfterFunc(session, func() { conn.Close() })
	p.workers.Go(func() {
		defer s.cancel()
		for {
			select {
			case <-session.Done():
				return
			case text := <-s.stdin:
				if session.Err() != nil {
					return
				}
				var err error
				if vm {
					err = writeTerminalMessage(conn, []byte(text))
				} else {
					err = writeFrame(conn, 0, text)
				}
				if err != nil {
					return
				}
			}
		}
	})
	p.workers.Go(func() {
		defer s.cancel()
		defer func() { p.mu.Lock(); s.done = true; p.mu.Unlock() }()
		if graphical {
			p.readGraphical(session, s, conn)
			return
		}
		for {
			kind, msg, err := conn.ReadMessage()
			if err != nil || kind != websocket.BinaryMessage || len(msg) == 0 {
				return
			}
			if vm {
				if !p.push(s, msg, false) {
					return
				}
				continue
			}
			switch msg[0] {
			case 1, 2:
				if !p.push(s, msg[1:], false) {
					return
				}
			case 3:
				return // status channel must not be copied to terminal or audit logs
			}
		}
	})
	return 200, obj{"id": s.id}
}

// VNC relies on byte order. Stop reading while the client catches up instead of dropping frame data.
func (p *streamPool) readGraphical(ctx context.Context, s *podStream, conn *websocket.Conn) {
	buf := make([]byte, 32<<10)
	for {
		kind, reader, err := conn.NextReader()
		if err != nil || kind != websocket.BinaryMessage {
			return
		}
		for {
			n, err := reader.Read(buf)
			for n > 0 {
				p.mu.Lock()
				if p.active[s.id] != s {
					p.mu.Unlock()
					return
				}
				if len(s.data)+n <= streamBuffer {
					s.data = append(s.data, buf[:n]...)
					p.mu.Unlock()
					break
				}
				p.mu.Unlock()
				select {
				case <-ctx.Done():
					return
				case <-s.drained:
				}
			}
			if err == io.EOF {
				break
			}
			if err != nil {
				return
			}
		}
	}
}
func writeFrame(conn *websocket.Conn, channel byte, text string) error {
	return writeTerminalMessage(conn, append([]byte{channel}, text...))
}
func writeTerminalMessage(conn *websocket.Conn, payload []byte) error {
	if err := conn.SetWriteDeadline(time.Now().Add(5 * time.Second)); err != nil {
		return err
	}
	return conn.WriteMessage(websocket.BinaryMessage, payload)
}
