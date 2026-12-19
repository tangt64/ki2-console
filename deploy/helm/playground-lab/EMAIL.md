# Playground 이메일 초대

독립 설치형 Playground는 `$KI2_RUN/auth/mail.json`에서 발송 방식을 선택한다. 기존 smtp.json은 mail.json이 없을 때만 사용한다. 둘 다 없으면 기존 브라우저 발급 방식을 유지한다.

| provider | 설정 |
|---|---|
| smtp | 아래 예시와 같이 서버, 포트, TLS, 계정 지정 |
| webhook | HTTPS 수신 서버 URL 및 선택적 Bearer 토큰 파일 |
| disabled | 신규 신청·자동 발송 중지. 관리자 직접 발급 코드는 사용 가능 |
| internal-api | 내부 Unix 소켓과 전용 API 키 파일 |

```json
{"provider":"disabled"}
```

```json
{"provider":"webhook","url":"https://mail.example.org/invite","tokenFile":"/run/secrets/mail-token"}
```

Webhook은 POST JSON으로 template, to, code, requestId, expiresIn, loginUrl을 전송한다. 수신 서버에서 requestId로 중복을 차단하고 본문을 기록하지 않는다. 2xx만 성공 처리하고 리디렉션은 따라가지 않는다.

```json
{"provider":"internal-api","socket":"/run/internal-api/mail.sock","tokenFile":"/run/secrets/mail-api-key"}
```

내부 API 연동 시 발송 서비스의 auth/mail.json에만 위 설정을 둔다. 공통 메일 API는 전용 키로 인증한 POST /v1/mail/send 요청만 처리한다. playground-invite 양식에 수신자 1명과 코드 및 요청 식별자를 받는다. SMTP 인증 정보는 발송 서버에서만 관리한다.

### SMTP 예시

 서비스 계정만 읽을 수 있게 0600 권한으로 마운트한다. 저장소나 이미지에 인증 정보를 넣지 않는다.

```json
{
  "provider": "smtp",
  "host": "smtp.example.org",
  "port": 587,
  "mode": "starttls",
  "from": "playground@example.org",
  "user": "smtp-user",
  "password": "<SMTP 앱 비밀번호>"
}
```

- `KI2_ORIGIN`은 브라우저에서 접속할 공개 HTTPS 주소로 설정한다. 암시적 TLS는 `ssl`과 465 포트를 사용한다. `loopback`은 인증 없는 로컬 시험 전용이다.
- 설정 파일이 없으면 기존 브라우저 발급 방식을 유지한다. 이메일 신청 후 발송 오류가 발생하면 관리자가 설정을 확인하고 재발급한다.
- 관리자는 /admin에서 신청 번호를 대조한 뒤 승인한다. 발송 간격은 60초이며 실패를 포함해 신청당 4회까지 시도한다. 재발급을 시작하면 이전 코드는 즉시 폐기한다.
- 사용자는 다른 기기에서도 직접 실습하기에 코드를 입력할 수 있다. 코드는 발급 후 15분간 한 번만 유효하다. 신청은 기본 1시간 유지하며 마지막 코드의 유효기간까지 연장한다. 주소는 SQLite에 보관하며 로그인, 거절, 회수 또는 만료 신청 정리 시 삭제한다.
- 이 디렉터리에서 `python -m unittest test_invite_mail`과 `node check_mail.cjs`로 검증한다. 브라우저 시험에는 Playwright와 Chromium 또는 CHANNEL=msedge가 필요하다. 시험용 SMTP와 웹 서버는 루프백에서만 실행된다.
