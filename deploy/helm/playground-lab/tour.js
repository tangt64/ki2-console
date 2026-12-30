(()=>{
const names={virtualmachines:['cirros-demo'],pods:['storefront-7dc8b6d5-p92sz','orders-api-76d69db8-xq7s2','redis-0','worker-684dc99f8-w9c74'],services:['storefront','orders-api','redis'],deployments:['storefront','orders-api','worker'],statefulsets:['redis'],ingresses:['shop'],configmaps:['shop-settings'],nodes:['control-01','worker-01','worker-02'],namespaces:['demo','monitoring'],persistentvolumeclaims:['redis-data'],secrets:['registry-pull'],daemonsets:['node-agent'],cronjobs:['nightly-backup'],jobs:['catalog-import'],replicasets:['storefront-7dc8b6d5'],storageclasses:['standard'],networkpolicies:['storefront-ingress'],serviceaccounts:['shop-reader']}
const rows=r=>(names[r]||[]).map((name,i)=>({name,namespace:['namespaces','nodes','storageclasses'].includes(r)?'':'demo',phase:r==='nodes'?'Ready':r==='namespaces'?'Active':r==='persistentvolumeclaims'?'Bound':r==='pods'?'Running':'Ready',ready:'1/1',ip:'10.42.0.'+(i+11),clusterIP:'10.96.0.'+(i+41),info:'미리보기',kind:r,replicas:1}))
document.addEventListener('click',e=>{
 if(!['삭제','로그 · 터미널','YAML 수정','실제 적용','터미널 연결','설치','실시간 로그'].includes(e.target.closest('button')?.textContent.trim())&&!e.target.closest('#signIn,#resourceCreate,#new,#newUser,#newGroup,#terminal,#liveLogs'))return
 e.preventDefault()
 e.stopImmediatePropagation()
 practice()
},true)
const invite=document.createElement('dialog')
invite.id='tourInvite'
invite.setAttribute('aria-labelledby','inviteHeading')
invite.style='width:min(400px,90vw);padding:24px;border-radius:16px'
invite.innerHTML='<h2 id="inviteHeading">직접 실습하기</h2><p>둘러보기에서는 예시 데이터만 볼 수 있습니다. 실제 작업은 ‘직접 실습하기’에서 이메일로 초대 코드를 신청해 주세요.</p><div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end"><button>계속 둘러보기</button><a href="/#practice" style="background:#ffdb45;color:#20221f;padding:10px 14px;border-radius:8px">직접 실습하기 →</a></div>'
document.body.append(invite)
invite.querySelector('button').onclick=()=>invite.close()
function practice(){
 if(!invite.open)invite.showModal()
}
document.addEventListener('DOMContentLoaded',()=>{
 const banner=document.createElement('div')
 banner.style='padding:12px 16px;margin-bottom:16px;border-radius:10px;background:#fff4bd;color:#342e11;line-height:1.6'
 banner.innerHTML='<b>둘러보기</b> · 예시 데이터입니다. 실제 작업은 <a style="color:inherit;font-weight:bold" href="/#practice">직접 실습하기 →</a>에서 신청하세요.'
 document.querySelector('main').prepend(banner)
})
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})
function block(){
 practice()
 return json({error:'실제 작업은 직접 실습하기에서 신청해 주세요.'},422)
}
const taskStarted=Date.now()-60000
window.fetch=async(url,opts={})=>{
 const u=new URL(url,location.href),body=opts.body?JSON.parse(opts.body):{},r=body.resource||u.pathname.split('/').pop()
 if(u.pathname.endsWith('/targets')&&!opts.body)return json({clusters:['demo'],current:'demo',username:'preview',admin:true})
 if(body.action==='ai-services'&&JSON.parse(body.input||'{}').op==='list')return json({items:[],profiles:[]})
 if(body.action==='ai-capability')return json({manage:true})
 if(body.action==='helmtasks'&&!['list','logs'].includes(JSON.parse(body.input||'{}').op))return block()
 if(body.action==='helmtasks'){
  const cmd=JSON.parse(body.input)
  if(cmd.op==='logs')return json({lines:['[예시] demo/storefront · 복제본 변경','준비 1/2 · 최신 2','준비 2/2 · 최신 2','예시 작업 완료']})
  return json({items:[{ID:'tour-scale',State:'done',Started:taskStarted,Done:1,Releases:['scale · deployments · demo/storefront']}]})
 }
 if(body.action==='watch')return new Promise((_,reject)=>{
  const stop=()=>reject(new DOMException('Aborted','AbortError'))
  if(opts.signal?.aborted)stop()
  else opts.signal?.addEventListener('abort',stop,{once:true})
 })
 if(body.action==='cluster-preflight')return json(Object.fromEntries(Object.keys(names).map(k=>[k,{status:200,items:rows(k)}])))
 if(body.action==='template'){
  const kind=({services:'Service',configmaps:'ConfigMap',deployments:'Deployment',virtualmachines:'VirtualMachine'})[r]||r
  const version=kind==='Deployment'?'apps/v1':kind==='VirtualMachine'?'kubevirt.io/v1':'v1'
  return json({kind,yaml:'apiVersion: '+version+'\nkind: '+kind+'\nmetadata:\n  name: example\n  namespace: demo'})
 }
 if(!body.action&&opts.method==='POST')return block()
 let data={items:rows(r),total:rows(r).length}
 if(body.action==='read')data={yaml:'kind: '+r+'\nmetadata:\n  name: '+body.name+'\n  namespace: demo'}
 if(body.action==='discover')data={versions:['v1','apps/v1','kubevirt.io/v1'],items:body.version==='kubevirt.io/v1'?[{id:'virtualmachines',kind:'VirtualMachine',namespaced:true,version:body.version}]:['services','configmaps','deployments'].map(id=>({id,kind:id,namespaced:true,version:'v1'}))}
 if(body.action==='monitor'){
  const metrics=r=>({status:200,items:rows(r).map((x,i)=>({...x,cpu:45+i*28,memory:128+i*74}))})
  data={pods:metrics('pods'),nodes:metrics('nodes'),events:{status:200,items:[{name:'orders-api',namespace:'demo',type:'Normal',reason:'Started',time:new Date().toISOString()}]}}
 }
 if(body.action==='overview')data=Object.fromEntries(Object.keys(names).map(k=>[k,{items:rows(k)}]))
 if(body.action==='topology')data={nodes:['Ingress','Service','Pod'].map((kind,i)=>({id:kind,kind,name:['shop','storefront','storefront-7dc8b6d5-p92sz'][i],namespace:'demo'})),edges:[{from:'Ingress',to:'Service',kind:'route',state:'ready'},{from:'Service',to:'Pod',kind:'endpoint',state:'ready'}]}
 if(body.action&&!['imagesecurity','ai-usage','registry','releases','scale-history','secretmetadata','snapshotschedules','servicebackends','permissions','cluster-info','audit','catalog','topologyflows','monitor','overview','read','discover','list','notifications','helmtasks','topology'].includes(body.action))return block()
 return json(data)
}
})()
