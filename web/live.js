const $=s=>document.querySelector(s)
const navLabels=new Map([
 ['실행 자원 (Workloads)','Workloads'],['네트워크','Network'],['스토리지','Storage'],
 ['설정 및 Secret','Config & Secrets'],['클러스터 관리','Clusters'],['사용자 및 권한','Access'],
 ['가상머신','Virtual machines'],['VM 스냅샷·복원','VM snapshots & restores'],
 ['CI 파이프라인','CI pipelines'],['GitOps 배포','GitOps delivery'],['알림 관리','Alerts'],
 ['장애 분석','Incident analysis'],['운영 개요','Overview'],['통합 검색　Ctrl K','Search　Ctrl K'],['▦　전체 자원','▦　All resources'],
 ['◴　모니터링','◴　Monitoring'],['⌕　API 탐색 · CRD','⌕　API explorer · CRD'],
 ['▤　Helm 관리','▤　Helm'],['화면 설정','Layout'],['감사 로그','Audit log'],
 ['클러스터','Cluster'],['네임스페이스','Namespace'],['전체 보기','All'],
 ['간격 좁게','Compact'],['요약 카드 숨김','Hide summary'],['최근 이벤트 숨김','Hide events'],
 ['기본값 복원','Reset'],['완료','Done'],['최근 경고 이벤트','Recent warnings'],['최근 이벤트','Recent events']
])
const translatedNodes=[]
function prepareNavigation(){
 const selector='#sidebar summary,#sidebar>button,header button,header label,#layoutDialog label,#layoutDialog button,#layoutTitle,#homeTitle,#homeDiagnosis,.home-events h2'
 for(const element of document.querySelectorAll(selector)){
  for(const node of element.childNodes){
   if(node.nodeType===Node.TEXT_NODE&&navLabels.has(node.data))translatedNodes.push([node,node.data])
  }
 }
 applyNavigation()
}
function applyNavigation(){
 const english=document.body.classList.contains('englishNav')
 for(const [node,original] of translatedNodes)node.data=english?navLabels.get(original):original
 $('#toggle').setAttribute('aria-label',english?'Toggle menu':'메뉴 열기')
 $('#clusterSelect').setAttribute('aria-label',english?'Select cluster':'클러스터 선택')
 $('#themeToggle').textContent=english?(document.body.classList.contains('dark')?'Light':'Dark'):(document.body.classList.contains('dark')?'라이트 모드':'다크 모드')
}

const narrowHeader=window.matchMedia('(max-width: 520px)')
function positionAudit(){
 const audit=$('#audit')
 if(narrowHeader.matches)$('#finder').after(audit)
 else $('#layoutButton').after(audit)
}
narrowHeader.addEventListener('change',positionAudit)
positionAudit()
const layoutDialog=$('#layoutDialog')
const layoutFields=Array.from(layoutDialog.querySelectorAll('input'))
function applyLayout(){
 for(const field of layoutFields)document.body.classList.toggle(field.value,field.checked)
 applyNavigation()
}
function saveLayout(){
 applyLayout()
 const selected=layoutFields.filter(field=>field.checked).map(field=>field.value)
 try{localStorage.setItem('ki2.live.layout',JSON.stringify(selected))}catch{}
}
try{
 const selected=JSON.parse(localStorage.getItem('ki2.live.layout')||'[]')
 if(Array.isArray(selected))for(const field of layoutFields)field.checked=selected.includes(field.value)
}catch{}
applyLayout()
layoutDialog.onchange=saveLayout
$('#layoutButton').onclick=()=>layoutDialog.showModal()
$('#layoutDone').onclick=()=>layoutDialog.close()
$('#layoutReset').onclick=()=>{
 for(const field of layoutFields)field.checked=false
 saveLayout()
}

function setTheme(dark){
 document.body.classList.toggle('dark',dark)
 applyNavigation()
 $('#themeToggle').setAttribute('aria-pressed',String(dark))
}
try{setTheme(localStorage.getItem('ki2.live.theme')==='dark')}catch{setTheme(false)}
$('#themeToggle').onclick=()=>{
 const dark=!document.body.classList.contains('dark')
 setTheme(dark)
 try{localStorage.setItem('ki2.live.theme',dark?'dark':'light')}catch{}
}
const clusterSelect=$('#clusterSelect')
const portalPath=location.pathname.match(/^\/api\/magnum\/clusters\/([1-9]\d*)\/ki2\/?$/)
async function loadClusterChoices(){
  if(!portalPath)return
  const current=portalPath[1]
  clusterSelect.replaceChildren(new Option('클러스터 '+current,current))
  try{
    const response=await fetch('/api/magnum/clusters',{cache:'no-store'})
    if(!response.ok)throw Error()
    const {clusters}=await response.json()
    const allowed=new Map(clusters.filter(c=>c.ki2Console===true && /^[1-9]\d*$/.test(String(c.id))).map(c=>[String(c.id),c.name||('클러스터 '+c.id)]))
    if(!allowed.has(current))return
    clusterSelect.replaceChildren(...Array.from(allowed,([id,name])=>new Option(name,id)))
    clusterSelect.value=current
    clusterSelect.disabled=false
    clusterSelect.onchange=()=>{
      const id=clusterSelect.value
      if(id!==current&&allowed.has(id))location.assign('/api/magnum/clusters/'+id+'/ki2/')
    }
  }catch{clusterSelect.title='클러스터 목록을 조회할 수 없습니다.'}
}
void loadClusterChoices()
const kind=$('#kind'), ns=$('#ns'), list=$('#items'), editor=$('#editor'), yaml=$('#editor textarea'), notice=$('#notice'), dlg=$('#diff')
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
 for(const [key,{item}] of menus)item.classList.toggle('active',!home&&!helm&&key===kind.value)
 const {group,label}=menus.get(kind.value)||{label:'자원 관리'}
 $('#resources').classList.toggle('active',!helm&&!group)
 if(!home&&!helm&&group)group.open=true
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
 Object.assign(li.dataset,{resource:b.resource,name:x.name,namespace:b.namespace||''})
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
const extensions=[
 ['사용자 및 권한','rbac.authorization.k8s.io',['Role','ClusterRole','RoleBinding','ClusterRoleBinding']],
 ['가상머신','kubevirt.io',['VirtualMachine','VirtualMachineInstance','VirtualMachineInstanceMigration']],
 ['VM 스냅샷·복원','snapshot.kubevirt.io',['VirtualMachineSnapshot','VirtualMachineRestore']],
 ['CI 파이프라인','tekton.dev',['Pipeline','PipelineRun','Task','TaskRun']],
 ['GitOps 배포','kustomize.toolkit.fluxcd.io',['Kustomization']],
 ['GitOps Helm','helm.toolkit.fluxcd.io',['HelmRelease']],
 ['알림 관리','monitoring.coreos.com',['PrometheusRule','Alertmanager','ServiceMonitor']],
]
if(goEnabled)for(const [label,group,kinds] of extensions){
 const details=document.createElement('details'),summary=document.createElement('summary')
 summary.textContent=label;details.append(summary);$('#nav').append(details)
 for(const target of kinds)details.append(button(target,()=>discoverResource(group,target)))
}
async function discoverResource(group,target,selected=openResource){
 const dialog=$('#discoverDialog'),status=$('#discoveryStatus'),select=$('#apiVersion')
 const g=++discoverGeneration
 dialog.showModal();select.replaceChildren();$('#apiKind').replaceChildren();$('#pickKind').disabled=true
 status.textContent=target+' API 확인 중…'
 try{
  const {versions}=await api({action:'discover'})
  if(!dialog.open||g!==discoverGeneration)return
  const matches=versions.filter(v=>v.split('/')[0]===group)
  for(const v of matches)select.add(new Option(v,v))
  for(const version of matches){
   const {items}=await api({action:'discover',version})
   if(!dialog.open||g!==discoverGeneration)return
   const item=items.find(x=>x.kind===target)
   if(item){dialog.close();await selected(item);return}
  }
  status.textContent='이 클러스터에서 '+target+' API를 찾을 수 없습니다.'
 }catch(err){if(dialog.open&&g===discoverGeneration)status.textContent=err.message}
}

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
 $('#discoverDialog').close();await openResource(item)
})
async function openResource(item){
 if(!menus.has(item.id)&&!extraKinds.has(item.id)){
  extraKinds.set(item.id,item)
  for(const select of [kind,$('#createKind')])select.add(new Option(item.kind+' · '+item.version,item.id))
  if(!item.namespaced)globalKinds.add(item.id)
 }
 kind.value=item.id;mode(false);await refresh()
}
async function getList(resource,space,signal=listController.signal){
 if(extraKinds.has(resource))return api({action:'list',resource,namespace:space},signal)
 const r=await fetch('./api/v1/'+resource+(space?'?namespace='+encodeURIComponent(space):''),{cache:'no-store',signal})
 if(!r.ok)throw Object.assign(Error(({400:'네임스페이스를 확인하세요.',401:'다시 로그인하세요.',403:'조회 권한이 없습니다. 네임스페이스를 지정해 보세요.',503:'조회 서비스가 일시적으로 응답하지 않습니다.',504:'조회 응답 대기 시간이 초과됐습니다.'})[r.status]||'조회 실패'),{status:r.status})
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
  const response=await fetch('./api/operations',{signal,method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1','X-KI2-Client':'v0.2.0-beta.1'},body:JSON.stringify(body),cache:'no-store'})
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
const namespaceDialog=$('#namespaceDialog')
let namespaceSource
function addNamespaceLabel(key='',value=''){
  const row=document.createElement('div')
  row.className='row'
  const field=(label,text)=>{
    const input=document.createElement('input')
    input.setAttribute('aria-label',label)
    input.placeholder=label
    input.value=text
    return input
  }
  const k=field('레이블 키',key),v=field('레이블 값',value)
  k.required=true
  const remove=button('제거',()=>row.remove())
  remove.type='button'
  if(key==='kubernetes.io/metadata.name'){k.readOnly=true;v.readOnly=true;remove.disabled=true}
  row.append(k,v,remove)
  $('#namespaceLabels').append(row)
}
function openNamespace(source){
  namespaceSource=source
  $('#namespaceTitle').textContent=source?'네임스페이스 관리':'네임스페이스 생성'
  $('#namespaceName').value=source?.metadata.name||''
  $('#namespaceName').readOnly=!!source
  $('#namespaceLabels').replaceChildren()
  for(const [k,v] of Object.entries(source?.metadata.labels||{}))addNamespaceLabel(k,v)
  $('#namespaceError').textContent=''
  namespaceDialog.showModal()
}
$('#addLabel').onclick=()=>addNamespaceLabel()
$('#cancelNamespace').onclick=()=>namespaceDialog.close()
$('#namespaceForm').onsubmit=async event=>{
  event.preventDefault()
  const submit=event.submitter
  if(submit)submit.disabled=true
  try{
    const name=$('#namespaceName').value
    if(!valid(name))throw Error('이름은 63자 이하의 소문자, 숫자, 하이픈으로 입력하세요.')
    const labels=Object.create(null)
    for(const row of $('#namespaceLabels').children){
      const [key,value]=row.querySelectorAll('input')
      if(!key.value||Object.hasOwn(labels,key.value))throw Error('레이블 키를 입력하고 중복을 제거하세요.')
      labels[key.value]=value.value
    }
    const obj=namespaceSource?structuredClone(namespaceSource):{apiVersion:'v1',kind:'Namespace',metadata:{name}}
    obj.metadata.labels=labels
    await compare({action:namespaceSource?'update':'create',resource:'namespaces',name,yaml:JSON.stringify(obj)})
    if(dlg.open)namespaceDialog.close()
  }catch(error){$('#namespaceError').textContent=error.message}
  finally{if(submit)submit.disabled=false}
}
async function manageNamespace(b,g){
  const data=await api({...b,action:'read'})
  if(g!==generation)return
  if(!data.namespaceObject?.metadata?.resourceVersion)throw Error('네임스페이스 입력 폼을 지원하는 백엔드가 필요합니다.')
  openNamespace(data.namespaceObject)
}
bind('dismissKind',()=>$('#chooseKind').close())
bind('startKind',()=>{
 $('#chooseKind').close();kind.value=$('#createKind').value;mode(false);return create()
})
const vmForm=$('#vmForm'),vmDialog=$('#vmDialog')
const vmField=name=>vmForm.elements.namedItem(name)
function vmDiskFields(){
 const mode=vmField('disk').value
 for(const [id,name,visible,required] of [
  ['vmImage','image',mode!=='pvc',true],['vmClaim','claim',mode==='pvc',true],
  ['vmSize','size',mode==='import',true],['vmClass','storage',mode==='import',false],
  ['vmAccess','access',mode==='import',false]
 ]){
  $('#'+id).hidden=!visible
  vmField(name).disabled=!visible
  vmField(name).required=visible&&required
 }
}
async function vmChoices(resource,space,id){
 const list=$('#'+id)
 list.replaceChildren()
 try{
  const {items}=await getList(resource,space)
  if(!vmDialog.open||(resource==='persistentvolumeclaims'&&vmField('namespace').value.trim()!==space))return
  list.replaceChildren(...items.map(x=>new Option(x.name,x.name)))
 }catch{/* Typed names remain available when list access is restricted. */}
}
vmField('disk').onchange=vmDiskFields
vmField('namespace').onchange=()=>vmChoices('persistentvolumeclaims',vmField('namespace').value.trim(),'vmClaims')
$('#vmCancel').onclick=()=>vmDialog.close()
function openVM(){
 vmForm.reset();vmDiskFields();$('#vmError').textContent=''
 vmField('namespace').value=ns.value.trim()
 vmDialog.showModal()
 void vmChoices('nodes','','vmNodes');void vmChoices('storageclasses','','vmClasses')
 $('#vmClaims').replaceChildren()
 if(vmField('namespace').value)vmField('namespace').onchange()
}
vmForm.onsubmit=event=>{
 event.preventDefault()
 const f=Object.fromEntries(new FormData(vmForm))
 for(const key of Object.keys(f))f[key]=f[key].trim()
 if(!valid(f.name)||!valid(f.namespace)){ $('#vmError').textContent='VM 이름과 네임스페이스를 확인하세요.';return }
 if(f.disk!=='pvc'&&(!f.image||/\s|:\/\//.test(f.image))){$('#vmError').textContent='컨테이너 이미지 참조를 입력하세요.';return}
 const iface=[{name:'default',masquerade:{}}],networks=[{name:'default',pod:{}}]
 if(f.network){iface.push({name:'additional',bridge:{}});networks.push({name:'additional',multus:{networkName:f.network}})}
 const metadata={name:f.name,namespace:f.namespace}
 const volume={name:'rootdisk'}
 const guest={domain:{cpu:{cores:Number(f.cores)},resources:{requests:{memory:f.memory+'Gi'}},devices:{disks:[{name:'rootdisk',disk:{bus:'virtio'}}],interfaces:iface}},networks,volumes:[volume]}
 if(f.node)guest.affinity={nodeAffinity:{requiredDuringSchedulingIgnoredDuringExecution:{nodeSelectorTerms:[{matchFields:[{key:'metadata.name',operator:'In',values:[f.node]}]}]}}}
 const spec={runStrategy:f.policy,template:{spec:guest}}
 if(f.disk==='import'){
  const storage={accessModes:[f.access],resources:{requests:{storage:f.size+'Gi'}}}
  if(f.storage)storage.storageClassName=f.storage
  spec.dataVolumeTemplates=[{metadata:{name:f.name},spec:{source:{registry:{url:'docker://'+f.image}},storage}}]
  volume.dataVolume={name:f.name}
 }else if(f.disk==='pvc'){volume.persistentVolumeClaim={claimName:f.claim}}
 else{volume.containerDisk={image:f.image}}
 const manifest={apiVersion:extraKinds.get(kind.value).version,kind:'VirtualMachine',metadata,spec}
 vmDialog.close()
 edit({resource:kind.value,namespace:f.namespace,name:f.name,action:'create'},'가상머신 생성 · '+f.name,JSON.stringify(manifest,null,2))
}

const pipelineDialog=$('#pipelineDialog'),pipelineForm=$('#pipelineForm'),pipelineSteps=$('#pipelineSteps')
function updateStepControls(){
 const rows=Array.from(pipelineSteps.children)
 rows.forEach((row,index)=>{
  row.querySelector('legend').textContent='실행 단계 '+(index+1)
  row.querySelector('[data-move="up"]').disabled=index===0
  row.querySelector('[data-move="down"]').disabled=index===rows.length-1
  row.querySelector('[data-move="remove"]').disabled=rows.length===1
 })
}
let pipelineSource
function addPipelineStep(initial){
 const row=$('#pipelineStep').content.firstElementChild.cloneNode(true)
 for(const field of row.querySelectorAll('[data-field]'))field.value=initial?.[field.dataset.field]||''
 pipelineSteps.append(row)
 row.addEventListener('click',event=>{
  const action=event.target.dataset.move
  if(!action)return
  if(action==='up'&&row.previousElementSibling)row.previousElementSibling.before(row)
  if(action==='down'&&row.nextElementSibling)row.nextElementSibling.after(row)
  if(action==='remove'&&pipelineSteps.childElementCount>1)row.remove()
  updateStepControls()
 })
 updateStepControls()
}
$('#addStep').onclick=()=>addPipelineStep()
$('#cancelPipeline').onclick=()=>pipelineDialog.close()
function openPipeline(source){
 pipelineSource=source
 pipelineForm.reset();pipelineSteps.replaceChildren()
 const steps=source?.spec.tasks[0].taskSpec.steps
 if(steps)steps.forEach(addPipelineStep)
 else addPipelineStep()
 pipelineForm.elements.pipeline.readOnly=!!source
 pipelineForm.elements.namespace.readOnly=!!source
 pipelineForm.elements.pipeline.value=source?.metadata.name||''
 pipelineForm.elements.namespace.value=source?.metadata.namespace||ns.value.trim()
 $('#pipelineError').textContent='';pipelineDialog.showModal()
}
pipelineForm.onsubmit=e=>{
 e.preventDefault()
 const name=pipelineForm.elements.pipeline.value.trim(),namespace=pipelineForm.elements.namespace.value.trim()
 const steps=Array.from(pipelineSteps.children,row=>{
  const field=key=>row.querySelector('[data-field="'+key+'"]').value
  return {name:field('name').trim(),image:field('image').trim(),script:field('script')}
 })
 let error=''
 if(!valid(name)||!valid(namespace))error='파이프라인 이름과 네임스페이스를 확인하세요.'
 if(steps.some(s=>!valid(s.name)||!s.image||/\s/.test(s.image)||!s.script.trim()))error='각 단계의 이름, 이미지와 실행 명령어를 확인하세요.'
 if(new Set(steps.map(s=>s.name)).size!==steps.length)error='단계 이름은 서로 달라야 합니다.'
 $('#pipelineError').textContent=error
 if(error)return
 const item=extraKinds.get(kind.value)
 const manifest=pipelineSource?structuredClone(pipelineSource):{apiVersion:item.version,kind:'Pipeline',metadata:{name,namespace},spec:{tasks:[{name:'workflow',taskSpec:{}}]}}
 manifest.spec.tasks[0].taskSpec.steps=steps
 pipelineDialog.close()
 edit({resource:item.id,name,namespace,action:pipelineSource?'update':'create'},'파이프라인 구성 · '+name,JSON.stringify(manifest,null,2))
}
async function managePipeline(b,g){
 const data=await api({...b,action:'read'})
 if(g!==generation)return
 const source=data.pipelineObject,tasks=source?.spec?.tasks,steps=tasks?.[0]?.taskSpec?.steps
 if(tasks?.length===1&&steps?.length&&steps.every(s=>typeof s.script==='string'&&typeof s.image==='string'&&Object.keys(s).every(k=>['name','image','script'].includes(k)))){
  openPipeline(source);return
 }
 edit({...b,action:'update'},'파이프라인 YAML 수정 · '+b.name,data.yaml)
}
function runPipeline(b){
 return discoverResource('tekton.dev','PipelineRun',item=>{
  const name=b.name.slice(0,40)+'-run-'+Date.now().toString(36)
  const manifest={apiVersion:item.version,kind:item.kind,metadata:{name,namespace:b.namespace},spec:{pipelineRef:{name:b.name}}}
  edit({resource:item.id,name,namespace:b.namespace,action:'create'},'파이프라인 실행 · '+b.name,JSON.stringify(manifest,null,2))
 })
}

async function create(){
  const entry=extraKinds.get(kind.value)
  if(entry?.kind==='Pipeline'&&entry.version.startsWith('tekton.dev/'))return openPipeline()
  if(entry?.kind==='VirtualMachine'&&entry.version.startsWith('kubevirt.io/'))return openVM()
  if(kind.value==='namespaces')return openNamespace(null)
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
const studioDialog=$('#studioDialog'),studioFields=$('#studioFields')
let studioEpoch=0,studioModel=null
function resetStudio(){
 studioModel=null;studioFields.replaceChildren();$('#studioOutput').value='';$('#studioNext').disabled=true
}
function studioDoc(){
 const {item,manifest,fields}=studioModel
 const doc=structuredClone(manifest)
 doc.metadata={...doc.metadata,name:$('#studioName').value.trim()}
 if(item.namespaced)doc.metadata.namespace=$('#studioNs').value.trim()
 else delete doc.metadata.namespace
 for(const {section,key,type,input,required} of fields){
  const val=input.value
  if(!val.trim()){
   if(required)throw Error(key+' 필드를 입력하세요.')
   delete doc[section][key];continue
  }
  let parsed=val
  if(type!=='string'){
   try{parsed=JSON.parse(val)}catch{throw Error(key+' 필드의 '+type+' 형식을 확인하세요.')}
   const actual=Array.isArray(parsed)?'array':parsed===null?'null':typeof parsed
   if(type==='integer'?!Number.isSafeInteger(parsed):actual!==type)throw Error(key+' 필드의 '+type+' 형식을 확인하세요.')
  }
  Object.defineProperty(doc[section],key,{value:parsed,enumerable:true,configurable:true,writable:true})
 }
 return doc
}
function studioYaml(doc){
 return Object.entries(doc).map(([key,value])=>{
  if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length){
   return key+':\n'+Object.entries(value).map(([k,v])=>'  '+JSON.stringify(k)+': '+JSON.stringify(v)).join('\n')
  }
  return key+': '+JSON.stringify(value)
 }).join('\n')+'\n'
}
function renderStudio(){
 if(!studioModel)return
 const status=$('#studioStatus'),next=$('#studioNext')
 try{
  const doc=studioDoc()
  $('#studioOutput').value=studioYaml(doc)
  next.disabled=!doc.metadata.name||(studioModel.item.namespaced&&!valid(doc.metadata.namespace))
  status.textContent=studioModel.note
 }catch(err){next.disabled=true;$('#studioOutput').value='';status.textContent=err.message}
}
function studioInputs(section,defaults,schema){
 const properties=schema?.properties||{}
 const keys=new Set([...Object.keys(defaults),...Object.keys(properties)])
 for(const key of keys){
  const definition=Object.hasOwn(properties,key)?properties[key]:{}
  const value=Object.hasOwn(defaults,key)?defaults[key]:definition.default
  const type=definition.type||(Array.isArray(value)?'array':value==null?'string':typeof value)
  const required=!!schema?.required?.includes(key)
  const label=document.createElement('label'),input=document.createElement(['object','array'].includes(type)?'textarea':'input')
  label.textContent=section+'.'+key+(required?' *':'')
  input.value=value==null?'':typeof value==='string'?value:JSON.stringify(value,null,2)
  input.required=required
  label.append(input);studioFields.append(label);studioModel.fields.push({section,key,type,input,required})
 }
}
async function studioTemplate(){
 const epoch=++studioEpoch,item=$('#studioKind').selectedOptions[0]?.info
 resetStudio()
 if(!item)return
 $('#studioNsLabel').hidden=!item.namespaced;$('#studioNs').required=item.namespaced
 $('#studioStatus').textContent='템플릿 조회 중…'
 try{
  const data=await api({action:'template',resource:item.id,namespace:item.namespaced?($('#studioNs').value.trim()||'default'):undefined})
  if(!studioDialog.open||studioEpoch!==epoch)return
  if(!data.manifest){
   $('#studioOutput').value=data.yaml;$('#studioNext').disabled=false
   $('#studioStatus').textContent='현재 서버는 기본 YAML 템플릿을 제공합니다. 이름과 필드는 편집기에서 수정하세요.'
   return
  }
  studioModel={item,manifest:data.manifest,fields:[],note:data.specSchema?'선택한 버전의 CRD 스키마':'서버 기본 템플릿'}
  for(const section of ['spec','data']){
   const values=data.manifest[section]
   if(values&&typeof values==='object'&&!Array.isArray(values))studioInputs(section,values,section==='spec'?data.specSchema:null)
  }
  renderStudio()
 }catch(err){if(studioEpoch===epoch)$('#studioStatus').textContent=err.message}
}
async function studioKinds(){
 const epoch=++studioEpoch;resetStudio();$('#studioKind').replaceChildren()
 try{
  const {items}=await api({action:'discover',version:$('#studioVersion').value})
  if(!studioDialog.open||studioEpoch!==epoch)return
  for(const item of items){const opt=new Option(item.kind,item.id);opt.info=item;$('#studioKind').add(opt)}
  if(!items.length){$('#studioStatus').textContent='이 버전에 조회 가능한 자원이 없습니다.';return}
  if(items.some(x=>x.id===kind.value))$('#studioKind').value=kind.value
  await studioTemplate()
 }catch(err){if(studioEpoch===epoch)$('#studioStatus').textContent=err.message}
}
bind('studio',async()=>{
 if(!goEnabled)return create()
 const epoch=++studioEpoch
 resetStudio();$('#studioVersion').replaceChildren();$('#studioKind').replaceChildren()
 $('#studioName').value='example';$('#studioNs').value=ns.value.trim()
 studioDialog.showModal();$('#studioStatus').textContent='API 그룹 조회 중…'
 try{
  const {versions}=await api({action:'discover'})
  if(!studioDialog.open||studioEpoch!==epoch)return
  for(const version of versions)$('#studioVersion').add(new Option(version,version))
  if(!versions.length){$('#studioStatus').textContent='조회 가능한 API 그룹이 없습니다.';return}
  const preferred=extraKinds.get(kind.value)?.version||'v1'
  if(versions.includes(preferred))$('#studioVersion').value=preferred
  else if(versions.includes('apiextensions.k8s.io/v1'))$('#studioVersion').value='apiextensions.k8s.io/v1'
  await studioKinds()
 }catch(err){if(studioEpoch===epoch)$('#studioStatus').textContent=err.message}
})
$('#studioVersion').onchange=studioKinds
$('#studioKind').onchange=studioTemplate
$('#studioForm').oninput=renderStudio
$('#studioClose').onclick=()=>studioDialog.close()
$('#studioForm').onsubmit=e=>{
 e.preventDefault()
 if($('#studioNext').disabled)return
 const item=$('#studioKind').selectedOptions[0].info
 const body={action:'create',resource:item.id,namespace:item.namespaced?$('#studioNs').value.trim():undefined}
 const content=$('#studioOutput').value
 studioDialog.close()
 edit(body,'YAML Studio · '+item.kind,content)
}
let home=true
function showHomeBoard(space,g,pods){
 const grid=$('#homeInventory')
 const signal=listController.signal
 grid.replaceChildren()
 function metric(title,go){
  const card=button(title,go,'measure')
  const value=document.createElement('strong'),detail=document.createElement('small')
  value.textContent='조회 중…'
  card.append(value,detail);grid.append(card)
  return (text,description='')=>{
   if(g!==generation)return
   value.textContent=text;detail.textContent=description
  }
 }
 const cards=[
  ['nodes','노드',true,'Ready'],['pods','Pods',false,'Running'],
  ['services','Services',false],['persistentvolumeclaims','PVC',false,'Bound']
 ]
 for(const [resource,title,global,phase] of cards){
  const update=metric(title,()=>menus.get(resource).item.click())
  const result=resource==='pods'?pods:getList(resource,global?'':space)
  result.then(data=>{
   const ready=data.items.filter(x=>x.phase===phase).length
   const detail=phase?phase+' '+ready+'개':space||'전체 네임스페이스'
   update(data.items.length+'개',detail+(data.partial||data.truncated?' · 일부 결과':''))
  }).catch(err=>update(err.status===403?'권한 없음':'조회 실패'))
 }
 const vm=metric('가상머신',()=>discoverResource('kubevirt.io','VirtualMachine'))
 async function readVMs(){
  const {versions}=await api({action:'discover'},signal)
  const version=versions.includes('kubevirt.io/v1')?'kubevirt.io/v1':versions.find(v=>v.startsWith('kubevirt.io/'))
  if(!version)return vm('—','KubeVirt API 없음')
  const {items}=await api({action:'discover',version},signal)
  const item=items.find(x=>x.kind==='VirtualMachine')
  if(!item)return vm('—','VirtualMachine API 없음')
  const data=await api({action:'list',resource:item.id,namespace:space},signal)
  vm(data.items.length+'개',data.truncated?'일부 결과':space||'전체 네임스페이스')
 }
 pods.then(()=>readVMs(),()=>vm('—','Pod 조회 실패')).catch(err=>vm('—',err.status===403?'조회 권한 없음':'조회 실패'))
 const cpu=metric('Pod CPU',()=>$('#monitor').click()),mem=metric('Pod 메모리',()=>$('#monitor').click())
 function lines(selector,values){
  const target=$(selector)
  target.replaceChildren()
  for(const text of values){
   const li=document.createElement('li');li.textContent=text;target.append(li)
  }
 }
 function showEvents(source){
  for(const [id,warning] of [['#homeEvents',true],['#homeRecent',false]]){
   if(source.status!==200){lines(id,[watchStatus(source)]);continue}
   const rows=source.items.filter(x=>!warning||x.type==='Warning').slice(0,5)
   const labels=rows.map(x=>[x.namespace,x.name,x.reason,x.time?new Date(x.time).toLocaleTimeString('ko-KR'):''].filter(Boolean).join(' / '))
   lines(id,labels.length?labels:[(source.partial?'조회된 범위에 ':'')+(warning?'경고 없음':'이벤트 없음')])
  }
 }
 lines('#homeEvents',['조회 중…']);lines('#homeRecent',['조회 중…'])
 api({action:'monitor',namespace:space},signal).then(data=>{
  if(g!==generation)return
  showEvents(data.events)
  for(const [update,key,unit] of [[cpu,'cpu','m'],[mem,'memory','MiB']]){
   const values=data.pods.items.map(x=>x[key])
   if(data.pods.status!==200||!values.length||!values.every(Number.isFinite)){
    update('—',data.pods.status===200?'지표 미수집':watchStatus(data.pods));continue
   }
   update(values.reduce((sum,value)=>sum+value,0).toLocaleString('ko-KR',{maximumFractionDigits:2})+' '+unit,watchStatus(data.pods))
  }
 }).catch(err=>{
  if(g!==generation)return
  const reason=err.status===403?'조회 권한 없음':'조회 실패'
  cpu('—',reason);mem('—',reason)
  lines('#homeEvents',[reason]);lines('#homeRecent',[reason])
 })
}
bind('home',()=>{kind.value='pods';mode(false);home=true;return refresh()})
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
  home=false
  monitoring=false
  clearTimeout(timer);timer=null;collapse();helm=on;$('#charts').hidden=!on;$('#kindLabel').hidden=on;$('#new').hidden=on
  $('#helm').classList.toggle('active',on);$('#resources').classList.toggle('active',!on)
  reset()
}
bind('resources',()=>{kind.value='all';mode(false);return refresh()})
bind('helm',()=>{mode(true);return refresh()})
async function chooseRevision(b){
  const {revisions:options}=await api({...b,action:'revisions'})
  if(!options.length)throw Error('이전 리비전이 없습니다.')
  const revision=prompt('복원할 리비전 · '+options.join(', '),options.at(-1))
  if(revision)await compare({...b,action:'rollback',revision})
}
function chartEdit(chart,name){
 const form=$('#chartForm')
 form.reset();$('#chartError').textContent=''
 $('#chartTitle').textContent=chart.id+(name?' 업그레이드':' 설치')
 form.elements.release.value=name||chart.id
 form.elements.namespace.value=ns.value.trim()
 form.elements.release.readOnly=form.elements.namespace.readOnly=!!name
 $('#chartDialog').showModal()
 form.onsubmit=e=>{
  e.preventDefault()
  const namespace=form.elements.namespace.value.trim(),release=form.elements.release.value.trim()
  if(!valid(namespace)||!valid(release)){$('#chartError').textContent='릴리스 이름과 네임스페이스를 확인하세요.';return}
  $('#chartDialog').close()
  if(ns.value.trim()!==namespace){ns.value=namespace;list.replaceChildren();heading();message('적용 후 릴리스 목록이 갱신됩니다.')}
  edit({namespace,action:name?'upgrade':'install',chart:chart.id,name:release},'Helm · '+release+(name?' 업그레이드 · 기존 값을 교체합니다':' 설치'),chart.values)
 }
}
$('#chartCancel').onclick=()=>$('#chartDialog').close()
$('#historyClose').onclick=()=>$('#historyDialog').close()
async function helmHistory(b){
 const g=generation
 const {items}=await api({...b,action:'history'})
 if(g!==generation)return
 const rows=$('#historyList')
 rows.replaceChildren()
 $('#historyTitle').textContent='릴리스 이력 · '+b.namespace+' / '+b.name
 const sorted=[...items].sort((a,b)=>b.revision-a.revision)
 for(const [i,entry] of sorted.entries()){
  const li=document.createElement('li')
  li.textContent=['#'+entry.revision,entry.chart,entry.status].join(' · ')
  if(i>0)li.append(button('이 리비전으로 롤백',()=>{
   $('#historyDialog').close()
   return compare({...b,action:'helmRollback',revision:String(entry.revision)})
  }))
  rows.append(li)
 }
 if(!items.length)rows.textContent='릴리스 이력이 없습니다.'
 $('#historyDialog').showModal()
}
function showCharts(){
 const q=$('#chartFilter').value.trim().toLowerCase()
 const cards=charts.filter(c=>[c.id,c.name,c.description,c.version].join(' ').toLowerCase().includes(q))
 $('#catalog').replaceChildren(...cards.map(chart=>{
  const card=button('',()=>chartEdit(chart))
  for(const [tag,value] of [['strong',chart.id],['small',chart.description],['span',chart.version+' · 설치']]){
   const text=document.createElement(tag);text.textContent=value;card.append(text)
  }
  return card
 }))
 if(!cards.length)$('#catalog').textContent='조건에 맞는 차트가 없습니다.'
}
$('#chartFilter').oninput=showCharts
async function refresh(){
  clearTimeout(timer);timer=null;reset()
  const g=generation
  message('조회 중…')
  if(monitoring)return watchCluster(g)
  if(helm){
    const c=await api({action:'catalog'})
    if(g!==generation)return
    charts=c.charts
    showCharts()
    if(!ns.value.trim())return message('릴리스를 조회하려면 네임스페이스를 선택하세요.')
    const r=await api({action:'releases',namespace:ns.value.trim()})
    if(g!==generation)return
    for(const x of r.items){
      const b={name:x.name,namespace:ns.value.trim()}
      const chart=charts.find(c=>x.chart===c.name+'-'+c.version)||charts.filter(c=>x.chart.startsWith(c.name+'-')).sort((a,b)=>b.name.length-a.name.length)[0]
      const actions=[button('이력 · 롤백',()=>helmHistory(b))]
      if(chart)actions.push(button('업그레이드',()=>chartEdit(chart,x.name)))
      row(x.name+' · '+x.chart+' · '+x.status+' · #'+x.revision,...actions,button('삭제',()=>compare({...b,action:'uninstall'}),'danger'))
    }
    return filter()
  }
  const space=ns.disabled?'':ns.value.trim()
  if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
  if(kind.value==='all')return combined(space,g)
  let data
  const waiting=kind.value==='pods' ? setTimeout(()=>{
    if(g===generation)message('Pod 응답이 지연되고 있습니다. 조회를 기다리는 중입니다.')
  },10000) : null
  const pending=inventory(kind.value,space,ns.disabled,g)
  if(home)showHomeBoard(space,g,pending)
  try{data=await pending}
  catch(e){if(g!==generation)return;throw e}
  finally{clearTimeout(waiting)}
  if(g!==generation)return
  renderPage(kind.value,space,ns.disabled,data,g)
  void followResource(kind.value,space,ns.disabled,data,g)
  list.dataset.note=(data.partial?' · 권한이 확인된 범위만 표시':'')+(data.truncated?' · 일부 결과만 표시됨. 범위를 좁혀 보세요.':'')
  filter()
}
const vmSettings=$('#vmSettings')
$('#closeVmSettings').onclick=()=>vmSettings.close()
async function manageVM(b,g){
 const data=await api({...b,action:'read'})
 if(g!==generation)return
 const vm=data.vmObject
 if(!vm?.metadata?.resourceVersion){
  edit({...b,action:'update'},'가상머신 YAML 수정 · '+b.name,data.yaml)
  return
 }
 const form=$('#resizeVM'),error=$('#vmSettingsError')
 const {cores,memory}=form.elements
 const spec=vm.spec,domain=spec.template.spec.domain
 const cpu=domain.cpu||{}
 const requested=domain.resources?.requests?.memory
 const guest=domain.memory?.guest
 const policy=spec.runStrategy??(spec.running===true?'Always':spec.running===false?'Halted':'미지정')
 const topology=[cpu.sockets||1,cpu.cores||1,cpu.threads||1].join(' × ')
 $('#vmSubject').textContent=b.namespace+' / '+b.name+' · 시작 정책 '+policy
 $('#vmCurrent').textContent='소켓 × 코어 × 스레드 '+topology+' · 게스트 메모리 '+(guest||requested||'미지정')
 const fixed=!!spec.instancetype
 form.reset()
 cores.placeholder=String(cpu.cores||1)
 memory.placeholder=guest||requested||'GiB'
 cores.disabled=memory.disabled=form.querySelector('button').disabled=fixed
 $('#vmConstraints').textContent=fixed?'인스턴스 유형에서 사양을 관리합니다.':'변경할 항목만 입력하세요. 실행 중인 VM은 재시작이 필요할 수 있습니다.'
 error.textContent=''
 const start=$('#vmStart'),stop=$('#vmStop')
 start.disabled=policy==='Always';stop.disabled=policy==='Halted'
 async function review(next){
  if(!vmSettings.open)return
  vmSettings.close()
  try{await compare({...b,action:'update',yaml:JSON.stringify(next)})}
  catch(err){
   if(g!==generation||document.querySelector('dialog[open]'))return
   error.textContent=err.message;vmSettings.showModal()
  }
 }
 function power(nextPolicy){
  const next=structuredClone(vm)
  delete next.spec.running
  next.spec.runStrategy=nextPolicy
  return review(next)
 }
 start.onclick=()=>power('Always')
 stop.onclick=()=>power('Halted')
 form.onsubmit=e=>{
  e.preventDefault()
  if(fixed)return
  if(!cores.value&&!memory.value){error.textContent='변경할 CPU 또는 메모리를 입력하세요.';return}
  const next=structuredClone(vm),target=next.spec.template.spec.domain
  if(cores.value){
   target.cpu??={}
   target.cpu.cores=Number(cores.value)
  }
  if(memory.value){
   const size=memory.value+'Gi'
   if(guest)target.memory.guest=size
   if(!guest||requested===guest){
    target.resources??={}
    target.resources.requests??={}
    target.resources.requests.memory=size
   }
   if(requested&&target.resources?.limits?.memory===requested&&(!guest||requested===guest))target.resources.limits.memory=size
  }
  return review(next)
 }
 vmSettings.showModal()
}

const vmJobs={
 snapshot:{kind:'VirtualMachineSnapshot',group:'snapshot.kubevirt.io',label:'스냅샷 생성',note:'스냅샷의 준비 상태와 포함된 볼륨을 확인한 뒤 복원하세요.'},
 migrate:{kind:'VirtualMachineInstanceMigration',group:'kubevirt.io',label:'라이브 마이그레이션',note:'실행 중인 VM 인스턴스의 이동을 요청합니다. 대상 노드는 클러스터가 선택합니다.'},
 restore:{kind:'VirtualMachineRestore',group:'snapshot.kubevirt.io',label:'스냅샷 복원',note:'같은 네임스페이스의 정지된 VM에 복원합니다. 대상 VM과 스냅샷 이름을 확인하세요.'}
}
function vmJobButton(type,b){
 const job=vmJobs[type]
 return button(job.label,()=>discoverResource(job.group,job.kind,item=>{
  const dialog=$('#vmActionDialog'),form=$('#vmActionForm')
  form.reset()
  $('#vmActionTitle').textContent=job.label
  $('#vmActionSource').textContent=[b.namespace,b.name].join(' / ')
  $('#vmActionNote').textContent=job.note
  $('#vmActionError').textContent=''
  $('#vmRestoreTarget').hidden=type!=='restore'
  form.elements.target.required=type==='restore'
  form.elements.job.value=b.name.slice(0,40)+'-'+type+'-'+Date.now().toString(36)
  dialog.showModal()
  form.onsubmit=async e=>{
   e.preventDefault()
   if(form.querySelector('[type=submit]').disabled)return
   const name=form.elements.job.value.trim(),target=form.elements.target.value.trim()
   if(!valid(name)||(type==='restore'&&!valid(target))){$('#vmActionError').textContent='이름을 확인하세요.';return}
   const ref={apiGroup:'kubevirt.io',kind:'VirtualMachine',name:type==='restore'?target:b.name}
   const spec=type==='snapshot'?{source:ref}:type==='restore'?{target:ref,virtualMachineSnapshotName:b.name}:{vmiName:b.name}
   const yaml=JSON.stringify({apiVersion:item.version,kind:item.kind,metadata:{name,namespace:b.namespace},spec},null,2)
   const submit=form.querySelector('[type=submit]')
   submit.disabled=true
   try{
    dialog.close()
    await compare({resource:item.id,name,namespace:b.namespace,action:'create',yaml})
   }catch(err){dialog.showModal();$('#vmActionError').textContent=err.message}
   finally{submit.disabled=false}
  }
 }))
}
$('#vmActionCancel').onclick=()=>$('#vmActionDialog').close()

function renderPage(resource,space,global,data,g){
  remember(data.items.map(x=>resource==='namespaces'?x.name:x.namespace))
  if(space)remember([space])
  for(const x of data.items){
    const b={resource,name:x.name,namespace:global?undefined:space}
    if(!global&&!space){if(!valid(x.namespace))throw Error('자원의 네임스페이스가 누락됐습니다.');b.namespace=x.namespace}
    const actions=resource==='namespaces'?[button('네임스페이스 관리',()=>manageNamespace(b,g))]:[button('YAML 수정',async()=>{const d=await api({...b,action:'read'});if(g===generation)edit({...b,action:'update'},'YAML Studio · '+[b.namespace,x.name].filter(Boolean).join(' / '),d.yaml)})]
    const entry=extraKinds.get(resource)
    if(entry?.kind==='VirtualMachine'&&entry.version.startsWith('kubevirt.io/'))actions.push(button('전원 · 사양',()=>manageVM(b,g)),vmJobButton('snapshot',b),vmJobButton('migrate',b))
    if(entry?.kind==='Pipeline'&&entry.version.startsWith('tekton.dev/'))actions.push(button('단계 편집',()=>managePipeline(b,g)),button('파이프라인 실행',()=>runPipeline(b)))
    if(entry?.kind==='VirtualMachineSnapshot'&&entry.version.startsWith('snapshot.kubevirt.io/'))actions.push(vmJobButton('restore',b))
    if(b.resource==='deployments')actions.push(button('재시작',()=>compare({...b,action:'restart'})),button('스케일',()=>{
      const n=prompt('목표 복제본 수',x.phase.split('/')[1]);if(n!==null&&/^\d+$/.test(n))return compare({...b,action:'scale',replicas:Number(n)})
    }),button('롤백',()=>chooseRevision(b)))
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
  $('#homeBoard').hidden=!home
  $('#home').classList.toggle('active',home)
  if(home){$('#homeInventory').replaceChildren();$('#homeEvents').replaceChildren()}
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
const diagnosisDialog=$('#diagnosisDialog'),incident=$('#incident')
const discussions=new Map()
let diagnosisController
function adviceFor(reason,phase){
 if(/BackOff|ImagePull|ErrImage/.test(reason)&&/Image|Pull/.test(reason))return '이미지 이름·태그와 레지스트리 접근 권한, imagePullSecrets 참조를 확인하세요.'
 if(/FailedScheduling|Unschedulable/.test(reason)||phase==='Pending')return '노드 자원 여유, 배치 조건과 PVC 바인딩 상태를 확인하세요.'
 if(/Mount|AttachVolume/.test(reason))return '대상 PVC와 StorageClass, 볼륨 연결 이벤트를 확인하세요.'
 if(/Unhealthy/.test(reason))return '준비·생존 프로브의 포트와 경로를 컨테이너 로그와 대조하세요.'
 if(/BackOff|OOM|Failed|Evict/.test(reason+' '+phase))return '컨테이너 종료 사유와 이전 로그, 메모리 제한을 확인하세요.'
 return '같은 시각의 경고 이벤트와 자원 상태를 비교하세요. 현재 근거만으로 원인을 확정할 수 없습니다.'
}
function presentIncident(entry){
 const evidence=$('#evidence'),answers=$('#answers')
 evidence.replaceChildren();answers.replaceChildren()
 const {pod,event,sample}=entry
 const facts=[]
 if(pod)facts.push('Pod 상태 · '+pod.phase)
 if(event)facts.push([event.reason,event.count+'회',event.time?new Date(event.time).toLocaleString('ko-KR'):''].filter(Boolean).join(' · '))
 if(sample)facts.push('CPU '+(sample.cpu??'—')+' m · 메모리 '+(sample.memory??'—')+' MiB')
 for(const fact of facts){const li=document.createElement('li');li.textContent=fact;evidence.append(li)}
 $('#incidentTarget').hidden=!pod
 $('#incidentTarget').onclick=()=>{diagnosisDialog.close();return run(()=>selectFoundResource('pods',pod.name,pod.namespace))()}
 const key=JSON.stringify([clusterSelect.value,entry.namespace,entry.name,event?.kind,event?.reason])
 const history=discussions.get(key)||[]
 function draw(){
  answers.replaceChildren()
  for(const line of history){
   const block=document.createElement('section'),title=document.createElement('strong'),answer=document.createElement('p')
   title.textContent=line.question;answer.textContent=line.answer;block.append(title,answer);answers.append(block)
  }
 }
 const ask=$('#ask')
 const questionHints=['이 경고의 원인 후보와 점검 순서는 무엇인가요?','CPU와 메모리 사용량은 어떤가요?','어디서 로그를 확인하나요?']
 function refreshPrompt(){
  $('#promptPreview').textContent=[clusterSelect.selectedOptions[0].textContent,entry.namespace,entry.name].filter(Boolean).join(' / ')+'\n'+facts.join('\n')+'\n질문 · '+ask.value
  $('#askError').textContent=''
 }
 ask.oninput=refreshPrompt
 const hints=$('#diagnosisHints').querySelectorAll('button')
 questionHints.forEach((text,index)=>{hints[index].onclick=()=>{ask.value=text;refreshPrompt();ask.focus()}})
 $('#clearThread').onclick=()=>{history.length=0;discussions.delete(key);ask.value='';refreshPrompt();draw()}
 ask.value='';refreshPrompt();draw()
 $('#askForm').onsubmit=e=>{
  e.preventDefault()
  const question=$('#ask').value.trim()
  if(!question||/bearer\s+|sk-[\w-]{10,}|-----BEGIN |(?:password|token|api[_ -]?key)\s*[:=]/i.test(question)){
   $('#askError').textContent='질문을 입력하고 인증 정보는 제외하세요.';return
  }
  const summary=facts.join(' / ')
  let answer=adviceFor(event?.reason||'',pod?.phase||'')
  if(/CPU|메모리|사용량/i.test(question))answer=sample?'같은 시점의 요청량과 제한값을 비교하세요.':'해당 대상의 사용량 표본이 없습니다. Metrics API 상태와 권한을 확인하세요.'
  else if(/로그|log/i.test(question)&&pod)answer='해당 Pod 열기 → 로그 · 터미널에서 컨테이너를 선택하고 경고 시각의 로그를 확인하세요.'
  history.unshift({question,answer:summary+' — '+answer})
  history.length=Math.min(history.length,10)
  discussions.set(key,history);ask.value='';refreshPrompt();draw()
 }
}
async function diagnose(){
 const space=ns.disabled?'':ns.value.trim()
 if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
 collapse()
 diagnosisController?.abort()
 diagnosisController=new AbortController()
 const {signal}=diagnosisController
 const status=$('#diagnosisStatus')
 $('#diagnosisBody').hidden=true
 $('#diagnosisScope').textContent=clusterSelect.selectedOptions[0].textContent+' / '+(space||'전체 네임스페이스')
 status.textContent='Pod 상태와 경고 이벤트 조회 중…'
 diagnosisDialog.showModal()
 const [pods,monitor]=await Promise.allSettled([getList('pods',space,signal),api({action:'monitor',namespace:space},signal)])
 if(signal.aborted||!diagnosisDialog.open)return
 const entries=[],issues=[]
 const data=monitor.value
 const errors=[pods.reason?.status,monitor.reason?.status,data?.events?.status,data?.pods?.status]
 if(errors.includes(401)){status.textContent='세션이 만료됐습니다. 다시 로그인하세요.';return}
 if(pods.status==='rejected')issues.push(pods.reason.status===403?'Pod 조회 권한 없음':'Pod 조회 실패')
 if(pods.value?.partial||pods.value?.truncated)issues.push('일부 Pod만 조회됨')
 if(monitor.status==='rejected')issues.push(monitor.reason.status===403?'모니터링 조회 권한 없음':'모니터링 조회 실패')
 else for(const [label,source] of [['이벤트',data.events],['사용량',data.pods]]){
  if(source.status!==200||source.partial)issues.push(label+' · '+watchStatus(source))
 }
 const list=pods.value?.items||[]
 const same=(a,b)=>a.namespace===b.namespace&&a.name===b.name
 const warnings=data?.events?.status===200?data.events.items.filter(x=>x.type==='Warning'):[]
 for(const event of warnings){
  const pod=event.kind==='Pod'?list.find(x=>same(event,x)):undefined
  entries.push({event,pod,name:event.name,namespace:event.namespace})
 }
 for(const pod of list){
  if(!entries.some(entry=>entry.pod===pod))entries.push({pod,name:pod.name,namespace:pod.namespace})
 }
 entries.sort((a,b)=>Number(!a.event)-Number(!b.event)||Number(a.pod?.phase==='Running')-Number(b.pod?.phase==='Running'))
 incident.replaceChildren()
 for(const entry of entries){
  if(entry.pod&&data?.pods?.status===200)entry.sample=data.pods.items.find(x=>same(x,entry.pod))
  incident.add(new Option([entry.namespace,entry.name,entry.event?.reason||entry.pod?.phase].filter(Boolean).join(' / ')))
 }
 status.textContent=[...issues,'조회한 경고 '+warnings.length+'건 · Pod '+list.length+'개'].join(' · ')
 if(!entries.length)return
 $('#diagnosisBody').hidden=false
 incident.onchange=()=>presentIncident(entries[incident.selectedIndex])
 incident.onchange()
}
bind('diagnose',diagnose)
bind('homeDiagnosis',diagnose)
$('#closeDiagnosis').onclick=()=>diagnosisDialog.close()
diagnosisDialog.onclose=()=>diagnosisController?.abort()

const finder=$('#finderDialog'),finderInput=$('#finderInput'),finderList=$('#finderResults')
let finderController
function stopFinder(){finderController?.abort();finderController=null}
function finderButton(label,select){
 const li=document.createElement('li')
 li.append(button(label,select))
 finderList.append(li)
}
function matchesQuery(value,query){return value.toLowerCase().includes(query)}
async function selectFoundResource(resource,name,namespace){
 finder.close()
 kind.value=resource
 if(namespace)ns.value=namespace
 mode(false)
 await refresh()
 if(kind.value!==resource)return
 const row=Array.from(list.children).find(el=>el.dataset.name===name&&el.dataset.namespace===(namespace||''))
 if(!row){message('현재 목록에서 해당 자원을 찾을 수 없습니다. 다시 조회하세요.',true);return}
 row.tabIndex=-1;row.focus();row.scrollIntoView({block:'center'})
}
function localMatches(){
 stopFinder()
 const q=finderInput.value.trim().toLowerCase()
 finderList.replaceChildren()
 for(const el of document.querySelectorAll('#sidebar button')){
  if(el.hidden||['finder','resources'].includes(el.id))continue
  const group=el.closest('details')?.querySelector('summary')?.textContent||''
  const label=[group.replace(/›/g,'').trim(),el.textContent.trim()].filter(Boolean).join(' / ')
  if(matchesQuery(label,q))finderButton('메뉴 · '+label,()=>{finder.close();el.click()})
 }
 for(const row of list.children){
  if(!row.dataset.name||!matchesQuery(row.dataset.filter||'',q))continue
  const {resource,name,namespace}=row.dataset
  finderButton([resource,namespace,name].filter(Boolean).join(' / '),()=>selectFoundResource(resource,name,namespace))
 }
 $('#finderStatus').textContent='메뉴 및 현재 목록 · '+finderList.children.length+'개'
}
function openFinder(){
 if(document.querySelector('dialog[open]'))return
 finderInput.value='';finder.showModal();localMatches();finderInput.focus()
}
$('#finder').onclick=openFinder
$('#closeFinder').onclick=()=>finder.close()
finder.addEventListener('keydown',event=>{
 if(!['ArrowDown','ArrowUp'].includes(event.key))return
 const results=Array.from(finderList.querySelectorAll('button'))
 if(!results.length)return
 const current=results.indexOf(document.activeElement)
 if(current<0&&document.activeElement!==finderInput)return
 event.preventDefault()
 const next=event.key==='ArrowDown'?(current+1)%results.length:(current<1?results.length-1:current-1)
 results[next].focus()
})
finder.onclose=stopFinder
finderInput.oninput=localMatches
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.altKey){
  if(finder.open||!document.querySelector('dialog[open]')){e.preventDefault();if(finder.open)finderInput.focus();else openFinder()}
 }
})
$('#finderForm').onsubmit=async e=>{
 e.preventDefault()
 const q=finderInput.value.trim().toLowerCase()
 if(!q){localMatches();return}
 const space=ns.disabled?'':ns.value.trim()
 if(space&&!valid(space)){$('#finderStatus').textContent='네임스페이스를 확인하세요.';return}
 stopFinder()
 const controller=new AbortController(),signal=controller.signal
 finderController=controller;finderList.replaceChildren()
 $('#finderStatus').textContent=(space||'전체 네임스페이스')+' · 자원 검색 중…'
 const queue=[...menus.keys(),...extraKinds.keys()]
 let denied=0,failed=0,partial=false
 async function work(){
  while(queue.length&&!signal.aborted){
   const resource=queue.shift(),scope=globalKinds.has(resource)?'':space
   try{
    const page=await getList(resource,scope,signal)
    if(signal.aborted)return
    partial||=!!(page.partial||page.truncated)
    for(const item of page.items){
     const namespace=globalKinds.has(resource)?'':scope||item.namespace
     if(!globalKinds.has(resource)&&!namespace)continue
     const label=[resource,namespace,item.name].filter(Boolean).join(' / ')
     if(matchesQuery(label,q))finderButton(label,()=>selectFoundResource(resource,item.name,namespace))
    }
   }catch(err){
    if(signal.aborted)return
    if(err.status===401){controller.abort();finderList.replaceChildren();$('#finderStatus').textContent='세션이 만료됐습니다. 다시 로그인하세요.';return}
    if(err.status===403)denied++;else failed++
   }
  }
 }
 await Promise.all([work(),work(),work()])
 if(signal.aborted)return
 $('#finderStatus').textContent=[(space||'전체 네임스페이스')+' · '+finderList.children.length+'개',denied?'권한 없음 '+denied+'종':'',failed?'조회 실패 '+failed+'종':'',partial?'일부 목록만 검색됨':''].filter(Boolean).join(' · ')
}

let timer
kind.onchange=run(()=>{home=false;return refresh()})
ns.oninput=()=>{reset();clearTimeout(timer);timer=setTimeout(run(refresh),380)}
ns.onchange=()=>{if(timer){clearTimeout(timer);timer=null;run(refresh)()}}
$('#all').onclick=()=>{ns.value='';clearTimeout(timer);timer=null;run(refresh)()}
$('#search').oninput=filter
$('#kind').form.onsubmit=e=>{e.preventDefault();run(refresh)()}

prepareNavigation()
kind.value='pods'
run(refresh)()
