import os, sys, time, json, re, secrets, subprocess as sp, hashlib
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import yaml

base = Path(__file__).resolve().parent
label = 'play.ki2.io/managed'
expiry = 'play.ki2.io/expires'
owner = 'play.ki2.io/owner'
selector = label+'=beta3'
pattern = r'ki2-play-[0-9a-f]{16}'
def run(*args, data=None, timeout=45):
    p=sp.run(args,input=data,text=True,capture_output=True,timeout=timeout)
    if p.returncode:
        raise RuntimeError(args[0]+' '+args[1]+' '+p.stderr[:350])
    return p.stdout
def k(*args, **kw):
    return run('kubectl',*args,**kw)
def sessions():
    return [r['metadata'] for r in json.loads(k('get','ns','-l',selector,'-o','json'))['items']
            if re.fullmatch(pattern,r['metadata']['name'])]
def clean(m):
    name=m['name']
    if not re.fullmatch(pattern,name) or m['labels'].get(label)!='beta3':
        raise ValueError('scope')
    # The API server checks the UID atomically. Never delete a replacement namespace.
    req={'apiVersion':'v1','kind':'DeleteOptions','preconditions':{'uid':m['uid']}}
    k('delete','--raw=/api/v1/namespaces/'+name,'-f','-',data=json.dumps(req))
    print('deleted',name,flush=True)
def start(user,ttl,absolute=None):
    ns='ki2-play-'+secrets.token_hex(8)
    tags={label:'beta3',owner:user,expiry:str(absolute or int(time.time())+ttl),'pod-security.kubernetes.io/enforce':'baseline'}
    dedicated = os.getenv('KI2_RUN') and user.startswith('full4-')
    if dedicated:tags['play.ki2.io/pool']='guard4'
    k('create','-f','-',data=json.dumps(dict(apiVersion='v1',kind='Namespace',metadata=dict(name=ns,labels=tags))))
    print('created',ns,user,flush=True)
    limits=run('helm','template','guard',str(base.parent/'playground-session'),'-n',ns)
    k('apply','-n',ns,'-f','-',data=limits)
    endpoints=json.loads(k('get','endpoints','kubernetes','-n','default','-o','json'))
    rules=[{'to':[{'ipBlock':{'cidr':a['ip']+'/32'}} for a in part['addresses']],
            'ports':[{'port':p['port'],'protocol':'TCP'} for p in part['ports']]} for part in endpoints['subsets']]
    policy=dict(apiVersion='networking.k8s.io/v1',kind='NetworkPolicy',metadata=dict(name='api-only'),
                spec=dict(podSelector=dict(matchLabels={'app':'vcluster','release':'lab'}),policyTypes=['Egress'],egress=rules))
    k('create','-n',ns,'-f','-',data=json.dumps(policy))
    args=['lab',str(base/'vc.tgz'),'-n',ns,'-f',str(base/'values.yaml')]
    if dedicated:
        args.extend(['-f',str(base/'pool.yaml')])
        if int(os.getenv('KI2_LAB_CAPACITY','2'))>5:
            args.extend(['--set','controlPlane.statefulSet.resources.requests.memory=1152Mi',
                         '--set','controlPlane.statefulSet.resources.requests.cpu=400m'])
    allowed={'Role','RoleBinding','Secret','ServiceAccount','Service','Deployment'}
    for r in yaml.safe_load_all(run('helm','template',*args,'--kube-version','1.30.14')):
        if r and (r['kind'] not in allowed or r['metadata'].get('namespace',ns)!=ns):
            raise ValueError('non-session resource')
    run('helm','install',*args,'--timeout','90s',timeout=110)
    print('installed',ns,flush=True)
import base64, tempfile, contextlib, threading
def private_config(files, cfg):
    # Anonymous descriptors on Linux: even SIGKILL leaves no named kubeconfig.
    if sys.platform.startswith('linux'):
        f=files.enter_context(tempfile.TemporaryFile(mode='w+'))
        f.write(json.dumps(cfg))
        f.flush()
        return Path('/proc')/str(os.getpid())/'fd'/str(f.fileno())
    directory=files.enter_context(tempfile.TemporaryDirectory())
    path=Path(directory)/'config'
    path.write_text(json.dumps(cfg))
    return path

@contextlib.contextmanager
def access(m, seed=False, full=False):
    ns=m['name']
    with contextlib.ExitStack() as files:
        data=json.loads(k('get','secret','vc-lab','-n',ns,'-o','json'))['data']
        cfg=yaml.safe_load(base64.b64decode(data['config']))
        proc=sp.Popen(['kubectl','-n',ns,'port-forward','--address=127.0.0.1','svc/lab',':443'],stdout=sp.PIPE,stderr=sp.DEVNULL,text=True)
        try:
            line=proc.stdout.readline()
            port=int(re.search(r'127\.0\.0\.1:(\d+)',line)[1])
            c=cfg['clusters'][0]['cluster']
            assert c['certificate-authority-data'] and not c.get('insecure-skip-tls-verify')
            c['server']='https://127.0.0.1:'+str(port)
            c['tls-server-name']='kubernetes'
            u=cfg['users'][0]['user']
            assert set(u)<= {'client-certificate-data','client-key-data','token'}
            admin=private_config(files,cfg)
            def admin_k(*args,**kw):
                return k('--kubeconfig',str(admin),'--request-timeout=10s',*args,**kw)
            print(ns,admin_k('get','--raw=/readyz').strip())
            def obj(kind,name,**fields):
                v='v1' if kind in ('Namespace','ServiceAccount') else 'rbac.authorization.k8s.io/v1'
                meta={'name':name}
                if kind!='Namespace':meta['namespace']='demo'
                admin_k('apply','-f','-',data=json.dumps(dict(apiVersion=v,kind=kind,metadata=meta,**fields)))
            obj('Namespace','demo')
            obj('ServiceAccount','visitor',automountServiceAccountToken=False)
            obj('Role','sample',rules=[
                dict(apiGroups=[''],resources=['configmaps'],verbs=['get','list','create','delete']),
                dict(apiGroups=[''],resources=['services'],verbs=['list']),
                dict(apiGroups=['apps'],resources=['deployments'],verbs=['list'])])
            if full:
                admin_k('apply','-f','-',data=json.dumps(dict(apiVersion='v1',kind='ResourceQuota',
                    metadata=dict(name='visitor',namespace='demo'),spec=dict(hard={
                    'configmaps':'6','count/deployments.apps':'4','services':'4','pods':'0',
                    'persistentvolumeclaims':'0','services.nodeports':'0','services.loadbalancers':'0'}))))
                verbs=['list','get','create','update','delete']
                obj('Role','sample',rules=[dict(apiGroups=[''],resources=['services','configmaps'],verbs=verbs),
                    dict(apiGroups=['apps'],resources=['deployments'],verbs=verbs)])
            if seed:
                # No workloads on the host. The sample deployment stays scaled to zero.
                labels={'app':'cafe'}
                for kind,version,spec in [
                    ('Deployment','apps/v1',dict(replicas=0,selector=dict(matchLabels=labels),
                     template=dict(metadata=dict(labels=labels),spec=dict(automountServiceAccountToken=False,
                     containers=[dict(name='web',image='nginx:alpine',
                         envFrom=[dict(configMapRef=dict(name='hello',optional=True))])])))),
                    ('Service','v1',dict(clusterIP='None',selector=labels,ports=[dict(port=80)]))]:
                    admin_k('create','-f','-',data=json.dumps(dict(apiVersion=version,kind=kind,
                        metadata=dict(name='cafe',namespace='demo'),spec=spec)))
            obj('RoleBinding','sample',roleRef=dict(kind='Role',name='sample',apiGroup='rbac.authorization.k8s.io'),
                subjects=[dict(kind='ServiceAccount',name='visitor',namespace='demo')])
            token=admin_k('create','token','visitor','-n','demo','--duration=35m' if full else '--duration=10m').strip()
            cfg['users'][0]['user']={'token':token}
            visitor=private_config(files,cfg)
            yield visitor,c,token
        finally:
            proc.terminate()
            proc.wait(timeout=8)

def verify(rows):
    assert len(rows)==2
    with contextlib.ExitStack() as stack:
        clients=[stack.enter_context(access(m)) for m in rows]
        gate=threading.Barrier(2)
        def visit(i):
            f,c,token=clients[i]
            ns=rows[i]['name']
            user=rows[i]['labels'][owner]
            cfg=yaml.safe_load(f.read_text())
            def call(*args,path=f,denied=False):
                p=sp.run(['kubectl','--kubeconfig',str(path),'--request-timeout=10s','-n','demo',*args],capture_output=True,text=True,timeout=18)
                if denied:
                    if not p.returncode or not re.search('Forbidden|Unauthorized|must be logged in|provide credentials',p.stderr,re.I):raise ValueError('unexpected denial result')
                elif p.returncode:raise ValueError('visitor operation failed '+args[0])
                return p.stdout.strip()
            gate.wait(10)
            start=time.monotonic()
            key='marker-'+runid
            call('create','configmap',key,'--from-literal=user='+user)
            gate.wait(20)
            for _ in range(3):
                assert call('get','cm',key,'-o','jsonpath={.data.user}')==user
            for res in ['secrets','pods','nodes','clusterrolebindings']:
                call('get',res,denied=True)
            call('get','cm','-n','kube-system',denied=True)
            cross=f.parent/'cross'
            cfg['clusters'][0]['cluster']=clients[1-i][1]
            cross.write_text(json.dumps(cfg))
            call('get','cm',key,path=cross,denied=True)
            end=time.monotonic()
            call('delete','cm',key)
            print(ns,user,'own create/read/delete OK; cross token, secrets, pods, nodes, RBAC, kube-system denied')
            return start,end
        runid=secrets.token_hex(4)
        with ThreadPoolExecutor(2) as pool: times=list(pool.map(visit,[0,1]))
        overlap=min(v[1] for v in times)-max(v[0] for v in times)
        assert overlap>0
        print('simultaneous seconds',round(overlap,2))

def web(rows):
    action,user,until,duration=sys.argv[2:]
    if not re.fullmatch('web-[a-f0-9]{32}',user): raise ValueError('invalid')
    matches=[m for m in rows if m['labels'][owner]==user]
    if action=='open':
        if matches or len(rows)>=2 or not 50<int(until)-time.time()<=900: raise ValueError('capacity')
        if hashlib.sha256((base/'vc.tgz').read_bytes()).hexdigest()!='9c6b478352e5a259a2b47f49f9b496402892454b8ef29e909fe5af000e79246a':raise ValueError('chart')
        start(user,0,int(until))
        matches=[m for m in sessions() if m['labels'][owner]==user]
    m,=matches
    if action=='close':
        clean(m)
        return
    def valid():
        if int(m['labels'][expiry])!=int(until) or time.time()>=int(until):raise ValueError('expired')
    valid()
    if action=='open':
        k('rollout','status','-n',m['name'],'deploy/lab','--timeout=100s',timeout=110)
        for _ in range(30):
            if k('get','secret','vc-lab','--ignore-not-found','-n',m['name'],'-o','name'):break
            time.sleep(1)
    with access(m,seed=action=='open') as (f,_,__):
        def demo(*args):
            valid()
            return k('--kubeconfig',str(f),'--request-timeout=6s','-n','demo',*args)
        if action=='create':demo('create','cm','hello','--from-literal=visitor='+user[-8:])
        if action=='delete':demo('delete','cm','hello','--ignore-not-found')
        items=[]
        for obj in json.loads(demo('get','deployments,services,configmaps','-o','json'))['items']:
            meta=obj['metadata']
            kind=obj['kind']
            name=meta['name']
            if name not in ('hello','cafe') or meta['namespace']!='demo':continue
            if kind=='ConfigMap' and obj['data'].get('visitor')!=user[-8:]:raise ValueError('isolation')
            row={key:obj[key] for key in ('apiVersion','kind')}
            row['metadata']={'name':name,'namespace':'demo'}
            row['data' if kind=='ConfigMap' else 'spec']=obj.get('data',obj.get('spec',{}))
            row['yaml']=yaml.safe_dump(row,sort_keys=False)
            items.append(row)
        valid()
        if not {'Deployment','Service'}.issubset(i['kind'] for i in items):
            raise ValueError('sample inventory incomplete')
        if action=='open':
            # The provisional deadline still bounds failed provisioning.
            ready=int(time.time())+int(duration)
            if not 60<=int(duration)<=900:raise ValueError('duration')
            current=next(x for x in sessions() if x['uid']==m['uid'])
            if current.get('deletionTimestamp'):raise ValueError('terminated')
            k('label','ns',m['name'],expiry+'='+str(ready),'--overwrite',
              '--resource-version='+current['resourceVersion'])
            until=ready
        print('SNAPSHOT='+json.dumps(dict(items=items,expires=int(until)),separators=(',',':')))

def main():
    if not __debug__ or not os.getenv('KUBECONFIG') or not os.getenv('KI2_LAB_UID'):
        raise SystemExit('Set dedicated KUBECONFIG and expected KI2_LAB_UID (kube-system UID)')
    if k('get','namespace','kube-system','-o','jsonpath={.metadata.uid}').strip()!=os.environ['KI2_LAB_UID']:
        raise SystemExit('Unexpected host cluster')
    mode=sys.argv[1]
    rows=sessions()
    if mode=='web': web(rows)
    elif mode=='start':
        if hashlib.sha256((base/'vc.tgz').read_bytes()).hexdigest()!='9c6b478352e5a259a2b47f49f9b496402892454b8ef29e909fe5af000e79246a':
            raise ValueError('chart checksum')
        ttl=int(sys.argv[2])
        if not 60<=ttl<=1800 or rows: raise ValueError('capacity or ttl')
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda u:start(u,ttl),['trial-a','trial-b']))
    elif mode=='status':
        for m in rows:
            n=m['name']
            print(n,m['labels'][owner],int(m['labels'][expiry])-int(time.time()))
            print(k('get','pods,svc,quota','-n',n))
            print(k('get','events','-n',n,'--field-selector=type=Warning','-o','custom-columns=MSG:.message')[-450:])
    elif mode=='verify': verify(rows)
    elif mode=='logs':
        for m in rows:
            n=m['name']
            print(n,k('get','secret','-n',n,'-o','name'))
            print(k('get','pods','-n',n))
            try:
                for line in k('logs','-n',n,'deploy/lab','--tail=14').splitlines():
                    if not re.search('secret|token|password|key|auth|cert',line,re.I):print(line[:175])
            except RuntimeError:print('logs unavailable')
    elif mode=='empty':
        if rows:raise ValueError('still active')
        print('no managed sessions')
    elif mode=='shorten':
        assert len(rows)==2
        for m in rows:
            n=m['name']
            t=int(time.time())+(45 if m['labels'][owner]=='trial-a' else 160)
            if m['labels'][owner] in ('trial-a','trial-b') and int(m['labels'][expiry])>t:
                print(k('label','namespace',n,expiry+'='+str(t),'--overwrite','--resource-version='+m['resourceVersion']))
    elif mode=='expire':
        for m in rows:
            if not m.get('deletionTimestamp') and int(m['labels'][expiry])<=time.time():clean(m)
    else: raise ValueError('mode')
if __name__=='__main__': main()
