import {nsOK} from '../server/kube.mjs'
export async function syncBinding(call,config){
  const {userId,release,namespace,accessNamespace,allNamespaces}=config
  if(!userId)return
  if(!/^[1-9][0-9]*$/.test(userId)||![release,namespace,accessNamespace].every(nsOK))throw Error('invalid binding configuration')
  const name=allNamespaces?('ki2-reader-'+namespace+'-'+release).slice(0,63).replace(/-$/,''):'ki2-portal-reader'
  const url='/apis/rbac.authorization.k8s.io/v1/'+(allNamespaces?'clusterrolebindings/':'namespaces/'+accessNamespace+'/rolebindings/')+name
  const current=await call(url)
  const {metadata:m,roleRef,subjects=[]}=current.data||{}
  if(current.status!==200||!m?.uid||!m.resourceVersion||m.deletionTimestamp||
     m.labels?.['console.ki2.example/access']!==release||m.annotations?.['meta.helm.sh/release-namespace']!==namespace||
     m.annotations?.['meta.helm.sh/release-name']!==release||roleRef?.name!==name||
     roleRef.kind!==(allNamespaces?'ClusterRole':'Role'))throw Error('unmanaged reader binding')
  const subject={kind:'User',apiGroup:'rbac.authorization.k8s.io',name:'ki2:terminal-lab:'+userId}
  if(subjects.length===1&&subjects[0].kind==='User'&&subjects[0].name===subject.name)return
  const patch={metadata:{uid:m.uid,resourceVersion:m.resourceVersion},subjects:[subject]}
  const r=await call(url,'PATCH',patch,'application/merge-patch+json')
  if(r.status!==200)throw Error('binding conflict')
}
