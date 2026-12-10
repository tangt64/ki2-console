const $=s=>document.querySelector(s)
const kind=$('#kind'), ns=$('#ns'), list=$('#items'), editor=$('#editor'), yaml=$('textarea'), notice=$('#notice'), dlg=$('#diff')
const names='Pods Deployments StatefulSets DaemonSets ReplicaSets Jobs CronJobs Services Ingresses NetworkPolicies PersistentVolumeClaims ConfigMaps ServiceAccounts ResourceQuotas Namespaces Nodes PersistentVolumes StorageClasses'.split(' ')
kind.add(new Option('전체 자원','all'))
for(const name of names){
 kind.add(new Option(name,name.toLowerCase()))
 $('#createKind').add(new Option(name,name.toLowerCase()))
}
let helm=false, draft, ticket, connection, term, generation=0, charts=[], activePod
const message=(s,bad=false)=>{notice.textContent=s;notice.className=bad?'bad':'';if(bad)notice.scrollIntoView({block:'nearest'})}
function run(fn){return async()=>{try{await fn()}catch(e){message(e.message,true)}}}
function bind(id,fn){$('#'+id).onclick=run(fn)}
function button(text,fn,cls=''){
  const b=document.createElement('button')
  b.textContent=text;b.className=cls;b.onclick=run(fn);return b
}
function row(label,...buttons){
  const li=document.createElement('li'),span=document.createElement('span')
  li.className='release';li.dataset.filter=label.toLowerCase();span.textContent=label;li.append(span,...buttons);list.append(li)
}
const groups=[
 ['실행 자원 (Workloads)',names.slice(0,7),'M2 6l8-4 8 4-8 4z M2 6v9l8 4 8-4V6M10 10v9'],
 ['네트워크',[names[7],names[8],names[9]],'M10 6v5M4 14v-3h12v3M7 2h6v4H7zM1 14h6v4H1zM13 14h6v4h-6z'],
 ['스토리지',[names[16],names[10],names[17]],'M2 3h16v6H2zM2 12h16v6H2zM5 6h2M5 15h2'],
 ['설정 및 Secret',names.slice(11,13),'M2 5h5m4 0h7M2 15h8m4 0h4M7 3h4v4H7zM10 13h4v4h-4z'],
 ['클러스터 관리',[names[15],names[14],names[13]],'M2 3h6v6H2zM12 3h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z']
]
const menus=new Map()
for(const [label,kinds,path] of groups){
 const group=document.createElement('details'),summary=document.createElement('summary')
 summary.innerHTML='<svg viewBox="0 0 20 21" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="'+path+'"/></svg>'
 summary.append(label);group.append(summary);$('#nav').append(group)
 for(const title of kinds){
  const key=title.toLowerCase()
  const item=button(title,()=>{kind.value=key;mode(false);collapse();return refresh()})
  group.append(item);menus.set(key,{group,item,label})
 }
}
function collapse(){$('#sidebar').classList.remove('open');$('#toggle').setAttribute('aria-expanded','false')}
$('#toggle').onclick=()=>$('#toggle').setAttribute('aria-expanded',String($('#sidebar').classList.toggle('open')))
function heading(){
 if(monitoring){
  $('#page').textContent='모니터링'
  $('#crumb').textContent='운영 현황  /  '+(ns.value.trim()||'전체 네임스페이스')
  for(const el of document.querySelectorAll('#sidebar button.active:not(#monitor)'))el.classList.remove('active')
  for(const id of ['#columns','#kindLabel'])$(id).hidden=true
  $('#all').hidden=false
  return
 }
 for(const [key,{item}] of menus)item.classList.toggle('active',!helm&&key===kind.value)
 const {group,label}=menus.get(kind.value)||{label:'자원 관리'}
 $('#resources').classList.toggle('active',!helm&&!group)
 if(!helm&&group)group.open=true
 if(!group)$('#nav details').open=true
 $('#page').textContent=helm?'Helm 관리':kind.selectedOptions[0].text
 $('#crumb').textContent=(helm?'릴리스':label)+'  /  '+(ns.disabled?'클러스터 범위':ns.value.trim()||'전체 네임스페이스')
 $('#columns').hidden=helm
 $('#all').hidden=ns.disabled||helm
 $('#kindLabel').hidden=helm
 ns.placeholder=helm?'릴리스 네임스페이스':'전체 네임스페이스'
}
function empty(title,desc){
 const strong=document.createElement('strong');strong.textContent=title
 $('#blank').replaceChildren(strong,desc);$('#blank').hidden=false
}
function filter(){
 const q=$('#search').value.trim().toLowerCase()
 let count=0
 for(const li of list.children){li.hidden=!li.dataset.filter.includes(q);if(!li.hidden)count++}
 $('#blank').hidden=true
 if(!count)empty(q?'검색 결과가 없습니다.':'표시할 자원이 없습니다.',q?'검색어를 바꿔 보세요.':'조회 범위와 자원 종류를 확인하세요.')
 if(!notice.classList.contains('bad'))message((q?count+' / ':'')+list.children.length+'개'+(list.dataset.note||''))
}
function resourceRow(x,b,actions){
 const li=document.createElement('li'),title=document.createElement('strong'),space=document.createElement('span'),phase=document.createElement('span'),buttons=document.createElement('div')
 title.textContent=x.name;space.textContent=b.namespace||'—';space.className='space'
 phase.textContent=x.phase
 const replicas=/^(\d+)\/(\d+)$/.exec(x.phase)
 const good=['Running','Ready','Bound','Active','Succeeded','Complete'].includes(x.phase)||(replicas&&replicas[1]===replicas[2])
 phase.className='phase'+(good?' good':replicas||/Pending|Failed|NotReady|Error/.test(x.phase)?' warn':'')
 buttons.className='actions';buttons.append(...actions)
 if(kind.value==='all'){
  const type=document.createElement('small')
  type.className='type';type.textContent=menus.get(b.resource).item.textContent
  title.prepend(type)
 }
 li.dataset.filter=[b.resource,x.name,b.namespace,x.phase].join(' ').toLowerCase()
 li.append(title,space,phase,buttons);list.append(li)
}
const valid=s=>/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(s)
function targetNamespace(){
 if(ns.disabled)return undefined
 const target=ns.value.trim()||prompt('작업할 네임스페이스를 입력하세요.')?.trim()
 if(!target||!valid(target))throw Error('작업할 네임스페이스를 지정하세요.')
 return target
}
const known=new Set()
function remember(values){
 for(const name of values)if(name&&valid(name)&&!known.has(name)){known.add(name);$('#spaces').append(new Option(name,name))}
}
const globalKinds=new Set(['namespaces','nodes','persistentvolumes','storageclasses'])
let listController,namespacePage
function namespaceList(){
 return namespacePage??=getList('namespaces')
}
async function combined(space,g){
 const keys=names.map(n=>n.toLowerCase()).filter(k=>!space||!globalKinds.has(k))
 const queue=keys.slice(),denied=[],failed=[],partial=[],limited=[]
 const summary=new Map()
 const overview=$('#overview')
 function updateSummary(){
  overview.replaceChildren()
  for(const key of ['pods','deployments','services','persistentvolumeclaims']){
   const data=summary.get(key)
   if(!data)continue
   const card=button(menus.get(key).item.textContent,()=>menus.get(key).item.click())
   const n=document.createElement('strong'),detail=document.createElement('small')
   n.textContent=data.items.length+(data.truncated?'+':'')
   const active=data.items.filter(x=>['Running','Bound'].includes(x.phase)||/^(\d+)\/\1$/.test(x.phase)).length
   detail.textContent=key==='services'?'서비스 목록 보기':(key==='pods'?'실행 중 ':key==='deployments'?'준비 완료 ':'연결 완료 ')+active+'개'
   card.append(n,detail);overview.append(card)
  }
  overview.hidden=!overview.childElementCount
 }
 let done=0
 async function worker(){
  while(queue.length&&generation===g){
   const key=queue.shift(),global=globalKinds.has(key),label=menus.get(key).item.textContent
   try{
    const page=key==='namespaces'?await namespaceList():await inventory(key,space,global,g)
    if(g!==generation)return
    if(page.partial)partial.push(label)
    if(page.truncated)limited.push(label)
    renderPage(key,space,global,page,g)
    summary.set(key,page);updateSummary()
   }catch(e){
    if(g!==generation)return
    if(e.status===401){listController.abort();queue.length=0;throw e}
    if(e.status===403)denied.push(label)
    else failed.push(label)
   }
   done++
   list.dataset.note=' · '+done+' / '+keys.length+'종 조회 중'
   filter()
   $('#blank').hidden=true
  }
 }
 await Promise.all([worker(),worker()])
 if(g!==generation)return
 const problems=[]
 if(denied.length)problems.push('권한 없음: '+denied.join(', '))
 if(failed.length)problems.push('조회 실패: '+failed.join(', '))
 if(partial.length)problems.push('일부 범위만 조회: '+partial.join(', '))
 if(limited.length)problems.push('표시 한도 초과: '+limited.join(', '))
 $('#scopeNote').textContent=problems.join('  ·  ')
 $('#scopeNote').hidden=!problems.length
 list.dataset.note=' · '+(done-denied.length-failed.length)+' / '+keys.length+'종 조회 완료'
 filter()
 if(!list.children.length&&problems.length)empty('조회 가능한 자원이 없습니다.','권한과 조회 범위를 확인하세요.')
}

const goEnabled=document.body.dataset.backend==='go'
const extraKinds=new Map()
$('#discover').hidden=!goEnabled
let discoverGeneration=0
async function loadKinds(){
 const v=$('#apiVersion').value,g=++discoverGeneration
 const select=$('#apiKind')
 select.replaceChildren();$('#pickKind').disabled=true
 $('#discoveryStatus').textContent='자원 조회 중…'
 try{
  const {items}=await api({action:'discover',version:v})
  if(g!==discoverGeneration)return
  for(const item of items){
   const opt=new Option(item.kind+' · '+(item.namespaced?'네임스페이스':'클러스터'),item.id)
   opt.info=item;select.add(opt)
  }
  $('#pickKind').disabled=!items.length
  $('#discoveryStatus').textContent=items.length?items.length+'종 · 실제 조회와 변경은 사용자 권한에 따릅니다.':'조회할 수 있는 자원 종류가 없습니다.'
 }catch(e){if(g===discoverGeneration)$('#discoveryStatus').textContent=e.message}
}
bind('discover',async()=>{
 collapse()
 const dialog=$('#discoverDialog'),select=$('#apiVersion')
 if(dialog.open)return
 dialog.showModal()
 const g=++discoverGeneration
 select.replaceChildren();$('#apiKind').replaceChildren();$('#pickKind').disabled=true
 $('#discoveryStatus').textContent='API 그룹 조회 중…'
 try{
  const {versions}=await api({action:'discover'})
  if(g!==discoverGeneration||!dialog.open)return
  for(const v of versions)select.add(new Option(v,v))
  if(versions.includes('apiextensions.k8s.io/v1'))select.value='apiextensions.k8s.io/v1'
  await loadKinds()
 }catch(e){$('#discoveryStatus').textContent=e.message}
})
$('#apiVersion').onchange=run(loadKinds)
bind('cancelDiscover',()=>$('#discoverDialog').close())
bind('pickKind',async()=>{
 const item=$('#apiKind').selectedOptions[0]?.info
 if(!item)return
 if(!menus.has(item.id)&&!extraKinds.has(item.id)){
  extraKinds.set(item.id,item)
  for(const select of [kind,$('#createKind')])select.add(new Option(item.kind+' · '+item.version,item.id))
  if(!item.namespaced)globalKinds.add(item.id)
 }
 $('#discoverDialog').close();kind.value=item.id;mode(false);await refresh()
})
async function getList(resource,space){
 if(extraKinds.has(resource))return api({action:'list',resource,namespace:space})
 const r=await fetch('./api/v1/'+resource+(space?'?namespace='+encodeURIComponent(space):''),{cache:'no-store',signal:listController.signal})
 if(!r.ok)throw Object.assign(Error(({400:'네임스페이스를 확인하세요.',401:'다시 로그인하세요.',403:'조회 권한이 없습니다. 네임스페이스를 지정해 보세요.'})[r.status]||'조회 실패'),{status:r.status})
 return r.json()
}
async function inventory(resource,space,global,g){
 try{
  if(!space&&!global&&document.body.dataset.listApi==='scoped')throw Object.assign(Error('scoped'),{status:400})
  return await getList(resource,space)
 }
 catch(err){
  // Older portal builds require an explicit namespace. Keep each request under the signed-in identity.
  if(space||global||![400,403].includes(err.status))throw err
  let namespaces
  try{namespaces=await namespaceList()}catch(e){if(e.status!==403)throw e;namespaces={items:[...new Set(['default',...known])].map(name=>({name})),truncated:true}}
  if(g!==generation)return
  const result={items:[],truncated:namespaces.truncated,partial:err.status===403||namespaces.truncated}
  remember(namespaces.items.map(x=>x.name))
  let permitted=0
  for(let i=0;i<namespaces.items.length;i+=3){
   if(g!==generation)return result
   const pages=await Promise.all(namespaces.items.slice(i,i+3).map(async({name})=>{
    if(!valid(name))throw Error('네임스페이스 응답을 확인하세요.')
    try{const page=await getList(resource,name);permitted++;result.truncated||=page.truncated;return page.items.map(x=>({...x,namespace:name}))}
    catch(e){if(e.status!==403)throw e;result.partial=true;return []}
   }))
   result.items.push(...pages.flat())
  }
  if(!permitted)throw Object.assign(Error('조회 권한이 없습니다. 네임스페이스를 지정해 보세요.'),{status:403})
  return result
 }
}

async function followResource(resource,space,global,data,g){
 if(!goEnabled||!data.cursor||data.partial||data.truncated)return
 const status=$('#watchState')
 status.hidden=false
 const signal=listController.signal
 let cursor=data.cursor
 while(g===generation&&!signal.aborted){
  if(document.hidden||!editor.hidden||dlg.open||!$('#streams').hidden){
   status.textContent='실시간 갱신 일시 중지'
   await new Promise(resolve=>setTimeout(resolve,1200));continue
  }
  status.textContent='● 실시간'
  try{
   const event=await api({action:'watch',resource,namespace:space,cursor},signal)
   if(g!==generation)return
   if(event.refresh){
    const next=await getList(resource,space)
    if(g!==generation)return
    if(!editor.hidden||dlg.open||!$('#streams').hidden)continue
    list.replaceChildren();renderPage(resource,space,global,next,g);filter()
    if(!next.cursor||next.truncated){status.textContent='수동 갱신';return}
    cursor=next.cursor
   }else{cursor=event.cursor||cursor}
   await new Promise(resolve=>setTimeout(resolve,500))
  }catch(e){
   if(g!==generation||signal.aborted)return
   if(e.status===403||e.status===401){status.textContent='실시간 권한 없음 · 수동 갱신';return}
   status.textContent='연결 재시도 중'
   await new Promise(resolve=>setTimeout(resolve,5000))
  }
 }
}
async function api(body,signal) {
  const response=await fetch('./api/operations',{signal,method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1'},body:JSON.stringify(body),cache:'no-store'})
  const data=await response.json().catch(()=>({}))
  if(!response.ok)throw Object.assign(Error(data.error||data.message||'요청 실패 · '+response.status),{status:response.status})
  return data
}
function scope(name){return {resource:kind.value,namespace:ns.disabled?undefined:ns.value.trim(),name}}
function highlight(el,text,other,fallback){
  el.replaceChildren()
  const counts=new Map()
  for(const line of other.split('\n'))counts.set(line,(counts.get(line)||0)+1)
  for(const line of (text||fallback).split('\n')){
    const left=counts.get(line)||0
    const node=document.createElement(left?'span':'mark')
    node.textContent=line+'\n'
    el.append(node)
    counts.set(line,left-1)
  }
}
bind('audit',async()=>{
  const {items,partial}=await api({action:'audit'})
  const target=$('#entries')
  target.replaceChildren()
  for(const item of items){
    const li=document.createElement('li')
    li.textContent=[new Date(item.time).toLocaleString('ko-KR'),item.stage==='preview'?'비교':item.stage==='apply'?'적용':'',item.action,item.namespace,item.resource,item.name,item.status===102?'시작':item.status].filter(Boolean).join(' · ')
    target.append(li)
  }
  if(!items.length)target.textContent='이 세션에 기록된 작업이 없습니다.'
  if(partial)target.prepend('일부 작업 기록을 가져오지 못했습니다.')
  $('#trail').showModal()
})
bind('hideAudit',()=>$('#trail').close())
async function compare(b){
  const g=generation
  if(dlg.open)return
  message('변경 사항 검증 중…')
  const result=await api(b)
  if(g!==generation||dlg.open)return
  ticket=result.ticket
  $('#target').textContent=[b.namespace||'클러스터',b.chart||b.resource,result.name||b.name,b.action].filter(Boolean).join(' / ')
  highlight($('#before'),result.before,result.after,'새 자원')
  highlight($('#after'),result.after,result.before,'삭제 예정')
  $('#apply').textContent=['delete','uninstall'].includes(b.action)?'삭제 확인':'확인 후 적용'
  dlg.showModal()
  message('비교 결과는 2분 동안 유효합니다.')
}
bind('apply',async()=>{
  const current=ticket
  ticket=null;dlg.close();message('적용 중…')
  const g=generation
  await api({action:'confirm',ticket:current})
  if(g!==generation)return
  editor.hidden=true
  await refresh()
  message('적용했습니다. '+notice.textContent)
})
bind('back',()=>dlg.close())
function edit(b,title,text) {
  $('#ssa').hidden=!goEnabled||!!b.chart||!['update','create'].includes(b.action);draft=b;$('#title').textContent=title;yaml.value=text;editor.hidden=false
  editor.scrollIntoView({block:'nearest'});yaml.focus()
}
bind('cancel',()=>{editor.hidden=true;draft=null})
bind('ssa',()=>compare({...draft,action:'apply',yaml:yaml.value}))
bind('preview',()=>compare({...draft,[draft.chart?'values':'yaml']:yaml.value}))
yaml.onkeydown=e=>{
  if(e.key==='Tab'){e.preventDefault();yaml.setRangeText('  ',yaml.selectionStart,yaml.selectionEnd,'end')}
}
bind('dismissKind',()=>$('#chooseKind').close())
bind('startKind',()=>{
 $('#chooseKind').close();kind.value=$('#createKind').value;mode(false);return create()
})
async function create(){
  if(kind.value==='all')return $('#chooseKind').showModal()
  const namespace=targetNamespace()
  if(goEnabled){
   const g=generation,b={resource:kind.value,namespace}
   const result=await api({...b,action:'template'})
   if(g===generation)edit({...b,action:'create'},'YAML Studio · '+result.kind+' 생성',result.yaml)
   return
  }
  const name=kind.selectedOptions[0].text.slice(0,-1).replace('Policie','Policy').replace('Ingresse','Ingress').replace('StorageClasse','StorageClass')
  const version=({Deployment:'apps/v1',ReplicaSet:'apps/v1',StatefulSet:'apps/v1',DaemonSet:'apps/v1',Job:'batch/v1',CronJob:'batch/v1',Ingress:'networking.k8s.io/v1',NetworkPolicy:'networking.k8s.io/v1',StorageClass:'storage.k8s.io/v1'})[name]||'v1'
  const template='apiVersion: '+version+'\nkind: '+name+'\nmetadata:\n  name: example\n'+(ns.disabled?'':'  namespace: '+namespace+'\n')
  const next=({ConfigMap:'data:\n  message: hello',Pod:'spec:\n  containers:\n    - name: web\n      image: nginx:stable-alpine',Deployment:'spec:\n  replicas: 1\n  selector:\n    matchLabels: {app: example}\n  template:\n    metadata:\n      labels: {app: example}\n    spec:\n      containers:\n        - name: web\n          image: nginx:stable-alpine',Service:'spec:\n  selector: {app: example}\n  ports:\n    - port: 80',Namespace:'',ServiceAccount:''})[name]??'spec: {}'
  edit({...scope(),namespace,action:'create'},'YAML Studio · '+name+' 생성',template+next+'\n')
}
bind('new',create)
bind('studio',()=>{if(helm||monitoring)mode(false);return create()})
let monitoring=false, pollTimer, samples=[], sampleScope
bind('monitor',()=>{mode(false);monitoring=true;return refresh()})
function watchStatus(data){
 if(!data)return '전체 네임스페이스에서 확인'
 if(data.status===403)return '조회 권한 없음'
 if(data.status===404)return 'API 미설치'
 if(data.status!==200)return '연결 확인 필요'
 return data.items.length+'개'+(data.partial?' · 일부 결과':'')
}
async function watchCluster(g){
 const space=ns.value.trim()
 if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
 if(sampleScope!==space){samples=[];sampleScope=space}
 const panel=$('#metrics')
 let data
 try{data=await api({action:'monitor',namespace:space})}
 finally{if(g===generation)pollTimer=setTimeout(()=>{if(!document.hidden&&monitoring&&g===generation)run(refresh)()},30000)}
 if(g!==generation)return
 panel.replaceChildren()
 const put=(parent,tag,text,cls='')=>{const el=document.createElement(tag);el.textContent=text;el.className=cls;parent.append(el);return el}
 const top=put(panel,'div','','metricGrid')
 const warnings=data.events.items.filter(x=>x.type==='Warning')
 const current={}
 for(const [key,label,unit] of [['cpu','Pod CPU','m'],['memory','Pod 메모리','MiB']]){
  const values=data.pods.items.map(x=>x[key])
  current[key]=values.length&&values.every(Number.isFinite)?values.reduce((x,y)=>x+y,0):null
  const card=put(top,'div','','measure')
  put(card,'small',label+' 합계')
  put(card,'strong',current[key]===null?'—':current[key].toLocaleString('ko-KR',{maximumFractionDigits:2})+' '+unit)
  put(card,'small',watchStatus(data.pods))
  const points=[...samples,current].slice(-20).map(x=>x[key])
  const graph=put(card,'canvas','')
  graph.width=480;graph.height=90;graph.setAttribute('aria-label',label+' 최근 '+points.length+'회')
  const c=graph.getContext('2d'),max=Math.max(1,...points)
  c.strokeStyle='#b78b00';c.fillStyle='#b78b00';c.lineWidth=4
  points.forEach((v,i)=>{
   if(v===null)return
   const x=8+i*464/19,y=80-v/max*70
   if(i&&points[i-1]!==null){c.beginPath();c.moveTo(x-464/19,80-points[i-1]/max*70);c.lineTo(x,y);c.stroke()}
   c.beginPath();c.arc(x,y,5,0,Math.PI*2);c.fill()
  })
 }
 samples=[...samples,current].slice(-19)
 for(const [title,source,rows] of [
  ['노드 사용량',data.nodes,data.nodes?.items],['Pod 사용량',data.pods,data.pods.items],
  ['애드온 Pod',data.addons,data.addons.items],['경고 이벤트',data.events,warnings],['최근 이벤트',data.events,data.events.items.slice(0,15)]
 ]){
  if(!source)continue
  const block=put(panel,'section','')
  put(block,'h3',title+' · '+(source.status===200?rows.length+'개'+(source.partial?' · 일부 결과':''):watchStatus(source)))
  if(source.status===404&&[data.nodes,data.pods].includes(source))put(block,'p','Metrics API를 찾지 못했습니다. metrics-server 설치 상태를 확인하세요.')
  for(const x of rows){
   const item=put(block,'div','','reading')
   put(item,'span',[x.namespace,x.name].filter(Boolean).join(' / '))
   if('cpu' in x)put(item,'b',(x.cpu??'—')+' m · '+(x.memory??'—')+' MiB')
   else if('ready' in x)put(item,'b',x.ready?'준비됨':'준비 중',x.ready?'':'bad')
   else put(item,'b',[x.reason,x.count+'회',x.time?new Date(x.time).toLocaleString('ko-KR'):''].join(' · '),x.type==='Warning'?'bad':'')
  }
 }
 message('최근 조회 '+new Date().toLocaleTimeString('ko-KR')+' · 30초마다 갱신 · 최근 20회')
}
document.addEventListener('visibilitychange',()=>{if(monitoring&&!document.hidden)run(refresh)()})
function mode(on){
  monitoring=false
  clearTimeout(timer);timer=null;collapse();helm=on;$('#charts').hidden=!on;$('#kindLabel').hidden=on;$('#new').hidden=on
  $('#helm').classList.toggle('active',on);$('#resources').classList.toggle('active',!on)
  reset()
}
bind('resources',()=>{kind.value='all';mode(false);return refresh()})
bind('helm',()=>{mode(true);return refresh()})
async function chooseRevision(b,isHelm){
  const r=await api({...b,action:isHelm?'history':'revisions'})
  const options=isHelm?r.items.slice(0,-1).map(x=>x.revision):r.revisions
  if(!options.length)throw Error('이전 리비전이 없습니다.')
  const revision=prompt('복원할 리비전 · '+options.join(', '),options.at(-1))
  if(revision)await compare({...b,action:isHelm?'helmRollback':'rollback',revision})
}
function chartEdit(chart,name){
  const namespace=targetNamespace()
  const release=name||prompt('릴리스 이름',chart.id)
  if(release)edit({namespace,action:name?'upgrade':'install',chart:chart.id,name:release},'Helm · '+release+(name?' 업그레이드 · 기존 값을 교체합니다':' 설치'),chart.values)
}
async function refresh(){
  clearTimeout(timer);timer=null;reset()
  const g=generation
  message('조회 중…')
  if(monitoring)return watchCluster(g)
  if(helm){
    const c=await api({action:'catalog'})
    if(g!==generation)return
    charts=c.charts
    $('#catalog').replaceChildren(...charts.map(x=>button(x.id+' · '+x.version+' · '+x.description,()=>chartEdit(x))))
    if(!ns.value.trim())return message('릴리스를 조회하려면 네임스페이스를 선택하세요.')
    const r=await api({action:'releases',namespace:ns.value.trim()})
    if(g!==generation)return
    for(const x of r.items){
      const b={name:x.name,namespace:ns.value.trim()}
      const chart=charts.find(c=>x.chart.startsWith(c.name+'-'))
      const actions=[button('이력',async()=>{const d=await api({...b,action:'history'});alert(d.items.map(i=>[i.revision,i.chart,i.status].join(' · ')).join('\n'))})]
      if(chart)actions.push(button('업그레이드',()=>chartEdit(chart,x.name)))
      row(x.name+' · '+x.chart+' · '+x.status+' · #'+x.revision,...actions,button('롤백',()=>chooseRevision(b,true)),button('삭제',()=>compare({...b,action:'uninstall'}),'danger'))
    }
    return filter()
  }
  const space=ns.disabled?'':ns.value.trim()
  if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
  if(kind.value==='all')return combined(space,g)
  let data
  try{data=await inventory(kind.value,space,ns.disabled,g)}
  catch(e){if(g!==generation)return;throw e}
  if(g!==generation)return
  renderPage(kind.value,space,ns.disabled,data,g)
  void followResource(kind.value,space,ns.disabled,data,g)
  list.dataset.note=(data.partial?' · 권한이 확인된 범위만 표시':'')+(data.truncated?' · 일부 결과만 표시됨. 범위를 좁혀 보세요.':'')
  filter()
}
function renderPage(resource,space,global,data,g){
  remember(data.items.map(x=>resource==='namespaces'?x.name:x.namespace))
  if(space)remember([space])
  for(const x of data.items){
    const b={resource,name:x.name,namespace:global?undefined:space}
    if(!global&&!space){if(!valid(x.namespace))throw Error('자원의 네임스페이스가 누락됐습니다.');b.namespace=x.namespace}
    const actions=[button('YAML 수정',async()=>{const d=await api({...b,action:'read'});if(g===generation)edit({...b,action:'update'},'YAML Studio · '+[b.namespace,x.name].filter(Boolean).join(' / '),d.yaml)})]
    if(b.resource==='deployments')actions.push(button('재시작',()=>compare({...b,action:'restart'})),button('스케일',()=>{
      const n=prompt('목표 복제본 수',x.phase.split('/')[1]);if(n!==null&&/^\d+$/.test(n))return compare({...b,action:'scale',replicas:Number(n)})
    }),button('롤백',()=>chooseRevision(b,false)))
    if(b.resource==='pods')actions.push(button('로그 · 터미널',async()=>{
      const info=await api({...b,action:'read'})
      if(g!==generation)return
      disconnect();activePod=b;$('#streams').hidden=false;$('#pod').textContent=b.namespace+' / '+x.name
      $('#container').replaceChildren(...info.containers.map(n=>new Option(n,n)))
      $('#streams').scrollIntoView({block:'nearest'})
    }))
    resourceRow(x,b,[...actions,button('삭제',()=>compare({...b,action:'delete'}),'danger')])
  }
}
function disconnect(){
  if(connection?.id)api({action:'close',id:connection.id}).catch(()=>{})
  connection=null;term?.dispose();term=null;$('#tty').replaceChildren();$('#tty').hidden=true
  $('#logs').hidden=false;$('#logs').textContent=''
}
async function start(action){
  disconnect()
  const current=connection={input:''}
  const opened=await api({...activePod,action,container:$('#container').value})
  if(current!==connection)return api({action:'close',id:opened.id})
  current.id=opened.id
  const terminal=action==='exec'
  $('#tty').hidden=!terminal;$('#logs').hidden=terminal
  if(terminal){
    term=new Terminal({cols:80,rows:24,cursorBlink:true,scrollback:2000,fontSize:14})
    term.open($('#tty'));term.onData(data=>{current.input+=data});term.focus()
  }
  const decoder=new TextDecoder()
  message(terminal?'터미널 연결됨':'실시간 로그 수신 중')
  while(current===connection){
    const input=current.input.slice(0,8192)
    current.input=current.input.slice(input.length)
    const response=await api({action:'poll',id:current.id,input})
    if(current!==connection)break
    const bytes=Uint8Array.from(atob(response.output),c=>c.charCodeAt(0))
    if(terminal)term.write(bytes)
    else if(bytes.length){
      const log=$('#logs')
      log.textContent=(log.textContent+decoder.decode(bytes,{stream:true})).slice(-250000)
      log.scrollTop=log.scrollHeight
    }
    if(response.done){connection=null;message('연결 종료');break}
    await new Promise(resolve=>setTimeout(resolve,terminal?120:800))
  }
}
bind('follow',()=>start('log'))
bind('shell',()=>start('exec'))
bind('disconnect',()=>{disconnect();$('#streams').hidden=true;message('연결 종료')})
$('#container').onchange=disconnect
window.addEventListener('pagehide',disconnect)
function reset(){
  $('#watchState').hidden=true
  clearTimeout(pollTimer)
  $('#monitor').classList.toggle('active',monitoring)
  $('#metrics').hidden=!monitoring
  $('#metrics').replaceChildren()
  $('#search').hidden=monitoring
  $('#new').hidden=helm||monitoring
  listController?.abort();listController=new AbortController();namespacePage=null
  $('#overview').hidden=true;$('#overview').replaceChildren()
  $('#scopeNote').hidden=true
  generation++;list.replaceChildren();message('');editor.hidden=true;$('#streams').hidden=true;disconnect()
  ns.disabled=!monitoring&&!helm&&globalKinds.has(kind.value)
  $('#nsLabel').hidden=ns.disabled;heading();$('#blank').hidden=true;list.dataset.note='';$('#search').value='';$('#catalog').replaceChildren()
}
let timer
kind.onchange=run(refresh)
ns.oninput=()=>{if(!helm&&!ns.value.trim()&&!extraKinds.has(kind.value))kind.value='all';reset();clearTimeout(timer);timer=setTimeout(run(refresh),380)}
ns.onchange=()=>{if(timer){clearTimeout(timer);timer=null;run(refresh)()}}
$('#all').onclick=()=>{ns.value='';if(monitoring)return run(refresh)();kind.value='all';mode(false);run(refresh)()}
$('#search').oninput=filter
$('form').onsubmit=e=>{e.preventDefault();run(refresh)()}

run(refresh)()
