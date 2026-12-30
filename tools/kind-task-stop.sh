#!/usr/bin/env bash
# Run against a local kind context with a dedicated, short-lived test account.
set -euo pipefail
cd "$(dirname "$0")/.."
context=$(kubectl config current-context)
[[ "$context" == kind-* ]] || exit 2
k(){ kubectl --context "$context" "$@"; }
export KI2_TEST_API KI2_TEST_CA KI2_TEST_NS KI2_TEST_EDITOR
KI2_TEST_API=$(k config view --minify -o jsonpath='{.clusters[0].cluster.server}')
[[ "$KI2_TEST_API" =~ ^https://127\.0\.0\.1:[0-9]+$ ]] || exit 2
KI2_TEST_CA=$(k config view --minify --flatten -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')
KI2_TEST_NS="ki2-stop-$(date +%s)-$RANDOM"
n="$KI2_TEST_NS"
k create namespace "$n"
trap 'k delete namespace "$n" --timeout=120s' EXIT
k -n "$n" create serviceaccount installer
k -n "$n" create role installer --resource=configmaps --verb=get,list,watch,create,update,patch,delete
k -n "$n" create rolebinding installer --role=installer --serviceaccount="$n:installer"
KI2_TEST_EDITOR=$(k -n "$n" create token installer --duration=10m)
go test -buildvcs=false -tags kindintegration -count=1 -timeout=120s -v -run '^TestKindStopBatch$' ./cmd/api
k -n "$n" get configmaps
[[ $(k -n "$n" get cm first-settings -o jsonpath='{.data.message}') == "first only" ]]
[[ -z $(k -n "$n" get cm second-settings --ignore-not-found -o name) ]]
[[ $(k -n "$n" get cm -l owner=helm,status=deployed -o name) == configmap/sh.helm.release.v1.first.v1 ]]
[[ -z $(k -n "$n" get cm -l owner=helm,name=second -o name) ]]
echo 'PASS first deployed, second absent'
