# KI² Console

**Kubernetes Made Simple** · 브라우저에서 클러스터를 살펴보고, 배포하고, 문제를 진단하세요.

[설치 가이드](INSTALL.md)　·　[30분 실습](https://play-ki2.dustbox.kr/)　·　[콘솔 데모](https://play-ki2.dustbox.kr/console/)　·　[릴리스](docs/releases/README.md)

[![KI² Console 시연 · Pod 상태부터 전용 vCluster 실습까지](docs/images/ki2-playground.gif)](https://play-ki2.dustbox.kr/)

17초 시연은 읽기 전용 콘솔의 Pod·Deployment·Service 화면과 Playground의 ConfigMap 생성·삭제 실습을 차례로 보여줍니다.

| 목적 | 시작하기 |
| --- | --- |
| 설치 없이 화면 둘러보기 | [콘솔 데모](https://play-ki2.dustbox.kr/console/)에서 실행 자원과 서비스 상태를 확인하세요. beta.4 예시 데이터만 표시되며 실제 인프라는 변경되지 않습니다. |
| 직접 자원 만들기 | [Playground](https://play-ki2.dustbox.kr/)에서 초대 신청 → 관리자 승인 → 직접 실습하기 → ConfigMap 생성 → 다시 조회 → 삭제 → 실습 종료 순서로 진행하세요. |
| 내 클러스터 연결 | [Helm 설치](INSTALL.md) 또는 [터미널랩 SSO](docs/terminal-lab.md)를 선택하세요. |

## 릴리스 현황

**현재 공개 Playground와 개발 브랜치는 v0.2.0-beta.4입니다.** [초대 관리](https://play-ki2.dustbox.kr/admin)에서 관리자가 신청을 승인하거나 거절하고, 일회용 코드를 발급하고, 접근 권한을 회수할 수 있습니다. 기본 브랜치는 양쪽 모두 `beta`입니다. 공개 실습과 저장소에 게시된 차트·이미지의 버전이 다를 수 있습니다. 설치 전 [버전 목록](docs/releases/README.md)과 차트 정보를 대조하세요.

 [Playground 구성](deploy/helm/playground-lab/README.md) · [변경 이력](CHANGELOG.md) · [기존 83초 영상](https://tangt64.github.io/ki2-console/) · [GIF 원본](docs/images/ki2-playground.gif)

## 한국어 운영 문서

[기능 및 인증 설정](README.md) · [검증 절차](docs/testing.md) · [보안 정책](SECURITY.md) · [개발 계획](ROADMAP.md)
