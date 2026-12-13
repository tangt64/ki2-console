package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"
)

const statusClientClosedRequest = 499

// Stream only invalidations. The UI always refetches the authorized projection.
func (c cluster) watch(requestCtx context.Context, r resource, b input) (int, obj) {
	if b.Cursor == "" || len(b.Cursor) > 512 || b.Cursor == "0" {
		return upstream(400)
	}
	ctx, cancel := context.WithTimeout(requestCtx, 11*time.Second)
	defer cancel()
	watchFailure := func(err error) (int, obj) {
		if errors.Is(err, context.Canceled) && requestCtx.Err() == context.Canceled {
			return failure(statusClientClosedRequest, "조회가 취소되었습니다.")
		}
		if errors.Is(err, context.DeadlineExceeded) {
			return upstream(http.StatusGatewayTimeout)
		}
		return upstream(http.StatusBadGateway)
	}
	q := url.Values{"watch": {"true"}, "resourceVersion": {b.Cursor}, "timeoutSeconds": {"8"}, "allowWatchBookmarks": {"true"}}
	req, err := http.NewRequestWithContext(ctx, "GET", c.host+r.path(b.Namespace)+"?"+q.Encode(), nil)
	if err != nil {
		return upstream(400)
	}
	req.Header.Set("Accept", "application/json")
	res, err := c.h.Do(req)
	if err != nil {
		return watchFailure(err)
	}
	defer res.Body.Close()
	if res.StatusCode == 410 {
		return 200, obj{"refresh": true}
	}
	if res.StatusCode != 200 {
		return upstream(res.StatusCode)
	}
	decoder := json.NewDecoder(res.Body)
	for {
		var event struct {
			Type   string
			Object struct {
				Code     int
				Metadata struct{ ResourceVersion string }
			}
		}
		err := decoder.Decode(&event)
		if err == io.EOF {
			return 200, obj{"refresh": false, "cursor": b.Cursor}
		}
		if err != nil {
			return watchFailure(err)
		}
		switch event.Type {
		case "BOOKMARK":
			if event.Object.Metadata.ResourceVersion != "" {
				b.Cursor = event.Object.Metadata.ResourceVersion
			}
		case "ADDED", "MODIFIED", "DELETED":
			return 200, obj{"refresh": true}
		case "ERROR":
			if event.Object.Code == 410 {
				return 200, obj{"refresh": true}
			}
			if event.Object.Code == 403 {
				return upstream(403)
			}
			return upstream(502)
		default:
			return upstream(502)
		}
	}
}
