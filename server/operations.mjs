import {monitor} from './monitoring.mjs'
import { randomUUID } from 'node:crypto'
import { parse, stringify } from 'yaml'
import { resources, nsOK } from './kube.mjs'
import { helmPlan, catalog } from './catalog.mjs'
import { stream } from './streams.mjs'

const kinds = 'Pod Service PersistentVolumeClaim Deployment StatefulSet DaemonSet ReplicaSet Job CronJob Ingress NetworkPolicy ConfigMap ServiceAccount ResourceQuota Namespace Node PersistentVolume StorageClass LimitRange'.split(' ')
export const types = Object.fromEntries(Object.keys(resources).map((key,i)=>[key,kinds[i]]))
const tickets = new Map()
const history = new Map()
setInterval(()=>{
  const now=Date.now()
  for(const [id,t] of tickets) if(t.expires<=now) tickets.delete(id)
  for(const [id,list] of history) if(list[0].time<now-3600000) history.delete(id)
},30000).unref()
const error = (status,message) => { throw Object.assign(Error(message),{code:status}) }
const check = (ok,msg='요청 형식이 올바르지 않습니다.') => { if (!ok) error(400,msg) }
const validName = name => typeof name==='string' && name.length<=253 && name.split('.').every(nsOK)
const clean = obj => {
  if (!obj) return ''
  const copy=JSON.parse(JSON.stringify(obj))
  delete copy.status
  delete copy.metadata.managedFields
  delete copy.metadata.annotations?.['kubectl.kubernetes.io/last-applied-configuration']
  return stringify(copy,{lineWidth:0})
}
async function send(call,path,method='GET',body) {
  const {status,data}=await call(path,method,body)
  if (status<200 || status>=300) error(status,({403:'권한이 없습니다.',409:'버전 충돌입니다. 다시 조회하세요.',404:'대상을 찾을 수 없습니다.',422:'Kubernetes 유효성 검사에 실패했습니다.'})[status] || 'Kubernetes 요청 실패')
  return data
}
function scope(b) {
  check(Object.hasOwn(types,b.resource))
  const [group,,global]=resources[b.resource]
  check(global ? !b.namespace : nsOK(b.namespace))
  const apiVersion=group?group+'/v1':'v1'
  const path=(group?'/apis/'+apiVersion:'/api/v1')+(global?'':'/namespaces/'+b.namespace)+'/'+b.resource
  return {apiVersion,path,kind:types[b.resource],global}
}
async function resourcePlan(ctx,b) {
  const {call}=ctx
  const {apiVersion,path,kind,global}=scope(b)
  const create=b.action==='create'
  let obj
  if (create || b.action==='update') {
    check(typeof b.yaml==='string')
    try { obj=parse(b.yaml,{maxAliasCount:0,uniqueKeys:true}) } catch { error(400,'YAML 구문 또는 중복 키를 확인하세요.') }
    check(obj?.apiVersion===apiVersion && obj.kind===kind && validName(obj.metadata?.name),'API 버전, 종류 및 이름을 확인하세요.')
    check(global ? !obj.metadata.namespace : obj.metadata.namespace===b.namespace,'선택한 네임스페이스와 YAML이 다릅니다.')
    if (create) b.name=obj.metadata.name
    check(obj.metadata.name===b.name,'수정 중에는 이름을 변경할 수 없습니다.')
    delete obj.status
    delete obj.metadata.managedFields
  }
  check(validName(b.name))
  const url=path+'/'+b.name
  const current=create?null:await send(call,url)
  if(current && (!current.metadata?.uid || !current.metadata.resourceVersion))error(409,'자원 버전을 확인할 수 없습니다.')
  if (b.action==='read') {
    const result={yaml:clean(current),containers:(current.spec?.containers||[]).map(c=>c.name)}
    if(b.resource==='namespaces'){
      const namespaceObject=structuredClone(current)
      delete namespaceObject.status
      delete namespaceObject.metadata.managedFields
      result.namespaceObject=namespaceObject
    }
    return result
  }
  if (b.action==='update' && obj.metadata.resourceVersion!==current.metadata.resourceVersion) error(409,'변경된 자원입니다. 다시 조회하세요.')
  if (['restart','scale','rollback','revisions'].includes(b.action)) {
    const supported=b.resource==='deployments'||b.resource==='statefulsets'&&['scale','restart'].includes(b.action)||b.resource==='daemonsets'&&b.action==='restart'
    check(supported)
    obj=JSON.parse(JSON.stringify(current))
    delete obj.status
    delete obj.metadata.managedFields
    if (b.action==='scale') {
      check(Number.isSafeInteger(b.replicas) && b.replicas>=0 && b.replicas<=2147483647)
      obj.spec.replicas=b.replicas
    } else if (b.action==='restart') {
      if(obj.spec.updateStrategy?.type==='OnDelete')error(409,'OnDelete 전략에서는 템플릿을 변경해도 Pod가 자동 재시작되지 않습니다.')
      const meta=obj.spec.template.metadata??={}
      ;(meta.annotations??={})['kubectl.kubernetes.io/restartedAt']=new Date().toISOString()
    } else {
      const sets=await send(call,path.replace(/deployments$/,'replicasets'))
      const revisions=sets.items.filter(r=>r.metadata.ownerReferences?.some(o=>o.controller && o.uid===current.metadata.uid))
        .map(r=>({revision:r.metadata.annotations?.['deployment.kubernetes.io/revision'],template:r.spec.template}))
        .filter(r=>r.revision && r.revision!==current.metadata.annotations?.['deployment.kubernetes.io/revision'])
      if (b.action==='revisions') return {revisions:revisions.map(r=>r.revision).sort((a,b)=>b-a)}
      const rev=revisions.find(r=>r.revision===String(b.revision))
      check(rev,'이 Deployment의 이전 리비전을 선택하세요.')
      obj.spec.template=rev.template
      delete obj.spec.template.metadata.labels?.['pod-template-hash']
    }
  }
  const del=b.action==='delete'
  check(del || obj)
  const method=create?'POST':del?'DELETE':'PUT'
  const target=create?path:url
  const payload=del?{apiVersion:'v1',kind:'DeleteOptions',preconditions:{uid:current.metadata.uid,resourceVersion:current.metadata.resourceVersion}}:obj
  // Never send DELETE during preview. Some API servers consume DeleteOptions
  // from the request body instead of the dryRun query parameter.
  let dry
  if(del) {
    const [group]=resources[b.resource]
    const review=await send(call,'/apis/authorization.k8s.io/v1/selfsubjectaccessreviews','POST',{
      apiVersion:'authorization.k8s.io/v1',kind:'SelfSubjectAccessReview',
      spec:{resourceAttributes:{group,resource:b.resource,verb:'delete',name:b.name,...(global?{}:{namespace:b.namespace})}}
    })
    const status=review.status
    if(status?.allowed!==true || status.denied || status.evaluationError)error(403,'삭제 권한이 없습니다.')
  } else dry=await send(call,target+'?dryRun=All&fieldValidation=Strict',method,payload)
  return {before:clean(current),after:del?'':clean(dry),execute:async currentCtx=>{await send(currentCtx.call,target,method,payload)}}
}

export async function operate(ctx,input) {
  const {actor}=ctx
  async function audit(event) {
    await ctx.audit(event)
    const list=history.get(actor)||[]
    list.unshift({time:Date.now(),...event})
    if(list.length>100)list.pop()
    history.set(actor,list)
    if(history.size>512)history.delete(history.keys().next().value)
  }
  const b={...input}
  let meta={action:'invalid'}
  try {
    check(actor && typeof b.action==='string' && JSON.stringify(b).length<=524288)
    if (b.action==='audit') return [200,{items:history.get(actor)||[]}]
    if (b.action==='confirm') {
      const t=tickets.get(b.ticket)
      if (!t || t.actor!==actor || t.expires<=Date.now()) error(409,'미리보기가 만료되었습니다. 다시 비교하세요.')
      tickets.delete(b.ticket)
      meta={...t.meta,stage:'apply'}
      await audit({...meta,status:102})
      await t.execute(ctx)
      await audit({...meta,status:200})
      return [200,{ok:true}]
    }
    check(['monitor','create','update','delete','read','restart','scale','rollback','revisions','log','exec','poll','close','catalog','releases','history','install','upgrade','helmRollback','uninstall'].includes(b.action))
    meta={action:b.action,namespace:nsOK(b.namespace)?b.namespace:null,name:validName(b.name)?b.name:null,resource:Object.hasOwn(types,b.resource)?b.resource:null}
    let result
    if (b.action==='monitor') result=await monitor(ctx.call,b.namespace,b.eventUID)
    else if (b.action==='catalog') result={charts:catalog()}
    else if (['log','exec','poll','close'].includes(b.action)) {
      if (['log','exec'].includes(b.action)) {
        check(b.resource==='pods' && nsOK(b.namespace) && validName(b.name) && nsOK(b.container))
        await audit({...meta,status:102})
      }
      result=await stream(ctx,b)
    } else if (['releases','history','install','upgrade','helmRollback','uninstall'].includes(b.action)) {
      check(nsOK(b.namespace) && (b.action==='releases' || (nsOK(b.name) && b.name.length<=53)))
      result=await helmPlan(ctx,b)
    } else result=await resourcePlan(ctx,b)
    if (result.execute) {
      meta.stage='preview'
      meta.name=b.name
      if(nsOK(b.chart))meta.chart=b.chart
      for (const [key,t] of tickets) if (t.expires<=Date.now()) tickets.delete(key)
      if (tickets.size>=128) error(429,'대기 중인 변경 요청이 많습니다.')
      const ticket=randomUUID()
      await audit({...meta,status:200})
      tickets.set(ticket,{actor,meta,expires:Date.now()+120000,execute:result.execute})
      return [200,{ticket,before:result.before,after:result.after}]
    }
    if (b.action!=='poll') await audit({...meta,status:200})
    return [200,result]
  } catch(e) {
    const status=Number.isInteger(e.code)&&e.code>=400&&e.code<600?e.code:502
    await audit({...meta,status})
    return [status,{error:status===502?'연결과 권한을 확인하세요.':e.message}]
  }
}
