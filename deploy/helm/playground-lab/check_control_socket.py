"""Local Linux regression for a small POST followed by immediate socket close."""
import os
os.environ['KI2_RUN']='/nonexistent/ki2-mock'
os.environ['KI2_ORIGIN']='https://127.0.0.1:19895'
import os,sys,threading,socketserver,tempfile,http.client,socket,contextlib
from pathlib import Path
import full
class Client(http.client.HTTPConnection):
 def connect(self):
  self.sock=socket.socket(socket.AF_UNIX)
  self.sock.settimeout(3)
  self.sock.connect(path)
class Demo:
 def __init__(self): self.end=2000000000
 def start(self):pass
class Handler(full.Handler):
 lab_class=Demo
 check_host_pool=False
with tempfile.TemporaryDirectory() as d:
 path=d+'/sock'
 with socketserver.ThreadingUnixStreamServer(path,Handler) as srv:
  threading.Thread(target=srv.serve_forever,daemon=True).start()
  errors={}
  for _ in range(500):
   full.sessions.clear()
   try:
    with contextlib.closing(Client('localhost')) as c:
     c.request('POST','/open',b'{}',{'Host':'127.0.0.1:19895','Origin':full.origin,'X-Lab-User':'test'})
     res=c.getresponse()
     assert res.status==202
     res.read()
   except Exception as e:errors[type(e).__name__]=errors.get(type(e).__name__,0)+1
  print('errors/500',errors)
  srv.shutdown()
  assert not errors
