# KI² Console

멀티 클러스터와 배포 흐름을 체험하는 데모, 실제 Kubernetes 자원 18종을 조회하는 제한된 API, 선언형 설치용 Operator가 들어 있습니다. 현재 단계는 **0.1.0-alpha.2**입니다.

[변경 이력](CHANGELOG.md) · [기여 방법](CONTRIBUTING.md) · [보안 정책](SECURITY.md)

## 데모 시작

Node.js 22 이상에서 `npm run demo` 실행 후 http://127.0.0.1:8080 을 엽니다. 오프라인에서는 web 폴더가 함께 있는 상태로 [데모](prototype/index.html)를 열 수 있습니다. 계정을 고르면 예시 비밀번호가 채워집니다. 인증 코드 예시는 123456입니다. 실제 암호나 kubeconfig를 넣지 마세요.

- admin으로 플랫폼 운영을 열면 클러스터 점검, 인증서, 유지보수, Deployment 일괄 작업, Gateway와 DNS, 스냅샷, 비용과 최적화, 감사 로그, 변경 승인, 이전 계획을 확인할 수 있습니다.
- dev01의 운영 환경에서는 본인 파이프라인 이력만 조회합니다. Tekton 권한 템플릿은 사용자 및 권한 메뉴에 있습니다.
- YAML Studio에서 문서를 생성하고 CI/CD에서 빌드, Zot 등록, Flux 변경 요청을 체험합니다. 콘솔에서 실행한 명령, 설치, 승인, 모니터링, AI 분석은 모두 예시입니다.
- 화면 상단에서 테마와 주요 메뉴 언어, 개인별 개요 표시 항목을 설정합니다. 영어 번역은 주요 탐색 메뉴에 한정합니다. 화면 설정만 해당 브라우저에 저장합니다.
- 클러스터 이전은 Deployment와 Service, Ingress의 대상 변경 요청을 생성합니다. 볼륨 데이터와 실제 트래픽은 이전하지 않습니다.

## 클러스터 연결

[배포 가이드](docs/deployment.md)에 따라 읽기 전용 서버와 Operator를 별도로 검증합니다. 데모와 실제 서버는 서로 다른 진입점을 사용합니다. 실제 연동 범위는 Kubernetes RBAC가 허용한 자원 18종의 이름과 상태 요약을 종류별로 최대 100개 조회하는 기능입니다. 로그인 프록시와 Kubernetes OIDC 설정은 운영 환경에서 제공합니다.

[터미널랩 SSO 및 자동 설치](docs/portal-alpha2.md) · [릴리스 안내](docs/releases/v0.1.0-alpha.2.md) · [검증](docs/testing.md) · [업로드 준비](docs/publishing.md) · [남은 범위](ROADMAP.md)
