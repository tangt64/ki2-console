# Local kind fixture. Clone market-ci and leave the original pipeline and credentials untouched.
import json, subprocess, sys
from pathlib import Path

def kubectl(*args,body=None):
    return subprocess.check_output(['kubectl','-n','ki2-e2e',*args],input=body)
def get(kind,name):
    return json.loads(kubectl('get',kind,name,'-o','json'))
def install(kind,name,**fields):
    obj=dict(apiVersion='tekton.dev/v1' if kind=='Pipeline' else 'v1',kind=kind,metadata={'name':name},**fields)
    kubectl('apply','-f','-',body=json.dumps(obj).encode())

if json.loads(subprocess.check_output(['kubectl','config','view','--minify','-o','json']))['current-context']!='kind-ki2-ci-1214':
    sys.exit('local fixture only')
spec=get('pipeline','market-ci')['spec']
task=spec['tasks'][0]['taskSpec']
source=get('cm','scripts')['data']['job.py']
head,tail=source.split("labels={'app':'hello'}")
imports=head.split("if os.getenv('FETCH')")[0]
upload=head[head.index('oci='):head.index('b=io.BytesIO()')]
layout="""
root=Path('oci')
(root/'blobs/sha256').mkdir(parents=True)
for data in [manifest,cfg,layer]:
 (root/'blobs/sha256'/sha(data)[7:]).write_bytes(data)
(root/'oci-layout').write_bytes(enc({'imageLayoutVersion':'1.0.0'}))
subject=dict(mediaType=oci+'manifest.v1+json',digest=sha(manifest),size=len(manifest))
(root/'index.json').write_bytes(enc(dict(schemaVersion=2,manifests=[subject])))
Path('subject.json').write_bytes(enc(subject))
"""
publish="""
subject=json.loads(Path('subject.json').read_bytes())
rev=Path('rev').read_text()
image='127.0.0.1:31500/demo/hello@'+subject['digest']
for file,mime in [('report.json','application/vnd.aquasec.trivy.report+json'),('sbom.json','application/spdx+json')]:
 data=Path(file).read_bytes()
 json.loads(data)
 layer=blob(data,'layer.v1.tar')
 layer['mediaType']=mime
 config=blob(b'{}','empty.v1+json')
 manifest=enc(dict(schemaVersion=2,mediaType=oci+'manifest.v1+json',artifactType=mime,subject=subject,config=config,layers=[layer]))
 if call('zot','PUT',path+'manifests/'+sha(manifest),manifest,oci+'manifest.v1+json').status!=201:raise RuntimeError('OCI push')
 refs=json.load(call('zot','GET',path+'referrers/'+subject['digest']))
 if not any(d['digest']==sha(manifest) and d.get('artifactType')==mime for d in refs['manifests']):raise RuntimeError('missing evidence')
 print('REFERRER',mime,sha(manifest))
"""
# Keep trusted policy separate from the application checkout.
install('ConfigMap','ki2-security-demo',data={'job.py':head+layout,'release.py':imports+upload+publish+"labels={'app':'hello'}"+tail,'policy.py':Path('tools/security/policy.py').read_text()})
for v in task['volumes']:
    if v['name']=='job':v['configMap']['name']='ki2-security-demo'
steps=task['steps']
steps[-1]['name']='push'
import copy
release=copy.deepcopy(steps[-1])
release.update(name='gitops',command=['python','/scripts/release.py'])
steps.extend([dict(name='evidence',image='ghcr.io/aquasecurity/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36',
 command=['sh','-ec'],args=[Path('tools/security/evidence.sh').read_text()],computeResources={'limits':{'memory':'1Gi','cpu':'1'}}),
 dict(name='policy',image=release['image'],command=['python','/scripts/policy.py','report.json','subject.json'],volumeMounts=[{'name':'job','mountPath':'/scripts','readOnly':True}]),release])
install('Pipeline','ki2-security-demo',spec=spec)
print(kubectl('create','-f','-','-o','name',body=json.dumps(dict(apiVersion='tekton.dev/v1',kind='PipelineRun',metadata={'generateName':'ki2-security-'},spec={'pipelineRef':{'name':'ki2-security-demo'}})).encode()).decode())
