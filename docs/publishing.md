# 베타 릴리스 게시 절차

[릴리스 목록](releases/README.md) · [테스트](testing.md)

1. 두 저장소의 beta 브랜치 기준점을 확인하고 후보 소스를 고정합니다. 변경 이력 전체에서 인증 파일, 내부 작업 기록 및 실제 고객 데이터를 제외합니다.
2. Git 태그에서 v를 제외한 버전과 package.json, UI, 차트 version·appVersion, 이미지 태그를 대조합니다. API 호환 버전은 별도로 관리합니다.
3. Go 테스트, 브라우저 검사, kind와 CAPO 검증, Helm 설치·업그레이드·롤백 및 백업 복구를 확인합니다. 동일 후보 24시간 연속 운영과 미해결 Critical 취약점 0건을 확인합니다.
4. 후보 커밋에서 이미지를 빌드하고 검사한 digest를 기록합니다. GitHub와 Gitea의 beta 및 주석 태그가 같은 커밋을 가리키는지 확인합니다. 기존 태그를 덮어쓰지 않습니다.
5. GHCR과 Gitea 패키지의 익명 Pull 및 플랫폼별 digest를 확인한 후 릴리스 페이지에 실제 이미지 주소와 검증 결과를 남깁니다. 실패 시 기존 배포를 유지하고 중단 지점을 기록합니다.

## GitHub Actions와 GHCR

GitHub의 beta 브랜치에 워크플로 변경을 푸시하면 빌드만 시험합니다. 릴리스 후보 검증이 완료된 후 담당자가 beta에 포함된 커밋에 v로 시작하는 버전 태그를 푸시하면 GHCR release가 동작합니다. 예를 들어 `v0.2.0-beta.3`은 `ghcr.io/tangt64/ki2-console:0.2.0-beta.3`에 대응합니다. 태그 푸시 자체가 게시 승인 신호입니다. 자동화는 24시간 운영 증거를 자체 판정하지 않습니다.

- 버전 형식은 vX.Y.Z 또는 vX.Y.Z-alpha.N, beta.N, rc.N입니다. package.json, 차트와 웹 표시를 대조하고 Verify 검사를 통과해야 합니다.
- 대상은 기존 공개 패키지 `tangt64/ki2-console`입니다. 해당 패키지의 Manage Actions access에서 이 저장소에 쓰기 권한이 필요합니다. 최초 패키지 또는 비공개 패키지는 운영자가 공개 범위를 확인해야 합니다.
- 임시 GITHUB_TOKEN으로 Linux AMD64 이미지를 게시합니다. 기존 버전이 있거나 원격 상태를 확인할 수 없으면 중단합니다. latest와 beta 같은 이동 태그는 변경하지 않습니다.
- 별도 실행기에서 인증 없이 버전과 digest로 Pull합니다. 성공한 실행의 Summary에서 digest를 확인하세요. 게시 후 검증만 실패했다면 공개 설정을 확인하고 실패한 검증 작업만 재실행하세요. Gitea 패키지 게시와 서버 배포는 별도 절차입니다.
