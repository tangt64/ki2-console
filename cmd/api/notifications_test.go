package main

import (
	"context"
	"fmt"
	"k8s.io/client-go/rest"
	"testing"
)

func TestNotificationIsolationAndRetention(t *testing.T) {
	t.Setenv("KI2_NOTICE_DIR", t.TempDir())
	ctx := context.Background()
	owner := func(user, host string) string {
		t.Helper()
		id, err := noticeOwner(context.WithValue(ctx, noticePrincipal{}, user), &rest.Config{Host: host})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	a, b, c := owner("alice", "one"), owner("bob", "one"), owner("alice", "two")
	query := func(key string, cmd noticeOp) []noticeData {
		t.Helper()
		result, err := noticeQuery(ctx, key, cmd)
		if err != nil {
			t.Fatal(err)
		}
		rows, _ := result["items"].([]noticeData)
		return rows
	}
	list := noticeOp{Op: "list"}
	add := func(key string, i int) {
		query(key, noticeOp{Op: "add", Item: noticeData{ID: fmt.Sprintf("%036d", i), Title: "시험", Count: 1}})
	}
	add(b, 51)
	add(c, 51)
	for i := 1; i <= 51; i++ {
		add(a, i)
	}
	rows := query(a, list)
	if len(rows) != 50 || rows[49].ID != fmt.Sprintf("%036d", 2) {
		t.Fatal("retention")
	}
	ids := []string{rows[0].ID}
	query(a, noticeOp{Op: "read", IDs: ids, Read: true})
	if !query(a, list)[0].Read || query(b, list)[0].Read || query(c, list)[0].Read {
		t.Fatal("read isolation")
	}
	query(a, noticeOp{Op: "clear", IDs: ids})
	if len(query(a, list)) != 49 || len(query(b, list)) != 1 || len(query(c, list)) != 1 {
		t.Fatal("clear isolation")
	}
}
