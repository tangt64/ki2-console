"""Run on a dedicated local kind host. Creates two short-lived vClusters."""
import full as f
import json, time, threading, urllib.request, urllib.error, http.cookiejar
from concurrent.futures import ThreadPoolExecutor

def client():
    jar=http.cookiejar.CookieJar()
    opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    def call(path,expected=200,**kwargs):
        data=json.dumps(kwargs).encode() if kwargs or path in ('open','close') else None
        req=urllib.request.Request(f.origin+'/'+path,data=data,headers={'Origin':f.origin})
        try:res=opener.open(req,timeout=45)
        except urllib.error.HTTPError as e:res=e
        with res:
            assert res.status==expected,(path,res.status,expected)
            return json.loads(res.read())
    return call

def exercise(call,value):
    for r in f.real:
        for action in ['create','update']:
            payload={'data':{'message':value+action}} if r=='configmaps' else {}
            result=call('api/operations',action=action,resource=r,name='same',yaml=json.dumps(payload))
            call('api/operations',action='confirm',ticket=result['ticket'])
            call('api/operations',403,action='confirm',ticket=result['ticket'])
        assert 'same' in call('api/operations',action='read',resource=r,name='same')['yaml']
    call('api/operations',403,action='list',resource='configmaps',namespace='kube-system')
    call('api/operations',403,action='create',resource='deployments',name='escape',yaml='spec: {replicas: 1}')

def main():
    f.host()
    assert not f.owned()
    server=f.ThreadingHTTPServer(('127.0.0.1',19894),f.Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    threading.Thread(target=f.sweep,daemon=True).start()
    a,b=client(),client()
    try:
        a('open',202)
        b('open',202)
        client()('open',429)
        client()('api/v1/configmaps',401)
        for _ in range(95):
            states=[c('status')['state'] for c in [a,b]]
            if states==['ready','ready']:break
            assert 'failed' not in states
            time.sleep(2)
        assert states==['ready','ready']
        print('two ready, capacity and anonymous checks passed',flush=True)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(exercise,[a,b],['one','two']))
        for c,v in [(a,'one'),(b,'two')]:
            assert v+'update' in c('api/operations',action='read',resource='configmaps',name='same')['yaml']
        print('same name isolation, writes, scope and ticket replay passed',flush=True)
        sa,sb=list(f.sessions.values())
        try:sa.run('get','cm','-n','kube-system')
        except RuntimeError as e:assert 'Forbidden' in str(e)
        else:raise AssertionError()
        for i in range(7):
            try:sa.run('create','cm','limit-'+str(i))
            except RuntimeError as e:
                assert 'quota' in str(e)
                break
        else:raise AssertionError()
        print('visitor RBAC + quota passed',i,flush=True)
        for r in f.real:
            result=b('api/operations',action='delete',resource=r,name='same')
            b('api/operations',action='confirm',ticket=result['ticket'])
            assert not any(x['name']=='same' for x in b('api/v1/'+r)['items'])
        if f.real_pods:
            import check_pods
            check_pods.verify(a,b,sa,sb)
        sa.end=time.time()+1
        time.sleep(2)
        a('status',401)
        a('practice',401,op='io')
        b('status')
        b('close')
        b('status',401)
        for _ in range(60):
            if not f.owned():break
            time.sleep(2)
        assert not f.owned()
        if f.real_pods:assert sa.pod.proc is None and sb.pod.proc is None
        print('delete, expiry, manual close and namespace cleanup passed')
    finally:
        server.shutdown()
        for s in list(f.sessions.values()):
            s.end=0
            s.close()

if __name__=='__main__':main()
