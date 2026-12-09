# 검증 절차

## 자동 검사

Node.js 22 이상과 Helm을 준비한 뒤 저장소 루트에서 실행하세요.

```sh
npm ci --ignore-scripts
npm test
helm lint deploy/helm/ki2-console
helm template ki2 deploy/helm/ki2-console --namespace ki2-system --include-crds
```

단위 테스트는 Kubernetes 응답과 터미널랩 접속 정보를 모의 데이터로 구성합니다.

## 브라우저 검사

별도 개발 환경에 Chrome을 준비하고 다음 명령을 실행하세요.

```sh
npm install --no-save --package-lock=false playwright
node tests/browser.cjs
```

기본 검사는 로컬 HTML을 엽니다. HTTP 연결까지 확인하려면 `npm run demo`가 출력하는 주소를 `DEMO_URL`에 지정하세요. 데모에서는 예시 계정만 사용합니다.

## 실제 클러스터 검사

운영 배포 전에 폐기 가능한 테스트 클러스터에서 빌드한 이미지를 검증하세요.

1. 인증서 신뢰 체인, 인증 프록시와 사용자별 접근 허용·거부를 확인합니다.
2. 네임스페이스 경계, 네트워크 정책과 Operator의 자원 소유권 충돌 처리를 점검합니다.
3. 사용자 정의 자원의 생성·변경·삭제, 업그레이드와 롤백을 확인합니다.
4. 삭제 미리보기 직후 객체가 유지되고 확인 후에만 삭제되는지 확인합니다.
5. 감사 로그가 지정한 위치에 남고 민감 정보가 포함되지 않는지 확인합니다.

실제 클러스터에서 확인한 범위는 [릴리스 안내](releases/v0.1.0-alpha.3.md)를 참조하세요.
