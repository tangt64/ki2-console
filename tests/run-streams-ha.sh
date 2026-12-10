#!/usr/bin/env bash
# Run from the repo root after npm ci and a Linux build of dist/ki2-api.
set -euo pipefail
test -x dist/ki2-api
test -f tests/streams-haproxy.cfg
p(){ podman --cgroup-manager=cgroupfs "$@"; }
proxy=$(p run --rm --cgroups=disabled --network=none -d -v "$PWD/tests/streams-haproxy.cfg:/usr/local/etc/haproxy/haproxy.cfg:ro" docker.io/library/haproxy:3.2)
trap 'p stop -t 2 "$proxy" >/dev/null || true' EXIT
p run --rm --cgroups=disabled --network=container:$proxy -v "$PWD:/src:ro" -w /src -e KI2_GO_BINARY_TEST=/src/dist/ki2-api -e KI2_HA_TEST=1 docker.io/library/node:22-bookworm node --test tests/go-compat.test.mjs
