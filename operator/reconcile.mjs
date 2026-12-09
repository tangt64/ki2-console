import {nsOK} from '../server/kube.mjs'
export function desired(cr,config){
  const {name,namespace,uid}=cr.metadata
  if(!nsOK(name)||!name.startsWith('ki2-')||namespace!==config.namespace||!uid)throw Error('invalid identity')
  const replicas=cr.spec?.replicas??1
  if(!Number.isInteger(replicas)||replicas<1||replicas>5)throw Error('invalid replicas')
  const labels={'app.kubernetes.io/instance':name,'app.kubernetes.io/managed-by':'ki2-operator'}
  const metadata={namespace,name,labels,ownerReferences:[{apiVersion:cr.apiVersion,kind:cr.kind,name,uid,controller:true}]}
  const probe={httpGet:{path:'/healthz',port:8080},periodSeconds:10}
  const container={name:'console',image:config.image,ports:[{containerPort:8080}],env:[{name:'KI2_API',value:'https://kubernetes.default.svc'},{name:'KI2_CA',value:'/trust/ca.crt'},{name:'BIND',value:'0.0.0.0'}],volumeMounts:[{name:'tmp',mountPath:'/tmp'},{name:'ca',mountPath:'/trust',readOnly:true}],securityContext:{allowPrivilegeEscalation:false,readOnlyRootFilesystem:true,capabilities:{drop:['ALL']}},readinessProbe:probe,livenessProbe:probe,resources:{requests:{cpu:'25m',memory:'48Mi'},limits:{cpu:'500m',memory:'256Mi'}}}
  const template={metadata:{labels},spec:{automountServiceAccountToken:false,securityContext:{runAsNonRoot:true,runAsUser:1000,seccompProfile:{type:'RuntimeDefault'}},containers:[container],volumes:[{name:'tmp',emptyDir:{medium:'Memory',sizeLimit:'64Mi'}},{name:'ca',configMap:{name:'kube-root-ca.crt'}}]}}
  if(config.pullSecret&&!nsOK(config.pullSecret))throw Error('invalid pull secret')
  template.spec.imagePullSecrets=config.pullSecret?[{name:config.pullSecret}]:[]
  return [{apiVersion:'apps/v1',kind:'Deployment',metadata,spec:{replicas,selector:{matchLabels:labels},template}},{apiVersion:'v1',kind:'Service',metadata:{...metadata},spec:{type:'ClusterIP',selector:labels,ports:[{port:80,targetPort:8080}]}}]
}
export async function reconcile(call,cr,config){
  if(cr.metadata.deletionTimestamp)return
  let ready=0
  for(const obj of desired(cr,config)){
    const deployment=obj.kind==='Deployment'
    const path=(deployment?'/apis/apps/v1':'/api/v1')+'/namespaces/'+config.namespace+(deployment?'/deployments/':'/services/')+obj.metadata.name
    const prev=await call(path)
    if(prev.status!==404){
      if(prev.status!==200||!prev.data.metadata.ownerReferences?.some(x=>x.controller&&x.uid===cr.metadata.uid))throw Error('resource collision or access denied')
      obj.metadata.resourceVersion=prev.data.metadata.resourceVersion
      if(deployment && prev.data.spec?.template?.spec?.imagePullSecrets?.length)
        obj.spec.template.spec.imagePullSecrets.unshift({$patch:'replace'})
    }
    // Legacy POST-created Deployments have image fields owned by the API's
    // default manager. Merge named containers and volumes under the UID/RV guard.
    const result=prev.status===404
      ? await call(path.slice(0,path.lastIndexOf('/'))+'?fieldManager=ki2-operator','POST',obj)
      : await call(path+'?fieldManager=ki2-operator','PATCH',obj,
          deployment?'application/strategic-merge-patch+json':'application/apply-patch+yaml')
    if(![200,201].includes(result.status))throw Error('reconcile '+obj.kind+' HTTP '+result.status)
    if(deployment){
      const {status,metadata}=result.data
      if(metadata?.generation && status?.observedGeneration===metadata.generation &&
         status.updatedReplicas===obj.spec.replicas && status.replicas===obj.spec.replicas)
        ready=status.availableReplicas||0
    }
  }
  return ready
}
