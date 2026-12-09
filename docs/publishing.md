# v0.1.0-alpha.3 게시 체크리스트

현재 단계는 로컬 후보 준비입니다. 릴리스 이름은 KI² Console v0.1.0-alpha.3이며 정식 최신 버전으로 표시하지 않습니다. [릴리스 본문](releases/v0.1.0-alpha.3.md)을 사용합니다.

- 비공개 Gitea의 origin/alpha에는 release/gitea-alpha, 공개 GitHub의 github/main에는 release/github-alpha만 대응합니다.
- 두 대상의 초기 커밋과 공개 범위가 다릅니다. 한쪽 이력을 다른 쪽으로 강제 푸시하거나 모든 브랜치와 태그를 일괄 전송하지 않습니다.
- 두 후보의 이슈 KI2-01~08은 같은 순서입니다. 자동으로 서로 동기화되지 않습니다.
- 업로드 전에 Apache-2.0 공개 권한, 의존성 NOTICE, 전체 이력의 비밀 검사, 운영 주소와 시험 결과를 검토합니다.
- 각 후보가 최신 기본 브랜치를 포함하는지 확인합니다. 대상 브랜치에 변경이 있으면 해당 후보를 다시 준비합니다. 보호 규칙이 적용되면 별도 리뷰 브랜치와 PR을 사용합니다.

```sh
git fetch --no-tags origin
git fetch --no-tags github
git merge-base --is-ancestor origin/alpha release/gitea-alpha
git merge-base --is-ancestor github/main release/github-alpha
git push --dry-run origin release/gitea-alpha:alpha
git push --dry-run github release/github-alpha:main
```

승인 후에만 대상별로 위 push 명령에서 --dry-run을 제거합니다. 각 호스팅 서비스에서 해당 후보 커밋을 대상으로 태그 v0.1.0-alpha.3을 개별 생성하고 Pre-release로 표시합니다. 동일한 이름이 서로 다른 커밋을 가리키므로 단일 로컬 태그를 공유하지 않습니다. 소스 묶음은 해당 대상용만 첨부합니다. 공개용에는 비공개 저장소 URL, 내부 검토 문서 또는 비공개 Git 이력을 포함하지 않습니다.
