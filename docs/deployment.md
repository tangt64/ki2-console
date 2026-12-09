# KI² Console 배포 검토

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

## 실제 사용자 경로

`KI2_API=https://kubernetes.default.svc`, `KI2_CA=/trust/ca.crt`는 컨트롤러에서 지정합니다. 로컬 검증에는 신뢰하는 API HTTPS 원점과 CA 파일 경로로 환경 변수를 설정하고 `npm start`를 사용합니다. Kube API 주소를 사용자 입력으로 받지 않습니다.

인증 프록시는 외부 Authorization 헤더를 제거하고, 인증 후 API 서버가 신뢰하는 사용자별 bearer 토큰을 주입합니다. issuer, audience, 그룹 매핑과 만료 검증을 배포 환경에 맞춥니다. API 요청은 [SelfSubjectAccessReview](https://kubernetes.io/docs/reference/access-authn-authz/authorization/)와 실제 자원 목록 요청 모두 같은 토큰을 씁니다. 각 종류의 list 권한이 필요합니다. 포털 내장 경로는 [터미널랩 SSO 및 자동 설치](portal-alpha2.md)를 참조하세요. API 서버의 인증 및 인가 결과가 최종 기준입니다. 별도 Ingress, TLS, 프록시 및 접근 네트워크 제한은 포함하지 않았습니다.

기본 감사 이벤트는 stdout으로 내보냅니다. 외부 수집기에서 보존하거나, 단일 프로세스에서 쓰기 가능한 영속 볼륨 경로를 KI2_AUDIT_FILE에 지정합니다. 다중 복제본에서는 중앙 수집기를 권장합니다. 실제 사용자 식별 감사는 API 서버 감사 로그와 상관 분석합니다. 화면의 예시 계정은 이 서버에 로그인할 수 없습니다.

## 업그레이드와 오프라인

변경 전 CR과 values, 이전 이미지 digest를 보관합니다. Helm은 crds 디렉터리의 기존 CRD를 자동 갱신하지 않으므로 스키마 호환성 및 저장 버전을 먼저 검토합니다. 별도 승인한 스키마 변경 후 Helm upgrade를 실행하고 observedGeneration과 available을 확인합니다. 문제가 있으면 이전 차트와 이미지를 사용합니다. Helm rollback만으로 CRD 변경이 복구되지 않습니다. 제거 전 CR과 하위 자원의 삭제 영향을 확인하세요.

`npm run offline`은 dist에 데모 TAR, Helm 패키지, SHA256SUMS를 생성합니다. 이미지 반입이 필요하면 `npm run offline -- /path/to/image.tar`로 별도 export한 이미지를 포함합니다. 대상에서 해시와 서명을 확인하고 내부 Registry에 적재한 후 해당 이미지 주소를 지정합니다. 기본 묶음에 실행 이미지나 외부 구성 요소는 포함되지 않습니다.
