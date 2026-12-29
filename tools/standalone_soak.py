"""24h standalone smoke test for an isolated kind cluster. No automatic retries."""
import argparse
import http.client
import json
import os
from pathlib import Path
import selectors
import subprocess
import sys
import time
import urllib.parse


def status(pod, pvc, pin):
    container = next(c for c in pod["status"]["containerStatuses"] if c["name"] == "console")
    last = container.get("lastState", {}).get("terminated", {})
    sample = dict(uid=pod["metadata"]["uid"], image=container["imageID"], pvc=pvc,
                  ready=container["ready"], restarts=container["restartCount"],
                  termination={k: last[k] for k in ("reason", "exitCode", "finishedAt") if k in last})
    faults = [key + "-changed" for key in ("uid", "image", "pvc") if sample[key] != pin[key]]
    if sample["restarts"]:
        faults.append("restarted")
    if not sample["ready"]:
        faults.append("not-ready")
    return sample, faults


def request(port, path, expected, data=None, cookie=""):
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
    try:
        client.request("POST" if data else "GET", path,
                       urllib.parse.urlencode(data) if data else None,
                       {"Origin": f"http://127.0.0.1:{port}", "Cookie": cookie,
                        "Content-Type": "application/x-www-form-urlencoded"})
        response = client.getresponse()
        body = response.read()
        if response.status != expected:
            raise RuntimeError("http-" + str(response.status))
        return (response.getheader("Set-Cookie") or "").split(";")[0], body
    finally:
        client.close()


def check_http(cmd, port, accounts, row):
    row["stage"] = "port-forward"
    with subprocess.Popen(cmd + ["port-forward", "--address", "127.0.0.1", "svc/ki2-web",
                                 f"{port}:8080"], stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as proc:
        try:
            with selectors.DefaultSelector() as sel:
                sel.register(proc.stdout, selectors.EVENT_READ)
                if not sel.select(timeout=12) or not proc.stdout.readline().startswith(b"Forwarding"):
                    raise RuntimeError("forward-unavailable")
            for name, expected in (("admin", 200), ("b7reader", 403)):
                row["stage"] = name + "-login"
                cookie, _ = request(port, "/login", 303, dict(username=name, password=accounts[name]))
                if not cookie:
                    raise RuntimeError("no-cookie")
                try:
                    row["stage"] = name + "-console"
                    request(port, "/console/", 200, cookie=cookie)
                    row["stage"] = name + "-accounts"
                    _, body = request(port, "/console/accounts", expected, cookie=cookie)
                    if expected == 200 and b'b7reader' not in body:
                        raise RuntimeError("reader-missing")
                finally:
                    failed = sys.exc_info()[0] is not None
                    try:
                        request(port, "/logout", 303, dict(logout="1"), cookie)
                    except Exception as exc:
                        row["logout_error"] = type(exc).__name__
                        if not failed:
                            row["stage"] = name + "-logout"
                            raise
            row["stage"] = "complete"
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    proc.kill()


def probe(cmd, port, accounts, pin):
    row = {"stage": "pod", "faults": []}

    def get(*args):
        return subprocess.check_output(cmd + ["--request-timeout=10s", "get", *args],
                                       stderr=subprocess.DEVNULL, text=True, timeout=15).strip()
    try:
        pods = json.loads(get("pods", "-l", "app=ki2-web", "-o", "json"))["items"]
        if len(pods) != 1:
            raise RuntimeError("pod-count")
        row["stage"] = "pvc"
        pvc = get("pvc", "ki2-web-auth", "-o", "jsonpath={.metadata.uid}")
        row["stage"] = "container"
        state, faults = status(pods[0], pvc, pin)
        row.update(state, faults=faults)
        # Never pass credentials to a changed workload. Keep testing a restarted
        # instance of the pinned Pod, but never turn that sample into a pass.
        if state["ready"] and not any(f.endswith("-changed") for f in faults):
            check_http(cmd, port, accounts, row)
    except Exception as exc:
        row["faults"].append(str(exc) if type(exc) is RuntimeError else type(exc).__name__)
    return row


def run(check, log, count=1441):
    start = time.monotonic()
    previous = None
    errors = 0
    for i in range(count):
        delay = start + 60 * i - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        now, ts = time.monotonic(), time.time()
        if i == 0:
            start, first = now, ts
        if i == count - 1 and ts - first < 60 * i:
            time.sleep(min(1, first + 60 * i - ts))
            now, ts = time.monotonic(), time.time()
        row = check()
        if previous is not None and not 45 <= ts - previous <= 90:
            row["faults"].append("sampling-gap")
        if i == count - 1 and ts - first < 60 * i:
            row["faults"].append("short-run")
        previous = ts
        error = ",".join(row["faults"])
        errors += bool(error)
        row.update(index=i, ts=ts, elapsed=now-start, latency=round(time.monotonic()-now, 3),
                   error=error, errors=errors)
        print(json.dumps(row), file=log, flush=True)
    return int(errors != 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", required=True)
    parser.add_argument("--state", type=Path, required=True)
    parser.add_argument("--port", type=int, default=18977)
    parser.add_argument("--cgroup", type=Path, help="optional cgroup v2 directory of the kind node")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if not args.context.startswith("kind-") or not 1024 <= args.port <= 65535:
        parser.error("use a dedicated kind context and a non-privileged port")
    os.umask(0o077)
    credentials = args.state / "credentials.json"
    if credentials.stat().st_mode & 0o077:
        parser.error("credentials.json must be private")
    accounts = json.loads(credentials.read_text())
    pin = json.loads((args.state / "pinned.json").read_text())
    cmd = ["kubectl", "--context", args.context, "-n", "fresh"]

    def check():
        row = probe(cmd, args.port, accounts, pin)
        if args.cgroup:
            try:
                row["memory_events"] = dict(line.split() for line in
                                             (args.cgroup / "memory.events").read_text().splitlines())
                row["memory_bytes"] = int((args.cgroup / "memory.current").read_text())
                row["host_kib"] = {key[:-1]: int(value) for key, value, *_ in
                                    (line.split() for line in Path("/proc/meminfo").read_text().splitlines())
                                    if key in ("MemAvailable:", "SwapFree:")}
                row["pressure"] = {key: Path("/proc/pressure", key).read_text().splitlines()[0]
                                   for key in ("io", "memory", "cpu")}
            except (OSError, ValueError, IndexError):
                row["faults"].append("pressure-metrics")
        return row
    if args.once:
        return run(check, sys.stdout, 1)
    with (args.state / "soak.jsonl").open("x") as log:
        return run(check, log)


if __name__ == "__main__":
    sys.exit(main())
