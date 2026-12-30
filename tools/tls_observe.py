"""Read-only TLS observations for explicitly selected Kubernetes endpoints."""
import argparse
from datetime import datetime, timezone
import ipaddress
import json
import re
import subprocess
import sys
import time
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes


def inspect_tls(ip, port, name, ca):
    address = ipaddress.ip_address(ip)
    if not 1 <= port <= 65535 or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}", name):
        raise ValueError("invalid endpoint")
    endpoint = f"[{address}]:{port}" if address.version == 6 else f"{address}:{port}"
    result = subprocess.run([
        "openssl", "s_client", "-connect", endpoint, "-servername", name,
        "-verify_hostname", name, "-verify_return_error", "-partial_chain",
        "-CAfile", str(ca.resolve(strict=True)), "-no-CApath", "-no-CAstore",
    ], input=b"", capture_output=True, check=True, timeout=8)
    start = result.stdout.index(b"-----BEGIN CERTIFICATE-----")
    cert = x509.load_pem_x509_certificate(result.stdout[start:])
    expiry = getattr(cert, "not_valid_after_utc", None)
    if expiry is None:
        expiry = cert.not_valid_after.replace(tzinfo=timezone.utc)
    return expiry, cert.fingerprint(hashes.SHA256()).hex()


def certificate_status(items, secret, expiry):
    matches = [c for c in items if c.get("spec", {}).get("secretName") == secret]
    if not secret or len(matches) != 1:
        return "unknown"
    status = matches[0].get("status", {})
    ready = any(c.get("type") == "Ready" and c.get("status") == "True"
                for c in status.get("conditions", []))
    if not ready or not status.get("notAfter"):
        return "not-ready"
    end = datetime.fromisoformat(status["notAfter"].replace("Z", "+00:00"))
    return "expiry-match" if end == expiry else "expiry-mismatch"


def observe(a):
    if not a.context or a.context.startswith("-") or a.port == 0:
        raise ValueError("invalid context or port")
    for value in (a.node, a.namespace, a.ingress, a.host):
        if value is not None and not re.fullmatch(r"[a-z0-9][a-z0-9.-]{0,252}",value):
            raise ValueError("invalid resource name")

    def read(*args):
        r = subprocess.run(["kubectl", "--context", a.context, "--request-timeout=8s",
                            "get", *args, "-o", "json"], check=True, text=True,
                           capture_output=True, timeout=12)
        return json.loads(r.stdout)

    if a.node:
        node = read("node", a.node)
        if not any(x["type"] == "InternalIP" and x["address"] == a.ip
                   for x in node["status"]["addresses"]):
            raise ValueError("not a node InternalIP")
        name, port = a.node, a.port or 10250
    else:
        if not a.namespace or not a.host:
            raise ValueError("namespace and TLS hostname required")
        name, port = a.host, a.port or 443
        ing = read("ingress", a.ingress, "-n", a.namespace)
        refs = [t.get("secretName") for t in ing["spec"].get("tls", []) if name in t.get("hosts", [])]
        if len(refs) != 1:
            raise ValueError("expected one Ingress TLS entry")
    expiry, fingerprint = inspect_tls(a.ip, port, name, a.ca)
    days = (expiry - datetime.now(timezone.utc)).days
    result = dict(context=a.context, name=name, ip=a.ip, port=port, days=days,
                  expires=expiry.isoformat(), sha256=fingerprint, status="PASS" if days >= 30 else "WARN")
    if a.previous:
        old = json.loads(a.previous.read_text(encoding="utf8"))
        if any(old.get(k) != result[k] for k in ("context", "name", "ip", "port")) or not re.fullmatch("[0-9a-f]{64}", old.get("sha256", "")):
            raise ValueError("different previous endpoint")
        result["changed"] = old["sha256"] != fingerprint
        if result["changed"]:
            result["status"] = "WARN"
    if not a.node:
        try:
            certs = read("certificates.cert-manager.io", "-n", a.namespace)
            result["certManager"] = certificate_status(certs["items"], refs[0], expiry)
        except (subprocess.SubprocessError, ValueError, KeyError):
            result["certManager"] = "unavailable"
        if result["certManager"] != "expiry-match":
            result["status"] = "WARN"
    return result


def monitor(args, count, interval):
    """Keep comparing with the initial trusted observation until explicitly restarted."""
    baseline = None
    worst = 0
    for i in range(count):
        try:
            result = observe(args)
            if not args.previous:
                if baseline is None:
                    baseline = result["sha256"]
                result["changed"] = result["sha256"] != baseline
                if result["changed"]:
                    result["status"] = "WARN"
        except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as error:
            result = {"status": "FAIL", "reason": type(error).__name__}
        result["observedAt"] = datetime.now(timezone.utc).isoformat()
        print(json.dumps(result, indent=2 if count == 1 else None), flush=True)
        if result["status"] == "FAIL":
            worst = 1
        elif result["status"] == "WARN" and worst == 0:
            worst = 2
        if i + 1 < count:
            time.sleep(interval)
    return worst


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--context", required=True)
    p.add_argument("--ip", required=True)
    p.add_argument("--port", type=int)
    p.add_argument("--ca", type=Path, required=True)
    p.add_argument("--previous", type=Path)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--node")
    group.add_argument("--ingress")
    p.add_argument("--namespace")
    p.add_argument("--host")
    p.add_argument("--count", type=int, default=1, help="1 to 10000 observations")
    p.add_argument("--interval", type=int, default=60, help="seconds between observations")
    args = p.parse_args()
    if not 1 <= args.count <= 10000 or not 5 <= args.interval <= 86400:
        p.error("count must be 1..10000 and interval must be 5..86400")
    sys.exit(monitor(args, args.count, args.interval))
