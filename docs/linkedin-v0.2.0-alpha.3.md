KI² Console v0.2.0-alpha.3 | Kubernetes 운영을 한 화면에서

터미널랩에서 사용하던 화면과 로그인 흐름을 유지하면서 Kubernetes 운영 기능을 Go 기반으로 확장했습니다.

• 자원 관리 — 기본 자원 18종과 CR·CRD 관리, 네임스페이스 전체 조회
• 실시간 운영 — Watch 기반 목록 갱신, Pod 로그와 웹 터미널, Deployment 제어
• YAML Studio — YAML 생성·편집, 서버 검증, 변경 비교와 적용
• Helm — 차트 카탈로그, 설치·업그레이드·롤백·삭제, 경고 규칙 선택 설치
• 가용성 — Go Operator의 상태 조정과 Kubernetes Lease 기반 리더 선출
• 변경 관리 — PostgreSQL을 통한 여러 인스턴스의 승인·감사 이력 공유

터미널랩 v2.0과 v3.0이 같은 연동 모듈을 사용합니다. 현재 로컬 검증을 마친 알파 버전이며, 기능별로 Kubernetes 권한과 추가 설정이 필요합니다.

#Kubernetes #Golang #Helm #PlatformEngineering #DevOps
