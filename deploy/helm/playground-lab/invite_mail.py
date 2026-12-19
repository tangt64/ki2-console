"""Approved Playground invitations. SMTP settings live outside the web tree."""
import hashlib
import json
import os
import re
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from pathlib import Path

TTL = 900
COOLDOWN = 60
SENDING, SENT, FAILED = 3, 4, 5


class DeliveryError(Exception):
    pass


class RateLimited(Exception):
    pass


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS mail_requests (
        name TEXT PRIMARY KEY REFERENCES requests(name), address TEXT UNIQUE,
        attempt TEXT, last INTEGER DEFAULT 0, count INTEGER DEFAULT 0)""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS mail_cleanup AFTER DELETE ON requests
        BEGIN DELETE FROM mail_requests WHERE name=OLD.name; END""")


def queued():
    return bool(os.environ.get('KI2_MAIL_KEY'))


def config_file():
    root=Path(os.environ['KI2_RUN'])/'auth'
    if (root/'mail.json').exists():return root/'mail.json'
    return root/'smtp.json'


def address(value):
    if not isinstance(value, str) or len(value)>254 or not re.fullmatch(
            r"[A-Za-z0-9_+%-]+(?:[.][A-Za-z0-9_+%-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}",value):
        raise ValueError()
    if len(value.split('@')[0])>64:
        raise ValueError()
    return value.lower()


def masked(value):
    user, domain = value.split('@')
    return user[0]+'***@'+domain[0]+'***.'+domain.split('.')[-1]


def settings():
    cfg=json.loads(config_file().read_text(encoding='utf8'))
    if not isinstance(cfg,dict):
        raise ValueError()
    if 'mailSmtpHost' in cfg:
        raise ValueError('Use the standalone SMTP schema')
    return cfg


def provider():
    if queued():
        return 'internal-api'
    if not config_file().is_file():
        return 'browser'
    try:
        cfg=settings()
        return cfg.get('provider','smtp')
    except (ValueError,OSError,KeyError,TypeError):
        return 'invalid'


def post_json(cfg, payload, internal=False):
    import http.client
    import socket
    from urllib.parse import urlsplit
    class Local(http.client.HTTPConnection):
        def connect(self):
            self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
            self.sock.settimeout(28)
            self.sock.connect(cfg['socket'])
    if internal and cfg.get('socket'):
        conn=Local('localhost')
        target='/v1/mail/send'
    else:
        u=urlsplit(cfg['url'])
        if u.scheme!='https' or not u.hostname or u.username or u.password or u.fragment:
            raise ValueError()
        conn=http.client.HTTPSConnection(u.hostname,u.port,timeout=12)
        target=(u.path or '/')+('?' + u.query if u.query else '')
    headers={'Content-Type':'application/json','Idempotency-Key':payload['requestId']}
    if internal or cfg.get('tokenFile'):
        token=Path(cfg['tokenFile']).read_text().strip()
        if not token:
            raise ValueError()
        headers['Authorization']='Bearer '+token
    try:
        conn.request('POST',target,json.dumps(payload).encode(),headers)
        response=conn.getresponse()
        if not 200<=response.status<300:
            raise OSError('mail backend refused')
    except http.client.HTTPException:
        raise OSError('mail protocol error') from None
    finally:
        conn.close()


def send(to, code, request_id=None):
    cfg=settings()
    mode=cfg.get('provider','smtp')
    payload=dict(template='playground-invite', to=address(to), code=code,
                 requestId=request_id or secrets.token_hex(16))
    if mode=='internal-api':
        return post_json(cfg,payload,True)
    if mode=='webhook':
        payload.update(expiresIn=TTL,loginUrl=os.environ['KI2_ORIGIN'].rstrip('/')+'/')
        return post_json(cfg,payload)
    if mode!='smtp':
        raise ValueError()
    msg=EmailMessage()
    msg['From']=address(cfg['from'])
    msg['To']=to
    msg['Subject']='[KI² beta.5] Playground 초대 코드'
    location=os.environ['KI2_ORIGIN']+'/ 에서 직접 실습하기를 선택하고 코드를 입력하세요.'
    if os.environ.get('KI2_MAIL_TEST')=='1':
        msg.replace_header('Subject','[beta.5 시험] KI² Playground · 일회용 초대 코드')
        location='격리된 beta.5 로그인 시험용입니다. 공개 beta.4에서는 사용할 수 없습니다.'
    msg.set_content(f"""관리자가 실습을 승인했습니다.

초대 코드
{code}

{location}
다른 기기에서도 사용할 수 있습니다. 발급 후 15분 동안 한 번만 유효합니다.
재발급하면 이전 코드는 무효가 됩니다. 신청하지 않았다면 이 메일을 무시하세요.""")
    host=cfg['host']
    mode=cfg.get('mode','starttls')
    opts=dict(host=host,port=int(cfg.get('port',465 if mode=='ssl' else 587)),timeout=5)
    if mode=='loopback' and host in ('127.0.0.1','::1') and not cfg.get('user'):
        with smtplib.SMTP(**opts) as smtp:
            smtp.send_message(msg)
        return
    if mode not in ('ssl','starttls'):
        raise ValueError()
    context=ssl.create_default_context()
    with (smtplib.SMTP_SSL(**opts,context=context) if mode=='ssl' else smtplib.SMTP(**opts)) as smtp:
        if mode=='starttls':
            smtp.starttls(context=context)
        if cfg.get('user'):
            smtp.login(cfg['user'],cfg['password'])
        smtp.send_message(msg)


def deliver(db,name,action):
    """Reserve a generation before SMTP. Never restore an old code on failure."""
    db.execute('BEGIN IMMEDIATE')
    now=int(time.time())
    row=db.execute("""SELECT address,last,count,approved FROM mail_requests m
        JOIN requests r ON r.name=m.name WHERE m.name=? AND r.expires>?""",(name,now)).fetchone()
    if not row:
        db.rollback()
        return False
    to,last,count,status=row
    if action=='approve' and status!=0 or action=='resend' and status not in (SENDING,SENT,FAILED):
        raise ValueError()
    if count>=4 or count and now-last<COOLDOWN:
        raise RateLimited()
    attempt=secrets.token_hex(16)
    db.execute('DELETE FROM invites WHERE name=?',(name,))
    db.execute('UPDATE requests SET approved=? WHERE name=?',(SENDING,name))
    db.execute('UPDATE mail_requests SET last=?,attempt=?,count=count+1 WHERE name=?',(now,attempt,name))
    if queued():
        db.execute('DELETE FROM links WHERE name=?',(name,))
        db.execute('INSERT OR REPLACE INTO mail_jobs(name,attempt) VALUES(?,?)',(name,attempt))
        return True
    db.commit()
    code=secrets.token_urlsafe(32)
    try:
        send(to,code)
    except (OSError,ValueError,KeyError,TypeError,smtplib.SMTPException):
        db.execute('UPDATE requests SET approved=? WHERE name=? AND name IN (SELECT name FROM mail_requests WHERE attempt=?)',(FAILED,name,attempt))
        db.commit()
        raise DeliveryError() from None
    db.execute('BEGIN IMMEDIATE')
    now=int(time.time())
    if not db.execute("""UPDATE requests SET approved=?, expires=max(expires,?)
        WHERE name=? AND approved=? AND expires>? AND name IN
        (SELECT name FROM mail_requests WHERE attempt=?)""",
        (SENT,now+TTL,name,SENDING,now,attempt)).rowcount:
        raise ValueError()
    db.execute('INSERT INTO invites VALUES(?,?,?)',(hashlib.sha256(code.encode()).hexdigest(),name,now+TTL))
    db.commit()
    return True
