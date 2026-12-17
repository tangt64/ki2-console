# KI² Console 배포 검토

[처음 설치하는 경우](../INSTALL.md) · [검증 절차](testing.md) · [릴리스](releases/README.md)

## 설치 구조

[CRD](https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/custom-resources/)가 KI2Console 타입을 등록하고 [Operator](https://kubernetes.io/docs/concepts/extend-kubernetes/operator/)가 CR의 원하는 상태를 반영합니다. CRD만 등록하면 프로세스가 실행되지 않습니다.

1. 클러스터 관리자가 CRD와 네임스페이스별 Operator를 설치합니다.
2. KI2Console CR 지정 시 Operator가 20초 간격으로 Deployment와 ClusterIP Service를 생성·조정합니다. CR 이름은 ki2- 접두사로 시작하는 DNS 레이블이어야 합니다. 복제본은 1~5개입니다.
3. 동일 이름의 다른 소유자 자원이 있으면 덮어쓰지 않습니다. 상태는 Pending, Ready 또는 Error입니다. CR 삭제 시 ownerReferences를 통해 해당 하위 자원도 정리될 수 있습니다.
4. Operator는 대상 네임스페이스의 CR 읽기, status 수정, Deployment와 Service 조회·생성·패치만 요청합니다. 운영자 전용 네임스페이스로 격리하세요. 콘솔 Pod에는 ServiceAccount 토큰을 마운트하지 않습니다.

API 그룹 console.ki2.example은 검토용 예약 이름입니다. 배포 조직의 도메인을 확정한 뒤 CRD, Role, Operator 및 CR 예시를 함께 변경합니다. 기존 CR이 있을 때 그룹 이름 변경은 별도 마이그레이션입니다. 기본 이미지 주소 역시 예시입니다.

## 이미지와 설치

다음 예시는 사용자가 직접 검증할 명령입니다. 실제 Registry 주소와 발급한 이미지 digest를 사용하세요. 기본 차트는 CR ki2-web을 생성합니다.

```sh
docker build -f Containerfile -t "$IMAGE" .
docker push "$IMAGE"
helm lint deploy/helm/ki2-console
helm template ki2 deploy/helm/ki2-console -n ki2-system --include-crds --set-string image="$IMAGE"
helm upgrade --install ki2 deploy/helm/ki2-console -n ki2-system --create-namespace --set-string image="$IMAGE"
kubectl get ki2c,deploy,svc -n ki2-system
kubectl describe ki2c ki2-web -n ki2-system
```

직접 CR을 관리하려면 첫 설치부터 `--set createInstance=false`를 지정하고 CRD가 Established 상태가 된 다음 `kubectl apply -f examples/console.yaml`을 실행합니다. 같은 네임스페이스에 Operator 릴리스 하나만 설치합니다. 사설 Zot 인증은 클러스터에서 이미지 풀 설정을 먼저 구성합니다.

## Helm 저장소 관리

Helm 관리의 저장소 관리에서 Flux HelmRepository의 주소와 주기, 같은 네임스페이스의 기존 인증 Secret 참조를 생성하거나 수정할 수 있습니다. HTTPS 인덱스는 default 유형, OCI 주소는 oci 유형을 사용합니다. Flux source-controller와 대상 자원에 대한 Kubernetes RBAC가 필요합니다. 저장소 목록에서 **이 저장소에서 차트 설치**를 열면 같은 네임스페이스에서 차트 이름과 버전을 지정해 Flux HelmRelease를 생성합니다. HTTPS 저장소에서는 Flux가 수집한 인덱스를 검색해 차트와 버전을 선택할 수 있습니다. 콘솔 사용자의 HelmRepository 조회와 Flux source-controller 서비스 프록시 조회 권한이 필요합니다. 기본 서비스는 flux-system의 source-controller이며 Helm Values의 integrations.flux.sourceNamespace와 sourceService 또는 독립 Go 프로세스의 KI2_FLUX_SOURCE_NAMESPACE와 KI2_FLUX_SOURCE_SERVICE를 사용해 변경할 수 있습니다. OCI 저장소는 차트 이름과 버전을 직접 입력합니다. 버전을 비우면 저장소와 Flux의 기본 버전 선택을 사용합니다. Values를 편집하려면 상세 폼에서 YAML Studio를 엽니다. 직접 설치용 KI² 카탈로그의 차트는 별도의 설치 설정에서 승인된 다이제스트를 지정합니다.

## 인증이 필요한 OCI 차트

설치 네임스페이스에서 읽기 전용 레지스트리 계정의 기존 `kubernetes.io/dockerconfigjson` Secret을 `integrations.helmOCI.credentialsSecret`으로 지정합니다. `integrations.helmOCI.charts`에는 신뢰하는 레지스트리의 다이제스트 고정 차트 주소를 넣습니다. Operator는 Secret을 콘솔에 읽기 전용으로 마운트하며 레지스트리 비밀번호를 Values에 넣을 필요가 없습니다. 터미널랩의 별도 Go 프로세스가 카탈로그를 처리하는 경우 그 프로세스에 같은 형식의 파일을 마운트하고 `KI2_HELM_OCI_AUTH_FILE`에 경로를 지정합니다. 이 설정은 차트 다운로드 인증에 사용됩니다. 배포한 워크로드의 이미지 풀 인증은 대상 네임스페이스의 이미지 풀 Secret에서 설정합니다.

## Grafana 관리자 Secret

KI² Helm 카탈로그에서 Grafana를 설치할 때 대상 네임스페이스에 관리자 계정용 Secret을 먼저 생성합니다. 비밀번호는 Secret에 저장합니다. Grafana 차트가 렌더링할 때마다 임의의 비밀번호를 생성하면 미리보기와 확인 시점의 명세가 달라져 설치가 거부될 수 있습니다.

Grafana 차트의 Values에서 같은 네임스페이스의 Secret과 키를 지정합니다.

```yaml
admin:
  existingSecret: grafana-admin
  userKey: admin-user
  passwordKey: admin-password
```

이 설정은 [Grafana 공식 Helm 설치 문서](https://grafana.com/docs/grafana/latest/setup-grafana/installation/helm/)의 관리자 자격 증명에 해당합니다. kube-prometheus-stack에서 함께 설치하는 Grafana에는 동일한 항목을 `grafana.admin` 아래 입력합니다.

## LLM 장애 분석

장애 분석의 로컬 질의는 기본으로 동작합니다. 별도 LLM에 질문을 보내려면 Helm Values에 운영자가 승인한 HTTPS Chat Completions 주소와 모델을 지정합니다. API 키가 필요한 경우 콘솔과 같은 네임스페이스에 키 이름이 `api-key`인 Secret을 먼저 생성합니다.

```yaml
integrations:
  diagnosisLLM:
    url: https://llm.example.com/v1/chat/completions
    model: example-model
    apiKeySecret: ki2-llm-auth
```

독립 Go 프로세스는 `KI2_DIAGNOSIS_LLM_URL`, `KI2_DIAGNOSIS_LLM_MODEL`과 선택적 `KI2_DIAGNOSIS_LLM_API_KEY`를 사용합니다. 루프백 HTTP는 로컬 시험에서만 사용할 수 있습니다.

사용자가 **LLM에 질문 보내기**를 누른 경우에만 선택한 Pod의 읽기 권한을 다시 검사하고, 질문과 Pod 상태·컨테이너 재시작 횟수·허용 목록의 표준 장애 사유를 전달합니다. Kubernetes 이름, 명세, Secret, 로그, 이벤트 원문 및 질문 이력은 서버가 첨부하지 않습니다. 질문에는 자격 증명을 입력하지 마세요. 감사 로그에는 요청 종류와 자원 범위, 결과를 남깁니다.

## 스토리지 지표

모니터링의 PVC 사용량은 kubelet이 수집한 스토리지 드라이버 보고값입니다. PVC 요청 용량은 별도 지표입니다. Hostpath처럼 공유 파일시스템에 디렉터리를 제공하는 일부 드라이버는 볼륨 하나의 사용량 대신 기반 파일시스템 통계를 반환할 수 있습니다.

## 알림 규칙과 수신처

`integrations.helmOCI.enableInfrastructureCharts=true`를 설정하면 Helm 카탈로그에서 kube-prometheus-stack 94.5.0을 선택할 수 있습니다. 콘솔에서 만든 PrometheusRule과 AlertmanagerConfig를 적용하려면 해당 CR을 감시하는 Prometheus Operator와 각 CR을 선택하는 Prometheus·Alertmanager 인스턴스가 필요합니다. 별도 Prometheus 또는 Alertmanager 차트가 이미 있다면 서비스 이름과 중복 수집·발송 여부를 확인하세요.

설치 Values에서 규칙과 수신처에 같은 선택 레이블을 사용하고, 대상 네임스페이스를 지정합니다. 아래 예시는 이름이 monitoring인 네임스페이스의 `ki2-console-alerts: "true"` 레이블이 있는 자원만 선택합니다. 해당 레이블을 알림 자원의 metadata.labels에 추가합니다. 이 예시는 AlertmanagerConfig의 기본 네임스페이스 매칭에 사용할 namespace 레이블을 Prometheus 규칙에 자동으로 부여합니다. 기존 배포에 적용할 때는 해당 설정이 다른 규칙과 쿼리에 미치는 영향도 확인하세요.

~~~yaml
prometheus:
  prometheusSpec:
    enforcedNamespaceLabel: namespace
    ruleSelectorNilUsesHelmValues: false
    ruleSelector:
      matchLabels:
        ki2-console-alerts: "true"
    ruleNamespaceSelector:
      matchLabels:
        kubernetes.io/metadata.name: monitoring
alertmanager:
  alertmanagerSpec:
    alertmanagerConfigSelector:
      matchLabels:
        ki2-console-alerts: "true"
    alertmanagerConfigNamespaceSelector:
      matchLabels:
        kubernetes.io/metadata.name: monitoring
~~~

### Alertmanager 채널별 전달 기록

워커의 Alertmanager 컨테이너에 `--log.format=json`과 `--log.level=debug`를 적용하면 최초 전송 성공을 포함한 전달 기록을 수집할 수 있습니다. Alloy는 Alertmanager의 대상 네임스페이스와 컨테이너를 선택하고 Loki에 `namespace`, `pod`, `container` 레이블을 보냅니다. 환경에서 이미 사용하는 수집기를 이용할 경우에도 같은 레이블을 설정합니다.

독립 KI² Helm 배포에서는 `integrations.loki.namespace`와 `integrations.loki.service`를 Loki Gateway의 네임스페이스와 서비스 이름으로 설정합니다. 서비스의 HTTP 포트 이름은 `http`입니다. 연결된 포털의 Go 게이트웨이는 `KI2_LOKI_NAMESPACE`와 `KI2_LOKI_SERVICE`에 같은 값을 사용합니다. 검색은 연결된 사용자의 Pod 로그 읽기 및 Loki 서비스 프록시 권한을 적용합니다. 여러 팀의 알림을 처리하는 공용 Alertmanager라면 이 조회를 모니터링 운영자 범위에서 사용합니다.

Pod 목록에서 Alertmanager의 **로그 · 터미널**을 열고 `alertmanager` 컨테이너의 **최근 1시간 검색**을 실행한 뒤 **Alertmanager 채널 기록**을 펼칩니다. 현재 Pod가 생성된 뒤의 조회 결과에서 전달 성공, 재시도 예정과 채널별 전달 실패를 표시합니다. 채널 식별자가 없는 그룹 오류는 개별 실패 행에 포함되지 않습니다. Loki에 남는 원본 로그와 조회 범위는 해당 환경의 수집·보존 설정을 따릅니다.

## KubeVirt 콘솔

그래픽 콘솔을 열려면 실행 중인 VM 인스턴스와 subresources.kubevirt.io 그룹의 virtualmachineinstances/vnc에 대한 get 권한이 필요합니다. 포털 프록시는 web/vnc.js 및 web/novnc/core·vendor 아래의 모듈을 기존 KI² 인증 경로에 전달해야 합니다. 그래픽 데이터는 기존 인증 작업 API에서 세션별로 전송됩니다.

## 실제 사용자 경로

`KI2_API=https://kubernetes.default.svc`, `KI2_CA=/trust/ca.crt`는 컨트롤러에서 지정합니다. 로컬 검증에는 신뢰하는 API HTTPS 원점과 CA 파일 경로로 환경 변수를 설정하고 `npm start`를 사용합니다. Kube API 주소를 사용자 입력으로 받지 않습니다.

인증 프록시는 외부 Authorization 헤더를 제거하고, 인증 후 API 서버가 신뢰하는 사용자별 bearer 토큰을 주입합니다. issuer, audience, 그룹 매핑과 만료 검증을 배포 환경에 맞춥니다. API 요청은 [SelfSubjectAccessReview](https://kubernetes.io/docs/reference/access-authn-authz/authorization/)와 실제 자원 목록 요청 모두 같은 토큰을 씁니다. 각 종류의 list 권한이 필요합니다. 포털 내장 경로는 [터미널랩 SSO 및 자동 설치](portal-alpha2.md)를 참조하세요. API 서버의 인증 및 인가 결과가 최종 기준입니다. 별도 Ingress, TLS, 프록시 및 접근 네트워크 제한은 포함하지 않았습니다.

기본 감사 이벤트는 stdout으로 내보냅니다. 외부 수집기에서 보존하거나, 단일 프로세스에서 쓰기 가능한 영속 볼륨 경로를 KI2_AUDIT_FILE에 지정합니다. 다중 복제본에서는 중앙 수집기를 권장합니다. 실제 사용자 식별 감사는 API 서버 감사 로그와 상관 분석합니다. 화면의 예시 계정은 이 서버에 로그인할 수 없습니다.

## 업그레이드와 오프라인

변경 전 CR과 values, 이전 이미지 digest를 보관합니다. 이전 차트에서 새로 추가된 기본값을 적용하면서 기존 사용자 설정을 유지하려면 Helm 업그레이드에 `--reset-then-reuse-values`를 사용합니다. `--reuse-values`만 사용하면 이전 차트에 없던 옵션의 기본값이 누락될 수 있습니다. 먼저 `--dry-run=server --hide-secret`로 검증합니다. Helm은 crds 디렉터리의 기존 CRD를 자동 갱신하지 않으므로 스키마 호환성 및 저장 버전을 먼저 검토합니다. 별도 승인한 스키마 변경 후 Helm upgrade를 실행합니다. Operator가 관리하는 웹 Deployment는 Helm의 직접 관리 대상 밖에 있으므로, Helm 명령이 끝난 뒤 웹 Deployment의 이미지가 목표 값인지 확인하고 `kubectl rollout status deployment/ki2-web -n ki2-system`을 실행합니다. CR의 observedGeneration과 available, 서비스 헬스 응답도 확인합니다. 롤백 후에도 이전 이미지와 서비스 상태를 같은 절차로 확인합니다. 문제가 있으면 이전 차트와 이미지를 사용합니다. Helm rollback만으로 CRD 변경이 복구되지 않습니다. 제거 전 CR과 하위 자원의 삭제 영향을 확인하세요.

`npm run offline`은 dist에 데모 TAR, Helm 패키지, SHA256SUMS를 생성합니다. 이미지 반입이 필요하면 `npm run offline -- /path/to/image.tar`로 별도 export한 이미지를 포함합니다. 대상에서 해시와 서명을 확인하고 내부 Registry에 적재한 후 해당 이미지 주소를 지정합니다. 기본 묶음에 실행 이미지나 외부 구성 요소는 포함되지 않습니다.

Prometheus 서비스의 포트 이름이 `http-web`이면 `integrations.prometheus.portName=http-web`을 설정합니다. 터미널랩 Go 연동 프로세스에는 같은 값의 `KI2_PROMETHEUS_PORT_NAME`을 전달합니다. 기본값은 `http`입니다.

## KubeVirt 증분 백업 일정

변경 블록 추적이 활성화된 VM과 그 VM을 참조하는 같은 네임스페이스의 `VirtualMachineBackupTracker`를 준비합니다. 백업과 복원에 사용할 PVC는 각각 별도로 지정합니다. 웹의 **백업 일정 → 새 일정 → 증분 백업**에서 추적기를 선택하거나 Helm 값에 아래와 같이 설정합니다.

```yaml
backupSchedules:
  - name: sample-backup
    vm: sample-vm
    namespace: lab
    pvc: backup-data
    tracker: sample-tracker
    schedule: "0 3 * * *"
    timeZone: Etc/UTC
    fullEvery: 16
    keep: 6
    keepDays: 30
    suspend: true
```

`fullEvery`는 2~32회이며 기본값은 16회입니다. 부모 체크포인트를 확인할 수 없거나 간격에 도달하면 새 전체 백업을 만듭니다. 보존 정책은 남겨 둘 복원 지점의 부모 파일을 함께 보관하므로 실제 파일 수가 `keep`을 넘을 수 있습니다. 같은 PVC를 사용하는 실행 중 복원 Job이 있으면 정리를 미룹니다.

복원 폼에는 현재 PVC와 부모 백업이 확인된 볼륨을 표시합니다. 복원용 이미지는 `qemu-img`와 일반 셸 도구를 제공해야 합니다. 대상에는 VM에 연결되지 않은 빈 파일시스템 PVC를 사용합니다. 증분 파일 복사본에 필요한 노드 임시 저장소와 복원 디스크 크기에 필요한 대상 PVC 용량을 각각 확인합니다.

## beta.3 배포 구분

[Playground](releases/v0.2.0-beta.3.md)는 독립 실습 서비스입니다. 일반 설치 환경에서 실습용 권한이나 공개 프록시를 추가할 필요가 없습니다. 업그레이드 전 이미지 digest와 Helm 리비전을 보관하고 운영자 및 웹 Pod의 준비 상태를 확인하세요.
