"""Non-root broker. No host Kubernetes identity or arbitrary host API proxy."""
import contextlib, os, threading, socketserver
from pathlib import Path
import full, pool_control, session

class Proxy:
    proc=None
    def __init__(self,owner):self.owner=owner
    def handle(self,body):return pool_control.request(self.owner,'practice',body=body)

# Bound concurrent cold starts without holding the Unix socket while queued.
startup_slots=threading.BoundedSemaphore(min(3,full.capacity))

class Visitor(full.Lab):
    def reconcile_service(self,name):
        pool_control.request(self.owner,'service-clean',name=name)

    def start(self):
        with self.lock:
            try:
                while not startup_slots.acquire(timeout=1):
                    if self.end<=full.time.time()+30 or full.stop.exists():
                        raise PermissionError()
                try:
                    if self.end<=full.time.time()+30 or full.stop.exists():
                        raise PermissionError()
                    cfg=pool_control.request(self.owner,'start',end=self.end)['visitor']
                finally:
                    startup_slots.release()
                self.ctx=contextlib.ExitStack()
                self.file=session.private_config(self.ctx,cfg)
                self.pod=Proxy(self.owner) if full.real_pods else None
                self.state='ready'
            except Exception as e:
                print('lease unavailable',type(e).__name__,flush=True)
                self.state='failed'
                self.end=0

    def close(self):
        with self.lock:
            if self.ctx:self.ctx.close()
            try:pool_control.request(self.owner,'close')
            except (PermissionError,OSError):pass

class Handler(full.Handler):
    check_host_pool=False
    lab_class=Visitor

if __name__=='__main__':
    if os.getuid()==0 or os.getenv('KUBECONFIG') or not full.guarded:
        raise SystemExit('unprivileged user without host kubeconfig required')
    root=Path(os.environ['KI2_RUN'])
    if os.geteuid()!=60542 or os.getegid()!=60542 or os.getgroups():
        raise SystemExit('isolated broker UID/GID required')
    if any(os.access(root/x,os.R_OK) for x in ('config','auth/access.db','tls.key')):
        raise SystemExit('broker can read privileged files')
    path=root/'ipc/broker.sock'
    path.unlink(missing_ok=True)
    class BrokerServer(socketserver.ThreadingUnixStreamServer):
        request_queue_size=max(32,full.capacity+8)
    with BrokerServer(str(path),Handler) as server:
        path.chmod(0o660)
        threading.Thread(target=full.sweep,daemon=True).start()
        server.serve_forever()
