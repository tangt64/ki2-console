import os
import re


def capacity():
    n = int(os.environ.get('KI2_LAB_CAPACITY','2'))
    if not 2 <= n <= 10:
        raise ValueError('capacity must be 2..10')
    if n > 5 and not os.environ.get('KI2_RUN'):
        raise ValueError('guarded pool required')
    return n


def allowed_workers():
    raw = os.environ.get('KI2_VERIFY_NODES', os.environ.get('KI2_VERIFY_NODE',''))
    names = raw.split(',')
    if len(set(names)) != len(names) or any(
        len(name)>253 or not re.fullmatch('[a-z0-9][a-z0-9.-]*',name) for name in names
    ):
        raise PermissionError('invalid worker allowlist')
    return set(names)


def slots(node):
    labels = node['metadata']['labels']
    spec = node['spec']
    if (labels.get('ki2.io/pool') != 'playground'
        or any('node-role.kubernetes.io/'+role in labels for role in ('master','control-plane'))
        or not any(t.get('key')=='ki2.io/pool' and t.get('value')=='playground'
                   and t.get('effect')=='NoSchedule' for t in spec.get('taints',[]))):
        raise PermissionError('not an isolated worker')
    conditions = {c['type']:c['status'] for c in node['status']['conditions']}
    if (spec.get('unschedulable') or node['metadata'].get('deletionTimestamp')
        or conditions.get('Ready')!='True'
        or any(conditions.get(k)!='False' for k in ('MemoryPressure','PIDPressure','DiskPressure'))):
        return 0
    a=node['status']['allocatable']
    mem=re.fullmatch(r'([0-9]+)(Ki|Mi|Gi)',a['memory'])
    if not mem:
        return 0
    mib=int(mem[1])*{'Ki':1,'Mi':1024,'Gi':1048576}[mem[2]]//1024
    cpu=int(a['cpu'][:-1]) if a['cpu'].endswith('m') else int(a['cpu'])*1000
    # Reserve at least 896MiB for system components. Each session budgets
    # 1152MiB vCluster + 96MiB Pod + 64MiB runtime, with burstable CPU.
    return max(0,min((mib-max(896,mib//5))//1312, cpu*4//5//500, (int(a['pods'])-12)//2))


def validate(nodes, requested):
    if {n['metadata']['name'] for n in nodes} != allowed_workers():
        raise PermissionError('unexpected dedicated worker set')
    budget=sum(slots(n) for n in nodes)
    if requested > 10 or budget < requested:
        raise PermissionError('insufficient dedicated capacity')
    return budget
