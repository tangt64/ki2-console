"""Isolated beta.5 email queue. Only approved attempts can be claimed."""
import json
import re
import secrets
import time
from pathlib import Path

import invite_mail as mail


def init(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS mail_jobs(name TEXT PRIMARY KEY, attempt TEXT UNIQUE, claimed INTEGER);
    CREATE TRIGGER IF NOT EXISTS cancel_job AFTER DELETE ON mail_requests
      BEGIN DELETE FROM mail_jobs WHERE name=OLD.name; END;
    CREATE TRIGGER IF NOT EXISTS revoke_link AFTER DELETE ON auth
      BEGIN DELETE FROM links WHERE name=OLD.name; END;
    """)


def process(db, result):
    now=int(time.time())
    db.execute('BEGIN IMMEDIATE')
    db.execute('DELETE FROM requests WHERE expires<=?',(now,))
    db.execute('DELETE FROM links WHERE expires<=?',(now,))
    db.execute('DELETE FROM admin_session WHERE expires<=?',(now,))
    db.execute('DELETE FROM auth WHERE expires<=?',(now,))
    if not result:
        db.execute("""UPDATE requests SET approved=5 WHERE approved=3 AND name IN
            (SELECT name FROM mail_jobs WHERE claimed<?)""",(now-120,))
        row=db.execute("""SELECT j.name,j.attempt,m.address FROM mail_jobs j
            JOIN mail_requests m ON m.name=j.name AND j.attempt=m.attempt
            JOIN requests r ON r.name=m.name WHERE r.approved=3 AND j.claimed IS NULL
            ORDER BY m.last LIMIT 1""").fetchone()
        if not row:return {}
        name,attempt,address=row
        db.execute('UPDATE mail_jobs SET claimed=? WHERE name=?',(now,name))
        return dict(address=address,attempt=attempt)
    row=db.execute("""SELECT j.name FROM mail_jobs j JOIN requests r ON j.name=r.name
        JOIN mail_requests m ON j.attempt=m.attempt AND m.name=j.name
        WHERE j.attempt=? AND r.approved=3 AND j.claimed>=?""",(result['attempt'],now-120)).fetchone()
    if not row:return {'accepted':False}
    name=row[0]
    if result.get('failed'):
        db.execute('UPDATE requests SET approved=5 WHERE name=?',(name,))
    else:
        if not re.fullmatch('[0-9a-f]{64}',result['digest']) or not re.fullmatch('[A-Za-z0-9_-]{43}',result['token']):
            raise ValueError()
        db.execute('INSERT INTO invites VALUES(?,?,?)',(result['digest'],name,now+mail.TTL))
        db.execute('INSERT OR REPLACE INTO links(name,token,expires) VALUES(?,?,?)',(name,result['token'],now+1100))
        db.execute('UPDATE requests SET approved=4,expires=max(expires,?) WHERE name=?',(now+mail.TTL,name))
    db.execute('DELETE FROM mail_jobs WHERE name=?',(name,))
    return {'accepted':True}


def handle(edge,db,key):
    h=edge.headers
    if (edge.command!='POST' or h.get('Origin') or h.get('Transfer-Encoding')
        or len(h.get_all('Content-Length',[]))!=1 or not re.fullmatch('[0-9]{1,3}',h['Content-Length'])
        or not secrets.compare_digest(h.get('X-KI2-Mail','').encode(),Path(key).read_bytes())):
        return edge.error(403)
    try:
        result=json.loads(edge.rfile.read(int(h['Content-Length'])))
        if not isinstance(result,dict):raise ValueError()
        with db() as con:
            data=process(con,result)
    except (ValueError,KeyError,TypeError):
        return edge.error(400)
    edge.send_response(200)
    edge.send_header('Cache-Control','no-store')
    edge.send_header('Content-Type','application/json')
    edge.end_headers()
    edge.wfile.write(json.dumps(data).encode())
