import {nsOK} from './kube.mjs'

const units={n:1e-9,u:1e-6,m:.001,'':1,k:1e3,M:1e6,G:1e9,T:1e12,Ki:1024,Mi:1024**2,Gi:1024**3,Ti:1024**4}
function quantity(value){
 const match=/^(\d+(?:\.\d+)?)([a-zA-Z]*)$/.exec(value)
 if(!match||!Object.hasOwn(units,match[2]))return null
 const n=Number(match[1])*units[match[2]]
 return Number.isFinite(n)?n:null
}
function metric(x){
 const uses=x.containers?.map(c=>c.usage)??[x.usage]
 const sum=(key,factor)=>{
  const numbers=uses.map(u=>quantity(u?.[key]))
  return !numbers.length||numbers.includes(null)?null:Math.round(numbers.reduce((a,b)=>a+b,0)*factor*100)/100
 }
 return {name:x.metadata.name,namespace:x.metadata.namespace,cpu:sum('cpu',1000),memory:sum('memory',1/1048576),time:x.timestamp}
}
export async function monitor(call,namespace='',eventUID=''){
 if(typeof eventUID!=='string'||(eventUID&&!/^[a-zA-Z0-9._-]{1,128}$/.test(eventUID)))throw Object.assign(Error('이벤트 대상 UID를 확인하세요.'),{code:400})
 if(namespace!==''&&!nsOK(namespace))throw Object.assign(Error('네임스페이스를 확인하세요.'),{code:400})
 const scope=namespace?'/namespaces/'+namespace:''
 async function list(url,project,uid=''){
  try{
   const query=new URLSearchParams({limit:'250'})
   if(uid)query.set('fieldSelector','involvedObject.uid='+uid)
   const {status,data}=await call(url+'?'+query,'GET')
   if(status!==200||!Array.isArray(data?.items))return {status:status===200?502:status,items:[]}
   return {status,partial:Boolean(data.metadata?.continue)||data.items.length>250,items:data.items.slice(0,250).map(project).filter(Boolean)}
  }catch{return {status:502,items:[]}}
 }
 const base='/apis/metrics.k8s.io/v1beta1'
 const [pods,nodes,events,addons]=await Promise.all([
  list(base+scope+'/pods',metric),
  namespace?null:list(base+'/nodes',metric),
  list('/api/v1'+scope+'/events',x=>({name:x.involvedObject?.name,namespace:x.metadata.namespace,kind:x.involvedObject?.kind,uid:x.involvedObject?.uid,targetNamespace:x.involvedObject?.namespace,type:x.type,reason:x.reason,count:x.count||1,time:x.lastTimestamp||x.eventTime||x.metadata.creationTimestamp}),eventUID),
  list('/api/v1'+scope+'/pods',x=>{
   const {name,namespace,labels}=x.metadata
   const id=labels?.['app.kubernetes.io/name']||labels?.app||name
   if(!/(^|-)(prometheus|grafana|loki|alertmanager|metrics-server|cert-manager|metallb|ingress-nginx|ki2)(-|$)/i.test(id))return null
   return {name,namespace,ready:x.status?.conditions?.some(c=>c.type==='Ready'&&c.status==='True')||false}
  })
 ])
 events.items.sort((a,b)=>String(b.time).localeCompare(String(a.time)))
 return {pods,nodes,events,addons}
}
