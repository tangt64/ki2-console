"""Fixed host-side sandbox for Cilium kind and dedicated CAPO labs."""
import base64
import json
import os
import pty
import subprocess
import contextlib
import time
from pathlib import Path

import session as lab
import sandbox
import pool_capacity

IMAGE = 'docker.io/library/busybox@sha256:73aaf090f3d85aa34ee199857f03fa3a95c8ede2ffd4cc2cdb5b94e566b11662'
NAME = 'practice'
LABEL = {'app': 'ki2-practice'}
LIMITS = {'cpu': '150m', 'memory': '96Mi', 'ephemeral-storage': '32Mi'}


def apply(ns, kind, name, body, version):
    doc = dict(apiVersion=version, kind=kind, metadata=dict(name=name, namespace=ns), **body)
    lab.k('apply', '-n', ns, '-f', '-', data=json.dumps(doc))


def capo():
    return os.getenv('KI2_PROFILE')=='capo5'


def check_worker():
    uid=lab.k('get','ns','kube-system','-o','jsonpath={.metadata.uid}')
    if not uid or uid!=os.environ['KI2_LAB_UID']:raise PermissionError()
    rc=json.loads(lab.k('get','runtimeclass',sandbox.HANDLER,'-o','json'))
    if rc['handler']!=sandbox.HANDLER or rc['scheduling']['nodeSelector']!={'ki2.io/pool':'playground'}:raise PermissionError()
    nodes=json.loads(lab.k('get','nodes','-l','ki2.io/pool=playground','-o','json'))['items']
    pool_capacity.validate(nodes,pool_capacity.capacity())
    ds=json.loads(lab.k('-n','kube-system','get','ds','calico-node','-o','json'))['status']
    if not ds.get('numberReady') or ds['numberReady']!=ds['desiredNumberScheduled']:raise PermissionError()


def check_policy(ns):
    rules=json.loads(lab.k('-n',ns,'get','networkpolicy','-o','json'))['items']
    denied=False
    for item in rules:
        spec=item['spec']
        if spec.get('podSelector')=={} and not spec.get('ingress') and not spec.get('egress'):
            denied=denied or set(spec['policyTypes'])=={'Ingress','Egress'}
        elif spec.get('podSelector',{}).get('matchLabels',{}).get('app')!='vcluster':
            raise PermissionError()
    if not denied:raise PermissionError()


def prepare(meta):
    ns = meta['name']
    if capo():
        check_worker()
        check_policy(ns)
    else:
        # Cilium excludes local host identities from normal CIDR rules.
        port = dict(ports=[dict(port='6443', protocol='TCP')])
        spec = dict(endpointSelector=dict(matchLabels=dict(app='vcluster', release='lab')),
                    egress=[dict(toEntities=['kube-apiserver','host'], toPorts=[port])])
        apply(ns,'CiliumNetworkPolicy','lab-api',dict(spec=spec),'cilium.io/v2')
        apply(ns,'CiliumNetworkPolicy','practice-deny',dict(spec=sandbox.POLICY),'cilium.io/v2')
    v='rbac.authorization.k8s.io/v1'
    rules=[dict(apiGroups=[''],resources=['pods','pods/log'],verbs=['get'],resourceNames=[NAME]),
           dict(apiGroups=[''],resources=['pods/exec'],verbs=['create','get'],resourceNames=[NAME])]
    apply(ns,'ServiceAccount','lab-access',dict(automountServiceAccountToken=False),'v1')
    apply(ns,'Role','lab-access',dict(rules=rules),v)
    apply(ns,'RoleBinding','lab-access',dict(
        roleRef=dict(apiGroup='rbac.authorization.k8s.io',kind='Role',name='lab-access'),
        subjects=[dict(kind='ServiceAccount',name='lab-access',namespace=ns)]),v)


class Practice:
    access_account='lab-access'
    def __init__(self, session):
        self.s=session
        self.ns=session.meta['name']
        self.proc=None
        self.last=0
        self.fd=None
        self.uid=None
        self.tmp=contextlib.ExitStack()
        cfg=json.loads(lab.k('config','view','--minify','--raw','--flatten','-o','json'))
        token=lab.k('-n',self.ns,'create','token',self.access_account,'--duration=31m').strip()
        cfg['users'][0]['user']={'token':token}
        self.conf=lab.private_config(self.tmp,cfg)
        self.cmd=['kubectl','--kubeconfig',str(self.conf),'-n',self.ns]

    def stop(self):
        if self.fd is not None:
            os.close(self.fd)
            self.fd=None
        if self.proc:
            self.proc.terminate()
            try:self.proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
            self.proc=None

    def close(self):
        self.stop()
        self.tmp.close()

    def check(self):
        if self.s.end<=time.time() or (lab.base/'STOP').exists():raise PermissionError()

    def read_only(self,*args):
        # No replay of writes, exec or authentication failures.
        if not args or args[0] not in ('get','logs'):raise ValueError()
        for attempt in range(2):
            self.check()
            try:
                return lab.run(*self.cmd,*args,'--request-timeout=6s',timeout=8)
            except RuntimeError as exc:
                if attempt or not any(t in str(exc).lower() for t in
                    ('context deadline exceeded','i/o timeout','tls handshake timeout','connection reset by peer')):
                    raise
                print('transient read retry',self.ns,args[0],flush=True)
                time.sleep(.4)

    def get(self):
        self.check()
        if not self.uid:return None
        p=json.loads(self.read_only('get','pod',NAME,'-o','json'))
        if p['metadata']['uid']!=self.uid:raise PermissionError()
        return p

    def guard(self):
        if capo():
            check_worker()
            check_policy(self.ns)
            return
        runtime=json.loads(lab.k('get','runtimeclass',sandbox.HANDLER,'-o','json'))
        policy=json.loads(lab.k('-n',self.ns,'get','ciliumnetworkpolicy','practice-deny','-o','json'))
        sandbox.verify(runtime,policy)

    def create(self):
        self.guard()
        if self.uid:raise ValueError()
        self.check()
        remaining=int(self.s.end-time.time())
        if remaining<10:raise PermissionError()
        context=dict(allowPrivilegeEscalation=False,readOnlyRootFilesystem=True,
                     capabilities=dict(drop=['ALL']),runAsNonRoot=True,runAsUser=65532,
                     runAsGroup=65532,seccompProfile=dict(type='RuntimeDefault'))
        script='echo "ready: $HOSTNAME"; echo "$HOSTNAME" >/tmp/index.html; httpd -p 8080 -h /tmp; while :; do date -u; sleep 5; done'
        c=dict(name=NAME,image=IMAGE,command=['/bin/sh','-c',script],workingDir='/tmp',
               securityContext=context,resources=dict(limits=LIMITS,requests=dict(cpu='25m',memory='24Mi')),
               volumeMounts=[dict(name='scratch',mountPath='/tmp')])
        spec=dict(runtimeClassName=sandbox.HANDLER,hostNetwork=False,hostPID=False,hostIPC=False,shareProcessNamespace=False,serviceAccountName='sample',automountServiceAccountToken=False,
                  enableServiceLinks=False,activeDeadlineSeconds=remaining,
                  terminationGracePeriodSeconds=1,restartPolicy='Never',containers=[c],
                  volumes=[dict(name='scratch',emptyDir=dict(medium='Memory',sizeLimit='12Mi'))])
        if os.getenv('KI2_RUN'):
            if pool_capacity.capacity()>5:
                c['resources']['requests'].update(cpu='100m',memory='96Mi')
            spec.update(nodeSelector={'ki2.io/pool':'playground'}, tolerations=[dict(
                key='ki2.io/pool',operator='Equal',value='playground',effect='NoSchedule')])
        p=dict(apiVersion='v1',kind='Pod',metadata=dict(name=NAME,namespace=self.ns,labels=LABEL),spec=spec)
        self.uid=lab.k('create','-n',self.ns,'-f','-','-o','jsonpath={.metadata.uid}',data=json.dumps(p))
        return {'name':NAME,'phase':'Pending'}

    def ready(self):
        p=self.get()
        if not p or p['status']['phase']!='Running':raise ValueError()
        self.guard()
        spec=p['spec']
        if (spec.get('runtimeClassName')!=sandbox.HANDLER or any(spec.get(k) for k in
                ('hostNetwork','hostPID','hostIPC','shareProcessNamespace','automountServiceAccountToken'))
                or len(spec['containers'])!=1 or spec['containers'][0]['image']!=IMAGE):
            raise PermissionError()
        self.verify_network(p)
        info=lab.run(*self.cmd,'exec',NAME,'-c',NAME,'--','cat','/proc/version','/proc/self/limits',timeout=10)
        version,_,limits=info.partition('\n')
        sandbox.verify_guest(version,limits)
        self.check()

    def verify_network(self,p):
        if capo():
            if p['spec']['nodeName'] not in pool_capacity.allowed_workers() or not p['metadata']['annotations'].get('cni.projectcalico.org/podIP'):raise PermissionError()
            return
        ep=json.loads(lab.k('get','ciliumendpoint',NAME,'-n',self.ns,'-o','json'))
        if ep['status']['state']!='ready' or not any(
                x['uid']==self.uid for x in ep['metadata'].get('ownerReferences',[])):
            raise PermissionError()

    def handle(self,b):
        self.check()
        op=b.get('op')
        if set(b)-{'op','input'}:raise PermissionError()
        if op=='create':return self.create()
        if op=='disconnect':
            self.stop()
            return {}
        if op=='status':
            p=self.get()
            if not p:return {'items':[]}
            status=p['status']
            return dict(items=[dict(name=NAME,namespace='demo',phase=status['phase'],
                        addresses=[status['podIP']] if status.get('podIP') else [])])
        if op=='delete':
            self.stop()
            if not self.get():raise ValueError()
            req=dict(apiVersion='v1',kind='DeleteOptions',preconditions=dict(uid=self.uid))
            lab.k('delete','--raw=/api/v1/namespaces/'+self.ns+'/pods/'+NAME,'-f','-',data=json.dumps(req))
            self.uid=None
            return {}
        if op=='logs':
            if not self.get():raise ValueError()
            return dict(text=self.read_only('logs',NAME,'-c',NAME,'--tail=100','--limit-bytes=16384'))
        if op=='connect':
            self.stop()
            self.ready()
            master,slave=pty.openpty()
            try:
                self.proc=subprocess.Popen([*self.cmd,'exec','-it',NAME,'-c',NAME,'--','/bin/sh'],
                    stdin=slave,stdout=slave,stderr=slave,start_new_session=True)
            except Exception:
                os.close(master)
                raise
            finally:os.close(slave)
            self.last=time.monotonic()
            self.fd=master
            os.set_blocking(master,False)
            return {}
        if op!='io' or self.fd is None:raise ValueError()
        self.last=time.monotonic()
        data=base64.b64decode(b.get('input',''),validate=True)
        if len(data)>4096:raise ValueError()
        if data:os.write(self.fd,data)
        try:out=os.read(self.fd,16384)
        except BlockingIOError:out=b''
        except OSError:out=b''
        done=self.proc.poll() is not None
        if done:self.stop()
        return dict(output=base64.b64encode(out).decode(),done=done)
