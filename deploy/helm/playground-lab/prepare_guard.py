"""Prepare throwaway loopback test credentials outside the repository."""
import hashlib
import json
import os
import secrets
import shutil
from pathlib import Path

import session as lab


def main():
    root=Path(os.environ['KI2_RUN']).resolve()
    gid=int(os.environ['KI2_EDGE_GID'])
    if (os.getuid()!=0 or gid<10000 or root.exists() or
            Path(__file__).resolve().parent in root.parents or
            lab.k('config','current-context').strip()!='kind-ki2-guard4' or
            lab.k('get','ns','kube-system','-o','jsonpath={.metadata.uid}')!=os.environ['KI2_LAB_UID']):
        raise RuntimeError('check dedicated kind host, new private path and unused edge UID')
    policy=lab.k('get','validatingadmissionpolicybinding','ki2-janitor','-o','json')
    if 'Deny' not in json.loads(policy)['spec']['validationActions']:
        raise RuntimeError('janitor admission policy required')
    os.umask(0o077)
    root.mkdir()
    cfg=json.loads(lab.k('config','view','--raw','--minify','--flatten','-o','json'))
    token=lab.k('create','token','ki2-janitor','-n','kube-system','--duration=45m').strip()
    cfg['users'][0]['user']={'token':token}
    (root/'cleaner').write_text(json.dumps(cfg))
    users={name:secrets.token_urlsafe(32) for name in ['trial-a','trial-b','trial-c']}
    (root/'login').write_text(json.dumps(users))
    (root/'users.json').write_text(json.dumps({
        name:hashlib.sha256(value.encode()).hexdigest() for name,value in users.items()}))
    shutil.copyfile(Path(__file__).with_name('guard_gateway.py'),root/'guard_gateway.py')
    for name in ('guard_gateway.py','users.json'):
        os.chown(root/name,0,gid)
        (root/name).chmod(0o640)
    root.chmod(0o711)


if __name__=='__main__':
    main()
