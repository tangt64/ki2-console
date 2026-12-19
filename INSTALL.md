# KI² Console 설치 가이드

[처음으로](README.md) · [릴리스 현황](docs/releases/README.md) · [문제 해결](#문제-해결)

**먼저 선택하세요.** 화면만 둘러보려면 [읽기 전용 데모](https://play-ki2.dustbox.kr/console/)를, ConfigMap 실습은 [Playground](https://play-ki2.dustbox.kr/)를 이용하세요. 두 환경 모두 설치가 필요 없습니다.

이 가이드는 Kubernetes에 **독립 콘솔 한 개**를 설치하고 일회용 토큰으로 관리자 계정을 설정하는 절차입니다. 공개 Playground는 별도 서비스입니다.

## 1. 설치 대상 확인

Bash, Git, kubectl, Helm과 클러스터에서 접근할 수 있는 이미지 저장소를 준비하세요. 소스 빌드에는 Docker가 필요합니다. 아래 명령은 같은 셸에서 실행합니다.

```bash
git clone --branch v0.2.0-beta.5 https://github.com/tangt64/ki2-console.git
# Gitea 사용 시 위 명령 대신 다음 명령을 실행합니다.
# git clone --branch v0.2.0-beta.5 https://git.vlab.dustbox.kr/terminal-lab/ki2-console.git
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

태그 발행 후 Linux AMD64 공개 이미지를 사용하려면 다음과 같이 확인하세요. 아래 직접 빌드 단계는 생략합니다.

```bash
IMAGE=ghcr.io/tangt64/ki2-console:0.2.0-beta.5
docker pull "$IMAGE"
docker image inspect "$IMAGE" --format '{{index .RepoDigests 0}}'
```

폐쇄망에서는 배포 파일을 한 폴더에 모아 `sha256sum -c SHA256SUMS`로 검증하세요. 각 노드의 컨테이너 런타임에 `console.oci`를 가져오고 설치할 때 `-f offline.yaml`을 추가합니다. 이 경우 아래 명령의 온라인 이미지 지정은 생략하세요. 외부 메일 연결이 없다면 발송 설정을 비워 둡니다.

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

## 독립 설치형 메일
콘솔의 관리자와 사용자 계정은 자체 인증을 사용하며 메일 서버가 없어도 생성할 수 있습니다.
[Playground 초대 메일 설정](deploy/helm/playground-lab/EMAIL.md)은 별도 Playground 서비스에 적용합니다.
메일을 사용하려면 내부 SMTP 또는 Webhook을 지정합니다. 콘솔 차트만 설치한 경우 초대 메일은 발송되지 않습니다.

### 폐쇄망 반입용 독립 콘솔

Linux 빌드 호스트에 현재 아키텍처용 Go, 모듈 캐시, npm 캐시, Podman, Helm, 공인 CA 묶음을 준비합니다. npm ci --offline --ignore-scripts로 의존성을 설치하고 bash tools/offline-standalone.sh /새로운/출력경로 를 실행합니다. Rocky Linux에서는 CA_BUNDLE=/etc/pki/tls/certs/ca-bundle.crt 를 지정합니다. 내부 신뢰 CA만 사용하는 환경에서는 검토한 CA 묶음으로 교체하세요. 출력 디렉터리와 같은 태그의 이미지가 있으면 덮어쓰지 않습니다.

신뢰할 수 있는 경로로 SHA256SUMS를 대조하고 반입지에서 sha256sum -c SHA256SUMS를 실행하세요. 세부 버전과 아키텍처를 확인하고 각 대상 노드에서 ctr -n k8s.io images import console.oci 로 가져옵니다. offline.yaml은 외부 이미지 다운로드를 차단합니다. 사전 생성한 admin Secret과 기본 StorageClass가 있는 네임스페이스에서 실행합니다.

    sha256sum -c SHA256SUMS
    helm show chart ./ki2-console-*.tgz
    helm install console ./ki2-console-*.tgz --skip-crds -n ki2-system -f offline.yaml --set auth.existingSecret=admin --set auth.publicOrigin=https://console.example.org

기존 릴리스의 설정과 DB를 먼저 백업합니다. 업그레이드는 helm upgrade console ./ki2-console-새버전.tgz -n ki2-system --reuse-values -f offline.yaml --skip-crds 로 적용하고 로그인과 계정 목록을 확인합니다. 복구 시 기존 이미지도 노드에 있어야 합니다. helm history console -n ki2-system 에서 이전 리비전을 확인하고 helm rollback console 이전번호 -n ki2-system 으로 되돌립니다. 차트 롤백은 DB를 되돌리지 않습니다. 외부 추가 기능의 차트·이미지, Playground, SMTP 서버, Kubernetes 기반 서비스는 이 묶음에 포함되지 않습니다.

### 독립 계정 메일

auth.mailSecret에 같은 네임스페이스의 Secret 이름을 지정합니다. profiles.json 키 예시는 아래와 같습니다.

    {"internal":{"mode":"starttls","address":"smtp.example.org:587","from":"console@example.org","user":"smtp-user","password":"<비밀번호>"},"relay":{"mode":"webhook","url":"https://relay.example.org/send","token":"<토큰>"}}

메일 서버 호스트, TLS 인증서 이름, 발신 계정과 비밀값은 Secret에서 함께 관리합니다. 변경 후 콘솔 Pod를 교체합니다. 암시적 TLS는 tls 모드를 사용합니다. 사설 CA는 같은 Secret의 ca.crt에 PEM 인증서를 넣고 해당 프로필에 "caFile":"/ki2-mailsecret/ca.crt"를 지정합니다. 이 경우 해당 프로필은 지정한 CA 묶음만 신뢰합니다. Webhook은 template, to, text를 JSON으로 받으며 본문에 코드가 포함되므로 요청 내용을 저장하지 마세요. 관리자 로그인 → 사용자 관리 → 이메일 초대 및 비밀번호 재설정에서 프로필을 선택하고 저장한 뒤 시험 발송합니다. 기본은 비활성입니다. 사용자 초대는 새 아이디, 재설정은 본인이 확인된 로컬 일반 계정만 사용합니다. 수신자는 /account-setup에서 15분 안에 코드를 입력합니다. 재발급 시 기존 코드를 폐기합니다.

### 계정 백업 및 복구

SQLite를 사용하는 경우 계정 PVC에 접근 가능한 신뢰된 관리 환경에서 Python 3과 tools/account_snapshot.py를 사용합니다. 아래 명령은 소스 트리 기준입니다. 폐쇄망 번들에서는 압축을 푼 디렉터리에서 `tools/account_snapshot.py` 대신 `./account_snapshot.py`를 실행하세요. 백업 경로와 비어 있는 복구 대상 디렉터리는 먼저 생성하세요. 사용자 DB의 읽기 권한과 백업 디렉터리의 쓰기 권한이 필요합니다. 백업에는 암호 해시와 개인정보가 있으므로 암호화된 볼륨에 제한된 권한으로 보관하세요.

    python3 tools/account_snapshot.py backup /auth-state/accounts.db /secure/backup.db
    python3 tools/account_snapshot.py restore /secure/backup.db /new-volume/accounts.db

복구 대상은 비어 있는 오프라인 디렉터리여야 합니다. 새 볼륨에 필요한 소유권과 권한을 적용한 뒤 콘솔을 연결합니다. 기존 Secret, 초기화 완료 후의 `admin-setup.json`(초기 토큰이 남아 있는 파일 제외), `factor.key` 또는 TOTP Secret, 대상 클러스터 인증은 DB와 별도로 백업·복구해야 합니다. 이전 발급 코드는 복원하지 않습니다. 복원 시점 이후 해지된 계정과 권한을 확인한 뒤 접속을 허용합니다.

### PostgreSQL 공유 세션 시험

두 개 이상 복제본에는 auth.existingSecret, auth.postgresSecret, auth.totpKeySecret이 모두 필요합니다. 동일한 전용 DB, 관리자 Secret과 외부 주소를 사용합니다. 서버 간 PostgreSQL은 sslmode=verify-full을 요구합니다. 테스트용 로컬 루프백 연결에만 disable을 허용합니다. 복제본 간 로그인 세션은 DB에서 확인하며 연결 중인 요청은 주기적으로 회수 여부를 확인합니다. SQLite 및 초기 토큰 설치는 한 복제본으로 운영합니다. 로컬 파일을 쓰는 기능과 장기 작업은 별도로 고가용성을 검증해야 합니다.
