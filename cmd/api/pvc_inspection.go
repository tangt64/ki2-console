package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"k8s.io/apimachinery/pkg/util/validation"
	"k8s.io/client-go/rest"
	ws "k8s.io/client-go/transport/websocket"
)

const pvcRoot = "/volume"
const pvcFileLimit = 16384

// Runs inside the disposable inspector container. os.Root confines path resolution to the mount.
func inspectVolume(path string) (obj, error) {
	if !filepath.IsLocal(path) || len(path) > 1024 {
		return nil, errors.New("invalid path")
	}
	root, err := os.OpenRoot(pvcRoot)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	info, err := root.Stat(path)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() && !info.Mode().IsRegular() {
		return nil, errors.New("unsupported type")
	}
	file, err := root.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	if info.IsDir() {
		entries, err := file.ReadDir(101)
		if err != nil && err != io.EOF {
			return nil, err
		}
		rows := []obj{}
		for _, entry := range entries[:min(100, len(entries))] {
			kind := "other"
			if entry.IsDir() {
				kind = "directory"
			} else if entry.Type().IsRegular() {
				kind = "file"
			}
			rows = append(rows, obj{"name": entry.Name(), "kind": kind})
		}
		return obj{"entries": rows, "truncated": len(entries) > 100}, nil
	}
	data, err := io.ReadAll(io.LimitReader(file, pvcFileLimit+utf8.UTFMax))
	if err != nil {
		return nil, err
	}
	truncated := len(data) > pvcFileLimit
	if truncated {
		end := pvcFileLimit
		for end > 0 && !utf8.RuneStart(data[end]) {
			end--
		}
		data = data[:end]
	}
	if !utf8.Valid(data) || strings.IndexByte(string(data), 0) != -1 {
		return obj{"binary": true}, nil
	}
	return obj{"text": string(data), "truncated": truncated}, nil
}

func (c cluster) pvcBrowse(ctx context.Context, b input) (int, obj) {
	image := settingsForCluster(c.host).PVCInspectorImage
	if image == "" {
		return failure(503, "클러스터용 PVC 검사 이미지가 구성되지 않았습니다.")
	}
	if !namespaces.MatchString(b.Namespace) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 || !filepath.IsLocal(b.Input) || len(b.Input) > 1024 {
		return upstream(400)
	}
	claim, code := c.current(ctx, builtIn("persistentvolumeclaims"), b)
	if code != 200 {
		return upstream(code)
	}
	if str(claim, "spec.volumeMode", "Filesystem") != "Filesystem" || str(claim, "status.phase", "") != "Bound" {
		return failure(409, "Bound 상태의 파일시스템 PVC가 필요합니다.")
	}
	related, result := c.relatedResource(ctx, input{Action: "pvcpods", Namespace: b.Namespace, Name: b.Name})
	if related != 200 {
		return related, result
	}
	if result["inUse"] == true {
		return failure(409, "사용 중인 PVC입니다. 연결 Pod 또는 스냅샷 복원본을 사용하세요.")
	}
	jobs := builtIn("jobs")
	for _, verb := range []string{"create", "delete"} {
		if code = c.allowed(ctx, jobs, input{Namespace: b.Namespace}, verb); code != 200 {
			return upstream(code)
		}
	}
	podSpec := obj{
		"automountServiceAccountToken": false, "enableServiceLinks": false, "restartPolicy": "Never", "terminationGracePeriodSeconds": 0,
		"securityContext": obj{"runAsNonRoot": true, "runAsUser": 1000, "runAsGroup": 1000, "seccompProfile": obj{"type": "RuntimeDefault"}},
		"containers": []obj{{"name": "inspection", "image": image, "imagePullPolicy": "IfNotPresent",
			"command":         []string{"/usr/local/bin/ki2-api", "pvc-inspector-idle"},
			"securityContext": obj{"readOnlyRootFilesystem": true, "allowPrivilegeEscalation": false, "capabilities": obj{"drop": []string{"ALL"}}},
			"resources":       obj{"requests": obj{"cpu": "10m", "memory": "16Mi"}, "limits": obj{"cpu": "100m", "memory": "64Mi"}},
			"volumeMounts":    []obj{{"name": "claim", "mountPath": pvcRoot, "readOnly": true}},
		}},
		"volumes": []obj{{"name": "claim", "persistentVolumeClaim": obj{"claimName": b.Name, "readOnly": true}}},
	}
	job := obj{"apiVersion": "batch/v1", "kind": "Job", "metadata": obj{"generateName": "ki2-pvc-inspect-", "labels": obj{"app.kubernetes.io/name": "ki2-pvc-inspect"}},
		"spec": obj{"backoffLimit": 0, "activeDeadlineSeconds": 45, "ttlSecondsAfterFinished": 10, "template": obj{"spec": podSpec}},
	}
	jobPath := jobs.path(b.Namespace)
	created, code := c.call(ctx, "POST", jobPath, wire(job))
	if code != 200 {
		return upstream(code)
	}
	name, uid := str(created, "metadata.name", ""), str(created, "metadata.uid", "")
	if !namespaces.MatchString(name) || uid == "" {
		return upstream(502)
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		c.call(cleanup, "DELETE", jobPath+"/"+name, wire(obj{"propagationPolicy": "Background", "preconditions": obj{"uid": uid}}))
	}()
	pods := builtIn("pods").path(b.Namespace)
	query := url.Values{"labelSelector": {"batch.kubernetes.io/controller-uid=" + uid}}
	timeout, cancel := context.WithTimeout(ctx, 17*time.Second)
	defer cancel()
	for {
		page, status := c.call(timeout, "GET", pods+"?"+query.Encode(), nil)
		if status != 200 && timeout.Err() == nil {
			return upstream(status)
		}
		for _, entry := range array(page, "items") {
			pod := object(entry)
			podName := str(pod, "metadata.name", "")
			if !namespaces.MatchString(podName) || !ownedInspectionPod(pod, uid) {
				continue
			}
			if field(pod, "metadata.deletionTimestamp") != nil {
				continue
			}
			if str(pod, "status.phase", "") == "Failed" {
				return failure(422, "검사 Pod가 실패했습니다. PVC와 네임스페이스 이벤트를 확인하세요.")
			}
			for _, value := range array(pod, "status.containerStatuses") {
				status := object(value)
				if str(status, "name", "") != "inspection" {
					continue
				}
				if field(status, "state.running") != nil {
					if code = c.podStreamAccess(ctx, input{Action: "exec", Namespace: b.Namespace, Name: podName}); code != 200 {
						return upstream(code)
					}
					return inspectExec(ctx, pods+"/"+podName, b.Input)
				}
				reason := str(status, "state.waiting.reason", "")
				if reason == "ErrImagePull" || reason == "ImagePullBackOff" || reason == "CreateContainerConfigError" {
					return failure(422, "검사 Pod: "+reason)
				}
			}
		}
		select {
		case <-timeout.Done():
			return failure(504, "검사 Pod의 시작을 기다리다 시간이 초과됐습니다. PVC 연결 및 스케줄링 이벤트를 확인하세요.")
		case <-time.After(400 * time.Millisecond):
		}
	}
}

func ownedInspectionPod(pod obj, uid string) bool {
	for _, value := range array(pod, "metadata.ownerReferences") {
		ref := object(value)
		if ref["kind"] == "Job" && ref["uid"] == uid && ref["controller"] == true {
			return true
		}
	}
	return false
}

func inspectExec(ctx context.Context, podPath, path string) (int, obj) {
	cfg, _ := ctx.Value(sdkKey{}).(*rest.Config)
	if cfg == nil || !origin(cfg.Host) {
		return upstream(502)
	}
	rt, holder, err := ws.RoundTripperFor(rest.CopyConfig(cfg))
	if err != nil {
		return upstream(502)
	}
	q := url.Values{"container": {"inspection"}, "command": {"/usr/local/bin/ki2-api", "pvc-inspect", path}, "stdout": {"true"}, "stderr": {"true"}}
	req, err := http.NewRequestWithContext(ctx, "GET", strings.TrimSuffix(cfg.Host, "/")+podPath+"/exec?"+q.Encode(), nil)
	if err != nil {
		return upstream(502)
	}
	conn, err := ws.Negotiate(rt, holder, req, "v4.channel.k8s.io")
	if err != nil {
		return upstream(502)
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	const maxResponse = 192 << 10
	conn.SetReadLimit(maxResponse)
	var output []byte
	for {
		_, data, err := conn.ReadMessage()
		if err != nil {
			return upstream(502)
		}
		if len(data) == 0 {
			continue
		}
		switch data[0] {
		case 1:
			if len(output)+len(data) > maxResponse {
				return upstream(502)
			}
			output = append(output, data[1:]...)
		case 3:
			var status struct{ Status string }
			var result obj
			if json.Unmarshal(data[1:], &status) != nil || status.Status != "Success" || json.Unmarshal(output, &result) != nil {
				return failure(422, "파일 경로와 읽기 권한을 확인하세요.")
			}
			return 200, result
		}
	}
}

func pvcInspectorCommand(args []string) bool {
	if len(args) == 0 {
		return false
	}
	switch args[0] {
	case "pvc-inspector-idle":
		time.Sleep(45 * time.Second)
	case "pvc-inspect":
		if len(args) != 2 {
			os.Exit(1)
		}
		result, err := inspectVolume(args[1])
		if err != nil {
			fmt.Fprintln(os.Stderr, "file unavailable")
			os.Exit(1)
		}
		if json.NewEncoder(os.Stdout).Encode(result) != nil {
			os.Exit(1)
		}
	default:
		return false
	}
	return true
}
