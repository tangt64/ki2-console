"""Offline KI² dedicated PostgreSQL database backup. Use libpq service settings."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import tempfile
from console_recovery import crypt, read, LIMIT

MAGIC = b'KI2-PG-1\n'


def execute(env, *args, data=None):
    return subprocess.run(args, env=env, check=True, input=data, stdout=subprocess.PIPE,
                          timeout=300).stdout


def database(action, service, bundle, key):
    if not re.fullmatch('[A-Za-z0-9_-]+', service):
        raise ValueError("provide a libpq service name")
    env = dict(os.environ, PGSERVICE=service, PGCONNECT_TIMEOUT="8")
    def query(sql):
        return execute(env, "psql", "-XAtw", "-v", "ON_ERROR_STOP=1", "-c", sql).strip()

    if action == "backup":
        if query("SELECT count(*) FROM public.accounts WHERE admin=1 AND disabled=0") == b'0':
            raise ValueError("missing active administrator")
        query("SELECT * FROM public.identity_scope LIMIT 0")
        # Require an isolated database. Never export browser sessions or one-time tickets.
        with tempfile.TemporaryDirectory(dir=bundle.parent) as td:
            path = Path(td)/"dump"
            execute(env, "pg_dump", "-w", "-Fc", "--table=public.*", "--no-owner",
                    "--no-acl", "--exclude-table-data=public.console_sessions",
                    "--exclude-table-data=public.account_tickets", "-f", str(path))
            content = read(path)
            if len(content)+len(MAGIC)+28 > LIMIT:
                raise ValueError("backup exceeds limit")
            nonce = os.urandom(12)
            dest = Path(td)/"encrypted"
            dest.write_bytes(MAGIC+nonce+crypt(key).encrypt(nonce,content,MAGIC))
            os.link(dest, bundle)
    elif action == "restore":
        if query("SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace") != b'0':
            raise ValueError("restore requires an empty public schema")
        data = read(bundle)
        if not data.startswith(MAGIC):
            raise ValueError("invalid archive")
        payload = data[len(MAGIC):]
        content = crypt(key).decrypt(payload[:12],payload[12:],MAGIC)
        execute(env,"pg_restore","-w","--no-owner","--no-acl","--single-transaction",
                "--exit-on-error","--dbname=service="+service,data=content)
        if query("SELECT (EXISTS(SELECT 1 FROM public.accounts WHERE admin=1 AND disabled=0) "
                 "AND NOT EXISTS(SELECT 1 FROM public.console_sessions))::int") != b'1':
            raise ValueError("do not switch to an unverified database")
    else:
        raise ValueError("unknown action")


if __name__=="__main__":
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("action",choices=["backup","restore"])
    p.add_argument("--service",required=True)
    p.add_argument("--bundle",required=True,type=Path)
    p.add_argument("--key",required=True,type=Path)
    a=p.parse_args()
    database(a.action,a.service,a.bundle,a.key)
    print("Verified",a.action)
