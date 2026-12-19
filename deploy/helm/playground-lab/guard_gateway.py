"""Unprivileged loopback edge. Only the broker owns host credentials."""
import base64, hashlib, hmac, http.client, json, os, re, socket, threading, time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ORIGIN=os.getenv('KI2_ORIGIN','http://127.0.0.1:19894')
ROOT=Path(os.environ['KI2_RUN'])
FILES={'/','/web/live.js','/web/full.js','/web/start.js','/web/yaml-editor.js',
       '/web/yaml-editor.css','/web/xterm.js','/web/xterm.css','/web/practice.js'}
POST={'/open','/close','/api/operations','/practice'}
slots=threading.BoundedSemaphore(24)
lock=threading.Lock()
failed=deque()
users={}

class RestartWindow:
    """Only a recently closed, authenticated lab may wait for its slot."""
    def __init__(self):
        self.deadlines={}
        self.lock=threading.Lock()

    def adapt(self, user, path, status, data, verify):
        now=time.monotonic()
        with self.lock:
            self.deadlines={k:v for k,v in self.deadlines.items() if v>now}
            if path=='/close' and status==200:
                self.deadlines[user]=now+60
            elif path=='/logout' or (path=='/status' and status==200
                                      and json.loads(data).get('state')=='ready'):
                self.deadlines.pop(user,None)
            deadline=self.deadlines.get(user)
        busy=path=='/open' and status in (409,429)
        missing=path=='/status' and status==401
        if deadline and (busy or missing) and verify():
            return 202,b'{"state":"cleaning"}'
        return status,data


restarts=RestartWindow()

class Local(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX)
        self.sock.settimeout(22)
        self.sock.connect(str(ROOT/('ipc/broker.sock' if ORIGIN.startswith('https:') else 'broker.sock')))

def authenticate(header):
    now=time.monotonic()
    with lock:
        while failed and failed[0]<now-60:failed.popleft()
        if len(failed)>=25:return None
    if not header.startswith('Basic ') or len(header)>512:return None
    try:
        name,password=base64.b64decode(header[6:],validate=True).decode().split(':',1)
        if name in users and hmac.compare_digest(users[name],hashlib.sha256(password.encode()).hexdigest()):
            return name
    except (ValueError,UnicodeError):pass
    with lock:failed.append(now)
    return None

class Edge(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def error(self,status):
        self.send_response(status)
        if status==401:self.send_header('WWW-Authenticate','Basic realm="KI2 local lab"')
        self.send_header('Cache-Control','no-store')
        self.end_headers()

    def do_GET(self):
        if not slots.acquire(False):return self.error(429)
        try:self.forward()
        except (OSError,http.client.HTTPException):self.error(503)
        finally:slots.release()

    do_POST=do_GET

    def principal(self):return authenticate(self.headers.get('Authorization',''))

    def forward(self):
        if (ROOT/'STOP').exists():return self.error(503)
        if self.headers.get_all('Host')!=[ORIGIN.split('//')[1]]:return self.error(403)
        name=self.principal()
        if not name:return self.error(401)
        path=self.path.split('?',1)[0]
        post=self.command=='POST'
        if post:
            if self.headers.get_all('Origin')!=[ORIGIN]:return self.error(403)
            if self.path not in POST:return self.error(404)
        elif path not in FILES|{'/status'} and not re.fullmatch('/api/v1/[a-z0-9.-]+',path):
            return self.error(404)
        if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length',[]))>1:return self.error(400)
        size=self.headers.get('Content-Length','0')
        if not re.fullmatch('[0-9]{1,5}',size) or int(size)>16384:return self.error(413)
        headers={'Host':ORIGIN.split('//')[1],'Origin':ORIGIN,'X-Lab-User':name}
        for part in self.headers.get('Cookie','').split(';'):
            if re.fullmatch('lab4=[0-9a-f]{64}',part.strip()):headers['Cookie']=part.strip()
        from contextlib import closing
        with closing(Local('localhost')) as broker:
            broker.request(self.command,self.path,self.rfile.read(int(size)),headers)
            res=broker.getresponse()
            payload=res.read()
            if (ROOT/'STOP').exists():return self.error(503)
            status,payload=restarts.adapt(name,path,res.status,payload,lambda:self.principal()==name)
            self.send_response(status)
            for key in ('Set-Cookie','Content-Type','Content-Security-Policy','Cache-Control','X-Content-Type-Options'):
                if key in res.headers:self.send_header(key,res.headers[key])
            self.send_header('Content-Length',str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

if __name__=='__main__':
    if os.getuid()==0 or os.getenv('KUBECONFIG'):raise SystemExit('run without root or cluster credentials')
    users=json.loads((ROOT/'users.json').read_text())
    if not users or any(not re.fullmatch('[a-z0-9-]{1,32}',k) for k in users):raise ValueError('users')
    server=ThreadingHTTPServer(('127.0.0.1',19894),Edge)
    server.request_queue_size=32
    server.serve_forever()
