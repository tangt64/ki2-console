"""Concurrent TLS clients. Dedicated disposable local guard4 only."""
import http.cookiejar,json,os,time,ssl,urllib.request,urllib.error,urllib.parse,statistics
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

root=Path(os.environ['KI2_RUN'])
origin='https://127.0.0.1:19895'
ctx=ssl.create_default_context(cafile=str(root.parent/'ca.crt'))
codes=json.loads((root/'codes').read_text())
start=time.monotonic()

class User:
    def __init__(self,user):
        self.name=user
        self.jar=http.cookiejar.CookieJar()
        self.client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar),
            urllib.request.HTTPSHandler(context=ctx),urllib.request.ProxyHandler({}))

    def call(self,path,body=None,ok=200,origin_header=origin):
        if isinstance(body,dict):body=json.dumps(body).encode()
        req=urllib.request.Request(origin+'/'+path,data=body,headers={'Origin':origin_header})
        try:r=self.client.open(req,timeout=30)
        except urllib.error.HTTPError as err:r=err
        with r:
            if r.status!=ok:raise RuntimeError((self.name,path,r.status,ok))
            raw=r.read()
            if raw and r.headers.get_content_type()=='application/json':return json.loads(raw)
            return raw

    def login(self):
        data=urllib.parse.urlencode({'code':codes[self.name]}).encode()
        self.call('status',ok=401)
        self.call('login',data,403,'https://invalid.example')
        self.call('login',data)
        assert any(c.name=='__Host-ki2' and c.secure and c.has_nonstandard_attr('HttpOnly') for c in self.jar)
        self.call('login',data,401)
        self.call('open',{},202)

    def ready(self):
        for _ in range(100):
            state=self.call('status')['state']
            if state=='ready':break
            if state=='failed':raise RuntimeError('failed provision')
            time.sleep(2)
        assert state=='ready'
        assert b'full.js' in self.call('')
        self.call('practice',{'op':'create'})
        for _ in range(45):
            if self.call('practice',{'op':'status'})['items'][0]['phase']=='Running':break
            time.sleep(2)
        assert 'ready: practice' in self.call('practice',{'op':'logs'})['text']
        b=dict(action='create',resource='configmaps',name='same',yaml=json.dumps({'data':{'visitor':self.name}}))
        ticket=self.call('api/operations',b)['ticket']
        self.call('api/operations',dict(action='confirm',ticket=ticket))
        return self.call('status')['id']

    def probe(self,i):
        t=time.monotonic()
        if i%4==0:
            data=self.call('api/operations',dict(action='read',resource='configmaps',name='same'))
            assert 'visitor: '+self.name in data['yaml']
        elif i%4==1:assert self.call('practice',{'op':'logs'})['text'].strip()
        elif i%4==2:assert self.call('practice',{'op':'status'})['items'][0]['phase']=='Running'
        else:assert self.call('status')['state']=='ready'
        return round(1000*(time.monotonic()-t))

def run():
    import full
    full.host()
    assert __debug__ and full.lab.k('config','current-context').strip()=='kind-ki2-guard4'
    count=int(os.getenv('KI2_SOAK_USERS','2'))
    assert 2<=count<=full.capacity
    visitors=[User(n) for n in 'abcde'[:count]]
    times=[]
    with ThreadPoolExecutor(count) as pool:
        list(pool.map(User.login,visitors))
        print('HTTPS, one-use login, CSRF and secure cookie OK')
        for wave in range(2):
            ids=list(pool.map(User.ready,visitors))
            assert len(set(ids))==count
            print('ready',wave,int(time.monotonic()-start))
            i=0
            while min(u.call('status')['left'] for u in visitors)>23:
                times.extend(pool.map(lambda u:u.probe(i),visitors))
                if i%15==0:print('elapsed',int(time.monotonic()-start),'checks',len(times),'p95ms',sorted(times)[int(.95*len(times))])
                i+=1
                time.sleep(5)
            for _ in range(120):
                if len(full.owned())==0:break
                time.sleep(2)
            assert not full.owned()
            for u in visitors:u.call('status',ok=401)
            print('expired',wave,int(time.monotonic()-start))
            if wave==0:
                for u in visitors:u.call('open',{},202)
        for u in visitors:
            u.call('logout',{})
            u.call('status',ok=401)
        print('PASS seconds',int(time.monotonic()-start),'checks',len(times),'p95ms',sorted(times)[int(.95*len(times))])

if __name__=='__main__':run()
