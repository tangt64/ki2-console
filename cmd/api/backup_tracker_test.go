package main

import (
	"context"
	"testing"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/watch"
)

func TestVerifyBackupTrackerTransition(t *testing.T) {
	for _, tc := range []struct {
		name               string
		checkpoints        []string
		replace, wantError bool
	}{
		{name: "direct transition", checkpoints: []string{"a", "b"}},
		{name: "intervening checkpoint", checkpoints: []string{"a", "other", "b"}, wantError: true},
		{name: "recreated tracker", checkpoints: []string{"b"}, replace: true, wantError: true},
		{name: "interrupted watch", checkpoints: []string{"a"}, wantError: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := watch.NewFakeWithChanSize(8, true)
			for _, checkpoint := range tc.checkpoints {
				vm := &unstructured.Unstructured{Object: obj{
					"metadata": obj{"uid": "test-tracker"},
					"status":   obj{"latestCheckpoint": obj{"name": checkpoint}},
				}}
				if tc.replace {
					vm.SetUID("replacement")
				}
				w.Modify(vm)
			}
			w.Stop()
			observation := backupTrackerObservation{uid: "test-tracker", parent: "a", events: w}
			if err := observation.verify(context.Background(), "b"); (err != nil) != tc.wantError {
				t.Fatalf("verify error = %v, wantError = %v", err, tc.wantError)
			}
		})
	}
}
