"""Local beta.4 sandbox. No proxy to installed API, no host workload sync."""
import os, time, json, secrets, threading, re, hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie
from urllib.parse import urlsplit, parse_qs
import session as lab
import pod_lab
real_pods = os.environ.get("KI2_REAL_PODS")=="1"
from gateway import root
from pathlib import Path
from collections import deque

web = root.parents[2] / 'web'
origin = os.getenv('KI2_ORIGIN','http://127.0.0.1:19894')
real = {'configmaps':'ConfigMap','services':'Service','deployments':'Deployment'}
sessions = {}
guard = threading.Lock()
guarded=bool(os.getenv('KI2_RUN'))
stop = (Path(os.environ['KI2_RUN']) if guarded else root)/'STOP'
ttl = 1800
import pool_capacity
capacity=pool_capacity.capacity()

def host():
    if hashlib.sha256((root/'vc.tgz').read_bytes()).hexdigest()!='9c6b478352e5a259a2b47f49f9b496402892454b8ef29e909fe5af000e79246a':
        raise ValueError('chart')
    if not os.getenv('KUBECONFIG') or lab.k('get','ns','kube-system','-o','jsonpath={.metadata.uid}').strip()!=os.environ['KI2_LAB_UID']:
        raise ValueError('host')
    if capacity>5 and not (guarded and real_pods and pod_lab.capo()):
        raise PermissionError('validated CAPO pool required')
    if guarded:
        pool=json.loads(lab.k('get','nodes','-l','ki2.io/pool=playground','-o','json'))['items']
        if not pool or any('node-role.kubernetes.io/control-plane' in n['metadata']['labels'] or
                not any(t.get('key')=='ki2.io/pool' and t.get('value')=='playground' and
                        t['effect']=='NoSchedule' for t in n['spec'].get('taints',[])) for n in pool):
            raise ValueError('dedicated tainted worker required')
    if real_pods:
        if not (web.parent/'node_modules/@xterm/xterm/lib/xterm.js').exists():
            raise ValueError('install @xterm/xterm')
        if lab.k('get','runtimeclass',pod_lab.sandbox.HANDLER,'-o','jsonpath={.handler}')!=pod_lab.sandbox.HANDLER:
            raise ValueError('sandbox runtime missing')
        if pod_lab.capo():
            pod_lab.check_worker()
            return
        ds=json.loads(lab.k('get','ds','cilium','-n','kube-system','-o','json'))
        if not ds['status'].get('numberReady') or ds['status']['numberReady']!=ds['status']['desiredNumberScheduled']:
            raise ValueError('Cilium not ready')

def owned():
    return [m for m in lab.sessions() if (not guarded or m['labels'].get('play.ki2.io/pool')=='guard4') and re.fullmatch('full4-[a-f0-9]{24}',m['labels'][lab.owner])]

def sweep():
    while True:
        try:
            now=time.time()
            with guard:
                for key,s in list(sessions.items()):
                    if stop.exists() or s.end<=now:
                        del sessions[key]
                        s.end=0
                        threading.Thread(target=s.close,daemon=True).start()
                active=list(sessions.values())
            for s in active:
                if s.pod and s.pod.proc and time.monotonic()-s.pod.last>15:
                    with s.lock:
                        if time.monotonic()-s.pod.last>15:s.pod.stop()
            if guarded:
                time.sleep(2)
                continue
            for m in owned():
                if not m.get('deletionTimestamp') and (stop.exists() or int(m['labels'][lab.expiry])<=now):
                    lab.clean(m)
        except Exception as e:
            print('retry cleanup',type(e).__name__,flush=True)
        time.sleep(5)

class Lab:
    def __init__(self):
        self.owner='full4-'+secrets.token_hex(12)
        self.end=int(time.time())+ttl
        self.lock=threading.Lock()
        self.rate=deque()
        self.state='starting'
        self.ticket=None
        self.ctx=None
        self.meta=None
        self.pod=None

    def start(self,existing=None):
        with self.lock:
            try:
                if existing is None:
                    lab.start(self.owner,0,self.end)
                    existing,=[m for m in owned() if m['labels'][lab.owner]==self.owner]
                self.meta=existing
                n=existing['name']
                if real_pods:
                    pod_lab.prepare(existing)
                    self.pod=pod_lab.Practice(self)
                lab.k('rollout','status','-n',n,'deploy/lab','--timeout=150s',timeout=160)
                # The vCluster readiness probe can precede publication of its config.
                for _ in range(45):
                    if self.end<=time.time() or stop.exists():raise PermissionError()
                    if lab.k('get','secret','vc-lab','-n',n,'--ignore-not-found',
                             '-o','jsonpath={.data.config}').strip():break
                    time.sleep(1)
                else:raise TimeoutError('vCluster configuration unavailable')
                self.ctx=lab.access(existing,seed=True,full=True)
                self.file,_,_=self.ctx.__enter__()
                self.state='ready'
            except Exception as e:
                self.state='failed'
                print('provision failed',type(e).__name__,flush=True)
                self.end=min(self.end,time.time()+20)
                raise

    def close(self):
        with self.lock:
            if self.pod:self.pod.close()
            if self.ctx:
                self.ctx.__exit__(None,None,None)
                self.ctx=None
            if guarded and stop.exists() and not os.getenv("KI2_POOL"):return
            for m in owned():
                if m['labels'][lab.owner]==self.owner and not m.get('deletionTimestamp'):
                    lab.clean(m)

    def run(self,*args,data=None):
        if self.end<=time.time() or stop.exists():raise PermissionError()
        return lab.k('--kubeconfig',str(self.file),'--request-timeout=6s','-n','demo',*args,data=data)

    def objects(self,r):
        if r not in real:return []
        return [o for o in json.loads(self.run('get',r,'-o','json'))['items']
                if o['metadata']['name']!='kube-root-ca.crt']

    def reconcile_service(self,name):
        # The host identity stays in the pool controller. Never take a
        # namespace or physical object identifier from the visitor.
        if not self.meta or not re.fullmatch('[a-z][a-z0-9-]{0,60}',name):return
        ns=self.meta['name']
        if not re.fullmatch(lab.pattern,ns):raise PermissionError()
        current=json.loads(lab.k('get','ns',ns,'-o','json'))['metadata']
        if (current['uid']!=self.meta['uid'] or current['labels'].get(lab.owner)!=self.owner
            or current.get('deletionTimestamp')):raise PermissionError()
        shadow=name+'-x-demo-x-lab'
        raw=lab.k('get','svc',shadow,'-n',ns,'--ignore-not-found','-o','json')
        if not raw:return
        obj=json.loads(raw)
        m,spec=obj['metadata'],obj['spec']
        labels=m.get('labels',{})
        if (labels.get('vcluster.loft.sh/managed-by')!='lab' or
            labels.get('vcluster.loft.sh/namespace')!='demo' or
            spec.get('clusterIP')!='None' or spec.get('type')!='ClusterIP' or
            spec.get('selector',{}).get('app')!=name):raise PermissionError()
        if any(o['metadata']['name']==name for o in self.objects('services')):return
        options=dict(apiVersion='v1',kind='DeleteOptions',
            preconditions=dict(uid=m['uid'],resourceVersion=m['resourceVersion']))
        lab.k('delete','--raw=/api/v1/namespaces/'+ns+'/services/'+shadow,'-f','-',data=json.dumps(options))

    def operation(self,b):
        a=b.get('action')
        if a=='confirm':
            t=self.ticket
            self.ticket=None
            if not t or b.get('ticket')!=t[0] or time.time()>t[1]:raise PermissionError()
            self.run(*t[2],data=t[3])
            if t[2][:2]==['delete','services']:self.reconcile_service(t[2][2])
            return {'ok':True}
        if b.get('namespace') not in (None,'','demo'):raise PermissionError()
        r=b.get('resource','')
        if a=='list' and r=='pods':
            return self.pod.handle(dict(op='status')) if self.pod else {'items':[]}
        if a=='list':
            if r=='namespaces':return {'items':[dict(name='demo',phase='Active')]}
            return {'items':[dict(name=o['metadata']['name'],namespace='demo',phase='vCluster · 실제',kind=real[r]) for o in self.objects(r)]}
        if a=='discover':
            version=b.get('version')
            if not version:return dict(versions=['v1','apps/v1'])
            return dict(items=[dict(id=k,kind=v,namespaced=True,version=version) for k,v in real.items()
                if version==('apps/v1' if k=='deployments' else 'v1')])
        if a=='topology':
            nodes=[dict(id=k,kind=k,name=n,namespace='demo',info='모의')
                   for k,n in [('Ingress','cafe-web'),('Service','cafe'),('Pod','cafe-web-1')]]
            return dict(simulated=True,nodes=nodes,issues=[],edges=[
                {'from':'Ingress','to':'Service','kind':'route','state':'ready'},
                {'from':'Service','to':'Pod','kind':'endpoint','state':'ready'}])
        if a=='topologyflows':return dict(connected=False,items=[])
        if a=='monitor':
            empty=dict(status=200,items=[])
            return dict(pods=empty,nodes=empty,events=empty)
        if a=='notifications':return {'items':[]}
        if a=='helmtasks':return {'items':[]}
        if a=='ai-capability':return {'manage':True}
        if r not in real or a not in ('create','read','update','delete','apply','template'):
            raise PermissionError()
        name=b.get('name') or 'example'
        if not re.fullmatch('[a-z][a-z0-9-]{0,60}',name) or name=='kube-root-ca':raise ValueError()
        old=next((o for o in self.objects(r) if o['metadata']['name']==name),None)
        dump=lambda o: lab.yaml.safe_dump(o,allow_unicode=True,sort_keys=False) if o else ''
        if a=='read':
            if not old:raise ValueError()
            return dict(yaml=dump(old),kind=real[r])
        if r=='services' and a=='create' and not old:self.reconcile_service(name)
        if a=='delete':
            if not old:raise ValueError()
            args=['delete',r,name,'--wait=false']
            payload=None
            obj=None
        else:
            raw=b.get('yaml') or '{}'
            if len(raw)>8192 or any(isinstance(t,lab.yaml.tokens.AliasToken) for t in lab.yaml.scan(raw)):raise ValueError()
            src=lab.yaml.safe_load(raw)
            if src.get('kind',real[r])!=real[r] or src.get('metadata',{}).get('namespace','demo')!='demo':raise ValueError()
            if src.get('metadata',{}).get('name',name)!=name:raise ValueError()
            obj=dict(apiVersion='apps/v1' if r=='deployments' else 'v1',kind=real[r],metadata=dict(name=name,namespace='demo'))
            spec=src.get('spec',{})
            if r=='configmaps':
                obj['data']=src.get('data',{'message':'Hello KI²'})
            elif r=='services':
                if spec.get('type','ClusterIP')!='ClusterIP':raise PermissionError()
                port=spec.get('ports',[{'port':80}])[0]['port']
                obj['spec']=dict(clusterIP='None',ports=[dict(port=port)],selector=dict(app=name))
            else:
                if spec.get('replicas',0)!=0:raise PermissionError()
                labels=dict(app=name)
                obj['spec']=dict(replicas=0,selector=dict(matchLabels=labels),template=dict(metadata=dict(labels=labels),
                    spec=dict(automountServiceAccountToken=False,containers=[dict(name='web',image='nginx:alpine')])))
            if a=='template':return dict(yaml=dump(obj),kind=real[r],manifest=obj)
            if a=='update' and not old:raise ValueError()
            replace=old and a!='create'
            if replace:obj['metadata']['resourceVersion']=old['metadata']['resourceVersion']
            args=['replace' if replace else 'create','-f','-']
            payload=json.dumps(obj)
            self.run(*args,'--dry-run=server',data=payload)
        token=secrets.token_hex(16)
        self.ticket=(token,time.time()+60,args,payload)
        return dict(name=name,ticket=token,before=dump(old),after=dump(obj))


class Handler(BaseHTTPRequestHandler):
    lab_class=Lab
    check_host_pool=True
    def log_message(self,*args):pass

    def reply(self,status,data,cookie=None,mime='application/json'):
        if not isinstance(data,bytes):data=json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'")
        if cookie is not None:self.send_header('Set-Cookie','lab4='+cookie+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+str(ttl if cookie else 0))
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def dispatch(self):
        if self.headers.get('Host')!=origin.split('//')[1] or stop.exists():return self.reply(403,{})
        u=urlsplit(self.path)
        path=u.path
        post=self.command=='POST'
        self.connection.settimeout(12)
        if post and self.headers.get('Origin')!=origin:return self.reply(403,{})
        # Consume small control bodies before closing the Unix socket. An unread
        # request body can reset the connection after a lease has been allocated.
        if post and path in ('/open','/close'):
            size=int(self.headers.get('Content-Length','0'))
            if not 0<=size<=256:return self.reply(413,{})
            if len(self.rfile.read(size))!=size:return self.reply(400,{})
        if not post and path in ['/web/live.js','/web/yaml-editor.js','/web/yaml-editor.css','/web/full.js']:
            name=path.split('/')[-1]
            return self.reply(200,((root if name=='full.js' else web)/name).read_bytes(),mime='text/css' if name.endswith('.css') else 'text/javascript')
        if real_pods and not post and path in ['/web/xterm.js','/web/xterm.css','/web/practice.js']:
            lib=web.parent/'node_modules/@xterm/xterm'
            asset={'/web/xterm.js':lib/'lib/xterm.js','/web/xterm.css':lib/'css/xterm.css','/web/practice.js':root/'practice.js'}[path]
            return self.reply(200,asset.read_bytes(),mime='text/css' if path.endswith('.css') else 'text/javascript')
        principal=self.headers.get('X-Lab-User','') if guarded else ''
        if guarded and not re.fullmatch('[a-z0-9-]{1,32}',principal):return self.reply(401,{})
        key=SimpleCookie(self.headers.get('Cookie','')).get('lab4')
        with guard:
            s=sessions.get(key.value if key else '')
            if s and s.principal!=principal:return self.reply(403,{})
            if s and s.end<=time.time():s=None
            if post and path=='/open' and not s:
                if guarded and any(x.principal==principal for x in sessions.values()):return self.reply(409,{})
                if len(sessions)>=capacity or (self.check_host_pool and len(owned())>=capacity):return self.reply(429,{})
                token=secrets.token_hex(32)
                s=sessions[token]=self.lab_class()
                s.principal=principal
                threading.Thread(target=s.start,daemon=True).start()
                return self.reply(202,{},token)
            if not post and path=='/':
                if s and s.state=='ready':
                    html=(web/'live.html').read_text().replace('<body ','<body data-playground="full" data-default-namespace="demo" ').replace('v0.2.0-beta.3','v0.2.0-beta.5').replace('v0.2.0-beta.4','v0.2.0-beta.5')
                    if real_pods:
                        html=html.replace('</body>','<script src="/web/practice.js" defer></script></body>')
                    else:html=html.replace('<script src="./web/xterm.js"></script>','').replace('<link rel="stylesheet" href="./web/xterm.css">','')
                    html=html.replace('</body>','<script src="./web/full.js"></script></body>')
                    return self.reply(200,html.encode(),mime='text/html')
                start=(root/'start.html').read_text()
                if not s:start=start.replace('<html ', '<html data-lease="idle" ',1)
                return self.reply(200,start.replace('Pod 실행과 인프라 변경은 모의 실습입니다.', '실습 Pod 1개를 실행하고 로그와 터미널을 사용할 수 있습니다. 인프라 변경은 모의 실습입니다.' if real_pods else 'Pod 실행과 인프라 변경은 모의 실습입니다.').encode(),mime='text/html')
            if path=='/web/start.js' and not post:return self.reply(200,(root/'start.js').read_bytes(),mime='text/javascript')
            if not s:return self.reply(401,{})
            if path=='/close' and post:
                s.end=0
                return self.reply(200,{},'')
            if path in ('/status','/open'):
                return self.reply(200,dict(state=s.state,left=int(s.end-time.time()),id=s.owner[-6:]))
            if s.state!='ready':return self.reply(409,{})
            now=time.monotonic()
            while s.rate and s.rate[0]<now-10:s.rate.popleft()
            if len(s.rate)>=90:return self.reply(429,{})
            s.rate.append(now)
        if not post and path.startswith('/api/v1/'):
            b=dict(action='list',resource=path.split('/')[-1],namespace=parse_qs(u.query).get('namespace',[''])[0])
        elif post and path in ('/api/operations','/practice'):
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16384:return self.reply(413,{})
            b=json.loads(self.rfile.read(size))
        else:return self.reply(404,{})
        with s.lock:
            if stop.exists() or time.time()>=s.end:return self.reply(401,{})
            if path=='/practice':
                if not s.pod:raise PermissionError()
                result=s.pod.handle(b)
            else:result=s.operation(b)
            if stop.exists() or time.time()>=s.end:return self.reply(401,{})
            return self.reply(200,result)

    def do_GET(self):
        try:self.dispatch()
        except (BrokenPipeError,ConnectionResetError):pass
        except PermissionError:self.reply(403,dict(error='실습 범위를 벗어났습니다.'))
        except RuntimeError as e:self.reply(409,dict(error='할당량 초과' if 'quota' in str(e) else '자원 또는 API 상태를 확인하세요.'))
        except Exception:self.reply(400,dict(error='실습 입력을 확인하세요.'))
    do_POST=do_GET

def serve():
    if real_pods or guarded:raise SystemExit('Use guard_worker.py broker and guard_gateway.py for real pods')
    host()
    server=ThreadingHTTPServer(('127.0.0.1',19894),Handler)
    threading.Thread(target=sweep,daemon=True).start()
    server.serve_forever()

if __name__=='__main__':serve()
