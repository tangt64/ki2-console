#!/bin/bash
set -euo pipefail
exec >>/var/log/ki2-sandbox-setup.log 2>&1
cd "$(mktemp -d)"
curl -fsSL --retry 3 --max-time 100 https://storage.googleapis.com/gvisor/releases/release/20261214.0/x86_64/gvisor.tar.zstd -o bundle
echo '0017f87e94d855d103158a2d506933ba9ea047010d3edeaba5c8e93a6813a18c5fdb0e9e6c98b9605d8e8377244a121a9937eb0aec4154b4fa6d3c3bef6c51fb  bundle'|sha512sum -c -
python3 - <<'PY'
import ctypes as c,tarfile,io
z=c.CDLL('libzstd.so.1')
data=open('bundle','rb').read()
buf=c.create_string_buffer(256<<20)
n=z.ZSTD_decompress(buf,len(buf),data,len(data))
assert 0<n<len(buf)
with tarfile.open(fileobj=io.BytesIO(buf.raw[:n])) as f:
 for exe in ['runsc','containerd-shim-runsc-v1','checkpointgofer','runsc-metric-server','runsc-netgofer','runsc-fd-parking','gvisor-sentry-prewarmer','gvisor-proc-umounter','gvisor_sentry']:
  member,=[m for m in f if m.name.split('/')[-1]==exe and m.isfile()]
  open(exe,'wb').write(f.extractfile(member).read())
PY
install -m 755 runsc containerd-shim-runsc-v1 /usr/local/bin/
install -d -m 755 /usr/local/bin/gvisor-bin
install -m 755 checkpointgofer runsc-metric-server runsc-netgofer runsc-fd-parking gvisor-sentry-prewarmer gvisor-proc-umounter gvisor_sentry /usr/local/bin/gvisor-bin/
restorecon -R /usr/local/bin/gvisor-bin
restorecon /usr/local/bin/{runsc,containerd-shim-runsc-v1}
containerd config dump >ki2-base.toml
test -s ki2-base.toml
if grep -Eq '^version[[:space:]]*=[[:space:]]*2' /etc/containerd/config.toml;then plugin=io.containerd.grpc.v1.cri;else plugin=io.containerd.cri.v1.runtime;fi
ctr oci spec > base.json
python3 - <<'PY'
import json
b=json.load(open('base.json'))
b['process']['rlimits']=[x for x in b['process'].get('rlimits',[]) if x['type']!='RLIMIT_NPROC']+[dict(type='RLIMIT_NPROC',soft=32,hard=32)]
b['linux'].setdefault('resources',{})['pids']={'limit':128}
json.dump(b,open('/etc/containerd/practice.json','w'))
PY
printf '[runsc_config]\nplatform = "systrap"\nin-sandbox-cgroup = "v2"\n' > /etc/containerd/ki2-runsc.toml
cp -n /etc/containerd/config.toml /etc/containerd/ki2-original.toml
if ! grep -q ki2-runsc /etc/containerd/config.toml;then
cat >> /etc/containerd/config.toml <<EOF

[plugins."$plugin".containerd.runtimes.ki2-runsc]
  runtime_type = "io.containerd.runsc.v1"
  runtime_path = "/usr/local/bin/containerd-shim-runsc-v1"
  base_runtime_spec = "/etc/containerd/practice.json"
  [plugins."$plugin".containerd.runtimes.ki2-runsc.options]
    TypeUrl = "io.containerd.runsc.v1.options"
    ConfigPath = "/etc/containerd/ki2-runsc.toml"
EOF
fi
containerd config dump | grep ki2-runsc
systemctl restart containerd
systemctl is-active containerd
rm -f ki2-base.toml checkpointgofer runsc-metric-server runsc-netgofer runsc-fd-parking gvisor-sentry-prewarmer gvisor-proc-umounter gvisor_sentry bundle base.json runsc containerd-shim-runsc-v1
