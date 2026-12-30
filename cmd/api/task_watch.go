package main

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	quantity "k8s.io/apimachinery/pkg/api/resource"
)

type taskResultKey struct{}
type watchResult struct{ state, detail string }

func taskCount(m obj, path string) int {
	n, err := strconv.Atoi(fmt.Sprint(field(m, path)))
	if err != nil || n < 0 {
		return 0
	}
	return n
}

func taskReadiness(kind string, m obj) watchResult {
	phase := str(m, "status.phase", "")
	switch kind {
	case "Deployment", "ReplicaSet", "StatefulSet", "DaemonSet":
		generation := taskCount(m, "metadata.generation")
		if generation == 0 || taskCount(m, "status.observedGeneration") < generation {
			return watchResult{"waiting", "컨트롤러 반영 대기"}
		}
		for _, v := range array(m, "status.conditions") {
			cond := object(v)
			if cond["type"] == "Progressing" && cond["status"] == "False" && cond["reason"] == "ProgressDeadlineExceeded" {
				return watchResult{"failed", "배포 진행 기한 초과"}
			}
		}
		want := taskCount(m, "spec.replicas")
		ready, total, updated := taskCount(m, "status.readyReplicas"), taskCount(m, "status.replicas"), taskCount(m, "status.updatedReplicas")
		if kind == "ReplicaSet" {
			updated = total
		}
		if kind == "DaemonSet" {
			want = taskCount(m, "status.desiredNumberScheduled")
			total = taskCount(m, "status.currentNumberScheduled")
			ready = taskCount(m, "status.numberReady")
			updated = taskCount(m, "status.updatedNumberScheduled")
		}
		msg := fmt.Sprintf("준비 %d/%d · 최신 %d", ready, want, updated)
		if ready == want && total == want && updated == want {
			return watchResult{"done", msg}
		}
		return watchResult{"waiting", msg}
	case "PersistentVolumeClaim":
		if phase == "Lost" {
			return watchResult{"failed", "볼륨 연결 유실"}
		}
		have, err := quantity.ParseQuantity(str(m, "status.capacity.storage", ""))
		want, err2 := quantity.ParseQuantity(str(m, "spec.resources.requests.storage", ""))
		if phase == "Bound" && err == nil && err2 == nil && have.Cmp(want) >= 0 {
			return watchResult{"done", "볼륨 용량 반영 완료"}
		}
		return watchResult{"waiting", "볼륨 바인딩 또는 용량 반영 대기"}
	case "VirtualMachine":
		if field(m, "status.ready") == true {
			return watchResult{"done", "가상머신 준비 완료"}
		}
		if field(m, "spec.running") == false || str(m, "spec.runStrategy", "") == "Halted" {
			if str(m, "status.printableStatus", "") == "Stopped" {
				return watchResult{"done", "가상머신 정지 확인"}
			}
		}
		return watchResult{"waiting", "가상머신 상태 반영 대기"}
	case "Job", "VirtualMachineBackup", "VirtualMachineInstanceMigration", "VirtualMachineSnapshot", "VirtualMachineRestore", "Backup", "Restore", "VolumeSnapshot":
		completed := false
		cbtMissing := false
		for _, raw := range array(m, "status.conditions") {
			cond := object(raw)
			if cond["status"] != "True" {
				continue
			}
			if kind == "VirtualMachineBackup" && cond["type"] == "Progressing" && strings.Contains(str(cond, "message", ""), "no ChangedBlockTracking") {
				cbtMissing = true
			}
			switch cond["type"] {
			case "Failure", "Failed":
				return watchResult{"failed", "컨트롤러 실패 상태 · 이벤트 확인 필요"}
			case "Complete":
				completed = true
			}
		}
		if phase == "Failed" || phase == "PartiallyFailed" || phase == "FailedValidation" || field(m, "status.error") != nil {
			return watchResult{"failed", "컨트롤러 오류 · 대상 이벤트 확인 필요"}
		}
		if completed || phase == "Succeeded" || phase == "Completed" || field(m, "status.readyToUse") == true || field(m, "status.complete") == true {
			return watchResult{"done", "컨트롤러 완료 확인"}
		}
		if cbtMissing {
			return watchResult{"waiting", "변경 블록 추적(CBT) 대기 · VM의 추적 설정과 재시작 필요 여부를 확인하세요."}
		}
		return watchResult{"waiting", "컨트롤러 완료 대기"}
	}
	return watchResult{"accepted", "API 적용 확인"}
}

func watchResource(ctx context.Context, c cluster, p change, applied obj, guard func() bool, stop func() (bool, error), log func(string)) string {
	if taskReadiness(p.resource.Kind, nil).state == "accepted" {
		log("API 적용 확인 · 별도 준비 조건 없음")
		return "done"
	}
	uid := str(applied, "metadata.uid", "")
	if uid == "" {
		log("대상 UID 확인 불가")
		return "interrupted"
	}
	generation := taskCount(applied, "metadata.generation")
	last := ""
	for {
		if !guard() {
			log("권한 변경으로 추적 종료")
			return "interrupted"
		}
		stopped, err := stop()
		if err != nil {
			return "interrupted"
		}
		if stopped {
			log("상태 추적 중단 · 적용한 변경은 유지됩니다.")
			return "stopped"
		}
		m, code := c.current(ctx, p.resource, p.request)
		if code != 200 {
			log(fmt.Sprintf("적용 후 조회 불가 · HTTP %d", code))
			return "interrupted"
		}
		if str(m, "metadata.uid", "") != uid || generation != 0 && taskCount(m, "metadata.generation") != generation {
			log("대상 교체 또는 후속 변경 감지")
			return "interrupted"
		}
		r := taskReadiness(p.resource.Kind, m)
		if r.detail != last {
			log(r.detail)
			last = r.detail
		}
		if r.state != "waiting" {
			return r.state
		}
		select {
		case <-ctx.Done():
			log("상태 확인 시간 초과 · 자원은 유지됩니다.")
			return "interrupted"
		case <-time.After(3 * time.Second):
		}
	}
}
