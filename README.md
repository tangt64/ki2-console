# KI² Console

**v0.2.0-beta.1 · Go 기반 베타 개발 브랜치**

KI² Console은 웹에서 Kubernetes 자원을 조회하고 변경하는 관리 콘솔입니다. 터미널랩에서 로그인한 계정으로 접속하거나 인증 프록시를 통해 독립 실행할 수 있습니다.

[이전 알파 릴리스 안내](docs/releases/v0.2.0-alpha.5.md) · [설치 방법](docs/deployment.md) · [터미널랩 연동](docs/portal-alpha2.md) · [변경 이력](CHANGELOG.md)

## 베타 기능 미리보기

![KI² Console 베타 기능 미리보기 GIF](docs/images/ki2-beta-demo.gif)

[GIF 크게 보기](docs/images/ki2-beta-demo.gif) · [전체 영상 재생](https://tangt64.github.io/ki2-console/) · [MP4 다운로드](https://github.com/tangt64/ki2-console/releases/download/preview-beta-20261215/ki2-console-beta-preview-ko.mp4) · [구간별 안내](https://github.com/tangt64/ki2-console/releases/tag/preview-beta-20261215)

전체 영상은 1분 23초 분량이며 한국어 자막과 함께 소리 없이 재생됩니다. 로컬 kind 환경에서 촬영한 화면입니다.

## 실제 클러스터에서 할 수 있는 작업

| 메뉴 | 주요 기능 |
| --- | --- |
| 자원 관리 | Kubernetes 자원 18종 조회, 생성, 수정, 삭제 |
| API 탐색 · CRD | API 그룹과 버전별 자원 탐색, CR 및 CRD 관리 |
| YAML Studio | YAML 생성·편집, 서버 검증, 변경 비교, SSA 및 적용 확인 |
| 실행 자원 | Pod 실시간 로그와 웹 터미널, Deployment 재시작·복제본 수 조정·롤백 |
| Helm 관리 | 카탈로그 차트 설치, 릴리스 이력 조회, 업그레이드, 롤백, 삭제 |
| 운영 개요와 토폴로지 | 클러스터·네임스페이스 전환, 자원 관계와 Service 백엔드 조회, Hubble 연결 시 전달·차단 흐름 표시 |
| 모니터링과 장애 분석 | Metrics API 사용량, 경고 이벤트, 로컬 규칙 기반 질의와 선택형 LLM 연동 |
| 작업 센터와 알림 | Go 콘솔에서 Helm 백그라운드 설치·업그레이드, 진행 로그, 사용자·클러스터별 이력 |
| 마켓플레이스 | Metrics Server, Flux, Tekton, Gitea, Zot 설치 계획 검토와 기존 설치 제외 |
| 보안 점검 | 이미지별 Pod와 검사 보고서 연결, CVE·SBOM 조회 및 인쇄 |
| CI/CD와 가상머신 | Tekton 실행 단계 구성, Flux 자원 조회, KubeVirt VM 관리 |
| 감사 로그 | 작업 대상과 요청 결과 확인 |

모니터링과 가상머신, CI/CD 기능은 해당 API와 구성요소가 설치되어 있어야 합니다. 보안 보고서에는 검사 결과를 제공하는 소스가 필요합니다. 백그라운드 작업은 브라우저를 닫아도 진행됩니다. 서버 프로세스가 중단되면 릴리스 상태를 확인한 뒤 다시 검토하세요.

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

터미널랩에서는 기존 로그인 세션을 사용합니다. [SSO 및 자동 설치 안내](docs/portal-alpha2.md)와 [알파 버전의 권한 설정](docs/releases/v0.2.0-alpha.5.md)을 함께 확인하세요.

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

## 독립 설치 계정 관리

초기 관리자 또는 기존 Secret 계정으로 로그인한 뒤 **클러스터 운영 → 사용자 관리**에서 계정과 그룹을 등록합니다. 관리자는 콘솔 설정을 관리하며 Kubernetes 작업에는 해당 대상의 서비스 계정 권한을 사용합니다. 일반 계정의 권한은 대상 클러스터의 Kubernetes RBAC에서 결정합니다. 터미널랩 SSO의 사용자·그룹과 별개입니다.

- **클러스터 운영 → 유효 권한 · 세션**에서 현재 대상에 대한 권한 확인, 세션 종료, 인증 앱 등록을 할 수 있습니다. 관리자는 로그인 정책과 최근 감사 이력도 확인할 수 있습니다. 세션은 프로세스 메모리에 저장되므로 PostgreSQL을 선택해도 현재 차트는 단일 복제본입니다.
- TOTP 등록 시 시간 기반 SHA-1, 6자리, 30초를 사용합니다. 확인 직후 일회용 복구 코드를 별도로 보관하고 다음 코드로 재로그인합니다. 외부 사용자 인증 정책은 외부 공급자에서 관리합니다.
- 기본 저장소는 SQLite입니다. Secret 방식에도 쓰기 가능한 PVC가 필요합니다. 직접 실행 시 기존 Secret 경로와 별도로 KI2_AUTH_DB_DIR을 설정합니다. DB와 초기 설정 파일, 암호화 키를 함께 백업합니다. 기본 암호화 키는 PVC의 factor.key입니다. 별도 키를 지정할 때는 기존 키를 그대로 이관해야 등록한 인증 앱을 유지할 수 있습니다.
- 추가 클러스터는 auth.clusters에 이름과 Secret 이름을 매핑합니다. Secret마다 server(HTTPS 원점), ca.crt, token 키가 필요합니다. primary는 기본 클러스터 전용입니다. 외부 토큰 교체와 CA 갱신은 운영자가 관리하며 CA 변경 후에는 콘솔을 재시작합니다.

### 사용자·그룹 권한 연결

사용자 관리 화면에서 복사한 **정확한 사용자와 그룹 식별자**를 대상 클러스터의 서비스 계정이 대행할 수 있도록 합니다. 클러스터 관리자가 코어 API 그룹의 users와 groups에 대해 각각 필요한 resourceNames만 지정하여 impersonate 권한을 부여합니다. 모든 사용자나 그룹을 대행할 수 있는 포괄적인 권한은 피합니다. 그룹을 추가했을 때는 새 그룹 식별자도 반영합니다.

대상 클러스터의 RoleBindings 또는 ClusterRoleBindings 입력 폼에서 로컬 사용자·그룹을 선택해 허용할 역할과 연결합니다. 사용자 이름이 같아도 삭제 후 다시 만든 계정은 다른 식별자를 받습니다. 이전 바인딩은 대상 클러스터에서 정리합니다. 그룹 소속을 변경한 후에는 다시 로그인하고 유효 권한 메뉴에서 각 자원과 작업을 확인합니다.

### 선택형 외부 연동

아래 값은 기존 독립 로그인 설정에 추가합니다. 사용하지 않는 옵션은 비워 둡니다. Secret 값 자체는 Helm values에 넣지 않습니다.

```yaml
auth:
  postgresSecret: ki2-database
  providersSecret: ki2-identity
  totpKeySecret: ki2-factor-key
  clusters:
    lab: ki2-lab-connection
```

| 옵션 | Secret 키 | 내용 |
| --- | --- | --- |
| postgresSecret | url | 전용 PostgreSQL DB 연결 URL. 원격은 sslmode=verify-full 필수. 사설 CA는 같은 Secret에 넣고 sslrootcert=/ki2-postgressecret/ca.crt 지정 |
| providersSecret | providers.json | 아래 JSON의 OIDC 또는 LDAPS 설정. 사설 CA 파일을 같은 Secret에 넣었다면 CAFile에 /ki2-providerssecret/ca.crt 지정 |
| totpKeySecret | key | 복호화용 32바이트 원본 키 |

```json
{
  "Issuer": "https://identity.example.org",
  "ClientID": "ki2-console",
  "ClientSecret": "<OIDC 클라이언트 비밀값>",
  "LDAPURL": "ldaps://ldap.example.org:636",
  "LDAPBaseDN": "ou=people,dc=example,dc=org"
}
```

OIDC 콜백은 auth.publicOrigin 뒤에 /oidc/callback을 붙여 등록합니다. LDAP는 uid 기반 직접 바인드와 본인 entryUUID 조회가 필요합니다. 외부 계정의 첫 로그인 시 공급자별 고유 식별자로 일반 계정이 등록됩니다. 접근을 중지할 때는 계정을 잠그고 공급자에서도 접근을 회수합니다. 삭제만 하면 다시 로그인할 때 새 계정이 만들어질 수 있습니다.

PostgreSQL은 접속 계정이 전용 DB에 테이블과 인덱스를 만들 수 있어야 합니다. 새 DB를 선택해도 기존 SQLite 계정, 권한 식별자와 인증 앱 정보가 자동 이전되지는 않습니다. 운영 저장소 변경 전 별도 데이터 이관과 복구 검증이 필요합니다.
