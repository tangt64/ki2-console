package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
)

const streamIdle = 15 * time.Second
const streamLife = 15 * time.Minute
const streamBuffer = 1 << 20

// A stream belongs to one engine across HTTP requests. Its reader never writes
// to an HTTP response or to the portal worker's stdout.
type streamPool struct {
	mu      sync.Mutex
	active  map[string]*podStream
	stopped bool
	workers sync.WaitGroup
}
type podStream struct {
	id, actor      string
	cancel         context.CancelFunc
	idle, deadline time.Time
	timer          *time.Timer
	data           []byte
	done           bool
	stdin          chan string
}

func (p *streamPool) remove(s *podStream) {
	delete(p.active, s.id)
	s.timer.Stop()
	s.cancel()
}
func (p *streamPool) stop() {
	p.mu.Lock()
	p.stopped = true
	for _, s := range p.active {
		p.remove(s)
	}
	p.mu.Unlock()
	p.workers.Wait()
}
func (p *streamPool) expire(s *podStream) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.active[s.id] != s {
		return
	}
	// A poll may have extended the idle deadline while the timer waited for mu.
	remaining := min(time.Until(s.idle), time.Until(s.deadline))
	if remaining <= 0 {
		p.remove(s)
	} else {
		s.timer.Reset(remaining)
	}
}
func (p *streamPool) reserve(actor, action string) (*podStream, context.Context) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.stopped || len(p.active) >= 64 {
		return nil, nil
	}
	count := 0
	for _, s := range p.active {
		if s.actor == actor {
			count++
		}
	}
	if count >= 4 {
		return nil, nil
	}
	if p.active == nil {
		p.active = make(map[string]*podStream)
	}
	var token [24]byte
	rand.Read(token[:])
	ctx, cancel := context.WithCancel(context.Background())
	now := time.Now()
	s := &podStream{id: "go-" + action + "-" + hex.EncodeToString(token[:]), actor: actor, cancel: cancel, idle: now.Add(streamIdle), deadline: now.Add(streamLife)}
	p.active[s.id] = s
	s.timer = time.AfterFunc(streamIdle, func() { p.expire(s) })
	return s, ctx
}
func (p *streamPool) control(actor string, b input) (int, obj) {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.active[b.ID]
	if s != nil && s.actor == actor {
		now := time.Now()
		if now.Before(s.idle) && now.Before(s.deadline) {
			if b.Action == "close" {
				p.remove(s)
				return 200, obj{}
			}
			if s.stdin != nil && !s.done && b.Input != "" {
				if len(b.Input) > 65536 || len(utf16.Encode([]rune(b.Input))) > 16384 {
					return failure(400, "입력이 너무 깁니다.")
				}
				select {
				case s.stdin <- b.Input:
				default:
					return upstream(429)
				}
			}
			s.idle = now.Add(streamIdle)
			data := s.data
			s.data = nil
			if s.done {
				p.remove(s)
			}
			if data == nil {
				data = []byte{}
			}
			return 200, obj{"output": data, "done": s.done}
		}
		p.remove(s)
	}
	return failure(404, "세션이 만료되었습니다.")
}
func (p *streamPool) read(s *podStream, body io.ReadCloser) {
	defer body.Close()
	defer s.cancel()
	buf := make([]byte, 32<<10)
	for {
		n, err := body.Read(buf)
		if !p.push(s, buf[:n], err != nil) {
			return
		}
	}
}
func (p *streamPool) push(s *podStream, chunk []byte, done bool) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.active[s.id] != s {
		return false
	}
	if len(s.data)+len(chunk) > streamBuffer {
		s.done = true
		return false
	}
	s.data = append(s.data, chunk...)
	s.done = done
	return !done
}
func (e *engine) openStream(ctx context.Context, c cluster, actor string, b input) (int, obj) {
	if b.Resource != "pods" || !namespaces.MatchString(b.Namespace) || !namespaces.MatchString(b.Container) {
		return upstream(400)
	}
	for _, part := range strings.Split(b.Name, ".") {
		if !namespaces.MatchString(part) {
			return upstream(400)
		}
	}
	if e.record(actor, b, "", 102) != nil {
		return upstream(502)
	}
	p := &e.streams
	s, streamCtx := p.reserve(actor, b.Action)
	if s == nil {
		return upstream(429)
	}
	opened := false
	defer func() {
		if !opened {
			p.mu.Lock()
			p.remove(s)
			p.mu.Unlock()
		}
	}()
	attr := obj{"namespace": b.Namespace, "resource": "pods", "subresource": "log", "verb": "get", "name": b.Name, "group": ""}
	if b.Action == "exec" {
		attr["subresource"] = "exec"
		attr["verb"] = "create"
	}
	decision, status := c.call(ctx, "POST", "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", wire(obj{
		"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": obj{"resourceAttributes": attr},
	}))
	if status != 200 || field(decision, "status.allowed") != true || field(decision, "status.denied") == true || str(decision, "status.evaluationError", "") != "" {
		return upstream(403)
	}
	if b.Action == "exec" {
		code, out := p.terminal(ctx, streamCtx, s, b)
		opened = code == 200
		return code, out
	}
	q := url.Values{"container": {b.Container}, "follow": {"true"}, "timestamps": {"true"}, "tailLines": {"200"}}
	req, err := http.NewRequestWithContext(streamCtx, "GET", c.host+"/api/v1/namespaces/"+b.Namespace+"/pods/"+b.Name+"/log?"+q.Encode(), nil)
	if err != nil {
		return upstream(502)
	}
	// Preserve authentication and redirect policy but bound pending output, not total bytes.
	client := *c.h
	client.Timeout = 0
	if l, ok := client.Transport.(limited); ok {
		client.Transport = l.RoundTripper
	}
	abort := context.AfterFunc(ctx, s.cancel)
	timeout := time.AfterFunc(12*time.Second, s.cancel)
	res, err := client.Do(req)
	timely := timeout.Stop()
	attached := abort()
	if err != nil || !timely || !attached || res.StatusCode != 200 {
		if res != nil {
			res.Body.Close()
		}
		return failure(422, "컨테이너 상태와 접속 권한을 확인하세요.")
	}
	p.mu.Lock()
	if p.active[s.id] != s {
		p.mu.Unlock()
		res.Body.Close()
		return upstream(502)
	}
	s.idle = time.Now().Add(streamIdle)
	p.workers.Go(func() { p.read(s, res.Body) })
	opened = true
	p.mu.Unlock()
	return 200, obj{"id": s.id}
}
