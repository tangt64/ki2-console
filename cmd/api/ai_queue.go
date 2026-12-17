package main

import (
	"context"
	"fmt"
	"math"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type aiWaiter struct{ user string }
type aiQueue struct {
	mu                     sync.Mutex
	capacity, depth, limit int
	wait                   time.Duration
	pending                []*aiWaiter
	active                 map[string]bool
	started                map[string][]time.Time
	changed                chan struct{}
	rejected, admitted     int
}

func aiSetting(key string, fallback, maximum int) int {
	n, err := strconv.Atoi(os.Getenv(key))
	if err != nil || n < 1 || n > maximum {
		return fallback
	}
	return n
}
func newAIQueue() *aiQueue {
	return &aiQueue{capacity: aiSetting("KI2_AI_CONCURRENCY", 2, 16), depth: aiSetting("KI2_AI_QUEUE_SIZE", 8, 128), limit: aiSetting("KI2_AI_RPM", 6, 600), wait: time.Duration(aiSetting("KI2_AI_WAIT_SECONDS", 60, 90)) * time.Second, active: map[string]bool{}, started: map[string][]time.Time{}, changed: make(chan struct{})}
}

var modelQueue = newAIQueue()

type aiActorKey struct{}

func aiUser(ctx context.Context) string {
	principal, _ := ctx.Value(noticePrincipal{}).(string)
	principal, _, _ = strings.Cut(principal, "\x00")
	if principal == "" {
		principal, _ = ctx.Value(aiActorKey{}).(string)
	}
	return principal
}
func (q *aiQueue) prune(now time.Time) {
	for k, times := range q.started {
		for len(times) > 0 && !times[0].After(now.Add(-time.Minute)) {
			times = times[1:]
		}
		if len(times) == 0 {
			delete(q.started, k)
		} else {
			q.started[k] = times
		}
	}
}
func (q *aiQueue) signal() { close(q.changed); q.changed = make(chan struct{}) }
func (q *aiQueue) release(user string) {
	q.mu.Lock()
	defer q.mu.Unlock()
	delete(q.active, user)
	q.signal()
}

// Each caller owns its wait. Only the first eligible waiter may start.
// A second request from an active account cannot block another account.
func (q *aiQueue) acquire(ctx context.Context, user string) (func(), string) {
	ctx, cancel := context.WithTimeout(ctx, q.wait)
	defer cancel()
	w := &aiWaiter{user}
	q.mu.Lock()
	defer q.mu.Unlock()
	q.prune(time.Now())
	reject := func(reason string) (func(), string) {
		q.rejected++
		if i := slices.Index(q.pending, w); i >= 0 {
			q.pending = slices.Delete(q.pending, i, i+1)
			q.signal()
		}
		return nil, reason
	}
	if ts := q.started[user]; len(ts) >= q.limit {
		return reject(fmt.Sprintf("사용자당 1분 %d회 한도입니다. %d초 후 다시 시도하세요.", q.limit, max(1, int(math.Ceil(time.Until(ts[0].Add(time.Minute)).Seconds())))))
	}
	for _, v := range q.pending {
		if v.user == user {
			return reject("이미 대기 중인 요청이 있습니다. 완료 후 다시 시도하세요.")
		}
	}
	q.pending = append(q.pending, w)
	for {
		if ctx.Err() != nil {
			return reject("AI 대기 시간이 끝났습니다. 다시 요청하세요.")
		}
		if len(q.active) < q.capacity && !q.active[user] {
			first := slices.IndexFunc(q.pending, func(v *aiWaiter) bool { return !q.active[v.user] })
			if first >= 0 && q.pending[first] == w {
				q.pending = slices.Delete(q.pending, first, first+1)
				q.active[user] = true
				q.admitted++
				q.started[user] = append(q.started[user], time.Now())
				q.signal()
				return func() { q.release(user) }, ""
			}
		}
		if len(q.pending) > q.depth {
			return reject("AI 대기열이 가득 찼습니다. 잠시 후 다시 시도하세요.")
		}
		changed := q.changed
		q.mu.Unlock()
		select {
		case <-ctx.Done():
		case <-changed:
		}
		q.mu.Lock()
	}
}
func (q *aiQueue) snapshot(user string, admin bool) obj {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.prune(time.Now())
	position := 0
	for i, w := range q.pending {
		if w.user == user {
			position = i + 1
		}
	}
	result := obj{"limit": q.limit, "used": len(q.started[user]), "running": q.active[user], "position": position}
	if admin {
		result["queue"] = obj{"running": len(q.active), "capacity": q.capacity, "waiting": len(q.pending), "depth": q.depth, "started": q.admitted, "rejected": q.rejected, "timeout": int(q.wait.Seconds())}
	}
	return result
}

var aiGPUCache struct {
	sync.Mutex
	until time.Time
	rows  []obj
}

func parseAIGPU(raw string) []obj {
	var rows []obj
	for _, line := range strings.Split(strings.TrimSpace(raw), "\n") {
		f := strings.Split(line, ",")
		if len(f) != 5 {
			continue
		}
		for i := range f {
			f[i] = strings.TrimSpace(f[i])
		}
		util, a := strconv.Atoi(f[2])
		used, b := strconv.Atoi(f[3])
		total, c := strconv.Atoi(f[4])
		if a != nil || b != nil || c != nil || util < 0 || util > 100 || used < 0 || total <= 0 || used > total {
			continue
		}
		rows = append(rows, obj{"index": f[0], "name": f[1], "util": util, "used": used, "total": total})
	}
	return rows
}
func aiGPUs(ctx context.Context) []obj {
	if os.Getenv("KI2_AI_GPU") != "nvidia" {
		return nil
	}
	aiGPUCache.Lock()
	defer aiGPUCache.Unlock()
	if time.Now().Before(aiGPUCache.until) {
		return aiGPUCache.rows
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	aiGPUCache.rows = nil
	for _, path := range []string{"/usr/lib/wsl/lib/nvidia-smi", "/usr/bin/nvidia-smi"} {
		if _, err := os.Stat(path); err != nil {
			continue
		}
		data, err := exec.CommandContext(ctx, path, "--query-gpu=index,name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits").Output()
		if err == nil {
			aiGPUCache.rows = parseAIGPU(string(data))
			break
		}
	}
	aiGPUCache.until = time.Now().Add(3 * time.Second)
	return aiGPUCache.rows
}
