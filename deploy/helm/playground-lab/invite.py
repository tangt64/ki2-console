"""Issue a single-use invitation to a new identity as the HTTPS service user."""
import argparse, hashlib, os, re, secrets, sqlite3, time
from pathlib import Path

def issue(user, output, ttl):
    if user.startswith('guest-') or not re.fullmatch('[a-z0-9-]{1,32}',user) or not 60<=ttl<=86400:
        raise ValueError('invalid name or lifetime')
    code=secrets.token_urlsafe(32)
    os.umask(0o077)
    now=int(time.time())
    db=Path(os.environ['KI2_RUN'])/'auth/access.db'
    with sqlite3.connect(db) as con:
        con.execute('BEGIN IMMEDIATE')
        for table in ('auth','invites'):
            con.execute(f'CREATE TABLE IF NOT EXISTS {table} (id TEXT PRIMARY KEY,name TEXT UNIQUE,expires INTEGER)')
            con.execute(f'DELETE FROM {table} WHERE expires<=?',(now,))
            if con.execute(f'SELECT 1 FROM {table} WHERE name=?',(user,)).fetchone():
                raise ValueError('identity already active')
        con.execute('INSERT INTO invites VALUES (?,?,?)',(hashlib.sha256(code.encode()).hexdigest(),user,now+ttl))
        with open(output,'x') as f:f.write(code+'\n')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('user')
    parser.add_argument('output')
    parser.add_argument('--ttl',type=int,default=900)
    args=parser.parse_args()
    issue(args.user,args.output,args.ttl)
