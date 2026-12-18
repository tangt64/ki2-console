# KI² Playground beta.4

[둘러보기](https://play-ki2.dustbox.kr/console/)는 브라우저의 예시 데이터를 사용한다. [직접 실습하기](https://play-ki2.dustbox.kr/)에서는 승인된 사용자에게 30분간 전용 vCluster를 할당한다. 공개 환경의 동시 접속 한도는 2명이다.

## 초대 관리

- /admin은 별도 관리자 계정으로 로그인한다. 신청 번호를 대조한 뒤 승인하거나 거절한다. 승인된 신청은 같은 브라우저에서 15분 동안 사용할 수 있는 코드를 받는다.
- 직접 발급 기간은 15분, 1시간, 하루 중 선택한다. 회수는 다음 요청부터 적용된다. 관리자 세션은 30분이다.
- 최초 관리자 설정은 HTTPS 서비스 UID로 KI2_RUN을 지정하고 admin_web.py에 표준 입력으로 14~128자 비밀번호를 한 번 전달한다. 비밀번호와 DB를 저장소에 넣지 않는다.
- 선택형 SSH 클라이언트는 KI2_ADMIN_SSH_HOST로 SSH 별칭을 지정한다. 기본 별칭은 ki2-playground다.

## 빌드와 운영 구분

루트에서 npm ci 후 이 폴더에서 python3 build_tour.py로 tour.html을 생성한다. KI2_CONTAINER_EDGE=1은 격리된 컨테이너의 19895 포트에만 사용한다. 프록시에서 공개 호스트와 HTTPS를 검증하고 관리자 API의 본문을 2048바이트로 제한한다. 독립 정리 타이머와 전용 워커를 준비한 환경에서만 실제 Pod를 활성화한다. CAPO 시험은 KI2_LAB_UID와 KI2_VERIFY_NODE에 미리 검증한 대상 값을 설정한다. 운영용 자격증명과 프록시 설정은 포함하지 않는다.

## 이전 beta.3 격리 시험

운영자용 시험 도구. 외부 요청을 직접 받지 않는다. Python 3, PyYAML, kubectl, Helm 필요. 전용 KUBECONFIG와 사전에 확인한 호스트 kube-system UID를 KI2_LAB_UID로 지정한다. vCluster 공식 차트 0.38.1을 이 디렉터리에 vc.tgz로 준비한다. 시작 시 SHA-256을 검사한다. 차트와 인증 자료는 Git에 넣지 않는다.

1. 호스트에서 python3 session.py expire를 25초마다 실행하도록 먼저 설정한다. 한 호스트에서 한 작업자만 사용한다.
2. python3 session.py start 900으로 2개 시험 세션을 만든다. status로 Pod와 할당량을 확인한다. 초기화 후 verify로 병렬 API 시험을 한다.
3. shorten으로 시험 세션 만료를 45초와 160초 이내로 줄인다. status로 남은 세션을 확인하고 empty로 정리를 확인한다. 만료 시각과 실제 삭제 사이에는 타이머 주기와 종료 지연이 있다.

## play-ki2.dustbox.kr 공개 조건

- 전용 게이트웨이에서 로그인한 사용자와 세션을 서버 측에서 매핑한다. 만료 즉시 연결을 닫고 재접속을 거부한다. 타이머는 잔여 자원만 정리한다.
- 방문자는 demo의 Deployment와 Service를 조회하고 hello ConfigMap을 생성·조회·삭제할 수 있다. 실습 콘솔 빌드와 종료 검증 방법은 WEB.md를 참고한다. 호스트 인증 자료, 가상 관리자 인증서와 API를 외부로 전달하지 않는다. Pod 동기화와 외부 서비스는 차단한다.
- 독립 브라우저 두 개로 교차 접근 거부, 만료, 재로그인, 과부하 차단, 긴급 중단을 검증한다. 사용자별 요청량 및 객체 수 제한과 네트워크 차단을 확인한다.
- 전용 호스트명과 HTTPS 원본을 검증한 후 해당 호스트만 라우팅한다. 기존 /console/ 및 터미널랩 SSO로 폴백하지 않는다. 공개 전까지 라우팅 변경을 보류한다.

## beta.4 Full Experience · 로컬 전용

별도 작업 트리에서 호스트 kube-system UID와 KUBECONFIG를 확인하고 위와 동일한 vc.tgz를 준비한다. Python 3, PyYAML, Helm 3, kubectl이 필요하다. python3 full.py 실행 후 http://127.0.0.1:19894 에서 시작한다. 설치형 web/live.html 및 live.js를 사용한다. 공개 프록시에 연결하지 않는다.

- 실제 실습은 demo의 ConfigMap, Headless Service, 복제본 0 Deployment에 한정한다. 변경 전 서버가 허용된 필드로 객체를 재구성한다. 임의 YAML 전체가 그대로 전송되지 않는다.
- 하단 실습 버튼에서 선택한 메뉴의 작업을 실행한다. 모의 상태는 현재 브라우저 페이지에만 유지된다. 터미널, 외부 시스템 연결, AI 호출 및 호스트 워크로드는 지원하지 않는다.
- 최대 2세션, 30분, 세션당 API 10초 90회. 호스트 측 한도는 playground-session 차트 참조. 가상 네임스페이스 한도는 ConfigMap 6개(시스템 포함), Service 4개, Deployment 4개, Pod와 PVC 0개.
- 별도 서버를 실행하지 않은 상태에서 python3 check_full.py 로 전용 kind에서 회귀 시험한다. 관리 프로세스 가동 중 5초마다 만료를 확인한다. 비정상 중단 시 재시작해야 만료 자원이 정리된다. 다른 세션과 동시에 시험하지 않는다.
- 공개 전 별도 검토 대상은 TLS 및 쿠키, 독립 정리 작업자, 분산 사용량 제어, 네트워크 격리 및 실제 메뉴별 동작 범위다.

### beta.4 실제 Pod 실습 (로컬 전용, 기본 비활성)

설치형 UI 의존성인 @xterm/xterm 5.5.0을 프로젝트의 node_modules에 준비한다. Cilium이 NetworkPolicy와 CiliumNetworkPolicy를 적용하는 전용 kind에서만 KI2_REAL_PODS=1 python3 full.py 로 시작한다. 같은 환경 변수로 python3 check_full.py 를 실행하면 두 세션에서 실제 셸, 로그, 양방향 TCP 차단, cgroup v2 제한, 만료와 수동 종료를 함께 검증한다. 테스트와 서버를 동시에 실행하지 않는다.

- Pod 실습에서 실행 → 실시간 로그 또는 터미널 연결 → 연결 종료 → Pod 삭제. 로그는 2초마다 최근 100줄(최대 16KiB)을 조회한다. 셸은 xterm.js와 kubectl exec PTY를 사용한다. 브라우저 통신이 끊어지면 약 15~20초 내에 PTY를 회수한다.
- vCluster의 demo에 표시되는 실제 Pod는 게이트웨이가 세션 전용 호스트 네임스페이스에 고정 사양으로 생성한다. 임의 Pod 동기화는 꺼 둔다. 사용자가 이미지, 실행 대상, 네임스페이스, 호스트 자격 증명을 지정할 수 없다. 명령 실행 전용 계정은 practice Pod의 get, log, exec로 한정한다.
- 고정 digest의 BusyBox, UID 65532, 읽기 전용 루트, 토큰 마운트 없음, /tmp 12Mi, CPU 150m, 메모리 96Mi, 임시 저장소 32Mi. 외부 입출력을 양방향 차단한다. 메모리 초과로 종료되면 삭제 후 다시 실행한다.
- 인터넷에 노출하지 않는다. 컨테이너는 호스트 커널을 공유하며 전용 샌드박스 런타임, PID 제한, 노드 수준 통신 정책과 공개용 인증 검토가 추가로 필요하다.

### beta.4 실제 Pod 필수 조건 · gVisor

앞 절의 실제 Pod 모드는 Cilium과 전용 RuntimeClass ki2-runsc를 모두 요구한다. 기본 runc로 대체하지 않는다. 일반 사용자에게 호스트 kubectl 권한을 주지 않는다. 단일 노드 로컬 kind 전용이며 공개 서비스용 기본값은 꺼 둔다.

1. 전용 노드에서 공식 gVisor release-20261214.0의 x86_64 gvisor.tar.zstd를 SHA-512로 확인한 뒤 runsc, containerd-shim-runsc-v1 및 gvisor-bin을 함께 준비한다. 런타임 바이너리는 Git에 넣지 않는다.
2. 빈 작업 디렉터리에 노드의 /etc/containerd/config.toml과 cri-base.json을 각각 orig.toml과 base.json으로 복사한다. python3 sandbox.py 작업디렉터리 명령으로 containerd 설정 형식 v2용 파일을 생성한다. 원본을 백업하고 생성된 new.toml을 config.toml로, practice.json과 ki2-runsc.toml을 같은 /etc/containerd 아래 배치한다. 기존 기본 핸들러는 변경하지 않는다. 전용 노드의 containerd 재시작 후 runtimeclass.json을 해당 클러스터에 적용한다.
3. KI2_REAL_PODS=1 python3 check_full.py 로 2개 실습 공간의 실제 실행, 노드 IP의 API·kubelet, 기본 Kubernetes 서비스, 양방향 접속 거부, PTY 및 PID 제한을 검증한다. 이 검사는 단일 노드, cgroup v2, IPv4, Cilium, kube-apiserver 6443을 전제로 한다. 운영 환경에서는 실행하지 않는다.
4. 실습 셸의 비특권 UID 65532에 RLIMIT_NPROC soft/hard 32를 적용한다. 호스트 프로세스 전체의 한도와 다르다. gVisor 내부의 가상 cgroup 값 대신 노드의 Pod cgroup에서 CPU와 메모리를 확인한다. 실행 태그, 기본 거부 정책 및 셸 시작 전 게스트 버전과 제한이 일치하지 않으면 연결을 거부한다.
5. 시험 후 세션 및 전용 Pod가 모두 제거된 것을 확인하고 시험용 RuntimeClass를 제거한다. containerd 설정 원복 및 재시작 후 시험 전용 파일과 임시 kubeconfig를 정리한다.

샌드박스 내부 셸 검사는 운영자 설정 실수를 찾기 위한 방어 수단이다. 공개 전에는 별도 노드 풀, 정책 변경 차단, 게이트웨이 권한 축소, 인증 및 부하 검증이 필요하다.

### beta.4 공개 전 로컬 통합 시험 · guard4

실제 Pod 모드에서는 이제 full.py를 직접 실행할 수 없다. 위 단일 노드 시험은 구성요소 단위 회귀용이다. 인증·전용 워커·긴급 중단 검증은 아래 절차로 진행한다.

- 임시 kind-ki2-guard4 컨텍스트만 사용한다. kind-guard.yaml로 컨트롤 플레인과 워커를 분리하고 Cilium을 설치한다. 시험 구성은 Kubernetes 1.37, Cilium 1.20.5, ipam.mode=kubernetes, operator.replicas=1, kubeProxyReplacement=false, envoy.enabled=false다. Cilium Ready 후 워커에 ki2.io/pool=playground:NoSchedule taint를 설정하고 위 gVisor 프로필을 워커에만 설치한다. pool.yaml과 pod_lab.py가 동일한 전용 라벨 및 toleration을 적용한다.
- 전용 KUBECONFIG와 검증한 KI2_LAB_UID, KI2_REAL_PODS=1, KI2_RUN(저장소 밖의 새 Linux 경로), KI2_EDGE_GID(기존 계정과 겹치지 않는 전용 숫자 UID/GID)를 설정한다. 루트 전용 관리 파일은 0600으로 두고 게이트웨이가 상위 경로를 통과할 수 있게 한다. janitor.yaml을 적용하고 ValidatingAdmissionPolicy가 활성화됐는지 확인한다. 범위 밖의 시험 네임스페이스 삭제 요청이 서버 dry-run에서 거부되는지 먼저 확인한다.
- python3 prepare_guard.py 실행 시 시험 계정 3개와 45분 만료 정리용 토큰이 생성된다. python3 check_guard.py는 임시 프로세스 3개를 실행·종료한다. 새 시험은 별도 KI2_RUN으로 수행한다. 시험용 파일은 Git, 이미지, 웹 정적 파일에 넣지 않는다. 익명 kubeconfig 파일은 Linux에서 프로세스 종료와 함께 닫힌다.
- guard_gateway.py는 127.0.0.1:19894 전용 HTTP Basic 인증 게이트웨이다. 임의 생성한 256비트 자격 증명의 해시만 사용하며 관리용 kubeconfig를 받지 않는다. 인증 헤더는 전달하지 않는다. 사용자 식별자와 쿠키를 결합하며 사용자당 한 세션, 총 두 세션, 세션당 API 10초 90건으로 제한한다. 요청 허용 목록과 Unix 소켓을 통해서만 브로커에 접근한다.
- guard_worker.py broker는 신뢰된 관리 프로세스이며 로컬 kind 관리 권한이 있다. guard_worker.py janitor는 별도 프로세스와 kubeconfig로 3초마다 전용 레이블과 만료 시각을 확인하고 UID 전제조건으로 삭제한다. janitor.yaml의 정책은 삭제 범위를 guard4 시험 네임스페이스로 한정한다. 정리용 토큰이 만료되면 갱신해야 한다.
- 긴급 중단 시 관리자가 KI2_RUN 디렉터리에 STOP 파일을 생성한다. 새 요청과 기존 연결을 차단한 상태로 유지하고 세션·네임스페이스·PTY가 정리된 후에만 STOP을 해제한다. 게이트웨이와 브로커가 중단돼도 janitor를 유지한다. 복구 시 기존 쿠키가 401인 것을 확인하고 재인증·새 실습으로 검증한다.
- 시험이 끝나면 임시 클러스터와 KI2_RUN, 관련 키 및 구성 파일을 정리한다. 인터넷 공개 전에는 TLS 및 공개용 인증, 브로커의 전용 서비스 계정과 추가 정책, 정리 프로세스 상시 감독 및 인증 갱신, 장시간 부하 검증이 필요하다. 이 로컬 시험 게이트웨이를 직접 공개하지 않는다.

### beta.4 로컬 HTTPS 시험

전용 kind-ki2-guard4, gVisor 워커, Cilium과 전용 KUBECONFIG를 준비한다. KI2_LAB_UID는 kube-system UID와 일치해야 한다. UID 60541과 60542는 다른 서비스에서 사용하지 않는다. /tmp/ki2-guard4는 root 소유의 새 시험 디렉터리로 준비한다.

1. janitor.yaml의 정책과 바인딩이 적용된 뒤 reaper.py를 kube-system의 ki2-reaper ConfigMap에 같은 파일명으로 등록하고 reaper.yaml을 적용한다. Ready가 아니면 신규 할당을 중단한다.
2. KI2_RUN=/tmp/ki2-guard4/run 을 export하고 bash local_https.sh 를 실행한다. 로컬 CA와 127.0.0.1 인증서를 생성한다. 공인 인증서와 외부 인입은 별도 구성한다.
3. 같은 환경에서 KI2_POOL=1 KI2_REAL_PODS=1 python3 -u soak_https.py 를 실행한다. 일회용 초대 2개로 30분씩 두 차례 시험한다. 초대 파일은 재사용할 수 없다. 별도 사용자는 HTTPS 서비스 UID로 python3 invite.py 사용자명 새파일 을 실행한다. 평문 파일은 전달 직후 폐기한다.
4. HTTPS 로그인은 2시간, 실습 할당은 30분이다. 전체 메뉴에서 실제·혼합·모의 표시를 확인한다. 실습 Pod 작업은 전용 Pod 실습을 사용한다. 호스트 관리 기능은 모의로 유지한다.
5. HTTPS와 브로커에는 호스트 인증을 전달하지 않는다. 전용 풀 제어 프로세스는 호스트 권한이 필요하며 외부에 노출하지 않는다. STOP 파일은 KI2_RUN 아래에 둔다. 정리 서비스는 600초 프로젝션 토큰을 매번 다시 읽고 상태 파일을 갱신한다. 장애 재시작 후에도 준비 실패가 지속되면 이벤트와 로그를 점검한다.
6. 종료 후 전용 시험 클러스터와 인증 자료를 폐기한다. 이 스크립트는 운영용 배포 구성이 아니다.

### Windows / WSL 반복 시험

- Rocky-9의 Linux 파일 시스템에서 소스와 인접 playground-session 차트, web 및 @xterm/xterm을 함께 준비한다. Windows 공유 디렉터리에서 요청마다 파일을 읽지 않도록 한다.
- 기본 할당 상한 2명을 유지한다. 전용 시험에서만 서버와 시험 셸 모두 KI2_LAB_CAPACITY=5 를 export하고 KI2_SOAK_USERS=4 로 soak_https.py 를 실행한다. 5초마다 두 차례 30분 세션을 시험한다. 5번째 슬롯을 쓰는 브라우저는 만료 확인 전에 닫는다.
- Windows에서 node local_bridge.cjs 로 127.0.0.1:19896만 연다. 별도 WSL 명령을 매 요청마다 실행하지 않고 단일 프로세스의 표준 입출력으로 TLS를 그대로 전달한다. 실제 Origin은 https://127.0.0.1:19895 이므로 Edge의 전용 시험 프로필에서 --host-resolver-rules="MAP 127.0.0.1:19895 127.0.0.1:19896" 을 사용한다. 기본 WSL localhost 전달 경로와 구분한다. 시험 후 프로세스를 종료한다.
- Playwright 및 Edge가 준비된 Windows에서 node check_menus.cjs 표준 입력으로 별도 1회용 시험 초대 코드를 전달한다. 로컬 발급 인증서 예외는 해당 브라우저 컨텍스트에 한정한다. 실제 시험 Pod 및 sample 자원을 생성·삭제하므로 전용 빈 실습 세션에서만 실행한다.
- python3 check_control_socket.py 로 Kubernetes에 접근하지 않고 UDS 세션 열기 500회를 검사한다. POST 본문을 소비하기 전에 소켓을 닫으면 할당 성공과 동시에 응답이 유실될 수 있다.
