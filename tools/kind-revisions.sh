#!/usr/bin/env bash
# Local integration test. Requires a running kind context and cached Go dependencies.
set -euo pipefail
cd "$(dirname "$0")/.."
context=$(kubectl config current-context)
[[ "$context" == kind-* ]] || exit 2
k(){ kubectl --context "$context" "$@"; }
export KI2_TEST_API KI2_TEST_CA KI2_TEST_NS KI2_TEST_EDITOR KI2_TEST_READER
KI2_TEST_API=$(k config view --minify -o jsonpath='{.clusters[0].cluster.server}')
[[ "$KI2_TEST_API" =~ ^https://127\.0\.0\.1:[0-9]+$ ]] || exit 2
KI2_TEST_CA=$(k config view --minify --flatten -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')
KI2_TEST_NS="ki2-journal-$(date +%s)-$RANDOM"
n="$KI2_TEST_NS"
k create namespace "$n"
trap 'k delete namespace "$n" --timeout=120s' EXIT
for role in reader editor; do
  k -n "$n" create serviceaccount "$role"
  verbs=get
  if [[ "$role" == editor ]];then verbs=get,create,update;fi
  k -n "$n" create role "$role" --resource=deployments.apps,replicasets.apps,statefulsets.apps,daemonsets.apps,cronjobs.batch,services,ingresses.networking.k8s.io,networkpolicies.networking.k8s.io --verb="$verbs"
  k -n "$n" create rolebinding "$role" --role="$role" --serviceaccount="$n:$role"
done
k -n "$n" create role impact --resource=services,ingresses.networking.k8s.io --verb=list
k -n "$n" create role preview --resource=services --verb=delete --resource-name=services
for extra in impact preview;do
  k -n "$n" create rolebinding "$extra" --role="$extra" --serviceaccount="$n:editor"
done
KI2_TEST_EDITOR=$(k -n "$n" create token editor --duration=10m)
KI2_TEST_READER=$(k -n "$n" create token reader --duration=10m)
go test -buildvcs=false -tags kindintegration -count=1 -timeout=120s -v -run '^TestKindRevisionMatrix$' ./cmd/api
