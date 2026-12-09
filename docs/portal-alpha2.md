# KI² Console v0.1.0-alpha.2 · Terminal Lab

## 활성화

1. KI² Console 소스의 Containerfile로 이미지를 빌드해 클러스터에서 접근 가능한 레지스트리에 게시합니다. 이미지의 SHA-256 다이제스트를 확인합니다. 데모 서버는 사용하지 않습니다.
2. Terminal Lab v2.0 서버에 Helm 4.2.0과 server/ki2-runtime 전체를 배치합니다. v2.0 Containerfile은 Linux amd64와 arm64용 Helm을 체크섬 검증 후 포함합니다. DATA_ROOT_DIR은 재시작 후에도 유지되도록 구성하고 복수 서버라면 모두 같은 저장소를 마운트합니다.
3. KI2_CONSOLE_IMAGE에 실제 레지스트리 경로와 다이제스트를 지정하고 KI2_AUTO_INSTALL=true로 설정한 후 포털을 재시작합니다. 예시 형식은 registry.example.org/team/ki2-console@sha256:<64자리 소문자 16진수>입니다. 유효한 이미지 형식이 필요합니다. 포털 서버는 관리 클러스터 및 사설 워크로드 API에 연결할 수 있어야 합니다.
4. 새 클러스터를 승인하고 클러스터 관리에서 준비 상태를 확인합니다. 기존 및 외부 가져오기 클러스터에는 자동 설치하지 않습니다. 기존 KI2_CONSOLE_TARGETS 연결은 별도 외부 인증을 사용합니다.

## 동작과 권한

- 자동 승인과 관리자 승인 모두 생성 직후 설치 요청을 DATA_ROOT_DIR/ki2-installations에 기록합니다. 30초마다 클러스터별 잠금 하에 준비 상태를 확인합니다. 소유자, 프로젝트, 클러스터 이름과 처음 확인한 CAPO UID를 고정합니다. 임시 오류 시 최대 15분 간격으로 재시도합니다.
- 전용 ki2-system 네임스페이스에 Helm upgrade --install로 CRD, Operator, KI2Console, 읽기 Role 및 RoleBinding을 설치합니다. 설치 후 ki2-web Deployment의 이미지와 가용 복제본을 확인합니다. 설치 명령 실패 시 Helm 롤백을 사용합니다. CRD와 네임스페이스는 별도 수명주기를 갖습니다.
- 포털 SSO는 동일 출처 세션을 재사용합니다. 브라우저에 kubeconfig나 사용자 토큰을 전달하지 않습니다. 외부 OIDC 서버를 새로 구성하지 않습니다. 포털에 내장한 동일 버전의 UI와 조회 모듈이 워크로드 API를 직접 호출합니다. 클러스터 내부의 ClusterIP 게이트웨이는 독립적인 인증 프록시 연결에도 사용할 수 있습니다.
- 포털은 매 요청에서 로그인, 클러스터 소유자, 승인된 프로젝트, 이용 기간, CAPO UID 및 상태를 검증합니다. 서버가 CAPO 인증서로 ki2:terminal-lab:<숫자 사용자 ID>를 impersonate합니다. 조회 전 SelfSubjectAccessReview와 목록 조회에 동일한 사용자 이름을 적용합니다. API 서버가 impersonation을 허용해야 하며 포털 서버와 관리 클러스터의 인증서는 관리자 권한에 준해 보호합니다.
- 기본 Role은 default 네임스페이스의 Pods, Services, PersistentVolumeClaims, ServiceAccounts, ResourceQuotas, Deployments, StatefulSets, DaemonSets, ReplicaSets, Jobs, CronJobs, Ingresses, NetworkPolicies에 list만 허용합니다. ConfigMaps 및 클러스터 범위 Nodes, Namespaces, PersistentVolumes, StorageClasses는 명시적으로 권한을 추가해야 합니다. Secrets 조회는 제공하지 않습니다.
- 선택한 종류별로 이름과 상태 요약을 100개까지 표시합니다. 자동 설치를 중지하려면 KI2_AUTO_INSTALL을 비활성화하고 재시작합니다. 이 설정은 포털 SSO 경로도 닫습니다. 이미 설치한 릴리스는 남습니다. 제거 시 대상 컨텍스트를 확인하고 helm uninstall ki2-console -n ki2-system을 사용합니다. 공유 CRD를 임의로 삭제하지 마세요.

## 검증과 이식

1. 소유자와 비소유자 계정으로 열기, 다른 네임스페이스 거부, 로그아웃 및 과정 만료 후 재조회 거부를 확인합니다.
2. 포털 감사 기록과 Kubernetes 감사 기록의 impersonatedUser를 대조합니다. 재시작 시 기존 설치가 반복되지 않는지 확인합니다.
3. v3.0은 server/ki2-runtime과 client/src/ki2-console.jsx를 재사용합니다. 서버에서 portal에 find, inspect, authorize, audit, context, lock을 연결하고 생성 성공 시 enqueue, 주기적으로 tick, 목록에서 decorate, 인증 라우트에서 register를 호출합니다. v2.0의 tests/ki2-portal.test.mjs가 연동 계약 예시입니다.
