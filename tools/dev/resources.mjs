import {localStreams} from './streams.mjs'
import {randomUUID} from 'node:crypto'
import {parse, stringify} from 'yaml'

const definitions=[
 ['v1','Pod','Service','ConfigMap','ServiceAccount','PersistentVolumeClaim','PersistentVolume','Namespace','ResourceQuota','LimitRange','Node'],
 ['apps/v1','Deployment','DaemonSet','StatefulSet','ReplicaSet'],
 ['batch/v1','Job','CronJob'],
 ['networking.k8s.io/v1','Ingress','NetworkPolicy'],
 ['storage.k8s.io/v1','StorageClass'],
 ['monitoring.coreos.com/v1','PrometheusRule'],
 ['monitoring.coreos.com/v1alpha1','AlertmanagerConfig'],
 ['rbac.authorization.k8s.io/v1','Role','ClusterRole','RoleBinding','ClusterRoleBinding'],
]
const globalKinds=new Set(['Namespace','Node','StorageClass','PersistentVolume','ClusterRole','ClusterRoleBinding'])
const plural={Ingress:'ingresses',NetworkPolicy:'networkpolicies',StorageClass:'storageclasses'}
export const resources=definitions.flatMap(([version,...kinds])=>kinds.map(kind=>{
 const name=plural[kind]||kind.toLowerCase()+'s'
 return {kind,version,namespaced:!globalKinds.has(kind),id:(version.startsWith('rbac.')||version.startsWith('monitoring.'))?version+'/'+name:name}
}))

function manifest(resource,namespace,name){
 const {kind,version:apiVersion}=resource
 const metadata={name}
 if(resource.namespaced)metadata.namespace=namespace
 const doc={kind,apiVersion,metadata}
 const labels={app:name}
 const pod={containers:[{name:'web',image:'nginx:stable-alpine'}]}
 const template={metadata:{labels},spec:pod}
 const storage={storage:'1Gi'}
 switch(kind){
  case 'Pod': metadata.labels=labels;doc.spec=pod;break
  case 'StatefulSet':
  case 'ReplicaSet':
  case 'DaemonSet':
  case 'Deployment':
   doc.spec={selector:{matchLabels:labels},template}
   if(kind!=='DaemonSet')doc.spec.replicas=1
   if(kind==='StatefulSet')doc.spec.serviceName=name
   break
  case 'CronJob':
  case 'Job':
   pod.restartPolicy='Never'
   pod.containers=[{name:'task',image:'busybox:1.36',command:['echo','hello']}]
   doc.spec=kind==='Job'?{template}:{schedule:'0 * * * *',jobTemplate:{spec:{template}}}
   break
  case 'Service':doc.spec={selector:labels,ports:[{port:80,targetPort:80}]};break
  case 'Ingress':doc.spec={defaultBackend:{service:{name:'web',port:{number:80}}}};break
  case 'NetworkPolicy':doc.spec={podSelector:{matchLabels:labels},policyTypes:['Ingress']};break
  case 'StorageClass':doc.provisioner='kubernetes.io/no-provisioner';doc.volumeBindingMode='WaitForFirstConsumer';break
  case 'PersistentVolume':doc.spec={capacity:storage,accessModes:['ReadWriteOnce'],storageClassName:'standard',hostPath:{path:'/tmp/ki2-dev'}};break
  case 'PersistentVolumeClaim':doc.spec={accessModes:['ReadWriteOnce'],storageClassName:'standard',resources:{requests:storage}};break
  case 'ConfigMap':doc.data={message:'hello'};break
  case 'AlertmanagerConfig':doc.spec={route:{receiver:'webhook'},receivers:[{name:'webhook',webhookConfigs:[{urlSecret:{name:'alert-webhook',key:'url'},sendResolved:true}]}]};break
  case 'PrometheusRule':doc.spec={groups:[{name:'example',rules:[{alert:'ExampleAlert',expr:'vector(0) > 0',for:'5m',labels:{severity:'warning'},annotations:{summary:'알림 요약'}}]}]};break
  case 'LimitRange':doc.spec={limits:[{type:'Container',defaultRequest:{cpu:'100m',memory:'128Mi'},default:{cpu:'500m',memory:'512Mi'}}]};break
  case 'ResourceQuota':doc.spec={hard:{pods:'20'}};break
  case 'Role':
  case 'ClusterRole':doc.rules=[{apiGroups:[''],resources:['pods'],verbs:['get','list']}];break
  case 'RoleBinding':
  case 'ClusterRoleBinding':
   doc.subjects=[{kind:'Group',name:'developers',apiGroup:'rbac.authorization.k8s.io'}]
   doc.roleRef={apiGroup:'rbac.authorization.k8s.io',kind:kind.replace('Binding',''),name:'platform-reader'}
   break
 }
 return doc
}

function phase(doc){
 switch(doc.kind){
  case 'Pod':return 'Running'
  case 'Node':return 'Ready'
  case 'Service':return doc.spec?.type||'ClusterIP'
  case 'PersistentVolume':
  case 'PersistentVolumeClaim':return 'Bound'
  case 'Deployment':
  case 'StatefulSet':
  case 'ReplicaSet':return [doc.spec?.replicas??1,doc.spec?.replicas??1].join('/')
  case 'LimitRange':return doc.spec.limits.length+' limits'
  case 'Job':return 'Complete'
  case 'CronJob':return doc.spec?.suspend?'Suspended':doc.spec?.schedule||'Unknown'
  default:return 'Active'
 }
}

export function devResources(cluster){
 const stream=localStreams()
 const stores=new Map(resources.map(resource=>[resource.id,new Map()]))
 const reviews=new Map(),history=new Map(),audit=[]
 let version=0
 const key=(ns,name)=>(ns||'')+'/'+name
 function store(resource,doc){
  const id=key(doc.metadata.namespace,doc.metadata.name)
  doc.metadata.resourceVersion=String(++version)
  stores.get(resource.id).set(id,doc)
  if(resource.kind==='Deployment'){
   const items=history.get(id)||[]
   items.push(doc)
   history.set(id,items)
  }
 }
 function seed(id,name,ns,configure=()=>{}){
  const resource=resources.find(r=>r.id===id)
  const doc=manifest(resource,ns,name)
  configure(doc)
  store(resource,doc)
 }
 for(const [ns,pods] of Object.entries(cluster.pods)){
  seed('namespaces',ns)
  for(const name of pods){
   seed('pods',name,ns)
   seed('services',name+'-svc',ns,doc=>{doc.spec.selector.app=name})
  }
  if(pods.length)seed('ingresses',pods[0]+'-ingress',ns,doc=>{
   doc.spec.defaultBackend.service.name=pods[0]+'-svc'
  })
 }
 seed('nodes',cluster.name+'-worker')
 seed('storageclasses','standard')
 seed('persistentvolumes','platform-volume')
 seed('persistentvolumeclaims','platform-data','platform')
 seed('persistentvolumeclaims','backup-data','platform')
 seed('cronjobs','nightly-cleanup','platform')
 seed('limitranges','container-defaults','platform')
 for(const resource of resources){
  if(stores.get(resource.id).size)continue
  seed(resource.id,resource.kind.startsWith('Role')?'platform-reader':'example-'+resource.kind.toLowerCase(),resource.namespaced?'platform':undefined)
 }
 function list(id,ns){
  return [...stores.get(id).values()].filter(doc=>!ns||doc.metadata.namespace===ns)
   .map(doc=>({name:doc.metadata.name,namespace:doc.metadata.namespace,phase:phase(doc)}))
 }
 function topology(namespace){
  const topologyKinds=['ingresses','services','pods','deployments','statefulsets','daemonsets','replicasets','jobs','cronjobs','persistentvolumeclaims','networkpolicies']
  const resources=topologyKinds.flatMap(resource=>[...stores.get(resource).values()]
   .filter(doc=>doc.metadata.namespace===namespace)
   .map(doc=>({doc,resource,id:resource+'/'+doc.metadata.name})))
  const nodes=resources.slice(0,250).map(({doc,resource,id})=>({id,resource,kind:doc.kind,name:doc.metadata.name,status:phase(doc)}))
  const edges=[]
  const pods=resources.filter(({doc})=>doc.kind==='Pod')
  const ids=new Set(nodes.map(node=>node.id))
  function link(from,to,kind,state){
   if(!ids.has(from)||!ids.has(to)||edges.some(edge=>edge.from===from&&edge.to===to&&edge.kind===kind))return
   edges.push({from,to,kind,state})
  }
  for(const {doc,id} of resources){
   if(doc.kind==='Ingress'){
    const backends=[doc.spec?.defaultBackend,...(doc.spec?.rules||[]).flatMap(rule=>(rule.http?.paths||[]).map(path=>path.backend))]
    for(const backend of backends){
     if(backend?.service?.name)link(id,'services/'+backend.service.name,'route')
    }
   }
   if(doc.kind==='Service'){
    const selector=Object.entries(doc.spec?.selector||{})
    if(!selector.length)continue
    for(const pod of pods){
     if(selector.every(([name,value])=>pod.doc.metadata.labels?.[name]===value))link(id,pod.id,'endpoint','ready')
    }
   }
  }
  return {nodes,edges:edges.slice(0,600),issues:[],truncated:resources.length>250||edges.length>600,simulated:true}
 }
 function record(info,stage){
  audit.unshift({...info,time:new Date().toISOString(),stage,status:200})
  if(audit.length>200)audit.pop()
 }
 function operations(req,reply){
  const {action,resource:id,namespace:ns,ticket}=req
  if(action==='poll'||action==='close')return stream(req,reply)
  if(id==='pods'&&(action==='log'||action==='exec'))return stream(req,reply,stores.get('pods').get(key(ns,req.name)))
  if(action==='topology'||action==='topologyflows'){
   if(typeof ns!=='string'||!/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(ns))return reply(400,{error:'네임스페이스를 지정하세요.'})
   return reply(200,action==='topology'?topology(ns):{connected:false,flows:[]})
  }
  if(action==='audit')return reply(200,{items:audit})
  if(action==='confirm'&&typeof ticket==='string'&&ticket.startsWith('resource-')){
   const review=reviews.get(ticket)
   reviews.delete(ticket)
   if(!review||review.expires<Date.now()||review.table.get(review.key)!==review.current)return reply(409,{error:'변경 내용을 다시 확인하세요.'})
   const {next,resource,info}=review
   if(resource.kind==='Namespace'&&!next&&[...stores.values()].some(table=>[...table.values()].some(doc=>doc.metadata.namespace===info.name)))return reply(409,{error:'DEV에서는 비어 있는 네임스페이스만 삭제할 수 있습니다.'})
   if(resource.namespaced&&!stores.get('namespaces').has(key('',info.namespace)))return reply(409,{error:'네임스페이스를 다시 확인하세요.'})
   if(next)store(resource,next)
   else{
    review.table.delete(review.key)
    if(resource.kind==='Deployment')history.delete(review.key)
   }
   record(info,'apply')
   return reply(200,{})
  }
  const resource=resources.find(x=>x.id===id)
  if(!resource)return false
  const table=stores.get(id)
  if(action==='list')return reply(200,{items:list(id,ns)})
  if(action==='permissions'){
   const verbs=resource.namespaced&&!ns?['list']:['list','get','create','update','patch','delete']
   return reply(200,{kind:resource.kind,namespace:ns,name:req.name,items:verbs.map(verb=>({verb,status:200}))})
  }
  if(action==='template'){
   const obj=manifest(resource,ns,'example')
   return reply(200,{manifest:obj,kind:resource.kind,yaml:stringify(obj),access:req.id==='form'?200:undefined})
  }
  if(resource.namespaced!==!!ns)return reply(400,{error:'네임스페이스 범위를 확인하세요.'})
  let next
  if(['create','update','apply'].includes(action)){
   try{next=parse(req.yaml,{maxAliasCount:10})}catch{return reply(400,{error:'YAML 구문을 확인하세요.'})}
   if(next?.kind!==resource.kind||next.apiVersion!==resource.version||!next.metadata?.name||next.metadata.namespace!==ns)return reply(400,{error:'대상 자원과 명세가 일치하지 않습니다.'})
  }
  const name=req.name||next?.metadata.name
  if(typeof name!=='string'||!/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(name)||next&&name!==next.metadata.name)return reply(400,{error:'이름을 확인하세요.'})
  const ref=key(ns,name),current=table.get(ref)
  if(action==='create'&&current)return reply(409,{error:'이미 존재하는 이름입니다.'})
  if(!current&&!['create','apply'].includes(action))return reply(404,{error:'자원을 찾을 수 없습니다.'})
  if(action==='read')return reply(200,{access:req.id==='form'?200:undefined,manifest:current,yaml:stringify(current),namespaceObject:id==='namespaces'?current:undefined,containers:id==='pods'?current.spec?.containers?.map(c=>c.name)||[]:[]})
  if(next?.metadata.resourceVersion&&next.metadata.resourceVersion!==current?.metadata.resourceVersion)return reply(409,{error:'최신 버전으로 다시 조회하세요.'})
  if(id==='deployments'){
   const revisions=history.get(ref)||[]
   if(action==='revisions')return reply(200,{revisions:revisions.slice(0,-1).map((_,index)=>index+1)})
   if(action==='rollback'){
    next=structuredClone(revisions[Number(req.revision)-1])
    if(!next)return reply(400,{error:'리비전을 확인하세요.'})
   }
  }
  if((action==='scale'&&['deployments','statefulsets'].includes(id))||(action==='restart'&&['deployments','statefulsets','daemonsets'].includes(id))){
    next=structuredClone(current)
    if(action==='scale'){
     if(!Number.isSafeInteger(req.replicas)||req.replicas<0)return reply(400,{error:'복제본 수를 확인하세요.'})
     next.spec.replicas=req.replicas
    }else{
     if(next.spec.updateStrategy?.type==='OnDelete')return reply(409,{error:'OnDelete 전략은 자동 재시작을 제공하지 않습니다.'})
     const meta=next.spec.template.metadata??={}
     meta.annotations??={}
     meta.annotations['kubectl.kubernetes.io/restartedAt']=new Date().toISOString()
    }
  }
  if(!next&&action!=='delete')return reply(400,{error:'DEV에서 지원하지 않는 요청입니다.'})
  const info={resource:id,namespace:ns,name,action}
  const now=Date.now(),token='resource-'+randomUUID()
  for(const [id,item] of reviews)if(item.expires<now)reviews.delete(id)
  reviews.set(token,{resource,table,key:ref,current,next,info,expires:now+120000})
  record(info,'preview')
  return reply(200,{ticket:token,name,before:current?stringify(current):'',after:next?stringify(next):''})
 }
 return {list,operations}
}
