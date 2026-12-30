"""Offline SQLite recovery for KI² Console. Requires python3-cryptography."""
import argparse
import base64
import json
import os
from pathlib import Path
import tempfile
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from account_snapshot import snapshot

HEADER = b"KI2-SQLITE-1\n"
LIMIT = 128 * 1024 * 1024
NAMES = {"accounts.db", "factor.key", "admin-setup.json", "values.yaml"}

def read(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > LIMIT:
        raise ValueError("invalid file: "+path.name)
    return path.read_bytes()

def validate(files):
    if not {"accounts.db", "factor.key"} <= files.keys() <= NAMES or len(files["factor.key"]) != 32:
        raise ValueError("missing state or unexpected files")
    if "admin-setup.json" in files:
        setup = json.loads(files["admin-setup.json"])
        if not setup.get("hash") or setup.get("token"):
            raise ValueError("finish admin setup first")

def crypt(key):
    if key.stat().st_mode & 0o077:
        raise ValueError("restrict key permissions to owner only")
    raw = read(key)
    if len(raw) != 32:
        raise ValueError("expected a 32-byte random key")
    return AESGCM(raw)

def backup(state, bundle, key, values=None):
    if (state/"admin-setup.json").is_symlink():
        raise ValueError("invalid setup state")
    if state.is_symlink() or (state/"accounts.db").is_symlink():
        raise ValueError("invalid state path")
    with tempfile.TemporaryDirectory(dir=bundle.parent) as temp:
        db = Path(temp)/"accounts.db"
        snapshot(state/"accounts.db", db)
        files = {"accounts.db":read(db), "factor.key":read(state/"factor.key")}
        if (state/"admin-setup.json").exists():
            files["admin-setup.json"] = read(state/"admin-setup.json")
        if values:
            files["values.yaml"] = read(values)
        validate(files)
        plain = json.dumps({name:base64.b64encode(data).decode() for name,data in files.items()}).encode()
        nonce = os.urandom(12)
        if len(plain)+len(HEADER)+28 > LIMIT:
            raise ValueError("bundle too large")
        encrypted = HEADER+nonce+crypt(key).encrypt(nonce,plain,HEADER)
        out = Path(temp)/"bundle"
        out.write_bytes(encrypted)
        os.link(out,bundle)

def restore(bundle, output, key):
    data = read(bundle)
    if not data.startswith(HEADER):
        raise ValueError("unsupported format")
    payload = data[len(HEADER):]
    plain = crypt(key).decrypt(payload[:12],payload[12:],HEADER)
    files = {k:base64.b64decode(v,validate=True) for k,v in json.loads(plain).items()}
    validate(files)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp)
        state = stage/"auth-state"
        state.mkdir(mode=0o700)
        db = stage/"source.db"
        db.write_bytes(files.pop("accounts.db"))
        snapshot(db,state/"accounts.db",restore=True)
        for name, raw in files.items():
            ((stage if name=="values.yaml" else state)/name).write_bytes(raw)
        output.mkdir(mode=0o700)
        if (stage/"values.yaml").exists():
            os.link(stage/"values.yaml",output/"values.yaml")
        state.rename(output/"auth-state")

if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action",choices=["backup","restore"])
    p.add_argument("source",type=Path)
    p.add_argument("target",type=Path)
    p.add_argument("--key",type=Path,required=True)
    p.add_argument("--values",type=Path)
    a = p.parse_args()
    if a.action == "backup":
        backup(a.source,a.target,a.key,a.values)
    elif a.values:
        p.error("--values is for backup only")
    else:
        restore(a.source,a.target,a.key)
