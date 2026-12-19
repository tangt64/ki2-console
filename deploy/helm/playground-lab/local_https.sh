#!/usr/bin/env bash
# One-shot local kind test only. Supply a private parent directory and two unused UIDs.
set -euo pipefail
cd "$(dirname "$0")"
: "${KI2_RUN:?}" "${KI2_LAB_UID:?}" "${KUBECONFIG:?}"
test "$(kubectl config current-context)" = kind-ki2-guard4
export KI2_REAL_PODS=1 KI2_ORIGIN=https://127.0.0.1:19895 KI2_EDGE_GID=60541 KI2_BROKER_GID=60542 KI2_POOL=1
test -f ../playground-session/Chart.yaml
python3 -c 'import full;full.host()'
d=$(dirname "$KI2_RUN")
[[ "$d" = /tmp/ki2-guard4 && "$KI2_RUN" = "$d/run" && ! -L "$d" && -O "$d" && ! -e "$d/ca.key" ]]
umask 077
chmod 711 "$d"
r=$KI2_RUN;mkdir "$r";chmod 711 "$r"
mkdir "$r"/{auth,ipc,home,app}
chown 60541:60541 "$r/auth";chown 60542:60542 "$r/home";chown 60542:60541 "$r/ipc";chmod 2710 "$r/ipc"
openssl req -new -newkey rsa:2048 -nodes -x509 -days 2 -subj /CN=KI2-Local-CA -keyout "$d/ca.key" -out "$d/ca.crt" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj /CN=localhost -keyout "$r/tls.key" -out "$d/tls.csr" 2>/dev/null
printf 'subjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' >"$d/ext"
openssl x509 -req -in "$d/tls.csr" -CA "$d/ca.crt" -CAkey "$d/ca.key" -CAcreateserial -out "$r/tls.crt" -days 2 -extfile "$d/ext"
chown 60541:60541 "$r/tls."*
python3 build_tour.py
cp guard_gateway.py public_https.py admin_web.py invite_mail.py admin.html invite.py invite_admin.py welcome.html tour.html "$r/app";chmod 644 "$r/app/"*.html;chmod 755 "$r/app";chmod 644 "$r/app/"*.py

users=(a b c d e)
for user in "${users[@]}";do
  setpriv --reuid=60541 --regid=60541 --clear-groups --no-new-privs python3 invite.py "$user" "$r/auth/$user" --ttl 900
done
python3 - <<'PY'
import os,json
from pathlib import Path
r=Path(os.environ['KI2_RUN'])
(r/'codes').write_text(json.dumps({u:(r/'auth'/u).read_text().strip() for u in 'abcde'}))
for u in 'abcde':(r/'auth'/u).unlink()
PY
r=$KI2_RUN
umask 077
python3 -u pool_control.py > "$r/pool.log" 2>&1 & pool=$!
setpriv --reuid=60542 --regid=60542 --clear-groups --no-new-privs env -i PATH=/usr/bin:/bin HOME="$r/home" KI2_RUN="$r" KI2_REAL_PODS=1 KI2_LAB_CAPACITY="${KI2_LAB_CAPACITY:-2}" KI2_ORIGIN="$KI2_ORIGIN" python3 -u public_broker.py >"$r/broker.log" 2>&1 & bro=$!
setpriv --reuid=60541 --regid=60541 --clear-groups --no-new-privs env -i PATH=/usr/bin:/bin KI2_RUN="$r" KI2_ORIGIN="$KI2_ORIGIN" python3 -u "$r/app/public_https.py" >"$r/edge.log" 2>&1 & edge=$!
echo "$pool $bro $edge" > "$r/pids"
trap 'kill "$edge" "$bro" "$pool" 2>/dev/null || true' EXIT
wait -n
