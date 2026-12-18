"""Local broker (Unix socket only) or an independent namespace janitor."""
import os, socketserver, time, threading, sys, fcntl
from pathlib import Path
import full
import session as lab

root=Path(os.environ['KI2_RUN'])
class Broker(socketserver.ThreadingMixIn,socketserver.UnixStreamServer):
    daemon_threads=True
    request_queue_size=32

def clean_once():
    for m in full.owned():
        try:
            if not m.get('deletionTimestamp') and (full.stop.exists() or int(m['labels'][lab.expiry])<=time.time()):
                lab.clean(m)
        except Exception as e:print('retry',type(e).__name__,flush=True)

def main(mode):
    with (root/(mode+'.lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if mode=='janitor':
            while True:
                try:clean_once()
                except Exception as e:print('retry list',type(e).__name__,flush=True)
                time.sleep(3)
        full.host()
        sock=root/'broker.sock'
        sock.unlink(missing_ok=True)
        with Broker(str(sock),full.Handler) as server:
            os.chown(sock,0,int(os.environ['KI2_EDGE_GID']))
            sock.chmod(0o660)
            threading.Thread(target=full.sweep,daemon=True).start()
            server.serve_forever()

if __name__=='__main__':
    if sys.argv[1] not in ('broker','janitor'):raise ValueError()
    main(sys.argv[1])
