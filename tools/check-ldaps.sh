#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
td=$(mktemp -d)
trap 'if [ -n "${cid:-}" ];then podman rm -f "$cid" >/dev/null;fi; rm -rf -- "$td"' EXIT
mkdir "$td/tls"
openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=localhost -addext 'subjectAltName=IP:127.0.0.1,DNS:localhost' -days 1 -keyout "$td/tls/ldap.key" -out "$td/tls/ldap.crt" 2>/dev/null
cp "$td/tls/ldap.crt" "$td/ca.crt"
cp "$td/ca.crt" "$td/tls/ca.crt"
export LDAP_ADMIN_PASSWORD=$(openssl rand -hex 18)
openssl rand -hex 18 >"$td/fixture.pass"
cid=$(podman run -d --pull never -p 127.0.0.1::636 -e LDAP_DOMAIN=example.org -e LDAP_ADMIN_PASSWORD -e LDAP_TLS_VERIFY_CLIENT=never -v "$td/tls:/container/service/slapd/assets/certs:Z" docker.io/osixia/openldap:1.5.0 --copy-service)
for i in {1..45};do
 if podman exec "$cid" ldapwhoami -x -H ldap://localhost -D cn=admin,dc=example,dc=org -w "$LDAP_ADMIN_PASSWORD" >/dev/null 2>&1;then break;fi
 sleep 1
done
podman exec -i "$cid" ldapadd -x -H ldap://localhost -D cn=admin,dc=example,dc=org -w "$LDAP_ADMIN_PASSWORD" <<LDIF
dn: uid=reader,dc=example,dc=org
objectClass: inetOrgPerson
cn: reader
sn: reader
uid: reader
userPassword: $(cat "$td/fixture.pass")
LDIF
addr=$(podman port "$cid" 636/tcp)
for n in {1..45};do
 if openssl s_client -connect "$addr" -CAfile "$td/ca.crt" -verify_ip 127.0.0.1 -verify_return_error </dev/null >/dev/null 2>&1;then break;fi
 sleep 1
done
openssl s_client -connect "$addr" -CAfile "$td/ca.crt" -verify_ip 127.0.0.1 </dev/null 2>&1 |grep -Ei 'verify return|error|subject=|issuer=' || true
podman exec "$cid" ldapsearch -LLL -x -H ldap://localhost -D uid=reader,dc=example,dc=org -w "$(cat "$td/fixture.pass")" -b uid=reader,dc=example,dc=org -s base entryUUID |grep -c entryUUID
printf '{"LDAPURL":"ldaps://%s","LDAPBaseDN":"dc=example,dc=org","CAFile":"%s/ca.crt"}' "$addr" "$td" >"$td/fixture"
export GOTOOLCHAIN=${GOTOOLCHAIN:-auto} GOPROXY=off CGO_ENABLED=0 KI2_LDAP_TEST_CFG="$td/fixture"
go test ./cmd/api -count=1 -v -run 'Test(LDAPSIntegration|ExternalLogin|ConsoleTOTP|LocalGroupGateway|AccountPolicy|ScopedStreamRevocation|LogAccess|MonitorScope)'