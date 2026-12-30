#!/usr/bin/env bash
# Run from the repository root with Go, Node 24, Playwright and openssl installed.
set -euo pipefail
umask 077
work=$(mktemp -d)
issuer=
cleanup() {
  if [[ -n "$issuer" ]]; then
    kill "$issuer" 2>/dev/null || true
    wait "$issuer" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cp tests/oidc/provider.mjs "$work/"
npm install --ignore-scripts --no-audit --no-fund --prefix "$work" oidc-provider@9.16.2
MSYS2_ARG_CONV_EXCL='/CN=' openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1'   -addext 'subjectAltName=IP:127.0.0.1' -out "$work/cert.pem" -keyout "$work/key.pem" 2>"$work/tls.log"
export KI2_TEST_BROWSER_OIDC_CONFIG="$(cd "$work" && node -p 'process.cwd()')/config.json"
export KI2_TEST_BROWSER_OIDC_DRIVER="$(node -p 'process.cwd()')/tests/oidc/driver.cjs"
(
 cd "$work"
 node -e 'require("fs").writeFileSync("config.json",JSON.stringify({Issuer:"https://127.0.0.1:18898",ClientID:"console",ClientSecret:require("crypto").randomBytes(32).toString("hex"),CAFile:process.cwd()+"/cert.pem"}))'
 exec node provider.mjs
) &
issuer=$!
for i in {1..30}; do
  kill -0 "$issuer"
  if curl -fsS --cacert "$work/cert.pem" --max-time 2 https://127.0.0.1:18898/.well-known/openid-configuration >/dev/null 2>&1; then
    go test ./cmd/api -run '^TestBrowserOIDCProvider$' -count=1 -v
    exit 0
  fi
  sleep 1
done
echo 'OIDC provider did not start' >&2
exit 1
