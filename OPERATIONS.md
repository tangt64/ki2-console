# KI² Console 운영 가이드 / Operations

이 문서는 독립 설치형 0.2.0-beta.7 기준입니다. 설치와 데이터 복구 명령은 [설치 가이드](INSTALL.md)를 따르세요. 공개 데모에는 같은 기능이 없을 수 있습니다.

This guide covers standalone 0.2.0-beta.7. See [installation and recovery](INSTALL.md) for command examples. The public demo may run another build.

## 작업 전 확인 / Before changing a cluster

1. 클러스터와 네임스페이스, 대상 이름을 확인합니다. 전체 조회 중이라면 변경 대상의 네임스페이스를 다시 확인하세요.
2. 클러스터 라이프사이클에서 노드 준비 상태와 조회 제한을 봅니다. 메트릭이 없으면 사용량을 0으로 해석하지 마세요.
3. 삭제 전 직접 연결 목록을 검토합니다. 최대 5개 이름이 표시됩니다. 일부 조회 또는 권한 거부 시 누락된 종류를 확인하고 필요한 담당자에게 확인을 요청하세요. 연결 수만으로 삭제 범위나 PVC 보존 여부를 판단할 수 없습니다.
4. GitOps 표시가 있으면 저장소의 원본과 동기화 정책을 확인합니다. 콘솔 변경이 다음 동기화로 되돌아갈 수 있습니다.

Confirm the cluster, namespace and target. Missing metrics do not mean zero usage. The deletion preview shows up to five names of direct neighbors. Partial results and permission errors limit visibility. Check cascading deletion and volume retention independently. For GitOps-managed resources, review the source repository and reconciliation policy first.

## 작업 센터 / Task center

| 상태 / State | 다음 조치 / Action |
|---|---|
| 진행 중 / Running | 로그와 대상 상태를 확인합니다. Check the log and current resource state. |
| 중단 요청됨 / Stop requested | 현재 단계가 끝날 때까지 기다립니다. Wait for the worker to acknowledge the request. |
| 중단 / Stopped | 묶음 작업의 완료 항목과 이미 적용한 변경은 유지됩니다. Completed steps remain. Stopping observation does not roll back changes. |
| 실패 또는 작업 확인 필요 / Failed or interrupted | 대상 상태와 로그를 확인하고 새 승인으로 다시 시도합니다. Check actual state and request fresh approval before retrying. |
| 일부 미확인 / Partially verified | 기존 보고서가 없는 이미지를 확인합니다. Missing reports do not mean zero vulnerabilities. |
| 완료 / Completed | 자원별 준비 상태와 서비스 접근을 확인합니다. Verify readiness and service availability independently. |

목록은 최근 50건, 선택한 작업 로그는 최근 500줄까지 표시합니다. 조회 범위는 사용자와 클러스터별로 분리됩니다. 중단 후 다시 검토할 때 새 요청을 보내기 전에 기존 릴리스와 자원을 조회하세요.

The list shows up to 50 tasks and the latest 500 log lines per task, scoped to the user and cluster. Check existing releases and resources before submitting another request.

## 복원 범위 / Recovery boundaries

- 변경 이력에서 이전 spec과 현재 설정을 비교합니다. 같은 사용자·클러스터·객체 UID가 필요합니다. 프로세스별 최근 100건 중 24시간 이내의 기록만 조회할 수 있습니다. 128 KiB를 넘는 spec은 저장하지 않습니다.
- 기록은 프로세스 재시작 후 사라집니다. 다른 복제본에는 기록이 없을 수 있습니다. 이미 삭제한 자원, 파일, PVC 데이터, 계정 DB는 복원하지 않습니다.
- 충돌이 발생하면 현재 상태를 다시 읽고 비교합니다. 다른 사용자의 변경이 있으면 먼저 조율합니다.
- SQLite 관리 화면은 콘솔 쓰기를 중단한 뒤 사용합니다. 새 경로로 복원하고 권한과 로그인 상태를 검증한 후 전환합니다. PostgreSQL은 전용 복구 도구를 사용합니다.

Spec history is scoped to the same user, cluster and object UID. Each process retains up to 100 entries with a 24-hour lookup window and skips specs larger than 128 KiB. Restarts clear history. Replicas do not share it. Review the current spec again after conflicts. Deleted resources, files, volume contents and account databases require separate recovery. Stop console writes before restoring SQLite into a new location. Verify ownership and login before switching. Use the separate PostgreSQL recovery tool for PostgreSQL.

## 진단 / Troubleshooting

| 증상 / Symptom | 확인할 항목 / Check |
|---|---|
| 401 | 세션 만료 후 재로그인 / Sign in again and verify the selected account. |
| 403 | 클러스터, 네임스페이스와 동작별 권한 / Check the cluster, namespace and RBAC verb. |
| 409 | 자원 버전, 진행 중인 작업, 승인 유효성 / Check resource version, active tasks and approval validity. |
| TLS 경고 / TLS warning | 호스트 이름, 신뢰 체인 및 실제 인증서 지문 / Verify hostname, certificate chain and fingerprint before changing trust. |
| 폐쇄망 이미지 오류 / Offline image error | 번들 무결성, 노드 아키텍처, 런타임에 등록된 태그 / Check bundle integrity, node architecture and the exact imported image tag. |

## 공유용 진단 요약 / Diagnostic summary

관리 화면에서 **진단 실행 → 공유용 진단 요약 저장**을 선택합니다. 같은 결과를 명령줄에서 생성하려면 아래 명령을 사용하세요. 폐쇄망 번들 디렉터리에서는 `tools/`를 생략합니다.

```bash
python3 -B tools/preflight.py --context "${CONTEXT:?}" --namespace "${NS:?}" --support > ki2-preflight.json
```

`--support`를 생략하면 상세 결과에 클러스터별 정보가 포함될 수 있습니다. 공유용 JSON에는 고정된 점검 이름, 판정, 집계와 형식 버전만 포함됩니다. `NOT_RUN`은 실행하지 못한 점검, `UNKNOWN`은 해석할 수 없는 결과입니다. 권한과 설치 상태도 내부 정보일 수 있으므로 공유 전 검토하세요. 필수 점검이 실패하면 결과를 출력하고 종료 코드 1을 반환합니다.

Use **Run checks → Download diagnostic summary** or the command above. Without `--support`, the detailed output may include environment-specific data. The summary includes only a schema identifier, predefined check names, status codes and counts. Review it before sharing because permissions and component availability can still be sensitive. `NOT_RUN` means the check was skipped. `UNKNOWN` means the result could not be interpreted. A failed required check returns exit code 1 after writing the summary.
