# KI² Console

**v0.2.0-alpha.5-dev.1 · Go 전환 개발 브랜치**

KI² Console은 웹에서 Kubernetes 자원을 조회하고 변경하는 관리 콘솔입니다. 터미널랩에서 로그인한 계정으로 접속하거나 인증 프록시를 통해 독립 실행할 수 있습니다.

[릴리스 안내](docs/releases/v0.2.0-alpha.5-dev.1.md) · [설치 방법](docs/deployment.md) · [터미널랩 연동](docs/portal-alpha2.md) · [변경 이력](CHANGELOG.md)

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

독립 실행 시 `KI2_API`에 신뢰할 Kubernetes API 주소를 설정하고 인증 프록시에서 사용자별 토큰을 전달하세요. 제공 이미지의 독립 서버는 Node.js 없이 실행됩니다. 소스에서 실행할 때는 Linux 저장소 루트에서 `npm ci --ignore-scripts`로 xterm 파일을 준비한 후 `go run ./cmd/api`로 Go 서버를 시작합니다. `npm start`는 기존 Node.js 서버를 실행합니다. Go 1.26 기반 서버는 Helm 4.2.0 SDK를 사용합니다. 기존 Node.js 단독 실행 경로의 Helm 작업에는 별도 CLI가 필요합니다.

터미널랩에서는 기존 로그인 세션을 사용합니다. [SSO 및 자동 설치 안내](docs/portal-alpha2.md)와 [현재 버전의 권한 설정](docs/releases/v0.2.0-alpha.5-dev.1.md)을 함께 확인하세요.

## 프로젝트 안내

[기여 방법](CONTRIBUTING.md) · [검증 절차](docs/testing.md) · [보안 정책](SECURITY.md) · [배포 체크리스트](docs/publishing.md)

프로젝트의 자체 개발 코드에는 [Apache License 2.0](LICENSE)이 적용됩니다. 외부 구성 요소의 저작권 및 라이선스는 [고지 사항](NOTICE)을 참조하세요.
