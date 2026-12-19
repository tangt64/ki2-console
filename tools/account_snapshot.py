"""Local account database snapshot. Restore only into a fresh offline directory."""
import argparse
import contextlib
import os
from pathlib import Path
import sqlite3
import tempfile

def verify(db):
    if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
        raise ValueError('SQLite integrity check failed')
    if db.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('invalid account references')
    for table in ('accounts','members','user_groups','identity_scope'):
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
            raise ValueError('not an account database')
    if not db.execute('SELECT 1 FROM accounts WHERE admin=1 AND disabled=0').fetchone():
        raise ValueError('missing active administrator')

def snapshot(source, target, restore=False):
    source = Path(source).resolve(strict=True)
    target = Path(target).absolute()
    if restore and (target.name != 'accounts.db' or any(target.parent.iterdir())):
        raise ValueError('restore requires accounts.db in an empty offline directory')
    if target.exists() or target.is_symlink():
        raise FileExistsError(target)
    if source == target:
        raise ValueError('same path')
    with tempfile.TemporaryDirectory(dir=target.parent) as staging:
        tmp = Path(staging)/'verified.db'
        tmp.touch(mode=0o600)
        with contextlib.closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as src, contextlib.closing(sqlite3.connect(tmp)) as dst:
            src.backup(dst,pages=256)
            dst.execute('PRAGMA trusted_schema=OFF')
            verify(dst)
            dst.execute('PRAGMA secure_delete=ON')
            with dst:
                if dst.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_tickets'").fetchone():
                    dst.execute('DELETE FROM account_tickets')
            dst.execute('PRAGMA journal_mode=DELETE')
            verify(dst)
        os.link(tmp,target)
    print('Verified account database:',target.name)

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['backup','restore'])
    parser.add_argument('source')
    parser.add_argument('destination')
    args=parser.parse_args()
    snapshot(args.source,args.destination,args.action=='restore')
