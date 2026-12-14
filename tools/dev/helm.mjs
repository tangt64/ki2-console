import {randomUUID} from 'node:crypto'
import {parse} from 'yaml'

const charts=[
 ['ingress-controller','Ingress Controller','네트워크'],
 ['metallb','MetalLB','네트워크'],
 ['cert-manager','cert-manager','인증서'],
 ['prometheus','Prometheus','모니터링'],
 ['grafana','Grafana','모니터링'],
 ['loki','Loki','로그'],
 ['alertmanager','Alertmanager','알림'],
 ['local-path-provisioner','Local Path Provisioner','스토리지'],
 ['cilium','Cilium','CNI'],
 ['zot','Zot','레지스트리'],
 ['web','Web','애플리케이션'],
].map(([id,label,category])=>({
 id,name:id,description:label+' · '+category,version:'0.1.0-dev',
 values:'# DEV 예시 값\nreplicaCount: 1\n',
}))
const releases=new Map()
const reviews=new Map()
const actions=new Set(['releases','history','install','upgrade','helmRollback','uninstall'])
export function devHelm(cluster,request,json){
 const {action,namespace,name,ticket}=request
 if(action==='confirm'&&ticket?.startsWith('helm-')){
  const review=reviews.get(ticket)
  reviews.delete(ticket)
  if(!review||review.cluster!==cluster||review.expires<Date.now()||releases.get(review.key)!==review.previous){
   return json(409,{error:'릴리스 상태를 다시 확인하세요.'})
  }
  if(review.next)releases.set(review.key,review.next)
  else releases.delete(review.key)
  return json(200,{})
 }
 if(action==='catalog')return json(200,{charts})
 if(!actions.has(action))return false
 const prefix=cluster+'/'+namespace+'/'
 if(!namespace&&action!=='releases')return json(400,{error:'네임스페이스를 입력하세요.'})
 if(action==='releases'){
  const items=Array.from(releases).filter(([key])=>key.startsWith(namespace?prefix:cluster+'/')).map(([key,history])=>({...history.at(-1),namespace:key.split('/')[1]}))
  return json(200,{items})
 }
 const key=prefix+name,previous=releases.get(key),latest=previous?.at(-1)
 if(action==='history')return json(200,{items:previous||[]})
 if(!name||(!latest&&action!=='install')||(latest&&action==='install'))return json(409,{error:'릴리스 이름과 설치 상태를 확인하세요.'})
 const before=latest?.values||''
 let after='',next=null
 if(action!=='uninstall'){
  const rollback=action==='helmRollback'
  const old=previous?.find(x=>x.revision===Number(request.revision))
  const chart=charts.find(x=>x.id===request.chart)
  if(rollback?!old:!chart)return json(400,{error:'차트 또는 리비전을 확인하세요.'})
  after=rollback?old.values:request.values
  try{
   const values=parse(after)
   if(!values||typeof values!=='object'||Array.isArray(values))throw Error()
  }catch{return json(400,{error:'Values YAML을 확인하세요.'})}
  next=(previous||[]).map(x=>({...x,status:'superseded'}))
  next.push({name,revision:next.length+1,status:'deployed',chart:rollback?old.chart:chart.name+'-'+chart.version,values:after})
 }
 const now=Date.now()
 for(const [id,review] of reviews)if(review.expires<now)reviews.delete(id)
 const id='helm-'+randomUUID()
 reviews.set(id,{cluster,key,previous,next,expires:now+120000})
 return json(200,{ticket:id,name,before,after})
}
