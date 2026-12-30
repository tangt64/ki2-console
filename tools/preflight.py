"""Read-only Kubernetes checks. Requires kubectl and an explicit context."""
import argparse
import json
import subprocess
import sys
import urllib.parse

RBAC_RESOURCES = ["deployments.apps","services","secrets","serviceaccounts","roles.rbac.authorization.k8s.io","rolebindings.rbac.authorization.k8s.io","persistentvolumeclaims"]
CHECKS = ("TLS", "Kubernetes", "API", *("RBAC " + r for r in RBAC_RESOURCES),
          "Nodes", "DNS", "CNI", "StorageClass", "CSI", "Metrics")


def support_report(rows):
    """Export only constant check names and status codes, never raw diagnostics."""
    results = dict.fromkeys(CHECKS, "NOT_RUN")
    for row in rows:
        name = row.get("name")
        if isinstance(name, str) and name in results:
            status = row.get("status")
            results[name] = status if status in ("PASS", "WARN", "FAIL") else "UNKNOWN"
    return {"schema": "ki2.preflight.v1", "checks": results,
            "counts": {code: list(results.values()).count(code)
                       for code in ("PASS", "WARN", "FAIL", "NOT_RUN", "UNKNOWN")}}


def diagnose(context, namespace, storage):
    checks = []
    def check(name, ok, message, required=True):
        checks.append(dict(name=name, status="PASS" if ok else "FAIL" if required else "WARN", detail=message))

    def run(*args):
        result = subprocess.run(["kubectl", "--context", context, "--request-timeout=8s", *args],
                                capture_output=True, text=True, timeout=15, check=True)
        return result.stdout.strip()

    def probe(name, test, required=False):
        try:
            ok, message = test()
            check(name, ok, message, required)
        except (subprocess.SubprocessError, OSError, KeyError, ValueError, TypeError, IndexError, AttributeError):
            check(name, False, "확인 불가 · 연결, API 지원 및 조회 권한 확인", required)

    def items(resource, *args):
        return json.loads(run("get", resource, *args, "-o", "json"))["items"]

    def tls():
        cfg = json.loads(run("config", "view", "--minify", "-o", "json"))["clusters"][0]["cluster"]
        return (urllib.parse.urlsplit(cfg["server"]).scheme == "https" and
                not cfg.get("insecure-skip-tls-verify"), "API HTTPS 및 인증서 검증 설정 확인")
    probe("TLS", tls, True)
    if checks[-1]["status"] != "PASS":
        return checks
    probe("Kubernetes", lambda: (True, json.loads(run("get","--raw=/version"))["gitVersion"]), True)
    probe("API", lambda: (run("get","--raw=/readyz") == "ok", "API readyz 확인"))
    for resource in RBAC_RESOURCES:
        probe("RBAC "+resource, lambda: (run("auth","can-i","create",resource,"-n",namespace)=="yes",namespace+" 생성 권한"), True)

    def ready():
        rows = items("nodes")
        n = sum(not x["spec"].get("unschedulable") and any(c["type"]=="Ready" and c["status"]=="True"
                for c in x["status"]["conditions"]) for x in rows)
        return n > 0, f"Ready · cordon 제외 {n}/{len(rows)}"
    probe("Nodes", ready)
    def dns():
        pods = items("pods","-n","kube-system","-l","k8s-app=kube-dns")
        return any(any(c["type"]=="Ready" and c["status"]=="True" for c in p["status"].get("conditions",[]))
                   for p in pods), "kube-dns 레이블 Pod Ready 확인"
    probe("DNS", dns)
    def cni():
        ds = items("daemonsets","-n","kube-system")
        plugins = [d for d in ds if any(n in d["metadata"]["name"] for n in ("kindnet","cilium","calico-node","flannel","antrea-agent","weave-net","aws-node"))]
        return bool(plugins) and all(x["status"].get("numberReady",0)==x["status"]["desiredNumberScheduled"]>0 for x in plugins), ", ".join(x["metadata"]["name"] for x in plugins) or "CNI 수동 확인"
    probe("CNI", cni)
    def classes():
        rows = [x["metadata"] for x in items("storageclasses")]
        found = [r["name"] for r in rows if (r["name"]==storage if storage else r.get("annotations",{}).get("storageclass.kubernetes.io/is-default-class")=="true")]
        return len(found)==1, ", ".join(found) or "지정 또는 기본 StorageClass 없음"
    probe("StorageClass", classes, bool(storage))
    probe("CSI", lambda: (bool(items("csidrivers")), "CSI 드라이버 등록 여부 · 로컬 프로비저너는 예외"))
    probe("Metrics", lambda: (bool(json.loads(run("get","--raw=/apis/metrics.k8s.io/v1beta1/nodes"))["items"]), "노드 메트릭 확인"))
    return checks

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", required=True)
    parser.add_argument("--namespace", default="ki2-system")
    parser.add_argument("--storage-class")
    parser.add_argument("--support", action="store_true",
                        help="Only emit fixed check names, status codes and totals")
    a = parser.parse_args()
    report = diagnose(a.context, a.namespace, a.storage_class)
    print(json.dumps(support_report(report) if a.support else report, ensure_ascii=False, indent=2))
    sys.exit(int(any(r["status"]=="FAIL" for r in report)))
