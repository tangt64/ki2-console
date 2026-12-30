"""Playground invite administration. Only the HTTPS edge can access the database."""
import invite_mail
import hashlib, json, secrets, sqlite3, time, threading
from http.cookies import SimpleCookie
from pathlib import Path

lock=threading.Lock()
failures=[]

def derive(password,salt):
    return hashlib.scrypt(password.encode(),salt=salt,n=2**15,r=8,p=3,maxmem=64*1024*1024)

def init(con):
    con.execute("CREATE TABLE IF NOT EXISTS admin_login (id INTEGER PRIMARY KEY CHECK(id=1),salt BLOB, verifier BLOB)")
    con.execute("CREATE TABLE IF NOT EXISTS admin_session (id TEXT PRIMARY KEY,expires INTEGER)")

def password(con,value):
    if not isinstance(value,str) or not 14<=len(value)<=128:raise ValueError()
    salt=secrets.token_bytes(16)
    con.execute('INSERT OR REPLACE INTO admin_login VALUES(1,?,?)',(salt,derive(value,salt)))
    con.execute('DELETE FROM admin_session')

def check(con,body):
    row=con.execute('SELECT salt,verifier FROM admin_login WHERE id=1').fetchone()
    pwd=body.get('password')
    return (row and isinstance(pwd,str) and len(pwd)<=128 and
            secrets.compare_digest(derive(pwd,row[0]),row[1]) and body.get('user')=='admin')

def activity_init(c):
    # UTC hour buckets, no addresses, account identifiers or invitation tokens.
    c.execute("CREATE TABLE IF NOT EXISTS activity(hour INTEGER,kind TEXT,n INTEGER,PRIMARY KEY(hour,kind))")
    events = {
        "request": "AFTER INSERT ON requests",
        "login": "AFTER INSERT ON auth",
        "sent": "AFTER UPDATE OF approved ON requests WHEN NEW.approved=4 AND OLD.approved!=4",
        "failed": "AFTER UPDATE OF approved ON requests WHEN NEW.approved=5 AND OLD.approved!=5",
    }
    for key, condition in events.items():
        c.execute(f"""CREATE TRIGGER IF NOT EXISTS activity_{key} {condition} BEGIN
            INSERT INTO activity VALUES(CAST(strftime('%s','now') AS INTEGER)/3600,'{key}',1)
            ON CONFLICT(hour,kind) DO UPDATE SET n=n+1;
            DELETE FROM activity WHERE hour<CAST(strftime('%s','now') AS INTEGER)/3600-167;
        END""")

def activity(c,now):
    hour=int(now)//3600
    c.execute('DELETE FROM activity WHERE hour<?',(hour-167,))
    return dict(active=c.execute('SELECT count(*) FROM auth WHERE expires>?',(now,)).fetchone()[0],
                pending=c.execute('SELECT count(*) FROM requests WHERE approved=0 AND expires>?',(now,)).fetchone()[0],
                hours=c.execute('SELECT hour,kind,n FROM activity WHERE hour BETWEEN ? AND ? ORDER BY hour DESC',(hour-167,hour)).fetchall(),
                hour=hour)

def handle(edge,db,origin):
    def reply(status=200,data=None,cookie=None):
        edge.send_response(status)
        edge.send_header('Cache-Control','private, no-store')
        edge.send_header('X-Content-Type-Options','nosniff')
        edge.send_header('X-Frame-Options','DENY')
        if cookie is not None:
            edge.send_header('Set-Cookie','__Host-ki2admin='+cookie+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+('1800' if cookie else '0'))
        if isinstance(data,bytes):
            nonce=secrets.token_urlsafe(22)
            edge.send_header('Content-Type','text/html; charset=utf-8')
            edge.send_header('Content-Security-Policy',"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
            raw=data.replace(b'__NONCE__',nonce.encode())
        else:
            edge.send_header('Content-Type','application/json')
            raw=json.dumps(data or {}).encode()
        edge.end_headers()
        edge.wfile.write(raw)
    if edge.command=='GET':return reply(data=Path(__file__).with_name('admin.html').read_bytes())
    h=edge.headers
    if h.get_all('Origin')!=[origin] or h.get_all('Content-Type')!=['application/json'] or h.get_all('X-KI2-Admin')!=['1']:return reply(403)
    if h.get('Transfer-Encoding') or len(h.get_all('Content-Length',[]))!=1 or not h['Content-Length'].isdigit() or len(h['Content-Length'])>4 or int(h['Content-Length'])>2048:return reply(413)
    try:
        body=json.loads(edge.rfile.read(int(h['Content-Length'])))
        if not isinstance(body,dict):return reply(400)
        op=body.get('action')
        item=SimpleCookie(h.get('Cookie','')).get('__Host-ki2admin')
        digest=lambda v:hashlib.sha256(v.encode()).hexdigest()
        sid=digest(item.value if item else '')
        with lock,db() as con:
            now=int(time.time())
            if op=='login':
                failures[:]=[v for v in failures if v>now-60]
                if len(failures)>=8:return reply(429)
                if not check(con,body):
                    failures.append(now)
                    return reply(401)
                token=secrets.token_urlsafe(32)
                con.execute('DELETE FROM admin_session WHERE expires<=? OR id=?',(now,sid))
                con.execute('INSERT INTO admin_session VALUES(?,?)',(digest(token),now+1800))
                con.commit()
                return reply(cookie=token)
            if not con.execute('SELECT 1 FROM admin_session WHERE id=? AND expires>?',(sid,now)).fetchone():return reply(401)
            if op=='logout':
                con.execute('DELETE FROM admin_session WHERE id=?',(sid,))
                con.commit()
                return reply(cookie='')
            if op=='password':
                if not check(con,body):return reply(403)
                password(con,body.get('new'))
                con.commit()
                return reply(cookie='')
            if op not in ('list','issue','revoke','approve','reject','resend'):return reply(400)
            if op=='issue' and body.get('ttl') not in (900,3600,86400):return reply(400)
            if op!='list' and not isinstance(body.get('name'),str):return reply(400)
            from invite_admin import control
        result=control(body)
        if op=='list':
            with db() as c:result['activity']=activity(c,now)
        return reply(data=result)
    except (ValueError,KeyError,TypeError,UnicodeError,sqlite3.IntegrityError):return reply(409)
    except invite_mail.DeliveryError:return reply(502)
    except invite_mail.RateLimited:return reply(429)
    except sqlite3.Error:return reply(503)

if __name__=='__main__':
    import os,sys
    with sqlite3.connect(Path(os.environ['KI2_RUN'])/'auth/access.db') as con:
        init(con)
        if con.execute('SELECT 1 FROM admin_login').fetchone():raise SystemExit('already initialized')
        password(con,sys.stdin.readline().strip())
