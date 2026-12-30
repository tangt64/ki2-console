#!/usr/bin/env bash
# Build the standalone application from pre-cached Go modules and npm ci --offline.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out=${1:?Specify a new absolute output directory}
[[ "$out" = /* ]] || exit 2
h=${HELM:-helm}
chart=deploy/helm/ki2-console
version=$(awk '/^version:/{print $2}' "$chart/Chart.yaml")
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+[-.a-zA-Z0-9]*$ ]]
tag=$version
if [[ -n ${KI2_BUILD_ID:-} ]]; then
  [[ $KI2_BUILD_ID =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$ ]] || { echo 'Invalid KI2_BUILD_ID' >&2; exit 2; }
  tag="$version-$KI2_BUILD_ID"
fi
[[ ${#tag} -le 128 ]] || exit 2
image=localhost/ki2-console-offline:$tag
if podman image exists "$image"; then echo "Existing image: $image" >&2; exit 1; fi
mkdir "$out"
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
export GOPROXY=off CGO_ENABLED=0
mkdir -p "$root"/{usr/local/bin,etc/ssl/certs,app/{server,web,node_modules/@xterm/xterm,node_modules/@novnc}}
for bin in api operator; do
 go build -buildvcs=false -mod=readonly -trimpath -o "$root/usr/local/bin/ki2-$bin" "./cmd/$bin"
done
cp -L "${CA_BUNDLE:-/etc/ssl/certs/ca-certificates.crt}" "$root/etc/ssl/certs/ca-certificates.crt"
cp web/{live.html,live.js,yaml-editor.js,yaml-editor.css,vnc.js} "$root/app/web/"
cp -r server/catalog "$root/app/server/"
mkdir -p "$root/app/server/catalog/vm-schedule/templates"
cp "$chart/templates/snapshot-schedules.yaml" "$root/app/server/catalog/vm-schedule/templates/"
cp -r node_modules/@xterm/xterm/{lib,css,LICENSE} "$root/app/node_modules/@xterm/xterm/"
cp -r node_modules/@novnc/novnc "$root/app/node_modules/@novnc/"
if find "$root" -type l -print -quit | grep -q .; then echo "Unexpected symlink" >&2; exit 1; fi
chmod -R a+rX "$root"
"$h" lint "$chart"
"$h" package "$chart" -d "$out"
tar -C "$root" -cf - app usr etc | podman import --change 'WORKDIR /app' --change 'ENV BIND=0.0.0.0' --change 'USER 1000:1000' --change 'CMD ["/usr/local/bin/ki2-api"]' - "$image"
podman save --format oci-archive -o "$out/console.oci" "$image"
printf 'image: %s\nauth:\n  imagePullPolicy: Never\n' "$image" >"$out/offline.yaml"
"$h" template check "$out"/*.tgz -f "$out/offline.yaml" --set auth.existingSecret=admin --set auth.publicOrigin=https://check.invalid | grep -F 'imagePullPolicy: Never' >/dev/null
helpers=(account_snapshot.py console_recovery.py postgres_recovery.py preflight.py helm_transition.py maintenance.py maintenance.html tls_observe.py)
cp INSTALL.md OPERATIONS.md "$out/"
for helper in "${helpers[@]}"; do cp "tools/$helper" "$out/"; done
(cd "$out"; sha256sum console.oci *.tgz offline.yaml INSTALL.md OPERATIONS.md "${helpers[@]}" >SHA256SUMS; sha256sum -c SHA256SUMS)
