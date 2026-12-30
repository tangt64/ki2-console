"""HTTPS entry with one-use high entropy invitations. No request header identity."""
import hashlib, os, re, secrets, ssl, threading, time, sqlite3
from http.cookies import SimpleCookie
from urllib.parse import parse_qs, urlsplit
from http.server import ThreadingHTTPServer
import guard_gateway as base
import admin_web, invite_mail

ROOT=base.ROOT
ORIGIN=base.ORIGIN
HOST=urlsplit(ORIGIN)
import json
from pathlib import Path
PAGE=Path(__file__).with_name('welcome.html').read_bytes()
def digest(text):return hashlib.sha256(text.encode()).hexdigest()
def db():return sqlite3.connect(ROOT/'auth/access.db',timeout=4)

class Secure(base.Edge):
    def cookie(self):
        jar=SimpleCookie(self.headers.get('Cookie',''))
        item=jar.get('__Host-ki2')
        return digest(item.value if item else '')

    def principal(self):
        with db() as con:
            row=con.execute('SELECT name FROM auth WHERE id=? AND expires>?',(self.cookie(),time.time())).fetchone()
        return row[0] if row else None

    def end_headers(self):
        self.send_header('Strict-Transport-Security','max-age=86400')
        self.send_header('Referrer-Policy','same-origin')
        super().end_headers()

    def send_header(self,k,v):
        if k.lower()=='set-cookie' and v.startswith('lab4='):v+='; Secure'
        super().send_header(k,v)

    def error(self,status):
        self.send_response(status)
        self.send_header('Cache-Control','no-store')
        self.end_headers()

    def redirect(self,value):
        self.send_response(303)
        self.send_header('Location','/')
        self.send_header('Cache-Control','no-store')
        self.send_header('Set-Cookie','__Host-ki2='+value+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+('7200' if value else '0'))
        self.send_header('Set-Cookie','lab4=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
        self.end_headers()

    def invitation(self):
        post=self.command=='POST'
        mode=invite_mail.provider()
        if mode not in ('smtp','webhook','browser','disabled','internal-api'):return self.error(503)
        if mode=='disabled' and post:return self.error(403)
        enabled=mode not in ('browser','disabled')
        email=None
        if post:
            h=self.headers
            if h.get_all('Origin')!=[ORIGIN] or h.get('Transfer-Encoding') or len(h.get_all('Content-Length',[]))>1:
                return self.error(403)
            size=h.get('Content-Length','0')
            if not re.fullmatch('[0-9]{1,3}',size) or int(size)>400:return self.error(413)
            if enabled:
                try:
                    email=invite_mail.address(json.loads(self.rfile.read(int(size)))['email'])
                except (ValueError,KeyError,TypeError):return self.error(400)
            elif int(size):return self.error(400)
        now=int(time.time())
        item=SimpleCookie(self.headers.get('Cookie','')).get('__Host-request')
        token=item.value if item else ''
        key=digest(token)
        payload={}
        with db() as con:
            con.execute('BEGIN IMMEDIATE')
            con.execute('DELETE FROM requests WHERE expires<=?',(now,))
            row=con.execute('SELECT name,approved FROM requests WHERE id=?',(key,)).fetchone()
            if mode=='disabled':row=None
            if row and row[1]==-1 and post:row=None
            if not row and post:
                if con.execute('SELECT count(*) FROM requests').fetchone()[0]>=100:return self.error(429)
                if email and con.execute('SELECT 1 FROM mail_requests WHERE address=?',(email,)).fetchone():
                    return self.error(409)
                token=secrets.token_urlsafe(32)
                row=('guest-'+secrets.token_hex(6),0)
                con.execute('INSERT INTO requests VALUES(?,?,?,0)',(digest(token),row[0],now+3600))
                if email:con.execute('INSERT INTO mail_requests(name,address) VALUES(?,?)',(row[0],email))
            if row:
                payload['name']=row[0]
                if row[1]==-1:
                    payload={'rejected':True}
                elif row[1] in (invite_mail.SENDING,invite_mail.SENT,invite_mail.FAILED):
                    payload['delivery']={3:'sending',4:'sent',5:'failed'}[row[1]]
                    if row[1]==invite_mail.SENT and not con.execute('SELECT 1 FROM invites WHERE name=? AND expires>?',(row[0],now)).fetchone():
                        payload['delivery']='expired'
                elif row[1] in (1,2):
                    code=digest('invite:'+token)
                    if row[1]==1:
                        con.execute('INSERT INTO invites VALUES(?,?,?)',(digest(code),row[0],now+900))
                        con.execute('UPDATE requests SET approved=2,expires=? WHERE id=?',(now+900,key))
                    if con.execute('SELECT 1 FROM invites WHERE id=? AND expires>?',(digest(code),now)).fetchone():
                        payload['code']=code
                    else:payload={}
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','private, no-store')
        if post and token:self.send_header('Set-Cookie','__Host-request='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600')
        self.end_headers()
        payload['emailEnabled']=enabled
        payload['directOnly']=mode=='disabled'
        self.wfile.write(json.dumps(payload).encode())

    def forward(self):
        if self.headers.get_all('Host')!=[HOST.netloc]:return self.error(403)
        if (ROOT/'STOP').exists():return self.error(503)
        if self.path in ('/admin','/admin/'):return admin_web.handle(self,db,ORIGIN)
        if self.path=='/invitation':return self.invitation()
        if self.command=='GET' and self.path in ('/console/','/console'):
            self.send_response(200)
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(Path(__file__).with_name('tour.html').read_bytes())
            return
        if self.command=='POST':
            if self.headers.get_all('Origin')!=[ORIGIN]:return self.error(403)
            if self.path=='/logout':
                with db() as con:con.execute('DELETE FROM auth WHERE id=?',(self.cookie(),))
                return self.redirect('')
            if self.path=='/login':
                if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length',[]))!=1:return self.error(400)
                n=self.headers['Content-Length']
                if not re.fullmatch('[0-9]{1,3}',n) or int(n)>256:return self.error(400)
                now=time.time()
                with base.lock:
                    while base.failed and base.failed[0]<now-60:base.failed.popleft()
                    if len(base.failed)>=25:return self.error(429)
                code=parse_qs(self.rfile.read(int(n)).decode(errors='replace')).get('code',[''])[0]
                sid=secrets.token_urlsafe(32)
                with db() as con:
                    con.execute('BEGIN IMMEDIATE')
                    con.execute('DELETE FROM auth WHERE expires<=?',(now,))
                    row=con.execute('SELECT name FROM invites WHERE id=? AND expires>?',(digest(code),now)).fetchone()
                    if not row:
                        with base.lock:base.failed.append(now)
                        return self.error(401)
                    con.execute('DELETE FROM invites WHERE id=?',(digest(code),))
                    con.execute('DELETE FROM requests WHERE name=?',(row[0],))
                    con.execute('INSERT OR REPLACE INTO auth VALUES(?,?,?)',(digest(sid),row[0],now+7200))
                return self.redirect(sid)
        if self.command=='GET' and self.path=='/' and not self.principal():
            self.send_response(200)
            self.send_header('Content-Type','text/html; charset=utf-8')
            nonce=secrets.token_urlsafe(22)
            self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
            self.send_header('Cache-Control','no-store')
            self.end_headers()
            return self.wfile.write(PAGE.replace(b'<script>',b'<script nonce="'+nonce.encode()+b'">'))
        super().forward()

if __name__=='__main__':
    if HOST.scheme!='https' or os.getuid()==0 or os.getenv('KUBECONFIG'):raise SystemExit('HTTPS and unprivileged identity required')
    os.umask(0o077)
    with db() as con:
        admin_web.init(con)
        con.execute('CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY,name TEXT UNIQUE,expires INTEGER,approved INTEGER)')
        invite_mail.init(con)
        for table in ('auth','invites'):
            con.execute(f'CREATE TABLE IF NOT EXISTS {table} (id TEXT PRIMARY KEY,name TEXT UNIQUE,expires INTEGER)')
        admin_web.activity_init(con)
    con.close()
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version=ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(ROOT/'tls.crt',ROOT/'tls.key')
    class Server(ThreadingHTTPServer):
        request_queue_size=64
        admissions=threading.BoundedSemaphore(48)

        def process_request(self,conn,addr):
            if not self.admissions.acquire(False):
                self.shutdown_request(conn)
                return
            try:super().process_request(conn,addr)
            except BaseException:
                self.admissions.release()
                raise

        def process_request_thread(self,conn,addr):
            try:
                conn.settimeout(4)
                conn.do_handshake()
                super().process_request_thread(conn,addr)
            except OSError:
                self.shutdown_request(conn)
            finally:self.admissions.release()

        def get_request(self):
            conn,addr=super().get_request()
            conn.settimeout(8)
            return context.wrap_socket(conn,server_side=True,do_handshake_on_connect=False),addr
    address=('127.0.0.1',HOST.port or 443)
    if os.getenv('KI2_CONTAINER_EDGE')=='1':
        address=('0.0.0.0',19895)
    Server(address,Secure).serve_forever()
