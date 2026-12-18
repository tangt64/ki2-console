import os, time, secrets, json, subprocess, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from http.cookies import SimpleCookie
from collections import deque
root=Path(__file__).resolve().parent

lock=threading.Lock()
users={}
hits=deque()
ttl=int(os.getenv('TTL','900'))
origin=os.getenv('ORIGIN','https://play-ki2.dustbox.kr')
if not 60<=ttl<=900:raise ValueError('TTL must be 60..900 seconds')
flag=root/'STOP'
def task(s,action):
    try:
        if flag.exists() and action!='close':raise RuntimeError('stopped')
        p=subprocess.run(['bash','web.sh','web',action,s['id'],str(s['exp']),str(ttl)],cwd=root,capture_output=True,text=True,timeout=165)
        if p.returncode:raise RuntimeError('session action failed')
        if action=='close':return
        result=json.loads(next(line[9:] for line in p.stdout.splitlines() if line.startswith('SNAPSHOT=')))
        with lock:
            if action=='open':
                if not time.time() < result['expires'] <= time.time()+ttl+1:
                    raise ValueError('unexpected session lifetime')
                s['exp']=result['expires']
            s.update(items=result['items'],state='ready')
    except Exception:
        with lock:
            s.update(state='error')
            if action=='open':s['failed']=True
    finally:
        with lock:s['busy']=False
def launch(s,a):
    s.update(busy=True,state='waiting')
    threading.Thread(target=task,args=(s,a),daemon=True).start()
def sweep(now):
    with lock:
        for key,s in list(users.items()):
            if flag.exists() or now>=s['exp'] or s.get('failed'):
                s['dead']=True
            if s.get('dead') and not s['busy']:
                del users[key]
                launch(s,'close')

def reap():
    while True:
        sweep(time.time())
        time.sleep(1)
class H(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def reply(self,code,obj=None,cookie=None):
        html=type(obj)==bytes
        data=obj if html else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type',('text/html' if html else 'application/json')+'; charset=utf-8')
        self.send_header('Cache-Control','private, no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        if cookie is not None:self.send_header('Set-Cookie','__Host-ki2='+cookie+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+str(ttl+180 if cookie else 0))
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        if self.command!='HEAD':self.wfile.write(data)
    def do_HEAD(self):self.do_GET()
    def do_GET(self):
        if self.headers.get('Host')!=origin.split('//')[1]:return self.reply(421)
        if self.path=='/':return self.reply(200,(root/'index.html').read_bytes())
        self.reply(404)
    def do_POST(self):
        if self.headers.get('Host')!=origin.split('//')[1] or self.headers.get('Origin')!=origin or self.headers.get('X-KI2')!='1':return self.reply(403)
        a=self.path[1:]
        if a not in ('open','status','create','delete','read','close'):return self.reply(404)
        try:key=SimpleCookie(self.headers.get('Cookie',''))['__Host-ki2'].value
        except Exception:key=''
        now=time.time()
        with lock:
            if flag.exists():out=(503,)
            else:out=self.route(key,a,now)
        self.reply(*out)
    def route(self,key,a,now):
        while hits and hits[0]<now-60:hits.popleft()
        if len(hits)>=240:return (429,)
        hits.append(now)
        s=users.get(key)
        if s and not s['busy'] and now>=s['exp']:
            del users[key]
            launch(s,'close')
            s=None
        if not s and a=='open':
            if len(users)>=2:return (503,)
            key=secrets.token_hex(32)
            s=users[key]=dict(id='web-'+secrets.token_hex(16),exp=int(now)+180,rate=deque())
            launch(s,a)
            return (202,{},key)
        if not s or s.get('dead') or now>=s['exp']:return (401,)
        if s.get('failed'):return (503,)
        q=s['rate']
        while q and q[0]<now-10:q.popleft()
        if len(q)>=12:return (429,)
        q.append(now)
        if a=='close':s['dead']=True;return (200,{},'')
        if a in ('read','create','delete'):
            if s['busy'] or (a=='create' and any(i['kind']=='ConfigMap' for i in s.get('items',[]))):return (409,)
            launch(s,a)
        return (200,dict(state=s['state'],items=s.get('items',[]),visitor=s['id'][-8:],left=max(0,int(s['exp']-now+0.999))))
def serve(server):
    threading.Thread(target=reap,daemon=True).start()
    server.serve_forever()

if __name__=='__main__':
    serve(ThreadingHTTPServer(('127.0.0.1',18753),H))
