"""CAPO dedicated verification only. No changes to the host runtime."""
import json,os,re,time
import pod_lab,session as lab,sandbox

class Verification(pod_lab.Practice):
    access_account='ki2-verifier'
    def guard(self):
        if not re.fullmatch(r'ki2-b4-verify(?:-[a-d])?',self.ns):raise PermissionError()
        if lab.k('get','ns','kube-system','-o','jsonpath={.metadata.uid}')!=os.environ['KI2_LAB_UID']:raise PermissionError()
        rc=json.loads(lab.k('get','runtimeclass',sandbox.HANDLER,'-o','json'))
        if rc['handler']!=sandbox.HANDLER or rc['scheduling']['nodeSelector']!={'ki2.io/pool':'playground'}:raise PermissionError()
        policies=json.loads(lab.k('-n',self.ns,'get','networkpolicy','-o','json'))['items']
        if len(policies)!=1:raise PermissionError()
        spec=policies[0]['spec']
        if spec.get('podSelector')!={} or spec.get('ingress') or spec.get('egress') or set(spec['policyTypes'])!={'Ingress','Egress'}:raise PermissionError()

    def verify_network(self,p):
        if p['spec']['nodeName'] not in pod_lab.pool_capacity.allowed_workers():raise PermissionError()
        if not p['metadata'].get('annotations',{}).get('cni.projectcalico.org/podIP'):raise PermissionError()
        import ipaddress
        target=str(ipaddress.ip_address(lab.k('get','svc','kubernetes','-n','default','-o','jsonpath={.spec.clusterIP}')))
        check=lab.run(*self.cmd,'exec',pod_lab.NAME,'--','sh','-c',
             'if nc -w 2 '+target+' 443 </dev/null; then echo connected; else echo denied; fi',timeout=9)
        if check.strip()!='denied':raise PermissionError()
