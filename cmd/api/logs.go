package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"k8s.io/apimachinery/pkg/util/validation"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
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
	lease          *streamLease
	maxLife        time.Time
	cancel         context.CancelFunc
	idle, deadline time.Time
	timer          *time.Timer
	data           []byte
	done           bool
	stdin          chan string
	drained        chan struct{}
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
	// No filesystem I/O under the shared pool mutex.
	var end time.Time
	ok := true
	if s.lease != nil {
		end, ok = s.lease.refresh()
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.active[s.id] != s {
		return
	}
	if !ok {
		p.remove(s)
		return
	}
	if s.lease != nil {
		s.deadline = s.maxLife
		if !end.IsZero() && end.Before(s.deadline) {
			s.deadline = end
		}
	}
	// A poll may have extended the idle deadline while the timer waited for mu.
	remaining := min(time.Until(s.idle), time.Until(s.deadline))
	if remaining <= 0 {
		p.remove(s)
	} else {
		if s.lease != nil {
			remaining = min(remaining, leaseInterval)
		}
		s.timer.Reset(remaining)
	}
}
func (p *streamPool) reserve(actor, action string) (*podStream, context.Context) {
	return p.reserveUntil(actor, action, time.Time{}, nil)
}
func (p *streamPool) reserveUntil(actor, action string, end time.Time, lease *streamLease) (*podStream, context.Context) {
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
	s.lease = lease
	s.maxLife = s.deadline
	// Polling may extend idle time but never the server-issued access deadline.
	if !end.IsZero() && end.Before(s.deadline) {
		s.deadline = end
	}
	if action == "vmvnc" {
		s.drained = make(chan struct{}, 1)
	}
	p.active[s.id] = s
	delay := min(streamIdle, time.Until(s.deadline))
	if lease != nil {
		delay = min(delay, leaseInterval)
	}
	s.timer = time.AfterFunc(delay, func() { p.expire(s) })
	return s, ctx
}
func (p *streamPool) control(actor string, b input) (int, obj) {
	// Recheck before accepting input or releasing buffered data, even between timer ticks.
	p.mu.Lock()
	current := p.active[b.ID]
	p.mu.Unlock()
	if current != nil && current.actor == actor && current.lease != nil {
		l := current.lease
		check := streamLease{Path: l.Path, UID: l.UID, Key: l.Key, Epoch: l.Epoch, userID: l.userID, namespace: l.namespace}
		until, ok := check.refresh()
		if !ok || (!until.IsZero() && !time.Now().Before(until)) {
			p.mu.Lock()
			if p.active[b.ID] == current {
				p.remove(current)
			}
			p.mu.Unlock()
			return failure(403, "접근 권한이 회수되었습니다.")
		}
	}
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
				if len(b.Input) > 65536 || s.drained == nil && len(utf16.Encode([]rune(b.Input))) > 16384 {
					return failure(400, "입력이 너무 깁니다.")
				}
				text := b.Input
				if s.drained != nil {
					payload, err := base64.StdEncoding.Strict().DecodeString(text)
					if err != nil {
						return failure(400, "VNC 입력 형식을 확인하세요.")
					}
					text = string(payload)
				}
				select {
				case s.stdin <- text:
				default:
					return upstream(429)
				}
			}
			s.idle = now.Add(streamIdle)
			data := s.data
			s.data = nil
			if s.drained != nil {
				select {
				case s.drained <- struct{}{}:
				default:
				}
			}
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
	vm := b.Action == "vmconsole" || b.Action == "vmvnc"
	if !namespaces.MatchString(b.Namespace) || vm && b.Resource != "virtualmachineinstances" || !vm && (b.Resource != "pods" || !namespaces.MatchString(b.Container)) {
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
	end, _ := ctx.Value(accessDeadlineKey{}).(time.Time)
	lease, _ := ctx.Value(leaseKey{}).(*streamLease)
	if lease != nil {
		var valid bool
		end, valid = lease.refresh()
		if !valid || (!end.IsZero() && !time.Now().Before(end)) {
			return upstream(403)
		}
	}
	s, streamCtx := p.reserveUntil(actor, b.Action, end, lease)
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
	if status := c.podStreamAccess(ctx, b); status != 200 {
		return upstream(status)
	}
	if b.Action == "exec" || vm {
		code, out := p.terminal(ctx, streamCtx, s, b)
		opened = code == 200
		return code, out
	}
	q := url.Values{"container": {b.Container}, "follow": {strconv.FormatBool(b.ID != "recent")}, "timestamps": {"true"}, "tailLines": {"200"}}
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

func (c cluster) podStreamAccess(ctx context.Context, b input) int {
	attr := obj{"namespace": b.Namespace, "resource": "pods", "subresource": "log", "verb": "get", "name": b.Name, "group": ""}
	if b.Action == "exec" {
		attr["subresource"] = "exec"
		attr["verb"] = "create"
	}
	switch b.Action {
	case "vmconsole", "vmvnc":
		subresource := "console"
		if b.Action == "vmvnc" {
			subresource = "vnc"
		}
		attr["resource"], attr["subresource"], attr["group"] = "virtualmachineinstances", subresource, "subresources.kubevirt.io"
	}
	decision, status := c.call(ctx, "POST", "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", wire(obj{
		"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": obj{"resourceAttributes": attr},
	}))
	if status != 200 {
		return status
	}
	if str(decision, "status.evaluationError", "") != "" {
		return 502
	}
	if field(decision, "status.allowed") != true || field(decision, "status.denied") == true {
		return 403
	}
	return 200
}

func (c cluster) streamAccess(ctx context.Context, b input) obj {
	var logStatus, execStatus int
	var wg sync.WaitGroup
	wg.Go(func() {
		logRequest := b
		logRequest.Action = "log"
		logStatus = c.podStreamAccess(ctx, logRequest)
	})
	wg.Go(func() {
		execRequest := b
		execRequest.Action = "exec"
		execStatus = c.podStreamAccess(ctx, execRequest)
	})
	wg.Wait()
	return obj{"log": logStatus, "exec": execStatus}
}
func lokiConfigured() bool {
	return namespaces.MatchString(os.Getenv("KI2_LOKI_NAMESPACE")) && namespaces.MatchString(os.Getenv("KI2_LOKI_SERVICE"))
}

func (c cluster) searchPodLogs(ctx context.Context, b input) (int, obj) {
	namespace, service := os.Getenv("KI2_LOKI_NAMESPACE"), os.Getenv("KI2_LOKI_SERVICE")
	if !namespaces.MatchString(namespace) || !namespaces.MatchString(service) {
		return failure(404, "Loki 로그 검색이 구성되지 않았습니다.")
	}
	if b.Resource != "pods" || !namespaces.MatchString(b.Namespace) || !namespaces.MatchString(b.Container) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 || len(b.Input) > 200 {
		return failure(400, "Pod, 컨테이너, 검색어를 확인하세요.")
	}
	if status := c.podStreamAccess(ctx, b); status != 200 {
		return upstream(status)
	}
	pod, status := c.current(ctx, builtIn("pods"), b)
	if status != 200 {
		return upstream(status)
	}
	hasContainer := false
	for _, field := range []string{"spec.containers", "spec.initContainers", "spec.ephemeralContainers"} {
		for _, item := range array(pod, field) {
			if str(object(item), "name", "") == b.Container {
				hasContainer = true
			}
		}
	}
	if !hasContainer {
		return upstream(404)
	}
	created, err := time.Parse(time.RFC3339Nano, str(pod, "metadata.creationTimestamp", ""))
	if err != nil {
		return upstream(502)
	}
	end := time.Now()
	start := end.Add(-time.Hour)
	if created.After(start) {
		start = created
	}
	selector := fmt.Sprintf("{namespace=%q,pod=%q,container=%q}", b.Namespace, b.Name, b.Container)
	if b.Input != "" {
		selector += " |= " + strconv.Quote(b.Input)
	}
	args := url.Values{"query": {selector}, "start": {strconv.FormatInt(start.UnixNano(), 10)}, "end": {strconv.FormatInt(end.UnixNano(), 10)}, "limit": {"100"}, "direction": {"backward"}}
	base := "/api/v1/namespaces/" + namespace + "/services/http:" + service + ":http/proxy/loki/api/v1/query_range"
	result, status := c.call(ctx, "GET", base+"?"+args.Encode(), nil)
	if status != 200 {
		return upstream(status)
	}
	if result["status"] != "success" {
		return upstream(502)
	}
	rows := []obj{}
	total := 0
	for _, item := range array(result, "data.result") {
		for _, value := range array(object(item), "values") {
			pair, ok := value.([]any)
			if !ok || len(pair) < 2 || len(rows) >= 100 {
				continue
			}
			timestamp, okTime := pair[0].(string)
			line, okLine := pair[1].(string)
			if !okTime || !okLine || len(timestamp) != 19 {
				continue
			}
			if len(line) > 4096 {
				line = strings.ToValidUTF8(line[:4096], "�") + "…"
			}
			if total+len(line) > 128*1024 {
				continue
			}
			total += len(line)
			rows = append(rows, obj{"time": timestamp, "line": line})
		}
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i]["time"].(string) < rows[j]["time"].(string) })
	out := obj{"items": rows}
	if b.Container == "alertmanager" {
		deliveries := []obj{}
		for _, row := range rows {
			if entry := alertDeliveryEntry(row["time"].(string), row["line"].(string)); entry != nil {
				deliveries = append(deliveries, entry)
			}
		}
		out["deliveries"] = deliveries
	}
	return 200, out
}

// alertDeliveryEntry extracts only channel status fields from Alertmanager JSON logs.
func alertDeliveryEntry(timestamp, line string) obj {
	var entry struct {
		Message     string `json:"msg"`
		Component   string `json:"component"`
		Receiver    string `json:"receiver"`
		Integration string `json:"integration"`
		Attempts    int    `json:"attempts"`
	}
	if json.Unmarshal([]byte(line), &entry) != nil || entry.Component != "dispatcher" ||
		entry.Receiver == "" {
		return nil
	}
	channel, index, ok := strings.Cut(entry.Integration, "[")
	if !ok || !strings.HasSuffix(index, "]") {
		return nil
	}
	if _, err := strconv.ParseUint(strings.TrimSuffix(index, "]"), 10, 16); err != nil {
		return nil
	}
	switch channel {
	case "email", "slack", "webhook":
	default:
		return nil
	}
	var state string
	switch entry.Message {
	case "Notify success":
		state = "delivered"
	case "Notify attempt failed, will retry later":
		state = "retrying"
	case "Notify failed":
		state = "failed"
	default:
		return nil
	}
	row := obj{"time": timestamp, "receiver": entry.Receiver, "integration": entry.Integration, "state": state}
	if entry.Attempts > 0 {
		row["attempts"] = entry.Attempts
	} else if state != "failed" {
		return nil
	}
	return row
}
