"""Independent in-cluster cleaner. Reopen projected credentials on each request."""
import json, os, re, ssl, time, urllib.request, urllib.error
from pathlib import Path

mount=Path('/var/run/ki2')
base='https://kubernetes.default.svc/api/v1/namespaces'
stamp=Path('/health/last')
previous=None

def api(path,body=None):
    global previous
    token=mount/'token'
    with token.open() as f:
        inode=os.fstat(f.fileno()).st_ino
        auth=f.read().strip()
    req=urllib.request.Request(base+path,method='GET' if body is None else 'DELETE',
        data=json.dumps(body).encode() if body else None,
        headers={'Authorization':'Bearer '+auth,'Content-Type':'application/json'})
    with urllib.request.urlopen(req,context=ssl.create_default_context(cafile=str(mount/'ca.crt')),timeout=6) as res:
        result=json.load(res)
    if previous!=inode:
        print('credential refreshed' if previous else 'credential active',int(time.time()),flush=True)
        previous=inode
    return result

def sweep():
    rows=api('?labelSelector=play.ki2.io%2Fpool%3Dguard4')['items']
    for row in rows:
        m=row['metadata']
        tags=m['labels']
        if (m.get('deletionTimestamp') or tags.get('play.ki2.io/managed')!='beta3' or
            not re.fullmatch('ki2-play-[0-9a-f]{16}',m['name']) or
            not re.fullmatch('full4-[0-9a-f]{24}',tags.get('play.ki2.io/owner',''))):continue
        when=tags.get('play.ki2.io/expires','')
        if not when.isdecimal() or int(when)>time.time():continue
        try:
            api('/'+m['name'],dict(apiVersion='v1',kind='DeleteOptions',preconditions={'uid':m['uid']}))
            print('expired',m['name'],flush=True)
        except urllib.error.HTTPError as exc:
            if exc.code!=404:raise
    stamp.touch()

while True:
    try:sweep()
    except Exception as exc:print('cleanup failed',type(exc).__name__,getattr(exc,'code',None),flush=True)
    time.sleep(5)
