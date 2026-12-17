# KI² Console 설치 가이드

[처음으로](README.md) · [릴리스 현황](docs/releases/README.md) · [터미널랩 SSO](docs/terminal-lab.md) · [문제 해결](#문제-해결)

**먼저 선택하세요.** 화면만 둘러보려면 [읽기 전용 데모](https://play-ki2.dustbox.kr/console/)를, ConfigMap 실습은 [Playground](https://play-ki2.dustbox.kr/)를 이용하세요. 두 환경 모두 설치가 필요 없습니다.

이 가이드는 Kubernetes에 **독립 콘솔 한 개**를 설치하고 일회용 토큰으로 관리자 계정을 설정하는 절차입니다. 터미널랩 SSO와 공개 Playground는 별도 서비스입니다.

## 1. 설치 대상 확인

Bash, Git, kubectl, Helm과 클러스터에서 접근할 수 있는 이미지 저장소를 준비하세요. 소스 빌드에는 Docker가 필요합니다. 아래 명령은 같은 셸에서 실행합니다.

```bash
git clone --branch beta https://github.com/tangt64/ki2-console.git
# Gitea 사용 시 위 명령 대신 다음 명령을 실행합니다.
# git clone --branch beta https://git.vlab.dustbox.kr/terminal-lab/ki2-console.git
cd ki2-console
CHART=./deploy/helm/ki2-console
NS=ki2-system
RELEASE=ki2
git rev-parse --short HEAD
helm show chart "$CHART"
kubectl config current-context
kubectl get storageclass
helm list -A
```

대상과 기존 설치를 확인하세요. 아래 예시는 새 설치용입니다. 차트는 기본적으로 CRD도 포함하므로 클러스터 관리자와 설치 권한을 확인합니다. 기본 StorageClass가 없으면 아래 설정에 `auth.bootstrap.storageClass`를 지정하거나 준비한 PVC를 `auth.bootstrap.existingClaim`에 연결하세요.

## 2. 이미지 준비

공개 체험 버전과 저장소 차트 버전은 다를 수 있습니다. `helm show chart`의 버전과 실제 소스 커밋을 확인하세요. 차트의 기본 이미지 주소는 예시입니다. 검증된 이미지가 있으면 전체 주소를 `IMAGE`에 지정하고 빌드를 건너뜁니다.

```bash
# 직접 빌드할 때만 실행합니다. 먼저 대상 레지스트리에 로그인하세요.
read -rp '이미지 저장소 주소 (호스트/프로젝트/ki2-console): ' REPO
IMAGE="${REPO:?저장소 주소 필요}:$(git rev-parse --short=12 HEAD)"
docker build -f Containerfile -t "$IMAGE" .
docker push "$IMAGE"
```

운영 환경은 푸시한 digest로 이미지를 고정하세요. 비공개 저장소를 쓴다면 대상 네임스페이스에 읽기 전용 이미지 Pull Secret을 먼저 만들고 설정 파일의 `registry.pullSecret`에 이름을 지정합니다. 레지스트리 비밀번호는 파일에 쓰지 마세요.

## 3. Helm 설치

```bash
kubectl create namespace "$NS" --dry-run=client -o yaml | kubectl apply -f -
cat > ki2-local.yaml <<'YAML'
replicas: 1
auth:
  publicOrigin: http://127.0.0.1:18881
  bootstrap:
    enabled: true
    tokenTTL: 30m
YAML
helm lint "$CHART" -f ki2-local.yaml --set-string image="${IMAGE:?이미지 주소 필요}"
helm template "$RELEASE" "$CHART" -n "$NS" -f ki2-local.yaml --set-string image="$IMAGE" > ki2-rendered.yaml
```

생성된 매니페스트에서 배포 대상, 이미지, 서비스 계정, 볼륨을 확인한 뒤 설치합니다. 로컬 설정과 렌더링 결과는 커밋하지 마세요.

```bash
helm install "$RELEASE" "$CHART" -n "$NS" -f ki2-local.yaml \
  --set-string image="${IMAGE:?이미지 주소 필요}" --wait --timeout 5m
kubectl -n "$NS" rollout status deployment/ki2-web --timeout=180s
kubectl -n "$NS" get pods,svc,pvc
```

**정상 기준**은 `ki2-web`의 Ready 1/1, 서비스 포트 8080, 기본 인증 PVC `ki2-web-auth`의 Bound 상태입니다. 다른 릴리스 이름을 쓰면 자원 이름도 달라집니다.

## 4. 첫 로그인

설치 담당자만 아래 명령으로 초기 토큰을 조회하세요. 토큰을 로그나 이슈에 기록하지 마세요.

```bash
kubectl -n ki2-system exec deployment/ki2-web -- /usr/local/bin/ki2-api setup-token
kubectl -n ki2-system port-forward --address 127.0.0.1 svc/ki2-web 18881:8080
```

포트 포워딩을 유지한 채 [로컬 로그인](http://127.0.0.1:18881)에서 **관리자 초기 설정**을 선택합니다. 30분 내에 토큰과 새 비밀번호를 입력하고 `admin`으로 로그인하세요. 초기 토큰은 한 번만 사용합니다. 외부 공개 시에는 HTTPS를 구성하고 `publicOrigin`을 브라우저 주소와 일치시키세요.

### 인증 방식과 자원 권한

| 방식 | 설정 |
| --- | --- |
| 일회용 초기 설정 | 위 예시대로 설치하고 인증 PVC를 백업합니다. |
| 기존 Secret | bootstrap을 끄고 `auth.existingSecret`을 지정합니다. 키는 `username`과 `passwordHash`이며 bcrypt 비용은 10~14입니다. |
| 터미널랩 | 독립 인증 설정을 제외하고 [SSO 연결 절차](docs/terminal-lab.md)를 따릅니다. |

콘솔의 admin 계정과 Kubernetes RBAC는 별개입니다. 기본 서비스 계정에는 추가 자원 권한이 없습니다. 필요한 범위에만 Role과 RoleBinding을 연결하세요. 아래 예시는 **default 네임스페이스 Pod 조회**만 부여합니다.

```bash
kubectl -n default create role ki2-pod-reader --verb=get,list,watch --resource=pods
kubectl -n default create rolebinding ki2-pod-reader --role=ki2-pod-reader \
  --serviceaccount=ki2-system:ki2-web
kubectl auth can-i list pods -n default --as=system:serviceaccount:ki2-system:ki2-web
```

위 권한 확인 명령은 서비스 계정 가장 권한이 필요합니다. 콘솔에서 네임스페이스를 `default`로 지정한 후 Pods 목록을 확인하세요. 전체 조회는 별도 권한이 필요합니다.

## 5. 업그레이드와 복구

이전 리비전, 설정 파일, Secret 참조와 인증 PVC의 복구 가능한 백업을 확보하세요. 아래 예시는 같은 설정을 사용한 경우입니다.

```bash
helm history ki2 -n ki2-system
helm upgrade ki2 "$CHART" -n ki2-system -f ki2-local.yaml \
  --set-string image="${NEW_IMAGE:?검증된 새 이미지 필요}" --wait --timeout 5m
# 장애 시에만 실행합니다. 정상 동작이 확인된 리비전 번호를 사용하세요.
# helm rollback ki2 <리비전> -n ki2-system --wait --timeout 5m
```

로그인, Pod 조회 및 허용하지 않은 작업의 거부를 다시 확인하세요. Helm 롤백만으로 PVC 데이터가 이전 상태로 돌아가지는 않습니다.

## 문제 해결

| 증상 | 먼저 확인할 사항 |
| --- | --- |
| Pod Pending | `kubectl -n ki2-system describe pvc ki2-web-auth`로 StorageClass와 이벤트를 확인합니다. |
| ImagePullBackOff | 이미지 경로와 digest, Pull Secret 이름 및 네임스페이스를 확인합니다. |
| 로그인 실패 | 브라우저의 프로토콜·호스트·포트가 publicOrigin과 일치하는지, 초기 토큰이 만료되거나 사용됐는지 확인합니다. |
| 조회 권한 없음 | 조회 네임스페이스와 RoleBinding의 서비스 계정을 대조합니다. |
| 포트 연결 실패 | 서비스 포트가 8080인지, 로컬 18881 포트가 사용 중인지 확인합니다. |

## 제거

실습을 마쳤을 때만 실행합니다. 아래 예시에서 직접 만든 RBAC만 함께 제거하세요.

```bash
helm uninstall ki2 -n ki2-system
kubectl -n default delete rolebinding ki2-pod-reader --ignore-not-found
kubectl -n default delete role ki2-pod-reader --ignore-not-found
kubectl -n ki2-system get pvc
```

기본 인증 PVC는 보존됩니다. 재설치 시 기존 데이터를 쓰려면 해당 PVC를 `auth.bootstrap.existingClaim`으로 명시합니다. 공유 CRD, 네임스페이스와 볼륨은 일괄 삭제하지 마세요.
