import base64,concurrent.futures,os,time,types,statistics,sys
from verify_capo import Verification,lab,json
from pathlib import Path

def worker(user):
    ns="ki2-b4-verify"+("-"+user if user else "")
    meta=json.loads(lab.k("get","ns",ns,"-o","json"))["metadata"]
    if meta["labels"].get("play.ki2.io/purpose")!="beta4-verification":raise PermissionError()
    s=types.SimpleNamespace(meta=meta,end=time.time()+4450)
    a=Verification(s)
    times=[]
    try:
        a.create()
        for _ in range(45):
            p=a.get()
            if p["status"]["phase"]=="Running":break
            time.sleep(2)
        assert p["status"]["phase"]=="Running",p["status"]["phase"]
        assert "ready: practice" in a.handle({"op":"logs"})["text"]
        print(ns,"RUN",p["spec"]["nodeName"],p["metadata"]["uid"],flush=True)
        for wave in range(2 if user else 1):
            if wave:
                uid=a.uid
                a.close()
                a=Verification(s)
                a.uid=uid
            a.handle({"op":"connect"})
            start=time.monotonic()
            i=0
            while True:
                stamp=time.monotonic()
                expected="ki2_"+(user or 'single')+"_"+str(wave)+"_"+str(i)+"_ok"
                command="printf '%s%s\\n' '"+expected[:-2]+"' 'ok'\n"
                output=b''
                for j in range(90):
                    reply=a.handle(dict(op='io',input=base64.b64encode(command.encode() if not j else b'').decode()))
                    output+=base64.b64decode(reply['output'])
                    if expected.encode() in output:break
                    time.sleep(.2)
                assert expected.encode() in output,'terminal'
                if i%3==0:
                    assert a.handle(dict(op='logs'))['text'].strip()
                    assert a.get()['status']['phase']=='Running'
                times.append(int((time.monotonic()-stamp)*1000))
                if i%15==0:print(ns,wave,i,times[-1],flush=True)
                if not user or time.monotonic()-start>=1800:break
                i+=1
                time.sleep(max(0,20-(time.monotonic()-stamp)))
            a.handle(dict(op="disconnect"))
        print('PASS',ns,len(times),sorted(times)[int(.95*len(times))],flush=True)
        return times
    except Exception as exc:
        print(ns,'failure',type(exc).__name__,str(exc)[:90],flush=True)
        raise
    finally:
        try:
            if a.uid:
                # Scoped cleanup by UID even when visitor credentials have expired.
                req=dict(apiVersion='v1',kind='DeleteOptions',preconditions=dict(uid=a.uid))
                lab.k('delete','--raw=/api/v1/namespaces/'+ns+'/pods/practice','-f','-',data=json.dumps(req))
        finally:a.close()

if __name__=='__main__':
    start=time.monotonic()
    if '--load' in sys.argv:
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            times=sum(pool.map(worker,'abcd'),[])
            print('ALL',len(times),int(time.monotonic()-start),sorted(times)[int(.95*len(times))])
    else:worker('')
