# KI² Console 설치 가이드

[운영 및 장애 대응](OPERATIONS.md) · [문제 해결](#문제-해결)

**먼저 선택하세요.** 화면만 둘러보려면 [읽기 전용 데모](https://play-ki2.dustbox.kr/console/)를, ConfigMap 실습은 [Playground](https://play-ki2.dustbox.kr/)를 이용하세요. 두 환경 모두 설치가 필요 없습니다.

이 가이드는 Kubernetes에 **독립 콘솔 한 개**를 설치하고 일회용 토큰으로 관리자 계정을 설정하는 절차입니다. 공개 Playground는 별도 서비스입니다.

## 1. 설치 대상 확인

Bash, Git, kubectl, Helm과 클러스터에서 접근할 수 있는 이미지 저장소를 준비하세요. 소스 빌드에는 Docker가 필요합니다. 아래 명령은 같은 셸에서 실행합니다.

공개판은 실제로 발행된 태그를 확인한 뒤 아래 명령으로 받습니다. 로컬 개발판은 현재 작업 트리에서 바로 다음 단계로 이동하세요. 폐쇄망 번들은 [폐쇄망 반입 절차](#폐쇄망-반입용-독립-콘솔)를 사용합니다.

```bash
read -rp '발행된 태그 (v로 시작): ' TAG
git clone --branch "$TAG" https://github.com/tangt64/ki2-console.git
# Gitea 사용 시 위 명령 대신 다음 명령을 실행합니다.
# git clone --branch "$TAG" https://git.vlab.dustbox.kr/terminal-lab/ki2-console.git
cd ki2-console
```

소스 트리 루트에서 차트의 앱 버전과 현재 커밋을 확인합니다.

```bash
CHART=./deploy/helm/ki2-console
APP_VERSION=$(awk '/^appVersion:/{print $2}' "$CHART/Chart.yaml")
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
IMAGE="ghcr.io/tangt64/ki2-console:${APP_VERSION:?차트 앱 버전 확인 필요}"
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

Linux 빌드 호스트에 현재 아키텍처용 Go, 모듈 캐시, Node.js 22 이상, npm 캐시, Podman, Helm, 공인 CA 묶음을 준비합니다. npm ci --offline --omit=dev --ignore-scripts --no-audit로 런타임 의존성을 설치하고 bash tools/offline-standalone.sh /새로운/출력경로 를 실행합니다. Rocky Linux에서는 CA_BUNDLE=/etc/pki/tls/certs/ca-bundle.crt 를 지정합니다. 내부 신뢰 CA만 사용하는 환경에서는 검토한 CA 묶음으로 교체하세요. 출력 디렉터리가 이미 있거나 이미지 태그가 사용 중이면 중단합니다. 같은 버전을 반복 검증할 때는 새 출력 경로와 함께 `KI2_BUILD_ID`에 고유한 빌드 번호를 지정하세요. 이미지 태그에만 접미사가 붙고 차트 버전은 유지됩니다. 설치 시 같은 번들의 `offline.yaml`을 사용하세요.

반입 전에 신뢰하는 별도 경로로 받은 체크섬 목록과 `SHA256SUMS`를 대조하세요. 번들 디렉터리에서 다음 명령을 실행하고, 모든 파일이 일치할 때만 진행합니다.

```bash
sha256sum -c SHA256SUMS
helm show chart ./ki2-console-*.tgz
kubectl config current-context
kubectl get storageclass
```

containerd 환경에서는 스케줄 가능한 각 대상 노드에서 아키텍처를 확인한 후 `sudo ctr -n k8s.io images import console.oci`를 실행합니다. 각 노드에 등록된 이름과 태그가 `offline.yaml`의 image 값과 일치해야 합니다. 이 파일의 `Never` 설정은 콘솔 이미지만 대상으로 합니다.

아래 절차는 기본 StorageClass가 있는 클러스터의 신규 독립 설치용입니다. 기존 `admin` Secret을 사용할 경우 키 이름과 bcrypt 비용을 확인한 뒤 Secret 생성은 건너뜁니다. 새로 만들 때는 관리자 PC에 Python 3 및 bcrypt 모듈이 필요합니다. 비밀번호는 대화형 터미널에서 두 번 입력합니다.

```bash
kubectl create namespace ki2-system --dry-run=client -o yaml | kubectl apply -f -
python3 - <<'PY' | kubectl -n ki2-system create -f -
import bcrypt, getpass, json, sys
if not sys.stderr.isatty():
    raise SystemExit("Use an interactive terminal.")
password = getpass.getpass("Admin password: ").encode()
if not 14 <= len(password) <= 72 or password != getpass.getpass("Confirm password: ").encode():
    raise SystemExit("Use 14–72 bytes and enter the same password twice.")
digest = bcrypt.hashpw(password, bcrypt.gensalt(rounds=12)).decode()
print(json.dumps({"apiVersion":"v1","kind":"Secret","metadata":{"name":"admin"},
                  "stringData":{"username":"admin","passwordHash":digest}}))
PY
```

아래 HTTPS 주소를 실제 브라우저로 접속할 주소로 변경하세요. Ingress와 TLS는 별도 구성합니다. 기존 릴리스가 있다면 신규 설치 대신 변경 검토 절차를 따르세요.

```bash
helm install console ./ki2-console-*.tgz --skip-crds -n ki2-system -f offline.yaml \
  --set auth.existingSecret=admin --set auth.publicOrigin=https://console.example.org \
  --wait --timeout 5m
kubectl -n ki2-system rollout status deployment/console-web --timeout=180s
kubectl -n ki2-system get pods,svc,pvc
kubectl -n ki2-system get deployment console-web -o jsonpath='{.spec.template.spec.containers[0].image}{" "}{.spec.template.spec.containers[0].imagePullPolicy}{"\n"}'
```

준비 상태 1/1, 계정 PVC Bound, 이미지 태그 일치 및 `Never`를 확인하세요. 관리자 로그인 후 **작업 센터**를 열어 조회 오류가 없는지 확인합니다. 첫 설치에서는 작업 목록이 비어 있을 수 있습니다. 실제 자원 접근에는 별도로 서비스 계정 권한이 필요합니다.

beta.7 개발판 번들에는 사전 진단, 전환, 계정 스냅샷, SQLite·PostgreSQL 복구와 로컬 관리 화면이 포함됩니다. 저장소에서 실행하는 예시의 `tools/` 접두어를 빼고 번들 폴더에서 실행하세요. 관리 PC에 Python 3, python3-cryptography, kubectl, Helm을 별도로 준비합니다. PostgreSQL 복구에는 해당 버전과 호환되는 DB 도구가 필요합니다. `maintenance.html`과 Python 파일은 같은 폴더에 두세요. 키와 인증 자료는 번들에 넣지 마세요.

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

## beta.6 개발판 · 설치 진단과 SQLite 복구

설치할 계정의 kubeconfig로 다음 명령을 실행합니다. 웹 콘솔 설치 전에도 사용할 수 있습니다.

```sh
python3 tools/preflight.py --context kind-ki2-kvm-multi --namespace ki2-system
```

지정할 클래스가 있으면 `--storage-class standard`를 추가하세요. 필수 검사 실패 시 종료 코드 1입니다. 경고는 조회 권한과 환경을 직접 확인하세요. API 인증서 검증 설정, Kubernetes 버전, 일반 설치 권한, Ready 노드, DNS Pod, 알려진 CNI DaemonSet, CSI, StorageClass, Metrics API를 확인합니다. 인증서 만료일, 실제 DNS 질의·패킷 전달, 볼륨 쓰기, 모든 Helm 권한까지 보증하지 않습니다.

설치 후 클러스터 운영 → 클러스터 라이프사이클에서 Health Check를 확인합니다. 각 항목은 같은 가중치로 계산합니다. 일부 조회되거나 권한이 부족하면 점수를 보류합니다. 네트워크는 kube-system의 k8s-app=kube-dns Pod 준비 상태를 확인합니다. 보안은 kube-system, kube-public, kube-node-lease 외의 활성 Pod 중 일반·초기화·임시 컨테이너에 privileged=true가 없는 비율입니다. KubeVirt 등 특권이 필요한 경우도 있으므로 확인 후 조치하세요. 현재 API 서버가 제시한 검증된 TLS 리프 인증서는 잔여 30일 미만이면 갱신 경고를 표시합니다. 실제 DNS 질의, 정책 통신 차단 시험, 전체 보안 감사, Ingress 및 kubelet 인증서 점검은 별도입니다.

### 오프라인 백업 및 복원

Linux에서 Python 3와 python3-cryptography가 필요합니다. 콘솔 쓰기를 중지한 후 분리된 SQLite 인증 볼륨과 실제 설치에 사용한 values 파일을 준비하세요. 예시 경로를 환경에 맞게 변경하세요. 키는 처음 한 번 생성하고 백업과 별도 보관합니다. 기존 키를 교체하면 이전 백업을 복호화할 수 없습니다.

```sh
umask 077
python3 -c 'import os; open("backup.key","xb").write(os.urandom(32))'
python3 tools/console_recovery.py backup /mnt/auth-state console.enc --key backup.key --values values.yaml
python3 tools/console_recovery.py restore console.enc recovery --key backup.key
```

복원은 존재하지 않는 새 경로에만 허용합니다. 복원된 recovery/auth-state의 소유권을 콘솔 UID에 맞추고 새 PVC에 복사하세요. recovery/values.yaml의 경로와 Secret 참조를 확인하고 동일 버전에서 관리자 로그인과 일반 계정 권한을 검증한 후 전환하세요. 문제 발생 시 기존 볼륨으로 되돌립니다.

암호화된 묶음 한도는 128 MiB입니다. 계정·그룹·정책과 ID 매핑, 로컬 factor.key, 설정이 완료된 admin-setup.json(존재 시), 선택한 values 파일을 보존합니다. 초대·재설정 티켓은 폐기합니다. 외부 MFA 키, Kubernetes RBAC 객체·Secret·워크로드·볼륨 데이터, PostgreSQL 및 외부 서비스는 별도 백업해야 합니다. 복호화된 복원 경로는 민감정보로 취급하세요.

### 로컬 웹 관리 화면

설치하기 전에도 콘솔을 중단한 후에도 쓸 수 있도록 관리 PC에서 별도로 실행합니다. Linux, Python 3, python3-cryptography와 kubectl이 필요합니다. 전용 운영 계정으로 실행하고 관리 코드를 로그에 남기지 마세요.

```sh
python3 -B tools/maintenance.py --context kind-ki2-kvm-multi --namespace ki2-system
```

관리 화면에서 **English** 또는 **한국어**를 선택하면 현재 진단 결과와 작업 확인 입력을 유지한 채 표시 언어가 바뀝니다. 언어 변경으로 진단이나 복원 작업이 다시 실행되지 않습니다. 진단을 다시 시작하면 이전 결과를 지우며 관리 코드가 만료되면 다음 요청에서 경로와 결과를 숨기고 다시 인증을 요청합니다.

터미널에 표시된 http://127.0.0.1:19896/ 에서 15분 유효한 코드를 입력하세요. 만료 시 서버가 종료됩니다. 외부로 포워딩하지 마세요. 진단 권한은 관리 PC의 지정 kubeconfig 기준입니다.

오프라인 백업과 복구가 필요하면 앞 절의 32바이트 키를 준비하고 쓰기가 중지된 볼륨을 지정하세요. 브라우저에서 경로나 클러스터를 임의로 바꿀 수 없습니다.

```sh
python3 -B tools/maintenance.py --context kind-ki2-kvm-multi --namespace ki2-system \
  --state /mnt/auth-state --key backup.key --values values.yaml \
  --bundle console.enc --output recovery
```

백업 시 backup, 복구 시 restore를 확인란에 입력합니다. 복구만 할 때는 --state와 --values를 생략합니다. 복원한 파일의 검토와 실제 서비스 전환은 관리자가 수행합니다.

### 세션과 콘솔 상태

관리자는 권한 검토 화면의 로그인 세션에서 새로고침으로 활성 세션, DB 연결과 응답 시간, API 지연, 힙과 누적 Go 런타임 비유휴 비율을 조회합니다. 비유휴 비율은 노드 CPU 사용률과 구분합니다. 로그인 정책의 동시 한도는 기본 128, 범위 2~4096입니다. 낮춰도 이미 로그인한 세션은 종료되지 않습니다. 필요하면 목록에서 개별 회수하세요. 한도 초과는 HTTP 429입니다.

### PostgreSQL 16 오프라인 복구

KI² 전용 DB와 신뢰할 수 있는 관리자 PC에서만 실행합니다. PostgreSQL 클라이언트와 python3-cryptography가 필요합니다. libpq 서비스 파일 및 패스워드 파일을 보호하고 외부 연결은 verify-full로 검증하세요. 콘솔 쓰기를 중단하고 새 DB의 public 스키마가 비어 있는지 확인합니다.

```sh
python3 -B tools/postgres_recovery.py backup --service ki2-source --key backup.key --bundle pg.enc
python3 -B tools/postgres_recovery.py restore --service ki2-recovery --key backup.key --bundle pg.enc
```

public 테이블과 시퀀스만 다루며 활성 세션·일회성 티켓 데이터는 제외합니다. DB 역할·권한·외부 MFA 키·Secret은 별도 복원합니다. 복구 전용 DB에서 확인한 뒤 전환하세요. 복제 서버 승격은 기존 주 서버의 쓰기를 확실히 중지하고 복제 위치를 검증한 후 수행합니다. 자동 승격은 제공하지 않습니다.

### Helm 변경 검토

아래 명령은 미리보기입니다. 실제 적용 전 DB 및 인증 상태를 백업하고 이전 버전 호환성을 확인하세요. 서버 dry-run에 사용하는 차트는 신뢰할 수 있어야 합니다. 기존 설정은 초기화하므로 전체 values를 지정하세요.

```sh
python3 tools/helm_transition.py --context kind-ki2-kvm-multi --namespace ki2-system --release ki2 --revision 1 --chart deploy/helm/ki2-console --values values.yaml
python3 tools/helm_transition.py --context kind-ki2-kvm-multi --namespace ki2-system --release ki2 --revision 2 --rollback 1
```

확인 후 해당 명령에 --apply를 추가합니다. 업그레이드 실패 시 Helm 롤백 옵션을 사용합니다. DB 내용은 자동으로 되돌리지 않습니다.

## beta.7 개발판 운영 확인

- 로그인 후 **내 작업 공간**에서 기본 클러스터와 개요 카드 순서를 설정합니다. 브라우저에 계정별로 저장하며 직접 연 클러스터 주소를 우선합니다. 공용 PC에서는 즐겨찾기와 최근 기록을 지우세요.
- **클러스터 라이프사이클**에서 DNS Pod 준비 여부, 특권 컨테이너, API 인증서와 Ingress TLS를 점검합니다. Ingress는 같은 네임스페이스의 TLS 참조와 cert-manager Certificate 상태를 비교합니다. Secret 본문을 읽지 않습니다. 프록시에서 실제 제공하는 인증서나 DNS 질의 성공은 따로 확인하세요.
- 자원 변경 이력에서 이전 spec을 고르고 현재 값과 비교한 뒤 변경을 승인합니다. Deployment, StatefulSet, ReplicaSet, DaemonSet, CronJob, Service, Ingress, NetworkPolicy를 지원합니다. 메타데이터와 삭제한 객체는 복원하지 않습니다. GitOps 관리 객체는 원본 저장소도 확인하세요.
- 이력은 동일 사용자와 클러스터, 객체 UID에 한정됩니다. 프로세스당 최근 100건, 조회 가능 기간 24시간, spec 한 건당 최대 128 KiB입니다. 재시작하면 사라지며 복제본 사이에 공유되지 않습니다. 별도 백업을 유지하세요.
- 작업 센터의 요청 완료 후에는 대상 자원의 실제 준비 상태를 확인하세요. 재시도 전 현재 상태를 다시 읽고 변경안을 검토하세요.

### Operator notes

Check the cluster lifecycle page for unavailable permissions and incomplete results. Ingress checks rely on cert-manager status. Verify the actual TLS endpoint separately. A completed background request indicates API acceptance. Confirm workload readiness before moving on. Spec history is process-local and limited to 100 entries, 24 hours of access and 128 KiB per spec. Keep independent backups.

### 작업 센터에서 상태 확인

Deployment·ReplicaSet·StatefulSet·DaemonSet은 컨트롤러가 현재 세대를 확인하고 준비 개수가 목표에 도달할 때까지 추적합니다. PVC는 Bound 상태와 요청 용량을 함께 확인합니다. 지원되는 VM·마이그레이션·스냅샷·복구·백업은 컨트롤러 상태를 조회합니다. 별도 완료 조건이 없는 자원은 API 적용까지만 기록합니다.

단일 자원의 **추적 중단**은 이미 반영한 변경을 되돌리지 않습니다. 조회 권한이 사라지거나 대상이 교체되면 추적을 종료합니다. 요청부터 최대 210초 내 결과를 확정할 수 없으면 **대상 다시 검토**에서 현재 상태와 이벤트를 먼저 확인하세요. 생성에 실패해 자원이 없는 경우 생성 화면에서 새로 요청하세요. 이전 승인을 재사용하지 않습니다.

### 이미지 보고서와 VM 디스크 복원

보안 점검에서 **백그라운드 보고서 조회**를 누르면 실행 중인 Pod에서 확인한 이미지 digest를 최대 10개씩 대조합니다. 기존 검사 보고서를 읽으며 새 스캔을 요청하지 않습니다. 작업 센터에서 각 이미지의 취약점 건수와 심각도 High 이상 건수를 확인하세요. ‘일부 미확인’은 보고서가 없는 항목이 포함된 결과입니다. 저장소 연결과 검사 완료 여부를 확인하고 보안 점검에서 다시 조회하세요.

VM 전체 백업은 변경 블록 추적(CBT)이 활성화된 VM에서 원본과 다른 백업 PVC로 수행합니다. 복원할 때는 백업 PVC를 읽기 전용으로 연결하고 충분한 용량의 빈 파일시스템 PVC를 대상으로 지정하세요. 복원 Job은 디스크 변환과 비교를 마친 뒤 대상에 disk.img를 생성합니다. 시간 초과 시에도 Job이 실행 중일 수 있으므로 중복 요청 전에 Jobs 메뉴를 확인하세요. 복원한 디스크의 파일시스템과 애플리케이션 상태를 확인한 뒤 서비스에 연결하세요.

### 실제 TLS 인증서 대조

관리 PC에서 OpenSSL 3, Python 3, python3-cryptography, kubectl을 사용합니다. 연결할 IP와 CA는 관리자가 직접 지정하세요. 클러스터에서 Secret을 내려받지 않습니다. kubelet은 노드 InternalIP와 입력 IP가 일치해야 하고, Ingress는 지정한 호스트가 해당 Ingress의 TLS 목록에 한 번만 포함되어야 합니다.

```sh
python3 -B tools/tls_observe.py --context "$CONTEXT" --node "$NODE" --ip "$NODE_IP" --ca kubelet-ca.pem > first.json
python3 -B tools/tls_observe.py --context "$CONTEXT" --node "$NODE" --ip "$NODE_IP" --ca kubelet-ca.pem --previous first.json
python3 -B tools/tls_observe.py --context "$CONTEXT" --namespace "$NS" --ingress "$INGRESS" --host "$HOST" --ip "$LB_IP" --ca ingress-ca.pem
```

종료 코드 0은 통과, 1은 검증 실패, 2는 경고입니다. 30일 미만, 기존 지문 변경, cert-manager 상태 미확인과 만료일 불일치를 점검하세요. 만료일 일치는 같은 인증서라는 증명이 아닙니다. 갱신을 확인한 뒤 기준 파일을 새로 저장하세요. 도구가 신뢰 CA를 자동 교체하지 않습니다.

로컬 kind에서 자원 이력 회귀 시험은 현재 컨텍스트와 API 주소가 각각 kind-*와 127.0.0.1인지 확인한 후 `bash tools/kind-revisions.sh`로 실행합니다. 임시 네임스페이스에서만 자원과 역할을 만들고 종료 시 정리합니다.

### 인증서 반복 확인

위 명령에 `--count 60 --interval 60`을 추가하면 각 조회가 끝나고 60초 뒤에 다시 조회합니다. 여러 번 조회할 때는 한 줄에 JSON 하나를 출력합니다. 첫 성공 시점의 지문 또는 `--previous`에 지정한 단일 조회 파일과 비교하며 변경된 지문을 자동으로 승인하지 않습니다. 결과가 모두 정상이면 0, 경고가 있으면 2, 한 번이라도 실패하면 1로 종료합니다.
