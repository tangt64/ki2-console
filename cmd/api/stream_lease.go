package main

import (
	"encoding/json"
	"os"
	"time"
)

// Supplied only by the trusted portal pipe, never from the operation body.
// Each worker observes the same atomically replaced membership record.
type streamLease struct {
	Path, UID, Key, Epoch string
	userID                int64
	namespace             string
	last                  os.FileInfo
	until                 time.Time
}
type leaseKey struct{}

func (l *streamLease) refresh() (time.Time, bool) {
	info, err := os.Stat(l.Path)
	if err != nil || !info.Mode().IsRegular() {
		return time.Time{}, false
	}
	if l.last != nil && os.SameFile(info, l.last) && info.ModTime().Equal(l.last.ModTime()) && info.Size() == l.last.Size() {
		return l.until, true
	}
	var row struct {
		UID, State string
		Team       struct {
			UID   string
			Users []struct {
				ID              int64
				Key             string
				Active, Revoked bool
				AccessUntil     *int64
				StreamEpochs    map[string]string
			}
		}
	}
	data, err := os.ReadFile(l.Path)
	if err != nil || json.Unmarshal(data, &row) != nil || row.State != "ready" || row.UID != l.UID || row.Team.UID != l.UID {
		return time.Time{}, false
	}
	for _, u := range row.Team.Users {
		if u.ID != l.userID || u.Key != l.Key {
			continue
		}
		if !u.Active || u.Revoked || u.StreamEpochs[l.namespace] != l.Epoch {
			return time.Time{}, false
		}
		l.until = time.Time{}
		if u.AccessUntil != nil {
			l.until = time.UnixMilli(*u.AccessUntil)
		}
		l.last = info
		return l.until, true
	}
	return time.Time{}, false
}

const leaseInterval = 200 * time.Millisecond
