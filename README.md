# KI² Console

**v0.2.0-alpha.5 · Go 기반 사전 릴리스**

KI² Console은 웹에서 Kubernetes 자원을 조회하고 변경하는 관리 콘솔입니다. 터미널랩에서 로그인한 계정으로 접속하거나 인증 프록시를 통해 독립 실행할 수 있습니다.

[릴리스 안내](docs/releases/v0.2.0-alpha.5.md) · [설치 방법](docs/deployment.md) · [터미널랩 연동](docs/portal-alpha2.md) · [변경 이력](CHANGELOG.md)

## 실제 클러스터에서 할 수 있는 작업

| 메뉴 | 주요 기능 |
| --- | --- |
| 자원 관리 | Kubernetes 자원 18종 조회, 생성, 수정, 삭제 |
| API 탐색 · CRD | API 그룹과 버전별 자원 탐색, CR 및 CRD 관리 |
| YAML Studio | YAML 생성·편집, 서버 검증, 변경 비교, SSA 및 적용 확인 |
| 실행 자원 | Pod 실시간 로그와 웹 터미널, Deployment 재시작·복제본 수 조정·롤백 |
| Helm 관리 | 카탈로그 차트 설치, 릴리스 이력 조회, 업그레이드, 롤백, 삭제 |
| 감사 로그 | 작업 대상과 요청 결과 확인 |

사용할 수 있는 기능은 Kubernetes 권한에 따라 달라집니다. 기본 교육용 역할에는 조회 권한만 부여합니다. 삭제 미리보기에서는 대상과 권한을 확인하며, 사용자가 확인한 뒤에만 삭제를 요청합니다.

## 데모 실행

Node.js 22 이상에서 다음 명령을 실행하세요.

```sh
npm ci --ignore-scripts
npm run demo
```

[로컬 데모](http://127.0.0.1:8080)를 열고 예시 계정을 선택하세요. 비밀번호는 자동으로 입력되며 인증 코드는 `123456`입니다. 오프라인에서는 `web` 폴더와 함께 [데모 파일](prototype/index.html)을 열 수 있습니다.

데모는 예시 데이터로 동작합니다. 실제 비밀번호, 토큰, kubeconfig를 입력하지 마세요. KubeVirt, 모니터링, CI/CD 등 데모에서 제공하는 기능의 실제 연동 범위는 [기능별 개발 현황](ROADMAP.md)에서 확인할 수 있습니다.

## 운영 환경 연결

독립 실행 시 `KI2_API`에 신뢰할 Kubernetes API 주소를 설정하고 인증 프록시에서 사용자별 토큰을 전달하세요. 제공 이미지의 독립 서버는 Node.js 없이 실행됩니다. 소스에서 실행할 때는 Linux 저장소 루트에서 `npm ci --ignore-scripts`로 xterm 파일을 준비한 후 `go run ./cmd/api` 또는 `npm start`로 Go 서버를 시작합니다. Go 1.26 기반 서버는 Helm 4.2.0 SDK를 사용합니다. 과거 화면을 확인하려면 `npm run demo`를 실행합니다.

터미널랩에서는 기존 로그인 세션을 사용합니다. [SSO 및 자동 설치 안내](docs/portal-alpha2.md)와 [현재 버전의 권한 설정](docs/releases/v0.2.0-alpha.5.md)을 함께 확인하세요.

## 프로젝트 안내

[기여 방법](CONTRIBUTING.md) · [검증 절차](docs/testing.md) · [보안 정책](SECURITY.md) · [배포 체크리스트](docs/publishing.md)

프로젝트의 자체 개발 코드에는 [Apache License 2.0](LICENSE)이 적용됩니다. 외부 구성 요소의 저작권 및 라이선스는 [고지 사항](NOTICE)을 참조하세요.

### Helm 독립 설치의 로그인

릴리스 네임스페이스에 기존 Kubernetes Secret을 준비하고 문자열 키 `username`과 `passwordHash`를 설정합니다. 해시는 bcrypt 비용 10~14를 사용합니다. Helm에는 Secret 이름과 콘솔의 공개 HTTPS origin을 전달합니다. 로컬 포트 포워딩 검증에는 127.0.0.1 HTTP origin을 사용할 수 있습니다.

```yaml
auth:
  existingSecret: ki2-console-login
  publicOrigin: https://console.example.com
  serviceAccountName: ki2-console-access
```

지정한 ServiceAccount는 같은 네임스페이스에 준비하고 필요한 Kubernetes RBAC를 부여합니다. 이름을 생략하면 차트가 추가 권한이 없는 ServiceAccount를 생성합니다. 독립 설치의 로그인은 단일 복제본에서 동작합니다. Pod 교체 후에는 동일한 자격 증명으로 다시 로그인합니다. Secret을 교체했다면 콘솔 Deployment를 재시작해 새 해시를 읽힙니다. 터미널랩 SSO 설치에는 `auth.existingSecret`을 비워 둡니다.

### Helm 일회용 관리자 초기 설정

`auth.bootstrap.enabled=true`와 `auth.publicOrigin`을 지정합니다. `auth.bootstrap.tokenTTL`의 기본값은 30분이고 최대 1시간입니다. `auth.existingSecret`과 부트스트랩은 동시에 선택할 수 없습니다. 최초 시작 시 생성한 토큰은 설치 담당자가 릴리스의 콘솔 Pod에서 다음 명령으로 한 번 조회해 사용합니다.

```sh
kubectl -n <namespace> exec deployment/<release>-web -- /usr/local/bin/ki2-api setup-token
```

로그인 화면의 **관리자 초기 설정**에서 토큰과 새 비밀번호를 입력합니다. 설정이 끝나면 `admin`과 새 비밀번호로 로그인합니다. 설정 상태는 PVC에 저장되며, 사용된 토큰은 상태에서 제거됩니다. Pod 재시작은 토큰을 다시 발급하지 않습니다. 차트가 만든 상태 PVC는 릴리스를 제거해도 보존되며, 기존 PVC는 `auth.bootstrap.existingClaim`으로 연결할 수 있습니다. 해당 볼륨과 Pod exec 권한은 설치 담당자에게만 부여합니다.
