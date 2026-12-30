"""Loopback-only maintenance UI for an explicitly selected cluster and offline state."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import threading
import time

from preflight import diagnose, support_report
from console_recovery import backup, restore

PAGE = Path(__file__).with_name("maintenance.html").read_bytes()


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def log_message(self, *args):
        pass

    def reply(self, code, value):
        html = isinstance(value, bytes)
        raw = value if html else json.dumps(value).encode()
        self.send_response(code)
        self.send_header("Content-Type", ("text/html" if html else "application/json")+"; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/" and self.headers.get("Host") == self.server.host:
            self.reply(200, PAGE)
        else:
            self.reply(404, {})

    def do_POST(self):
        server = self.server
        if (self.path != "/operation" or self.headers.get("Host") != server.host
                or self.headers.get("Origin") != "http://"+server.host
                or self.headers.get_content_type() != "application/json"
                or not secrets.compare_digest(self.headers.get("Authorization","").encode(),server.auth)
                or time.monotonic() >= server.deadline):
            return self.reply(403, {"error":"관리 코드 또는 유효 시간을 확인하세요."})
        try:
            size = int(self.headers.get("Content-Length","0"))
            if not 0 < size <= 512:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            op = data["action"]
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {})
        cfg = server.cfg
        if not server.lock.acquire(False):
            return self.reply(409, {"error":"이미 작업이 진행 중입니다."})
        try:
            if op == "status":
                return self.reply(200, dict(context=cfg.context, namespace=cfg.namespace,
                    state=str(cfg.state or ""), bundle=str(cfg.bundle or ""),
                    output=str(cfg.output or ""), storage=cfg.storage_class or "기본"))
            if op == "diagnose":
                checks = diagnose(cfg.context, cfg.namespace, cfg.storage_class)
                return self.reply(200, {"checks": checks, "support": support_report(checks)})
            if not (cfg.key and cfg.bundle and data.get("confirm")==op and data.get("offline") is True):
                return self.reply(400, {"error":"오프라인 상태와 작업명을 확인하세요."})
            if op == "backup" and cfg.state:
                backup(cfg.state,cfg.bundle,cfg.key,cfg.values)
                return self.reply(200, {"message":"암호화 백업을 저장했습니다."})
            if op == "restore" and cfg.output:
                restore(cfg.bundle,cfg.output,cfg.key)
                return self.reply(200, {"message":"새 경로에 복원했습니다. 소유권과 설정을 확인한 후 전환하세요."})
            return self.reply(400, {"error":"시작 설정에서 허용되지 않은 작업입니다."})
        except FileExistsError:
            return self.reply(409, {"error":"대상이 존재합니다. 새 경로를 지정해 다시 시작하세요."})
        except Exception:
            return self.reply(422, {"error":"작업 실패 · 파일 권한, 무결성, 키와 설치 상태를 확인하세요."})
        finally:
            server.lock.release()


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", required=True)
    parser.add_argument("--namespace", default="ki2-system")
    parser.add_argument("--storage-class")
    parser.add_argument("--port", type=int, default=19896)
    for name in ["state","bundle","key","output","values"]:
        parser.add_argument("--"+name,type=Path)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1",args.port),Handler) as server:
        server.cfg = args
        server.lock = threading.Lock()
        server.host = "127.0.0.1:"+str(server.server_port)
        token = secrets.token_urlsafe(32)
        server.auth = ("Bearer "+token).encode()
        server.deadline = time.monotonic()+900
        print("http://"+server.host, "15 min", token,flush=True)
        server.timeout = 1
        server.daemon_threads = False
        while time.monotonic()<server.deadline:
            server.handle_request()
