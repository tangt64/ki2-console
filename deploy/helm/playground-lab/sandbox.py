"""Local kind profile. Render files for a dedicated handler, never change runc."""
import copy
import json
import sys
from pathlib import Path

HANDLER = 'ki2-runsc'
NPROC = 32
POLICY = dict(endpointSelector=dict(matchLabels={'app':'ki2-practice'}),
              ingressDeny=[{'fromEntities':['all']}],
              egressDeny=[{'toEntities':['all']}])
RUNTIME = """
[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.ki2-runsc]
  runtime_type = "io.containerd.runsc.v1"
  base_runtime_spec = "/etc/containerd/practice.json"
  [plugins."io.containerd.grpc.v1.cri".containerd.runtimes.ki2-runsc.options]
    TypeUrl = "io.containerd.runsc.v1.options"
    ConfigPath = "/etc/containerd/ki2-runsc.toml"
"""


def profile(base):
    doc = copy.deepcopy(base)
    limits = doc['process'].setdefault('rlimits', [])
    limits[:] = [item for item in limits if item['type'] != 'RLIMIT_NPROC']
    limits.append(dict(type='RLIMIT_NPROC', soft=NPROC, hard=NPROC))
    doc['linux'].setdefault('resources', {})['pids'] = {'limit': 128}
    return doc


def verify(runtime, policy):
    if runtime.get('handler') != HANDLER or policy.get('spec') != POLICY:
        raise PermissionError('sandbox or deny policy mismatch')


def verify_guest(version, limits):
    rows = [line.split() for line in limits.splitlines() if line.startswith('Max processes')]
    if 'gvisor' not in version.lower() or not rows or rows[0][2:4] != [str(NPROC)]*2:
        raise PermissionError('gVisor process guard unavailable')


def render(directory):
    config = (directory/'orig.toml').read_text()
    if 'version = 2' not in config or HANDLER in config:
        raise ValueError('expected a fresh kind containerd v2 config')
    base = json.loads((directory/'base.json').read_text())
    (directory/'practice.json').write_text(json.dumps(profile(base)))
    (directory/'new.toml').write_text(config + RUNTIME)
    (directory/'ki2-runsc.toml').write_text('[runsc_config]\nplatform = "systrap"\nin-sandbox-cgroup = "v2"\n')
    (directory/'runtimeclass.json').write_text(json.dumps(dict(
        apiVersion='node.k8s.io/v1',kind='RuntimeClass',metadata=dict(name=HANDLER),handler=HANDLER)))


if __name__=='__main__':
    render(Path(sys.argv[1]))
