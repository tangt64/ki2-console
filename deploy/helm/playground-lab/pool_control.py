"""Fixed local provisioning protocol. Never accept manifest, target or command from broker."""
import json, os, re, socket, socketserver, threading, time
from pathlib import Path
import full

ROOT=Path(os.environ['KI2_RUN'])
SOCKET=ROOT/'pool.sock'
leases={}
lock=threading.Lock()


def request(owner,op,**kwargs):
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(245 if op=='start' else 18)
        client.connect(str(SOCKET))
        client.sendall(json.dumps(dict(id=owner,op=op,**kwargs)).encode()+b'\n')
        with client.makefile('rb') as f:
            reply=json.loads(f.readline(131072))
    if reply.get('error'):raise PermissionError()
    return reply


def healthy():
    result=json.loads(full.lab.k('get','deployment','ki2-reaper','-n','kube-system','-o','json'))
    return result['status'].get('readyReplicas',0)==1


def dispatch(msg):
    if not isinstance(msg,dict):raise PermissionError()
    shapes={'start':{'end'},'practice':{'body'},'service-clean':{'name'},'close':set()}
    op=msg.get('op')
    if op not in shapes or set(msg)!=({'id','op'}|shapes[op]):raise PermissionError()
    if op=='start' and type(msg['end']) is not int:raise PermissionError()
    if op=='service-clean' and not re.fullmatch('[a-z][a-z0-9-]{0,60}',msg['name']):raise PermissionError()
    if op=='practice':
        b=msg['body']
        if not full.real_pods or not isinstance(b,dict) or b.get('op') not in ('status','create','delete','logs','connect','disconnect','io'):raise PermissionError()
        if set(b)-({'op','input'} if b['op']=='io' else {'op'}):raise PermissionError()
        if 'input' in b and (not isinstance(b['input'],str) or len(b['input'])>5464):raise PermissionError()
    owner=msg['id']
    if not re.fullmatch('full4-[0-9a-f]{24}',owner) or full.stop.exists():
        raise PermissionError()
    if op=='start':
        with lock:
            if owner in leases or len(leases)>=full.capacity or len(full.owned())>=full.capacity or not healthy():
                raise PermissionError()
            if full.capacity>5:
                full.pod_lab.check_worker()
            lease=full.Lab()
            lease.owner=owner
            lease.end=min(lease.end,int(msg['end']))
            if lease.end<=time.time()+30:raise PermissionError()
            leases[owner]=lease
        try:
            lease.start()
        except Exception:
            lease.end=0
            raise
        # Only the short-lived demo visitor config is returned, not the host or virtual admin.
        if full.stop.exists() or lease.end<=time.time():raise PermissionError()
        return dict(visitor=json.loads(lease.file.read_text()))
    with lock:lease=leases.get(owner)
    if not lease or lease.end<=time.time():raise PermissionError()
    if op=='close':
        lease.end=0
        return {}
    if op=='service-clean':
        with lease.lock:
            if lease.state!='ready' or lease.end<=time.time() or full.stop.exists():raise PermissionError()
            lease.reconcile_service(msg['name'])
            return {}
    if op=='practice':
        with lease.lock:
            if lease.state!='ready' or lease.end<=time.time() or full.stop.exists():raise PermissionError()
            return lease.pod.handle(msg['body'])
    raise PermissionError()


class Control(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(10)
        try:reply=dispatch(json.loads(self.rfile.readline(24000)))
        except Exception as exc:
            print('control rejected',type(exc).__name__,flush=True)
            reply={'error':True}
        self.wfile.write(json.dumps(reply).encode()+b'\n')


def reap():
    while True:
        with lock:rows=list(leases.items())
        for owner,s in rows:
            try:
                if full.stop.exists() or s.end<=time.time():
                    s.end=0
                    s.close()
                    with lock:leases.pop(owner,None)
                elif s.pod and s.pod.proc and time.monotonic()-s.pod.last>15:
                    with s.lock:
                        if time.monotonic()-s.pod.last>15:s.pod.stop()
            except Exception as e:print('lease retry',type(e).__name__,flush=True)
        time.sleep(2)


def serve():
    full.host()
    SOCKET.unlink(missing_ok=True)
    class PoolServer(socketserver.ThreadingUnixStreamServer):
        request_queue_size=max(16,full.capacity+8)
    with PoolServer(str(SOCKET),Control) as server:
        os.chown(SOCKET,-1,int(os.environ['KI2_BROKER_GID']))
        SOCKET.chmod(0o660)
        threading.Thread(target=reap,daemon=True).start()
        server.serve_forever()


if __name__=='__main__':serve()
