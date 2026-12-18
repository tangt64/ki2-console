"""Local-only guarded beta.4 drill. Dedicated disposable kind host required."""
import base64, json, os, signal, sys, subprocess, time
import urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import full

root=Path(os.environ['KI2_RUN'])
users=json.loads((root/'login').read_text())
processes={}
cookies={}
origin=full.origin
log=open(root/'drill.log','a')

def start(role):
    env=dict(os.environ)
    args=[sys.executable,'-u','guard_worker.py',role]
    if role=='janitor':env['KUBECONFIG']=str(root/'cleaner')
    if role=='edge':
        gid=os.environ['KI2_EDGE_GID']
        args=['setpriv','--reuid='+gid,'--regid='+gid,'--clear-groups','--no-new-privs',
              sys.executable,'-I','-u',str(root/'guard_gateway.py')]
        env={'KI2_RUN':str(root),'PATH':'/usr/bin:/bin'}
    processes[role]=subprocess.Popen(args,env=env,start_new_session=True,stdout=log,stderr=log)
    print('start',role,processes[role].pid,flush=True)

def halt(role):
    p=processes.pop(role,None)
    if p and p.poll() is None:
        os.killpg(p.pid,signal.SIGTERM)
        p.wait(timeout=10)

def call(user='trial-a',path='status',cookie=None,body=None,wrong=False):
    headers={'Origin':origin}
    if user:
        value=user+':'+('bad' if wrong else users[user])
        headers['Authorization']='Basic '+base64.b64encode(value.encode()).decode()
    if cookie is None:cookie=cookies.get(user,'')
    if cookie:headers['Cookie']=cookie
    data=json.dumps(body or {}).encode() if body or path in ['open','close'] else None
    req=urllib.request.Request(origin+'/'+path,headers=headers,data=data)
    try:r=urllib.request.urlopen(req,timeout=25)
    except urllib.error.HTTPError as e:r=e
    with r:
        if r.status==202:cookies[user]=r.headers['Set-Cookie'].split(';')[0]
        return r.status,json.loads(r.read() or b'{}')

def wait(fn,seconds=100):
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        try:
            if fn():return
        except (OSError,ValueError):pass
        time.sleep(1)
    raise TimeoutError(fn)

def ready(u):
    state=call(u)[1].get('state')
    if state=='failed':raise RuntimeError('session failed')
    return state=='ready'

def main():
    full.host()
    if (not __debug__ or not full.guarded or not full.real_pods or full.owned()
            or full.lab.k('config','current-context').strip()!='kind-ki2-guard4'):
        raise RuntimeError('dedicated empty ki2-guard4 required')
    assert not full.stop.exists()
    for role in ['janitor','broker','edge']:start(role)
    wait(lambda:call()[0]==401,20)
    assert call(None)[0]==401 and call(wrong=True)[0]==401
    print('auth OK',flush=True)
    with ThreadPoolExecutor(2) as pool:
        assert [x[0] for x in pool.map(lambda u:call(u,'open'),users_list)]==[202,202]
    assert call('trial-c','open')[0]==429
    assert call('trial-a','open',cookie='')[0]==409
    assert call('trial-b',cookie=cookies['trial-a'])[0]==403
    wait(lambda:all(ready(u) for u in users_list),180)
    print('two users ready, cap, duplicate, cookie isolation OK',flush=True)
    for u in users_list:
        assert call(u,'practice',body={'op':'create'})[0]==200
    def running(u):
        return call(u,'practice',body={'op':'status'})[1]['items'][0]['phase']=='Running'
    wait(lambda:all(running(u) for u in users_list))
    for m in full.owned():
        pods=json.loads(full.lab.k('get','pods','-n',m['name'],'-o','json'))['items']
        assert len(pods)==2 and all(p['spec']['nodeName']=='ki2-guard4-worker' for p in pods)
    print('4 pods on dedicated worker',flush=True)
    def request(i):
        t=time.monotonic()
        code=call(users_list[i%2],'api/v1/configmaps' if i<8 else 'status')[0]
        return code,(time.monotonic()-t)*1000
    with ThreadPoolExecutor(8) as pool:results=list(pool.map(request,range(80)))
    codes=[r[0] for r in results]
    print('load', {c:codes.count(c) for c in set(codes)},'p95 ms',round(sorted(t for _,t in results)[75]),flush=True)
    assert codes==[200]*80
    with ThreadPoolExecutor(6) as pool:
        limited=list(pool.map(lambda _:call('trial-a','api/v1/namespaces')[0],range(100)))
    assert 429 in limited and set(limited)<={200,429}
    assert call('trial-b','api/v1/namespaces')[0]==200
    print('per-session throttling',limited.count(429),'isolated',flush=True)
    time.sleep(11)
    assert call('trial-a','practice',body={'op':'connect'})[0]==200
    full.stop.touch()
    assert call()[0]==503 and call('trial-a','practice',body={'op':'io'})[0]==503
    wait(lambda:not full.owned())
    time.sleep(5)
    full.stop.unlink()
    assert call()[0]==401
    print('emergency stop and revocation OK',flush=True)
    assert call('trial-a','open')[0]==202
    wait(lambda:ready('trial-a'),180)
    m,=full.owned()
    broker_pid=processes['broker'].pid
    descriptors=list(Path('/proc',str(broker_pid),'fd').iterdir())
    assert sum(' (deleted)' in os.readlink(x) for x in descriptors if x.is_symlink())>=3
    halt('broker')
    assert not Path('/proc',str(broker_pid),'fd').exists()
    assert call()[0]==503
    halt('edge')
    full.lab.k('label','ns',m['name'],full.lab.expiry+'='+str(int(time.time()+6)),'--overwrite')
    wait(lambda:not full.owned())
    assert processes['janitor'].poll() is None
    print('independent expiry OK',flush=True)
    start('broker');start('edge')
    wait(lambda:call()[0]==401,20)
    assert call('trial-b','open')[0]==202
    wait(lambda:ready('trial-b'),180)
    assert call('trial-b','close')[0]==200
    wait(lambda:not full.owned())
    print('fresh session after recovery OK',flush=True)

users_list=['trial-a','trial-b']
if __name__=='__main__':
    try:main()
    finally:
        for role in list(processes):halt(role)
