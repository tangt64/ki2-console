package main

import (
	"context"
	"net/http"
	"runtime"
	"runtime/metrics"
	"time"
)

func sessionLimitReply(w http.ResponseWriter) {
	writeLocalLogin(w, http.StatusTooManyRequests, "동시 로그인 한도에 도달했습니다. 다른 기기에서 로그아웃하거나 관리자에게 세션 종료를 요청하세요.")
}

// Database probe and runtime counters for the current console process only.
func (s *accountStore) runtimeStatus(w http.ResponseWriter, r *http.Request, started time.Time) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	before := time.Now()
	var limit int
	if err := s.QueryRowContext(ctx, "SELECT maximum FROM session_policy WHERE id=1").Scan(&limit); err != nil {
		reply(w, 503, obj{"error": "세션 정책 DB 응답 실패"})
		return
	}
	latency := time.Since(before).Microseconds()
	stats := s.Stats()
	m := []metrics.Sample{{Name: "/memory/classes/heap/objects:bytes"}, {Name: "/cpu/classes/total:cpu-seconds"}, {Name: "/cpu/classes/idle:cpu-seconds"}}
	metrics.Read(m)
	database := "SQLite"
	if s.pg {
		database = "PostgreSQL"
	}
	result := obj{"database": database, "dbMicros": latency, "dbOpen": stats.OpenConnections, "dbBusy": stats.InUse,
		"uptimeSeconds": int64(time.Since(started).Seconds()), "maxSessions": limit, "goroutines": runtime.NumGoroutine()}
	if m[0].Value.Kind() == metrics.KindUint64 {
		result["heapBytes"] = m[0].Value.Uint64()
	}
	if m[1].Value.Kind() == metrics.KindFloat64 && m[2].Value.Kind() == metrics.KindFloat64 {
		total := m[1].Value.Float64()
		if total > 0 {
			result["runtimeBusy"] = 100 * (total - m[2].Value.Float64()) / total
		}
	}
	reply(w, 200, result)
}
