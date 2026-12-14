const $=s=>document.querySelector(s)
const navLabels=new Map([
 ['실행 자원 (Workloads)','Workloads'],['네트워크','Network'],['스토리지','Storage'],
 ['설정 및 Secret','Config & Secrets'],['클러스터 관리','Clusters'],['사용자 및 권한','Access'],
 ['자동 확장','Autoscaling'],['VM 복제','VM clones'],['가상머신','Virtual machines'],['VM 스냅샷·복원','VM snapshots & restores'],
 ['CI 파이프라인','CI pipelines'],['GitOps 배포','GitOps delivery'],['알림 관리','Alerts'],
 ['운영','Operations'],['리소스','Resources'],['배포','Delivery'],['가상머신 관리','Virtualization'],['클러스터 운영','Cluster administration'],['장애 분석','Incident analysis'],['운영 개요','Overview'],['통합 검색　Ctrl K','Search　Ctrl K'],['▦　전체 자원','▦　All resources'],
 ['◴　모니터링','◴　Monitoring'],['⌕　API 탐색 · CRD','⌕　API explorer · CRD'],
 ['▤　Helm 관리','▤　Helm'],['화면 설정','Layout'],['감사 로그','Audit log'],
 ['클러스터','Cluster'],['네임스페이스','Namespace'],['전체 보기','All'],
 ['간격 좁게','Compact'],['요약 카드 숨김','Hide summary'],['최근 이벤트 숨김','Hide events'],
 ['기본값 복원','Reset'],['완료','Done'],['최근 경고 이벤트','Recent warnings'],['최근 이벤트','Recent events']
])
const translatedNodes=[]
function prepareNavigation(){
 const selector='#sidebar summary,#sidebar button,header button,header label,#layoutDialog label,#layoutDialog button,#layoutTitle,#homeTitle,#homeDiagnosis,.home-events h2'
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
const kind=$('#kind'), ns=$('#nsApplied'), nsDraft=$('#ns'), list=$('#items'), editor=$('#editor'), yaml=$('#editor textarea'), notice=$('#notice'), dlg=$('#diff')
const names='Pods Deployments StatefulSets DaemonSets ReplicaSets Jobs CronJobs Services Ingresses NetworkPolicies PersistentVolumeClaims ConfigMaps ServiceAccounts ResourceQuotas Namespaces Nodes PersistentVolumes StorageClasses LimitRanges'.split(' ')
kind.add(new Option('전체 자원','all'))
for(const name of names){
 kind.add(new Option(name,name.toLowerCase()))
 $('#createKind').add(new Option(name,name.toLowerCase()))
}
let helm=false, draft, ticket, secretConfirmation, connection, term, generation=0, charts=[], activePod
const notices=[],stack=$('#toastStack'),inbox=$('#alertDialog'),account=$('#accountDialog')
const sampleMode=$('.brand').textContent.includes('· DEV')&&!$('.brand').textContent.includes('실연결')
const passwordMode=document.body.dataset.passwordAuth==='true'
const localMode=$('.brand').textContent.includes('실연결')
const connectionsDialog=$('#connectionsDialog'),connectionForm=$('#connectionForm')
$('#connectionsButton').hidden=!localMode
$('#closeConnections').onclick=()=>connectionsDialog.close()
async function changeConnection(payload){
 const response=await fetch('/api/dev/connections',{method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1'},body:JSON.stringify(payload)})
 const result=await response.json().catch(()=>({}))
 if(!response.ok)throw Error(result.error||'연결 변경 실패 · HTTP '+response.status)
 return result
}
async function openConnections(){
 const list=$('#connectionList'),status=$('#connectionStatus')
 status.textContent='';list.replaceChildren()
 if(!connectionsDialog.open)connectionsDialog.showModal()
 try{
  const response=await fetch('/api/magnum/clusters',{cache:'no-store'})
  if(!response.ok)throw Error('연결 목록을 조회할 수 없습니다.')
  const {clusters}=await response.json()
  if(!clusters.length)list.textContent='등록된 클러스터가 없습니다.'
  for(const cluster of clusters){
   const item=document.createElement('li')
   const link=document.createElement('a')
   link.textContent=cluster.name
   link.href='/api/magnum/clusters/'+cluster.id+'/ki2/'
   const remove=button('연결 해제',async()=>{
    if(!confirm(cluster.name+' 연결을 해제할까요?'))return
    remove.disabled=true
    try{
     await changeConnection({remove:cluster.id})
     if(String(cluster.id)===portalPath?.[1])location.assign('/')
     else{await loadClusterChoices();await openConnections()}
    }catch(error){status.textContent=error.message;remove.disabled=false}
   })
   item.append(link,remove);list.append(item)
  }
 }catch(error){status.textContent=error.message}
}
$('#connectionsButton').onclick=openConnections
connectionForm.onsubmit=async event=>{
 event.preventDefault()
 const status=$('#connectionStatus'),file=connectionForm.elements.config.files[0],submit=event.submitter
 if(!file||file.size>768*1024){status.textContent='768 KiB 이하 kubeconfig 파일을 선택하세요.';return}
 submit.disabled=true
 try{
  const result=await changeConnection({config:await file.text(),name:connectionForm.elements.displayName.value})
  connectionForm.reset()
  location.assign('/api/magnum/clusters/'+result.id+'/ki2/')
 }catch(error){status.textContent=error.message}
 finally{submit.disabled=false}
}
const accountButton=$('#accountButton')
function placeAccount(){
 if(matchMedia('(max-width:520px)').matches)$('#alerts').after(accountButton)
 else $('header').append(accountButton)
}
placeAccount();narrowHeader.addEventListener('change',placeAccount)
function openAccount(){
 const preview=$('[data-preview="login"]')
 $('#accountTitle').textContent=sampleMode?'예시 계정 로그인':(localMode||passwordMode)?'접속 정보':'로그인'
 $('#accountInfo').textContent=sampleMode?'현재 베타는 예시 데이터로 열람 중입니다. 계정별 권한은 별도의 JS 데모에서 체험할 수 있습니다. 실제 인증 정보는 입력하지 마세요.':(localMode||passwordMode)?'설치 계정으로 로그인했습니다. Kubernetes 권한은 선택한 kubeconfig 컨텍스트를 따릅니다.':portalPath?'터미널랩 로그인 세션과 클러스터 권한을 사용합니다. 포털에서 로그인 후 콘솔을 다시 열어 주세요.':'현재 서버의 인증 프록시에서 로그인합니다.'
 $('#signIn').textContent=sampleMode?'예시 로그인 열기':(localMode||passwordMode)?'로그아웃':portalPath?'터미널랩으로 이동':'다시 접속'
 $('#signIn').onclick=run(async()=>{
  account.close()
  if((localMode||passwordMode)&&!sampleMode){
   const response=await fetch('/logout',{method:'POST',cache:'no-store'})
   if(!response.ok)throw Error('로그아웃 요청이 실패했습니다.')
   location.assign('/')
   return
  }
  if(sampleMode){if(preview)preview.click();else if(location.hostname==='127.0.0.1'&&location.port==='18742')location.assign('http://127.0.0.1:18744'+location.pathname+'?demo=login');else location.assign('./?demo=login')}
  else if(!localMode){if(portalPath)location.assign('/?view=magnum');else location.reload()}
 })
 account.showModal()
}
accountButton.textContent=sampleMode?'로그인':(localMode||passwordMode)?'접속 정보':portalPath?'SSO 계정':'로그인'
accountButton.onclick=openAccount
$('#closeAccount').onclick=()=>account.close()
function showNotice(entry,toast){
 const card=document.createElement('article'),body=document.createElement('div'),meta=document.createElement('small')
 if(entry.success)card.classList.add('success')
 body.textContent=entry.title+(entry.count>1?' × '+entry.count:'')
 meta.textContent=entry.scope+' · '+new Date(entry.time).toLocaleTimeString('ko-KR')
 body.append(meta);card.append(body)
 if(entry.code===401)card.append(button('로그인',()=>{inbox.close();openAccount()}))
 if(toast){
  const close=button('×',()=>card.remove());close.setAttribute('aria-label','알림 닫기');card.append(close)
  stack.prepend(card);if(stack.childElementCount>3)stack.lastElementChild.remove()
  setTimeout(()=>card.remove(),6500)
 }else $('#alertList').append(card)
 return card
}
function renderAlerts(){
 $('#alertList').replaceChildren()
 if(!notices.length)$('#alertList').textContent='받은 알림이 없습니다.'
 for(const entry of notices)showNotice(entry,false)
}
function queryScope(target,space){
 const cluster=clusterSelect.selectedOptions[0]?.textContent||'현재 클러스터'
 const range=space||(globalKinds.has(target)?'클러스터 범위':'전체 네임스페이스')
 return {cluster,range}
}
function queryDenied(target,space){
 const {cluster,range}=queryScope(target,space)
 return '조회 권한이 없습니다. 클러스터 '+cluster+' · 조회 범위 '+range
}
function reportError(code,target,space=ns.value.trim()){
 const title=({401:'세션이 만료됐습니다. 다시 로그인하세요.',403:'권한이 없습니다.',409:'자원이 변경됐습니다. 다시 조회하세요.',503:'서비스가 일시적으로 응답하지 않습니다.',504:'응답 시간이 초과됐습니다.'})[code]||'요청을 처리하지 못했습니다.'+(code?' (HTTP '+code+')':'')
 const {cluster,range}=queryScope(target,space)
 const scope=[cluster,range,target].filter(Boolean).join(' / ')
 const key=[portalPath?.[1]||clusterSelect.value,range,target].join('|')
 const now=Date.now(),prev=notices.find(n=>n.key===key&&n.code===code&&now-n.time<8000)
 if(prev){prev.card.remove();notices.splice(notices.indexOf(prev),1)}
 const item={title,scope,key,code,time:now,count:(prev?.count||0)+1}
 storeNotice(item)
}
function storeNotice(item){
 notices.unshift(item);notices.length=Math.min(50,notices.length)
 item.card=showNotice(item,true)
 if(inbox.open)renderAlerts()
 else{$('#alertCount').hidden=false;$('#alertCount').textContent=notices.length}
}
$('#alerts').onclick=()=>{collapse();renderAlerts();$('#alertCount').hidden=true;stack.replaceChildren();inbox.showModal()}
$('#closeAlerts').onclick=()=>inbox.close()
$('#clearAlerts').onclick=()=>{notices.length=0;stack.replaceChildren();renderAlerts()}
const message=(s,bad=false)=>{notice.textContent=s;notice.className=bad?'bad':'';if(bad&&(!notices[0]||Date.now()-notices[0].time>500))reportError(0,$('#page').textContent)}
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
 ['클러스터 관리',[names[15],names[14],names[13],names[18]],'M2 3h6v6H2zM12 3h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z']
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
  $('#page').textContent=monitorSection==='overview'?'모니터링':'모니터링 / '+monitorViews.get(monitorSection)
  $('#crumb').textContent='운영 현황  /  '+(ns.value.trim()||'전체 네임스페이스')
  for(const el of document.querySelectorAll('#sidebar button.active:not(#monitor)'))el.classList.remove('active')
  $('#monitor').classList.toggle('active',monitorSection==='overview')
  for(const item of monitorNav.children){
   const selected=item.dataset.view===monitorSection
   item.classList.toggle('active',selected)
   if(selected)item.setAttribute('aria-current','page');else item.removeAttribute('aria-current')
  }
  for(const id of ['#columns','#kindLabel'])$(id).hidden=true
  $('#all').hidden=false
  return
 }
 for(const [key,{item}] of menus)item.classList.toggle('active',!home&&!helm&&key===kind.value)
 const {group,label}=menus.get(kind.value)||{label:'자원 관리'}
 $('#resources').classList.toggle('active',!helm&&!group)
 if(!home&&!helm&&group){group.open=true;group.closest('.nav-area').open=true}
 $('#page').textContent=helm?'Helm 관리':kind.selectedOptions[0].text
 $('#crumb').textContent=(helm?'릴리스':label)+'  /  '+(ns.disabled?'클러스터 범위':ns.value.trim()||'전체 네임스페이스')
 $('#columns').hidden=helm
 $('#all').hidden=ns.disabled
 $('#kindLabel').hidden=helm
 nsDraft.placeholder='전체 네임스페이스'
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
 phase.textContent=b.resource==='nodes'?[x.phase,x.role==='control-plane'?'컨트롤 플레인':x.role==='worker'?'컴퓨트':null,x.internalIP].filter(Boolean).join(' · '):x.phase
 if(x.revision){
  const revision=document.createElement('small')
  revision.className='type'
  revision.textContent=x.revision.replace(/([a-f0-9]{12})[a-f0-9]{20,}$/i,'$1')
  revision.title=x.revision
  phase.append(' ',revision)
 }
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
 const addresses=[...(x.addresses||[]),x.dns,x.potentialDNS].filter(Boolean)
 const ports=(x.ports||[]).map(item=>item.port+'/'+(item.protocol||'TCP'))
 if(x.hostname||x.serviceType||addresses.length){
  const detail=document.createElement('small')
  detail.className='type network-address'
  detail.textContent=[x.hostname?'호스트 '+x.hostname:null,x.serviceType,...(x.addresses||[]),x.dns,x.potentialDNS?x.potentialDNS+' (DNS 미확인)':null,...ports].filter(Boolean).join(' · ')
  title.append(detail)
  if(addresses.length)buttons.append(button('주소 복사',async()=>{
   await navigator.clipboard.writeText(addresses.join('\n'))
   message('주소를 복사했습니다.')
  }))
 }
 li.dataset.filter=[b.resource,x.name,b.namespace,x.phase,x.revision,x.hostname,x.serviceType,...addresses,...ports].join(' ').toLowerCase()
 li.append(title,space,phase,buttons);list.append(li)
}
const valid=s=>/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(s)
function targetNamespace(){
 if(ns.disabled)return undefined
 const selected=ns.value.trim()
 if(selected){
  if(!valid(selected))throw Error('작업할 네임스페이스 이름을 확인하세요.')
  return selected
 }
 const dialog=$('#targetNamespaceDialog'),form=$('#targetNamespaceForm')
 const field=form.elements.namespace,status=$('#targetNamespaceError')
 form.reset()
 status.textContent=''
 $('#targetNamespaceResource').textContent=kind.selectedOptions[0].text+' 생성'
 return new Promise(resolve=>{
  let target=null
  field.oninput=()=>{status.textContent=''}
  form.onsubmit=event=>{
   event.preventDefault()
   const value=field.value.trim()
   if(!valid(value)){status.textContent='소문자, 숫자, 하이픈으로 구성된 네임스페이스 이름을 입력하세요.';field.focus();return}
   target=value
   dialog.close()
  }
  dialog.addEventListener('close',()=>resolve(target),{once:true})
  dialog.showModal()
 })
}
$('#targetNamespaceCancel').onclick=()=>$('#targetNamespaceDialog').close()
const known=new Set()
function remember(values){
 for(const name of values)if(name&&valid(name)&&!known.has(name)){known.add(name);$('#spaces').append(new Option(name,name))}
}
const globalKinds=new Set(['namespaces','nodes','persistentvolumes','storageclasses'])
let listController,namespacePage
function namespaceList(){
 return namespacePage??=getList('namespaces',undefined,undefined,{inlineForbidden:true})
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
const secretMetadataResource='secret-metadata'
if(goEnabled)menus.get('configmaps').group.append(button('Secrets',()=>openResource({id:secretMetadataResource,kind:'Secret',version:'v1',namespaced:true,metadataOnly:true})))
async function showSecretMetadata(b,g){
 const {item}=await api({...b,action:'secretmetadata'})
 if(g!==generation)return
 $('#secretMetadataTarget').textContent=[item.namespace,item.name].filter(Boolean).join(' / ')
 $('#secretMetadataCreated').textContent=item.created?'생성 시각 · '+new Date(item.created).toLocaleString('ko-KR'):'생성 시각을 확인할 수 없습니다.'
 $('#secretMetadataDialog').showModal()
}
$('#secretMetadataClose').onclick=()=>$('#secretMetadataDialog').close()
function secretForm(target=null){
 const dialog=$('#secretFormDialog'),form=$('#secretForm'),entries=$('#secretEntries'),error=$('#secretFormError')
 const rotating=!!target,g=generation
 form.reset()
 form.elements.namespace.value=target?.namespace||ns.value.trim()
 form.elements.name.value=target?.name||''
 form.elements.namespace.readOnly=form.elements.name.readOnly=rotating
 $('#secretFormTitle').textContent=rotating?'Secret 값 교체':'Opaque Secret 생성'
 error.textContent=''
 entries.replaceChildren()
 function addEntry(){
  const row=document.createElement('div'),key=document.createElement('input'),value=document.createElement('input')
  row.className='pairRow'
  key.setAttribute('aria-label','Secret 키');key.placeholder='키';key.required=true;key.maxLength=253
  value.setAttribute('aria-label','Secret 값');value.placeholder='값';value.type='password';value.autocomplete='new-password'
  const remove=button('제거',()=>row.remove());remove.type='button'
  row.append(key,value,remove);entries.append(row)
 }
 addEntry()
 $('#secretAddEntry').onclick=()=>{if(entries.children.length<32)addEntry()}
 dialog.addEventListener('close',()=>entries.replaceChildren(),{once:true})
 form.onsubmit=async event=>{
  event.preventDefault()
  if(g!==generation)return dialog.close()
  const name=form.elements.name.value.trim(),namespace=form.elements.namespace.value.trim(),data=Object.create(null)
  if(!valid(namespace)||!name||!entries.children.length){error.textContent='네임스페이스, 이름, 키를 확인하세요.';return}
  for(const row of entries.children){
   const [key,value]=row.children,label=key.value.trim()
   if(!/^[a-zA-Z0-9_.-]+$/.test(label)||Object.hasOwn(data,label)){error.textContent='Secret 키가 유효하지 않거나 중복됩니다.';return}
   data[label]=value.value
  }
  const yaml=JSON.stringify({nonce:crypto.randomUUID(),data})
  dialog.close()
  try{await compare({action:rotating?'secretrotate':'secretcreate',resource:'v1/secrets',namespace,name,yaml})}
  catch(err){if(g===generation)message(err.message,true)}
 }
 dialog.showModal()
}
$('#secretFormClose').onclick=()=>$('#secretFormDialog').close()

$('#secretCreate').onclick=()=>secretForm()

$('#discover').hidden=!goEnabled
const extensions=[
 ['사용자 및 권한','rbac.authorization.k8s.io',['Role','ClusterRole','RoleBinding','ClusterRoleBinding']],
 ['가상머신','kubevirt.io',['VirtualMachine','VirtualMachineInstance','VirtualMachineInstanceMigration']],
 ['VM 복제','clone.kubevirt.io',['VirtualMachineClone']],
 ['VM 스냅샷·복원','snapshot.kubevirt.io',['VirtualMachineSnapshot','VirtualMachineRestore']],
 ['CSI 스냅샷','snapshot.storage.k8s.io',['VolumeSnapshot','VolumeSnapshotClass','VolumeSnapshotContent']],
 ['VM 백업','backup.kubevirt.io',['VirtualMachineBackup','VirtualMachineBackupTracker']],
 ['CI 파이프라인','tekton.dev',['Pipeline','PipelineRun','Task','TaskRun']],
 ['CI 이벤트','triggers.tekton.dev',['EventListener','Trigger','TriggerBinding','TriggerTemplate']],
 ['GitOps 배포','kustomize.toolkit.fluxcd.io',['Kustomization']],
 ['GitOps Helm','helm.toolkit.fluxcd.io',['HelmRelease']],
 ['GitOps 소스','source.toolkit.fluxcd.io',['GitRepository','OCIRepository','HelmRepository']],
 ['자동 확장','autoscaling',['HorizontalPodAutoscaler']],
 ['VPA','autoscaling.k8s.io',['VerticalPodAutoscaler']],
 ['알림 관리','monitoring.coreos.com',['PrometheusRule','Alertmanager','AlertmanagerConfig','ServiceMonitor']],
]
if(goEnabled)for(const [label,group,kinds] of extensions){
 const details=document.createElement('details'),summary=document.createElement('summary')
 summary.textContent=label;details.append(summary);$('#nav').append(details)
 if(group==='rbac.authorization.k8s.io')details.append(button('내 권한',openPermissions))
 for(const target of kinds)details.append(button(target,()=>discoverResource(group,target)))
}
function openPermissions(){
 const dialog=$('#permissionsDialog'),form=$('#permissionsForm')
 const {resource,namespace,name}=form.elements
 const results=$('#permissionsResults'),status=$('#permissionsStatus')
 const options=[...names.map(title=>({text:title,id:title.toLowerCase(),global:globalKinds.has(title.toLowerCase())})),
  ...[...extraKinds.values()].filter(item=>!item.metadataOnly).map(item=>({text:item.kind,id:item.id,global:!item.namespaced}))]
 resource.replaceChildren(...options.map(item=>new Option(item.text,item.id)))
 resource.value=options.some(item=>item.id===kind.value)?kind.value:'pods'
 namespace.value=ns.value.trim()
 name.value=''
 status.textContent=''
 results.replaceChildren()
 resource.onchange=()=>{namespace.disabled=options.find(item=>item.id===resource.value)?.global===true}
 resource.onchange()
 const g=generation
 let revision=0
 form.onsubmit=async event=>{
  event.preventDefault()
  const call=++revision,space=namespace.disabled?'':namespace.value.trim()
  results.replaceChildren()
  status.textContent='권한 확인 중…'
  try{
   const data=await api({action:'permissions',resource:resource.value,namespace:space,name:name.value.trim()})
   if(call!==revision||g!==generation||!dialog.open)return
   const verbs={list:'목록 조회',get:'상세 조회',create:'생성',update:'수정',patch:'부분 수정',delete:'삭제'}
   status.textContent=[data.kind,data.namespace||'전체 범위',data.name].filter(Boolean).join(' / ')
   for(const item of data.items){
    const li=document.createElement('li')
    li.textContent=(verbs[item.verb]||item.verb)+' · '+(item.status===200?'허용':item.status===403?'권한 없음':'확인 실패 ('+item.status+')')
    results.append(li)
   }
  }catch(err){if(call===revision&&g===generation&&dialog.open)status.textContent=err.message}
 }
 loadNamespaceRules(dialog)
 dialog.showModal()
}
function loadNamespaceRules(dialog){
 const form=$('#namespaceRulesForm')
 if(!form)return
 const status=$('#namespaceRulesStatus'),results=$('#namespaceRulesResults')
 const selection=form.elements.namespace,g=generation
 let revision=0
 selection.value=ns.value.trim()
 results.replaceChildren()
 status.textContent=''
 selection.oninput=()=>{
  revision++
  results.replaceChildren()
  status.textContent=''
 }
 const submit=async event=>{
  event.preventDefault()
  const namespace=selection.value.trim(),call=++revision
  const current=()=>form.onsubmit===submit&&call===revision&&g===generation&&dialog.open
  results.replaceChildren()
  if(!valid(namespace)){status.textContent='네임스페이스를 입력하세요.';return}
  status.textContent='현재 계정의 자원 규칙을 조회 중…'
  try{
   const data=await api({action:'namespacerules',namespace},undefined,{inlineForbidden:true})
   if(!current())return
   if(data.namespace!==namespace||!Array.isArray(data.items))throw Error('자원 규칙 응답을 확인할 수 없습니다.')
   for(const row of data.items){
    const li=document.createElement('li')
    const group=(row.groups||[]).map(name=>name||'core').join(', ')
    const resources=(row.resources||[]).join(', ')
    const verbs=(row.verbs||[]).join(', ')
    const names=(row.names||[]).join(', ')
    li.textContent=[group,resources,verbs,names&&'자원 이름 '+names].filter(Boolean).join(' · ')
    results.append(li)
   }
   status.textContent=namespace+' · 규칙 '+data.items.length+'개'+(data.incomplete?' · 일부 규칙만 표시':'')
  }catch(error){
   if(current())status.textContent=error.status===403?'네임스페이스 자원 규칙 조회 권한이 없습니다.':error.message
  }
 }
 form.onsubmit=submit
}
$('#permissionsClose').onclick=()=>$('#permissionsDialog').close()

async function discoverResource(group,target,selected=openResource){
 const dialog=$('#discoverDialog'),status=$('#discoveryStatus'),select=$('#apiVersion')
 const g=++discoverGeneration
 dialog.showModal();select.replaceChildren();$('#apiKind').replaceChildren();$('#pickKind').disabled=true
 status.textContent=target+' API 확인 중…'
 try{
  const {versions}=await api({action:'discover'})
  if(!dialog.open||g!==discoverGeneration)return
  const matches=versions.filter(v=>v.split('/')[0]===group&&(target!=='HorizontalPodAutoscaler'||v==='autoscaling/v2'))
  for(const v of matches)select.add(new Option(v,v))
  for(const version of matches){
   const {items}=await api({action:'discover',version})
   if(!dialog.open||g!==discoverGeneration)return
   const item=items.find(x=>x.kind===target)
   if(item){dialog.close();await selected(item);return}
  }
  status.textContent='이 클러스터에서 '+target+' API를 찾을 수 없습니다.'
 }catch(err){if(g===discoverGeneration){if(dialog.open)status.textContent=err.message;else message(err.message,true)}}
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
  for(const select of item.metadataOnly?[kind]:[kind,$('#createKind')])select.add(new Option(item.kind+' · '+(item.metadataOnly?'메타데이터':item.version),item.id))
  if(!item.namespaced)globalKinds.add(item.id)
 }
 kind.value=item.id;mode(false);await refresh()
}
async function getList(resource,space,signal=listController.signal,options){
 if(resource===secretMetadataResource)return api({action:'secretmetadata',namespace:space},signal,options)
 if(extraKinds.has(resource))return api({action:'list',resource,namespace:space},signal,options)
 const r=await fetch('./api/v1/'+resource+(space?'?namespace='+encodeURIComponent(space):''),{cache:'no-store',signal})
 if(!r.ok&&r.status!==404&&!(options?.inlineForbidden&&r.status===403)&&!signal?.aborted)reportError(r.status,resource,space||'')
 if(!r.ok)throw Object.assign(Error(({400:'네임스페이스를 확인하세요.',401:'다시 로그인하세요.',403:queryDenied(resource,space),502:'클러스터 API 연결 또는 응답을 확인하세요.',503:'조회 서비스가 일시적으로 응답하지 않습니다.',504:'조회 응답 대기 시간이 초과됐습니다.'})[r.status]||'조회 실패'),{status:r.status})
 return r.json()
}
async function completeResourceList(resource,space,signal,options,operations=false){
 const page=operations?await api({action:'list',resource,namespace:space},signal,options):await getList(resource,space,signal,options)
 if(!page.continue)return page
 const items=[...page.items],seen=new Set()
 let current=page
 while(current.continue){
  if(seen.has(current.continue))throw Error('목록 페이지가 반복됐습니다. 다시 조회하세요.')
  seen.add(current.continue)
  current=await api({action:'list',resource,namespace:space,continue:current.continue},signal,options)
  items.push(...current.items)
 }
 return {...current,items,cursor:page.cursor,partial:page.partial||current.partial}
}
async function inventory(resource,space,global,g,quiet=false){
 try{
  if(!space&&!global&&document.body.dataset.listApi==='scoped')throw Object.assign(Error('scoped'),{status:400})
  return await completeResourceList(resource,space,listController.signal,{inlineForbidden:quiet||!space&&!global})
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
    try{const page=await completeResourceList(resource,name,listController.signal,{inlineForbidden:true});permitted++;result.truncated||=page.truncated;return page.items.map(x=>({...x,namespace:name}))}
    catch(e){if(e.status!==403)throw e;result.partial=true;return []}
   }))
   result.items.push(...pages.flat())
  }
  if(!permitted){
   if(g===generation&&!quiet)reportError(403,resource,space||'')
   throw Object.assign(Error(queryDenied(resource,space)),{status:403})
  }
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
  status.textContent='자동 갱신 연결 중…'
  try{
   const event=await api({action:'watch',resource,namespace:space,cursor},signal)
   if(g!==generation)return
   status.textContent='● 실시간'
   if(event.refresh){
    const next=await completeResourceList(resource,space,signal)
    if(g!==generation)return
    if(!editor.hidden||dlg.open||!$('#streams').hidden)continue
    list.replaceChildren();renderPage(resource,space,global,next,g);filter()
    if(!next.cursor||next.truncated){status.textContent='수동 갱신';return}
    cursor=next.cursor
   }else{cursor=event.cursor||cursor}
   await new Promise(resolve=>setTimeout(resolve,500))
  }catch(e){
   if(g!==generation||signal.aborted)return
   if(e.status===403){status.textContent='자동 갱신 권한 없음 · 목록은 수동 갱신 가능';return}
   if(e.status===401){status.textContent='세션 만료 · 다시 로그인 필요';return}
   status.textContent='연결 재시도 중'
   await new Promise(resolve=>setTimeout(resolve,5000))
  }
 }
}
async function api(body,signal,{inlineForbidden=false,silentProbe=false}={}) {
  const response=await fetch('./api/operations',{signal,method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1','X-KI2-Client':document.body.dataset.apiClient||'v0.2.0-beta.1'},body:JSON.stringify(body),cache:'no-store'})
  const data=await response.json().catch(()=>({}))
  if(!silentProbe&&!response.ok&&response.status!==404&&!(response.status===403&&(body.action==='watch'||inlineForbidden))&&!signal?.aborted)reportError(response.status,body.resource||body.action,body.namespace)
  if(!response.ok)throw Object.assign(Error(response.status===403&&body.action==='list'?queryDenied(body.resource,body.namespace):(data.error||data.message||'요청 실패 · '+response.status)),{status:response.status})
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
  secretConfirmation=['secretcreate','secretrotate'].includes(b.action)?b.yaml:undefined
  $('#target').textContent=[b.namespace||'클러스터',b.chart||b.resource,result.name||b.name,b.action].filter(Boolean).join(' / ')
  highlight($('#before'),result.before,result.after,'새 자원')
  highlight($('#after'),result.after,result.before,'삭제 예정')
  $('#apply').textContent=['delete','uninstall','secretdelete'].includes(b.action)?'삭제 확인':'확인 후 적용'
  dlg.showModal()
  message('비교 결과는 2분 동안 유효합니다.')
}
bind('apply',async()=>{
  const current=ticket
  if(!current)return
  const target=$('#target').textContent
  const sealedInput=secretConfirmation
  const apply=$('#apply'),back=$('#back')
  ticket=null;secretConfirmation=undefined
  apply.disabled=true;back.disabled=true
  apply.textContent='적용 중…'
  message('적용 중…')
  const g=generation
  try{
    await api({action:'confirm',ticket:current,...(sealedInput?{yaml:sealedInput}:{})})
    storeNotice({title:'변경을 적용했습니다.',scope:target,time:Date.now(),count:1,success:true})
    if(g!==generation)return
    editor.hidden=true
    apply.textContent='목록 갱신 중…'
    await refresh()
    message('적용했습니다. '+notice.textContent)
    if(studioDialog.open&&$('#studioHistory').open)void refreshStudioHistory()
  }finally{
    dlg.close()
    apply.disabled=false;back.disabled=false
  }
})
dlg.addEventListener('cancel',event=>{if($('#apply').disabled)event.preventDefault()})
dlg.addEventListener('close',()=>{if(!dlg.open){ticket=null;secretConfirmation=undefined}})
bind('back',()=>dlg.close())
const yamlLines=$('#yamlLines'),yamlPosition=$('#yamlPosition')
function refreshYamlEditor(){
 const lines=yaml.value.split('\n')
 const first=Math.max(0,Math.floor(yaml.scrollTop/20))
 const visible=Math.ceil(yaml.clientHeight/20)+2
 yamlLines.textContent=Array.from({length:Math.max(0,Math.min(lines.length-first,visible))},(_,i)=>first+i+1).join('\n')
 yamlLines.style.transform='translateY('+(-yaml.scrollTop%20)+'px)'
 const before=yaml.value.slice(0,yaml.selectionStart)
 yamlPosition.textContent=(before.split('\n').length)+'행 '+(before.length-before.lastIndexOf('\n'))+'열 · 전체 '+lines.length+'행'
}
for(const event of ['input','scroll','select','keyup','click'])yaml.addEventListener(event,refreshYamlEditor)
new ResizeObserver(refreshYamlEditor).observe(yaml)
yaml.addEventListener('keydown',event=>{
 if(event.key!=='Enter'||event.isComposing||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return
 const before=yaml.value.slice(0,yaml.selectionStart)
 const current=before.slice(before.lastIndexOf('\n')+1)
 const indent=current.match(/^ */)[0]
 if(!indent)return
 event.preventDefault()
 if(!document.execCommand('insertText',false,'\n'+indent)){
  yaml.setRangeText('\n'+indent,yaml.selectionStart,yaml.selectionEnd,'end')
  refreshYamlEditor()
 }
})
let codeEditor
$('#syntaxEditor').hidden=typeof window.CodeMirror?.fromTextArea!=='function'
$('#syntaxEditor').onclick=()=>{
 const button=$('#syntaxEditor')
 if(codeEditor){
  codeEditor.toTextArea()
  codeEditor=null
  editor.querySelector('.yamlSource').classList.remove('highlighted')
  refreshYamlEditor()
 }else{
  codeEditor=window.CodeMirror.fromTextArea(yaml,{mode:'yaml',lineNumbers:true,indentUnit:2,viewportMargin:10})
  editor.querySelector('.yamlSource').classList.add('highlighted')
  codeEditor.focus()
 }
 button.setAttribute('aria-pressed',String(!!codeEditor))
}
const editedYaml=()=>codeEditor?.getValue()??yaml.value
function edit(b,title,text) {
  $('#ssa').hidden=!goEnabled||!!b.chart||!['update','create'].includes(b.action);draft=b;$('#title').textContent=title;yaml.value=text;editor.hidden=false;if(codeEditor){codeEditor.setValue(text);codeEditor.clearHistory();codeEditor.refresh()}yaml.scrollTop=0;yaml.setSelectionRange(0,0);refreshYamlEditor()
  editor.scrollIntoView({block:'nearest'});yaml.focus()
}
bind('cancel',()=>{editor.hidden=true;draft=null})
bind('ssa',()=>compare({...draft,action:'apply',yaml:editedYaml()}))
bind('preview',()=>compare({...draft,[draft.chart?'values':'yaml']:editedYaml()}))
yaml.onkeydown=e=>{
  if(e.key==='Tab'){e.preventDefault();yaml.setRangeText('  ',yaml.selectionStart,yaml.selectionEnd,'end')}
}
const namespaceDialog=$('#namespaceDialog')
let namespaceSource,namespaceReadOnly=false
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
  if(namespaceReadOnly||key==='kubernetes.io/metadata.name'){k.readOnly=true;v.readOnly=true;remove.disabled=true}
  row.append(k,v,remove)
  $('#namespaceLabels').append(row)
}
function openNamespace(source,access){
  namespaceSource=source
  namespaceReadOnly=!!source&&access!==undefined&&access!==200
  $('#namespaceTitle').textContent=source?'네임스페이스 관리':'네임스페이스 생성'
  $('#namespaceName').value=source?.metadata.name||''
  $('#namespaceName').readOnly=!!source
  $('#namespaceLabels').replaceChildren()
  for(const [k,v] of Object.entries(source?.metadata.labels||{}))addNamespaceLabel(k,v)
  $('#addLabel').disabled=namespaceReadOnly
  $('#namespaceForm button[type=submit]').disabled=namespaceReadOnly
  $('#namespaceError').textContent=namespaceReadOnly?(access===403?'읽기 전용 · 네임스페이스 수정 권한이 없습니다.':'수정 권한을 확인할 수 없습니다.') : ''
  namespaceDialog.showModal()
}
$('#addLabel').onclick=()=>{if(!namespaceReadOnly)addNamespaceLabel()}
$('#cancelNamespace').onclick=()=>namespaceDialog.close()
$('#namespaceForm').onsubmit=async event=>{
  event.preventDefault()
  if(namespaceReadOnly)return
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
  const data=await api({...b,action:'read',id:'namespace-form'})
  if(g!==generation)return
  if(!data.namespaceObject?.metadata?.resourceVersion)throw Error('네임스페이스 입력 폼을 지원하는 백엔드가 필요합니다.')
  openNamespace(data.namespaceObject,data.access)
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
let pipelineRequest
function clearPipelinePlan(){
 pipelineRequest?.abort()
 $('#pipelinePlan').hidden=true
 $('#pipelinePlan').textContent=''
 $('#pipelineAdopt').hidden=true
 $('#pipelineAdopt').onclick=null
 $('#pipelineStatus').textContent=''
 $('#pipelineGenerate').disabled=false
}
pipelineDialog.addEventListener('close',clearPipelinePlan)
$('#pipelinePrompt').oninput=clearPipelinePlan
pipelineForm.elements.namespace.oninput=clearPipelinePlan
$('#pipelineGenerate').onclick=async()=>{
 clearPipelinePlan()
 const namespace=pipelineForm.elements.namespace.value.trim()
 const input=$('#pipelinePrompt').value.trim()
 const status=$('#pipelineStatus')
 if(!valid(namespace)||!input){status.textContent='네임스페이스와 설계 요청을 입력하세요.';return}
 pipelineRequest=new AbortController()
 const {signal}=pipelineRequest
 $('#pipelineGenerate').disabled=true
 status.textContent='로컬 모델에서 단계를 설계하고 있습니다…'
 try{
  const plan=await api({action:'pipelineplan',namespace,input},signal)
  if(signal.aborted||!pipelineDialog.open)return
  const preview=$('#pipelinePlan')
  preview.textContent=[plan.summary,...plan.steps.map((s,i)=>(i+1)+'. '+s.name+' · '+s.image+'\n'+s.script)].join('\n\n')
  preview.hidden=false
  status.textContent='이미지와 명령어를 검토하세요. 초안을 편집기에 적용한 뒤 변경 비교를 진행할 수 있습니다.'
  $('#pipelineAdopt').hidden=false
  $('#pipelineAdopt').onclick=()=>{
   pipelineSteps.replaceChildren()
   plan.steps.forEach(addPipelineStep)
   if(!pipelineSource&&!pipelineForm.elements.pipeline.value)pipelineForm.elements.pipeline.value=plan.name
   clearPipelinePlan()
   status.textContent='편집기에 적용했습니다. 단계별 수정이 가능합니다.'
  }
 }catch(error){if(!signal.aborted)status.textContent=error.message}
 finally{if(!signal.aborted)$('#pipelineGenerate').disabled=false}
}
function openPipeline(source){
 clearPipelinePlan()
 $('#pipelineAssistant').open=false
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
async function runPipeline(b){
 const g=generation
 const {pipelineObject:source}=await api({...b,action:'read'})
 if(g!==generation)return
 return discoverResource('tekton.dev','PipelineRun',item=>{
  if(g!==generation)return
  const name=b.name.slice(0,40)+'-run-'+Date.now().toString(36)
  const manifest={apiVersion:item.version,kind:item.kind,metadata:{name,namespace:b.namespace},spec:{pipelineRef:{name:b.name}}}
  const review=()=>edit({resource:item.id,name,namespace:b.namespace,action:'create'},'파이프라인 실행 · '+b.name,JSON.stringify(manifest,null,2))
  const definitions=source?.spec?.params
  if(!definitions?.length)return review()
  const dialog=$('#runParams'),form=$('#runParamsForm'),fields=$('#runParamsFields'),error=$('#runParamsError')
  fields.replaceChildren();error.textContent=''
  const entries=definitions.map(definition=>{
   const label=document.createElement('label'),type=definition.type||'string'
   const input=document.createElement(type==='string'?'input':'textarea')
   label.textContent=definition.name+' · '+type
   input.required=definition.default===undefined&&type!=='string'
   input.placeholder=definition.default!==undefined?'비워두면 기본값 사용':type==='string'?'문자열':type==='array'?'["항목"]':'{"키":"값"}'
   label.append(input)
   if(definition.description){
    const help=document.createElement('small');help.textContent=definition.description;label.append(help)
   }
   fields.append(label)
   return {definition,type,input}
  })
  form.onsubmit=event=>{
   event.preventDefault()
   const params=[]
   for(const {definition,type,input} of entries){
    if(!input.value&&definition.default!==undefined)continue
    let value=input.value
    if(type!=='string'){
     try{value=JSON.parse(value)}catch{error.textContent=definition.name+'의 JSON 형식을 확인하세요.';input.focus();return}
     if(type==='array'?(!Array.isArray(value)||!value.every(v=>typeof v==='string')):type==='object'?(!value||Array.isArray(value)||typeof value!=='object'||!Object.values(value).every(v=>typeof v==='string')):true){
      error.textContent=definition.name+'에 문자열만 담은 '+type+'을 입력하세요.';input.focus();return
     }
    }
    params.push({name:definition.name,value})
   }
   if(params.length)manifest.spec.params=params
   else delete manifest.spec.params
   dialog.close();review()
  }
  dialog.showModal()
 })
}
$('#closeRunParams').onclick=()=>$('#runParams').close()

async function create(){
  const entry=extraKinds.get(kind.value)
  if(entry?.kind==='Pipeline'&&entry.version.startsWith('tekton.dev/'))return openPipeline()
  if(entry?.kind==='VirtualMachine'&&entry.version.startsWith('kubevirt.io/'))return openVM()
  if(kind.value==='namespaces')return openNamespace(null)
  if(kind.value==='all')return $('#chooseKind').showModal()
  const g=generation,namespace=await targetNamespace()
  if(namespace===null||g!==generation)return
  if(goEnabled){
   const b={resource:kind.value,namespace}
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
let studioEpoch=0,studioModel=null,studioCode=null,studioExistingTarget=null,studioSourceMode=false
const studioOutput=$('#studioOutput'),studioDrafts=[]
function studioText(){return studioCode?.getValue()??studioOutput.value}
function studioManualMode(on){
 if(studioCode){studioCode.toTextArea();studioCode=null}
 studioSourceMode=on
 $('#studioManual').setAttribute('aria-pressed',String(on))
 $('#studioGenerate').hidden=!on||!!studioExistingTarget
 if(on&&typeof window.CodeMirror?.fromTextArea==='function'){
  studioCode=window.CodeMirror.fromTextArea(studioOutput,{mode:'yaml',lineNumbers:true,indentUnit:2,viewportMargin:10})
  studioCode.on('change',renderStudio)
 }
}
function studioTarget(){
 if(studioExistingTarget)return studioExistingTarget
 const item=$('#studioKind').selectedOptions[0]?.info
 if(!item)return null
 const namespace=$('#studioNs').value.trim()
 if(item.namespaced&&!valid(namespace))return null
 return {action:'create',resource:item.id,namespace:item.namespaced?namespace:undefined}
}
function resetStudio(){
 studioExistingTarget=null
 $('#studioName').readOnly=$('#studioNs').readOnly=false
 clearStudioExisting()
 studioManualMode(false);studioModel=null;studioFields.replaceChildren();studioOutput.value='';renderStudio()
}
function studioDoc(){
 const {item,manifest,fields}=studioModel
 const doc=structuredClone(manifest)
 doc.metadata={...doc.metadata,name:$('#studioName').value.trim()}
 if(item.namespaced)doc.metadata.namespace=$('#studioNs').value.trim()
 else delete doc.metadata.namespace
 for(const {section,key,type,input,required,definition,choices} of fields){
  const val=input.value
  if(!val.trim()){
   if(required)throw Error(key+' 필드를 입력하세요.')
   delete doc[section][key];continue
  }
  let parsed=choices?JSON.parse(val):val
  if(!choices&&type!=='string'){
   try{parsed=JSON.parse(val)}catch{throw Error(key+' 필드의 '+type+' 형식을 확인하세요.')}
   const actual=Array.isArray(parsed)?'array':parsed===null?'null':typeof parsed
   if(type==='integer'?!Number.isSafeInteger(parsed):actual!==type)throw Error(key+' 필드의 '+type+' 형식을 확인하세요.')
  }
  if(typeof parsed==='number'&&(!Number.isFinite(parsed)||parsed<(definition.minimum??-Infinity)||parsed>(definition.maximum??Infinity)))throw Error(key+' 필드의 숫자 범위를 확인하세요.')
  if(typeof parsed==='string'&&parsed.length<(definition.minLength??0))throw Error(key+' 필드의 최소 길이를 확인하세요.')
  Object.defineProperty(doc[section],key,{value:parsed,enumerable:true,configurable:true,writable:true})
 }
 return doc
}
function studioYaml(doc){
 const container=value=>value&&typeof value==='object'&&Object.keys(value).length>0
 const quote=value=>JSON.stringify(value).replace(/[\u0085\u2028\u2029]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'))
 const keyText=key=>/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)&&!/^(?:y|yes|n|no|true|false|on|off|null)$/i.test(key)?key:quote(key)
 function lines(value,depth){
  const pad=' '.repeat(depth)
  if(Array.isArray(value))return value.flatMap(item=>{
   if(!container(item))return [pad+'- '+quote(item)]
   const [first,...rest]=lines(item,depth+2)
   return [pad+'- '+first.slice(depth+2),...rest]
  })
  return Object.entries(value).flatMap(([key,item])=>{
   const field=pad+keyText(key)+':'
   return container(item)?[field,...lines(item,depth+2)]:[field+' '+quote(item)]
  })
 }
 return lines(doc,0).join('\n')+'\n'
}
function renderStudio(){
 const status=$('#studioStatus')
 $('#studioScope').textContent=[clusterSelect.selectedOptions[0]?.textContent,$('#studioNsLabel').hidden?'클러스터 범위':$('#studioNs').value.trim()||'네임스페이스 선택'].filter(Boolean).join(' / ')
 if(studioSourceMode){
  status.textContent=studioExistingTarget?'기존 자원 수정 · 변경 비교 후 적용하세요.':'YAML 직접 편집 중 · 필드 변경은 문서를 덮어쓰지 않습니다.'
 }else if(studioModel){
  try{
   studioOutput.value=studioYaml(studioDoc())
   status.textContent=studioModel.note
  }catch(err){studioOutput.value='';status.textContent=err.message}
 }
 const hasText=!!studioText().trim()
 $('#studioNext').disabled=$('#studioReview').disabled=!hasText||!studioTarget()||!$('#studioName').value.trim()
 $('#studioSaveDraft').disabled=$('#studioExport').disabled=!hasText
}
function studioContainerInputs(group,source,template){
 const containers=template?.spec?.containers
 if(!Array.isArray(containers)||!containers.length)return
 const panel=document.createElement('details'),summary=document.createElement('summary')
 summary.textContent='컨테이너 이미지'
 panel.open=true
 panel.append(summary)
 containers.forEach((container,index)=>{
  const label=document.createElement('label'),image=document.createElement('input')
  label.textContent=(container.name||'컨테이너 '+(index+1))+' 이미지'
  image.value=container.image||''
  image.addEventListener('input',()=>{
   try{
    const value=JSON.parse(source.value)
    if(!value.spec?.containers?.[index])return
    value.spec.containers[index].image=image.value.trim()
    source.value=JSON.stringify(value,null,2)
   }catch{}
  })
  source.addEventListener('input',()=>{
   try{image.value=JSON.parse(source.value).spec?.containers?.[index]?.image||''}catch{}
  })
  label.append(image)
  panel.append(label)
 })
 group.append(panel)
}
function studioInputs(section,defaults,schema){
 const properties=schema?.properties||{}
 const keys=new Set([...Object.keys(defaults),...Object.keys(properties)])
 if(!keys.size)return
 const group=document.createElement('details'),summary=document.createElement('summary')
 summary.textContent=section==='data'?'데이터':'세부 설정'
 group.open=true
 group.append(summary)
 studioFields.append(group)
 for(const key of keys){
  const definition=Object.hasOwn(properties,key)?properties[key]:{}
  const value=Object.hasOwn(defaults,key)?defaults[key]:definition.default
  const type=definition.type||(Array.isArray(value)?'array':value==null?'string':typeof value)
  const required=!!schema?.required?.includes(key)
  const choices=Array.isArray(definition.enum)&&definition.enum.length?definition.enum:type==='boolean'?[true,false]:null
  const label=document.createElement('label'),input=document.createElement(choices?'select':['object','array'].includes(type)?'textarea':'input')
  label.textContent=section+'.'+key+(required?' *':'')
  if(choices){
   input.append(new Option(required?'선택하세요':'미지정',''))
   for(const choice of choices){
    const encoded=JSON.stringify(choice)
    input.append(new Option(choice===''?'빈 문자열':encoded,encoded))
   }
   input.value=value===undefined?'':JSON.stringify(value)
  }else{
   input.value=value==null?'':typeof value==='string'?value:JSON.stringify(value,null,2)
   if(type==='integer'||type==='number')input.inputMode=type==='integer'?'numeric':'decimal'
  }
  input.required=required
  label.append(input)
  if(section==='spec'&&key==='template')studioContainerInputs(group,input,value)
  if(section==='spec'&&['object','array'].includes(type)){
   const advanced=document.createElement('details'),title=document.createElement('summary')
   title.textContent=section+'.'+key+' · 구조 편집'
   advanced.append(title,label)
   group.append(advanced)
  }else group.append(label)
  studioModel.fields.push({section,key,type,input,required,definition,choices})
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
   studioOutput.value=data.yaml;renderStudio()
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
async function studioKinds(preferred=kind.value){
 const epoch=++studioEpoch;resetStudio();$('#studioKind').replaceChildren()
 try{
  const {items}=await api({action:'discover',version:$('#studioVersion').value})
  if(!studioDialog.open||studioEpoch!==epoch)return
  for(const item of items){const opt=new Option(item.kind,item.id);opt.info=item;$('#studioKind').add(opt)}
  if(!items.length){$('#studioStatus').textContent='이 버전에 조회 가능한 자원이 없습니다.';return}
  if(items.some(x=>x.id===preferred))$('#studioKind').value=preferred
  await studioTemplate()
 }catch(err){if(studioEpoch===epoch)$('#studioStatus').textContent=err.message}
}
bind('studio',async()=>{
 if(!goEnabled)return create()
 const epoch=++studioEpoch
 resetStudio();$('#studioVersion').replaceChildren();$('#studioKind').replaceChildren()
 $('#studioName').value='example';$('#studioNs').value=ns.value.trim()
 $('#studioHistory').open=false;showStudioDrafts()
 studioDialog.showModal();$('#studioStatus').textContent='API 그룹 조회 중…'
 try{
  const {versions}=await api({action:'discover'})
  if(!studioDialog.open||studioEpoch!==epoch)return
  for(const version of versions)$('#studioVersion').add(new Option(version,version))
  for(const template of document.querySelectorAll('[data-studio-resource]'))template.disabled=!versions.includes(template.dataset.studioVersion)
  if(!versions.length){$('#studioStatus').textContent='조회 가능한 API 그룹이 없습니다.';return}
  const preferred=extraKinds.get(kind.value)?.version||'v1'
  if(versions.includes(preferred))$('#studioVersion').value=preferred
  else if(versions.includes('apiextensions.k8s.io/v1'))$('#studioVersion').value='apiextensions.k8s.io/v1'
  await studioKinds()
 }catch(err){if(studioEpoch===epoch)$('#studioStatus').textContent=err.message}
})
$('#studioVersion').onchange=()=>studioKinds()
$('#studioKind').onchange=studioTemplate
$('#studioForm').oninput=event=>{
 if(event.target===studioOutput&&!studioSourceMode){
  studioSourceMode=true
  $('#studioGenerate').hidden=!!studioExistingTarget
 }
 renderStudio()
}
$('#studioNs').addEventListener('input',clearStudioExisting)
$('#studioNs').addEventListener('change',()=>void refreshStudioHistory())
$('#studioClose').onclick=()=>studioDialog.close()
$('#studioForm').onsubmit=e=>{
 e.preventDefault()
 if($('#studioNext').disabled)return
 const item=$('#studioKind').selectedOptions[0].info
 const body=studioTarget()
 const content=studioText()
 studioDialog.close()
 edit(body,'YAML Studio · '+item.kind,content)
}
let studioListRequest,studioExistingRows=[]
function renderStudioExisting(){
 const choices=$('#studioExistingItems'),query=$('#studioExistingSearch').value.trim().toLowerCase()
 const selected=choices.value
 const allNamespaces=$('#studioKind').selectedOptions[0]?.info?.namespaced&&!$('#studioNs').value.trim()
 const rows=studioExistingRows.filter(row=>(allNamespaces?`${row.namespace} / ${row.name}`:row.name).toLowerCase().includes(query))
 const options=rows.map(row=>allNamespaces
  ?new Option(`${row.namespace} / ${row.name}`,JSON.stringify([row.namespace,row.name]))
  :new Option(row.name,row.name))
 choices.replaceChildren(...(options.length?options:[new Option('조회 결과 없음','')]))
 if(options.some(option=>option.value===selected))choices.value=selected
 choices.disabled=$('#studioLoadExisting').disabled=!rows.length
 return rows.length
}
$('#studioExistingSearch').oninput=()=>{
 const count=renderStudioExisting()
 $('#studioExistingStatus').textContent=count+' / '+studioExistingRows.length+'개'
}
function clearStudioExisting(){
 studioListRequest?.abort();studioListRequest=null;studioExistingRows=[]
 const search=$('#studioExistingSearch')
 search.value='';search.disabled=true
 $('#studioExistingItems').replaceChildren(new Option('조회 후 선택',''))
 $('#studioExistingItems').disabled=$('#studioLoadExisting').disabled=true
 $('#studioExistingStatus').textContent=''
}
function openStudioDocument(text,target=null){
 if(target){
  studioExistingTarget=target
  $('#studioName').value=target.name
  $('#studioNs').value=target.namespace||''
  $('#studioName').readOnly=$('#studioNs').readOnly=true
 }
 if(studioSourceMode)studioManualMode(false)
 studioOutput.value=text
 studioManualMode(true)
 renderStudio()
}
bind('studioListExisting',async()=>{
 const item=$('#studioKind').selectedOptions[0]?.info
 if(!item)return
 const namespace=item.namespaced?$('#studioNs').value.trim():undefined
 clearStudioExisting()
 const status=$('#studioExistingStatus')
 if(namespace&&!valid(namespace)){status.textContent='올바른 네임스페이스를 입력하세요.';return}
 const epoch=studioEpoch,request=studioListRequest=new AbortController()
 const stillSelected=()=>studioListRequest===request&&studioDialog.open&&epoch===studioEpoch&&(!item.namespaced||$('#studioNs').value.trim()===namespace)
 status.textContent='기존 자원 조회 중…'
 try{
  const data=await completeResourceList(item.id,namespace,request.signal,{inlineForbidden:true},true)
  if(!stillSelected())return
  studioExistingRows=data.items
  $('#studioExistingSearch').disabled=!data.items.length
  renderStudioExisting()
  status.textContent=data.items.length+'개'+(data.partial||data.truncated?' · 일부 결과':'')
 }catch(error){if(stillSelected())status.textContent=error.message}
})
bind('studioLoadExisting',async()=>{
 const item=$('#studioKind').selectedOptions[0]?.info
 const selection=$('#studioExistingItems').value
 if(!item||!selection)return
 const scope=item.namespaced?$('#studioNs').value.trim():undefined
 const [namespace,name]=scope===''?JSON.parse(selection):[scope,selection]
 const epoch=studioEpoch
 const target={action:'update',resource:item.id,namespace,name}
 const {yaml:text}=await api({...target,action:'read'})
 if(studioDialog.open&&epoch===studioEpoch&&$('#studioExistingItems').value===selection&&(!item.namespaced||$('#studioNs').value.trim()===scope))openStudioDocument(text,target)
})
$('#studioManual').onclick=()=>{
 if(!studioCode){
  studioManualMode(true)
  renderStudio()
  if(studioCode)studioCode.focus();else studioOutput.focus()
 }
}
$('#studioGenerate').onclick=()=>{studioManualMode(false);renderStudio()}
bind('studioNew',async()=>{
 $('#studioName').value='example'
 await studioTemplate()
})
for(const [buttonId,panelId] of [['studioFindExisting','studioExisting'],['studioTemplates','studioDraftPanel'],['studioOpenHistory','studioHistory']]){
 $('#'+buttonId).onclick=()=>{
  const panel=$('#'+panelId)
  panel.open=true
  panel.querySelector('summary').focus()
  panel.scrollIntoView({block:'nearest'})
 }
}
for(const preset of document.querySelectorAll('[data-studio-resource]')){
 preset.onclick=run(async()=>{
  const {studioResource,studioVersion}=preset.dataset
  $('#studioVersion').value=studioVersion
  await studioKinds(studioResource)
  $('#studioDraftPanel').open=false
  studioDialog.scrollTop=0
  $('#studioKind').focus({preventScroll:true})
 })
}
studioDialog.addEventListener('close',()=>{if(!studioDialog.open){studioListRequest?.abort();studioManualMode(false)}})
bind('studioReview',()=>{
 const target=studioTarget()
 if(target&&studioText().trim())return compare({...target,yaml:studioText()})
})
function showStudioDrafts(){
 const list=$('#studioDrafts')
 list.replaceChildren()
 for(const draft of studioDrafts){
  const li=document.createElement('li')
  li.append(button(draft.name+' · '+draft.version,async()=>{
   if(!Array.from($('#studioVersion').options).some(option=>option.value===draft.version)){
    $('#studioStatus').textContent='현재 클러스터에서 이 API 버전을 조회할 수 없습니다.'
    return
   }
   $('#studioVersion').value=draft.version
   $('#studioName').value=draft.name;$('#studioNs').value=draft.namespace
   await studioKinds(draft.resource)
   if(studioDialog.open&&$('#studioVersion').value===draft.version&&$('#studioKind').value===draft.resource){
    openStudioDocument(draft.text,draft.target)
   }
  }),button('삭제',()=>{
   studioDrafts.splice(studioDrafts.indexOf(draft),1)
   showStudioDrafts()
  }))
  for(const action of li.querySelectorAll('button'))action.type='button'
  list.append(li)
 }
}
$('#studioSaveDraft').onclick=()=>{
 const item=$('#studioKind').selectedOptions[0]?.info
 const text=studioText()
 if(!item||!text.trim()||text.length>524288)return
 studioDrafts.unshift({name:$('#studioName').value.trim()||'이름 없음',namespace:$('#studioNs').value.trim(),resource:item.id,version:$('#studioVersion').value,text,target:studioExistingTarget})
 if(studioDrafts.length>10)studioDrafts.pop()
 showStudioDrafts()
 $('#studioStatus').textContent='이 탭에 임시 저장했습니다.'
}
$('#studioExport').onclick=()=>{
 const url=URL.createObjectURL(new Blob([studioText()],{type:'application/yaml'}))
 const link=document.createElement('a')
 link.href=url;link.download='ki2-resource.yaml';link.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
let studioHistoryEpoch=0
async function refreshStudioHistory(){
 const epoch=++studioHistoryEpoch
 const panel=$('#studioHistory'),list=$('#studioHistoryItems')
 if(!studioDialog.open||!panel.open)return
 const space=$('#studioNs').value.trim()
 const current=()=>studioDialog.open&&panel.open&&epoch===studioHistoryEpoch&&$('#studioNs').value.trim()===space
 $('#studioHistoryScope').textContent=space||'내 적용 이력 · 전체 범위'
 list.replaceChildren()
 const add=text=>{const row=document.createElement('li');row.textContent=text;list.append(row)}
 add('조회 중…')
 try{
  const {items}=await api({action:'audit'},undefined,{inlineForbidden:true})
  if(!current())return
  list.replaceChildren()
  const applied=items.filter(item=>item.stage==='apply'&&[200,201].includes(item.status)&&['create','apply','update'].includes(item.action)&&(!space||item.namespace===space))
  for(const item of applied.slice(0,20))add([new Date(item.time).toLocaleString('ko-KR'),item.namespace,item.resource,item.name,item.action].filter(Boolean).join(' · '))
  if(!applied.length)add('표시할 적용 이력이 없습니다.')
 }catch(error){
  if(current()){list.replaceChildren();add(error.message)}
 }
}
$('#studioHistory').ontoggle=refreshStudioHistory
function initAppBuilder(){
 const appBuilder=$('#appBuilder'),appBuilderForm=$('#appBuilderForm'),appBuilderApply=$('#appBuilderApply')
 const appBuilderReview=$('#appBuilderReview'),appBuilderStatus=$('#appBuilderStatus')
 const ingressOption=$('#appBuilderIngress'),ingressFields=$('#appBuilderIngressFields')
 let appBuilderTasks=[],appBuilderToken=0,appBuilderBusy=false
 function syncIngress(){
  if(!ingressFields)return
  const selected=appBuilderForm.elements.includeIngress.checked
  ingressFields.hidden=!selected
  ingressFields.disabled=!selected||appBuilderBusy
  appBuilderForm.elements.ingressHost.required=selected
 }
 if(ingressOption)ingressOption.hidden=false
 function clearAppBuilder(){
  appBuilderToken++;appBuilderTasks=[]
  appBuilderApply.hidden=true
  appBuilderReview.replaceChildren()
  appBuilderStatus.textContent=''
 }
 $('#studioApplication').hidden=false
 $('#studioApplication').onclick=()=>{
  const namespace=$('#studioNs').value.trim()||ns.value.trim()
  studioDialog.close()
  appBuilderForm.reset()
  syncIngress()
  appBuilderForm.elements.namespace.value=namespace
  clearAppBuilder()
  appBuilder.showModal()
 }
 $('#appBuilderClose').onclick=()=>appBuilder.close()
 appBuilder.addEventListener('cancel',event=>{if(appBuilderBusy)event.preventDefault()})
 appBuilderForm.oninput=()=>{syncIngress();clearAppBuilder()}
 function lockAppBuilder(locked){
  appBuilderBusy=locked
  for(const control of appBuilderForm.elements)control.disabled=locked
  appBuilderApply.disabled=locked
  syncIngress()
 }
 function renderAppBuilder(tasks){
  appBuilderReview.replaceChildren(...tasks.map(task=>{
   const part=document.createElement('div'),title=document.createElement('strong'),status=document.createElement('p'),preview=document.createElement('pre')
   title.textContent=task.label;status.textContent=task.status
   preview.textContent=task.preview||''
   preview.hidden=!task.preview
   part.append(title,status,preview)
   return part
  }))
 }
 appBuilderForm.onsubmit=async event=>{
  event.preventDefault()
  if(appBuilderBusy)return
  clearAppBuilder()
  const token=appBuilderToken,g=generation
  const fields=appBuilderForm.elements
  const name=fields.name.value.trim(),namespace=fields.namespace.value.trim(),image=fields.image.value.trim()
  if(!valid(name)||!/^[a-z]/.test(name)||!valid(namespace)||!image||/\s/.test(image)){
   appBuilderStatus.textContent='이름, 네임스페이스와 이미지 주소를 확인하세요.'
   return
  }
  const replicas=fields.replicas.valueAsNumber,containerPort=fields.containerPort.valueAsNumber,servicePort=fields.servicePort.valueAsNumber
  const labels={'app.kubernetes.io/name':name}
  const metadata={name,namespace,labels}
  const deployment={apiVersion:'apps/v1',kind:'Deployment',metadata,spec:{
   replicas,selector:{matchLabels:labels},template:{metadata:{labels},spec:{containers:[{name:'app',image,ports:[{name:'app',containerPort}]}]}}
  }}
  const service={apiVersion:'v1',kind:'Service',metadata,spec:{type:'ClusterIP',selector:labels,ports:[{name:'app',port:servicePort,targetPort:'app'}]}}
  const tasks=[
   {resource:'deployments',label:'Deployment / '+name,doc:deployment},
   {resource:'services',label:'Service / '+name,doc:service},
  ]
  if(fields.includeIngress?.checked){
   const host=fields.ingressHost.value.trim(),path=fields.ingressPath.value.trim()
   const ingressClassName=fields.ingressClass.value.trim(),secretName=fields.ingressTLS.value.trim()
   const dnsName=value=>value.length<=253&&value.split('.').every(valid)
   if(!dnsName(host)||!path.startsWith('/')||/[?#\s]/.test(path)||[ingressClassName,secretName].some(value=>value&&!dnsName(value))){
    appBuilderStatus.textContent='Ingress의 호스트 이름, 경로, 클래스와 TLS Secret 이름을 확인하세요.'
    return
   }
   const backend={service:{name,port:{name:'app'}}}
   const spec={rules:[{host,http:{paths:[{path,pathType:'Prefix',backend}]}}]}
   if(ingressClassName)spec.ingressClassName=ingressClassName
   if(secretName)spec.tls=[{hosts:[host],secretName}]
   tasks.push({resource:'ingresses',label:'Ingress / '+name,doc:{apiVersion:'networking.k8s.io/v1',kind:'Ingress',metadata,spec}})
  }
  lockAppBuilder(true)
  appBuilderStatus.textContent='현재 권한으로 '+tasks.length+'개 자원을 검증 중…'
  try{
   const results=await Promise.allSettled(tasks.map(async task=>{
    const result=await api({action:'create',resource:task.resource,name,namespace,yaml:JSON.stringify(task.doc)})
    if(!result.ticket)throw Error('서버에서 변경 확인 정보를 받지 못했습니다.')
    task.ticket=result.ticket
    task.preview=result.after||studioYaml(task.doc)
    task.status='서버 검증 통과'
   }))
   if(token!==appBuilderToken||!appBuilder.open)return
   if(g!==generation){appBuilderStatus.textContent='조회 범위가 변경되어 다시 검증해야 합니다.';return}
   for(const [index,result] of results.entries())if(result.status==='rejected')tasks[index].status=result.reason.message
   renderAppBuilder(tasks)
   if(results.some(result=>result.status==='rejected')){
    appBuilderStatus.textContent='모든 자원이 검증을 통과해야 생성할 수 있습니다.'
    return
   }
   appBuilderTasks=tasks
   appBuilderApply.hidden=false
   appBuilderStatus.textContent=tasks.length+'개 자원을 차례로 생성합니다. 비교 결과는 2분 동안 유효합니다.'
  }finally{lockAppBuilder(false)}
 }
 appBuilderApply.onclick=async()=>{
  if(appBuilderBusy||!appBuilderTasks.length)return
  const tasks=appBuilderTasks
  appBuilderTasks=[]
  appBuilderApply.hidden=true
  lockAppBuilder(true)
  try{
   for(const [index,task] of tasks.entries()){
    task.status='생성 중…';renderAppBuilder(tasks)
    try{
     await api({action:'confirm',ticket:task.ticket})
     task.status='생성 완료'
    }catch(error){
     task.status='생성 응답 확인 필요 · '+error.message
     for(const pending of tasks.slice(index+1))pending.status='요청하지 않음'
     appBuilderStatus.textContent='자원 목록에서 생성 결과를 확인한 뒤 필요한 자원만 다시 적용하세요.'
     return
    }finally{renderAppBuilder(tasks)}
   }
   appBuilderStatus.textContent='선택한 자원을 모두 생성했습니다.'
  }finally{lockAppBuilder(false)}
 }
}
if(goEnabled&&$('#appBuilder'))initAppBuilder()
let home=true
async function showHomeMap(namespace,signal){
 const target=$('#homeMapPaths'),status=$('#homeMapStatus')
 target.replaceChildren()
 status.textContent=namespace?'라우팅 연결 조회 중…':'네임스페이스를 선택하면 실제 자원 이름과 연결을 확인할 수 있습니다.'
 if(!namespace)return
 try{
  const data=await api({action:'topology',namespace},signal,{inlineForbidden:true})
  if(signal.aborted)return
  const nodes=new Map(data.nodes.map(node=>[node.id,node]))
  const routes=data.edges.filter(edge=>edge.kind==='route')
  const endpoints=data.edges.filter(edge=>edge.kind==='endpoint')
  const paths=routes.flatMap(route=>{
   const backends=endpoints.filter(edge=>edge.from===route.to)
   return backends.length?backends.map(backend=>[route.from,route.to,backend.to]):[[route.from,route.to]]
  })
  const prefix=data.simulated?'DEV 예시 · ':''
  status.textContent=paths.length?prefix+namespace+' · '+Math.min(paths.length,3)+' / '+paths.length+'개 라우팅 경로':prefix+namespace+' · 표시할 Ingress 경로가 없습니다.'
  if(data.issues.length||data.truncated)status.textContent+=' · 일부 결과'
  for(const path of paths.slice(0,3)){
   const row=document.createElement('div')
   row.className='home-map-path'
   for(const [index,id] of path.entries()){
    const node=nodes.get(id)
    if(!node)continue
    if(index){
     const arrow=document.createElement('span')
     arrow.textContent='→'
     arrow.setAttribute('aria-hidden','true')
     row.append(arrow)
    }
    const item=button(node.name,()=>selectFoundResource(node.resource,node.name,namespace))
    const icon=document.createElement('span')
    icon.textContent=topologySymbols[node.kind]||'▣'
    icon.setAttribute('aria-hidden','true')
    item.prepend(icon)
    row.append(item)
   }
   target.append(row)
  }
 }catch(error){
  if(!signal.aborted)status.textContent=error.status===403?'라우팅 연결 조회 권한이 없습니다.':'라우팅 연결을 조회하지 못했습니다.'
 }
}
function showHomeBoard(space,g,pods){
 const grid=$('#homeInventory')
 const signal=listController.signal
 $('#homeMap').hidden=!goEnabled
 if(goEnabled)void showHomeMap(space,signal)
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
  const result=resource==='pods'?pods:getList(resource,global?'':space,signal,{inlineForbidden:true})
  result.then(data=>{
   const ready=data.items.filter(x=>x.phase===phase).length
   let detail=phase?phase+' '+ready+'개':space||'전체 네임스페이스'
   if(resource==='nodes'&&data.items.some(item=>item.role)){
    const count=role=>data.items.filter(item=>item.role===role).length
    detail+=' · 컨트롤 플레인 '+count('control-plane')+' · 컴퓨트 '+count('worker')
   }
   update(data.items.length+'개',detail+(data.partial||data.truncated?' · 일부 결과':''))
  }).catch(err=>update(err.status===403?'권한 없음':'조회 실패'))
 }
 const vm=metric('가상머신',()=>discoverResource('kubevirt.io','VirtualMachine'))
 async function readVMs(){
  const {versions}=await api({action:'discover'},signal,{inlineForbidden:true})
  const version=versions.includes('kubevirt.io/v1')?'kubevirt.io/v1':versions.find(v=>v.startsWith('kubevirt.io/'))
  if(!version)return vm('—','KubeVirt API 없음')
  const {items}=await api({action:'discover',version},signal,{inlineForbidden:true})
  const item=items.find(x=>x.kind==='VirtualMachine')
  if(!item)return vm('—','VirtualMachine API 없음')
  const data=await api({action:'list',resource:item.id,namespace:space},signal,{inlineForbidden:true})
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
 api({action:'monitor',namespace:space},signal,{inlineForbidden:true}).then(data=>{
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
bind('home',()=>{kind.value='pods';mode(false);home=true;$('#home').closest('.nav-area').open=true;return refresh()})
let monitoring=false, pollTimer, samples=[], sampleScope, monitorSection='overview'
const monitorViews=new Map([['nodes','노드 사용량'],['pods','Pod 사용량'],['network','네트워크 사용량'],['storage','스토리지 사용량'],['alerts','알림 및 이벤트']])
const monitorNav=document.createElement('nav')
monitorNav.setAttribute('aria-label','모니터링 범주')
monitorNav.hidden=true
$('#monitor').after(monitorNav)
function openMonitoring(view){
 mode(false);monitorSection=view;monitoring=true;monitorNav.hidden=false
 $('#monitor').closest('.nav-area').open=true
 return refresh()
}
for(const [view,label] of monitorViews){
 const item=button(label,()=>openMonitoring(view))
 item.dataset.view=view
 monitorNav.append(item)
}
bind('monitor',()=>openMonitoring('overview'))
function watchStatus(data){
 if(!data)return '지표를 조회할 수 없습니다.'
 if(data.status===403)return '조회 권한 없음'
 if(data.status===404)return 'API 미설치'
 if(data.status!==200)return '연결 확인 필요'
 return data.items.length+'개'+(data.partial?' · 일부 결과':'')
}
function queueMonitorRefresh(g){
 if(g!==generation)return
 pollTimer=setTimeout(()=>{
  if(g!==generation||!monitoring||document.hidden)return
  if(!$('#streams').hidden){queueMonitorRefresh(g);return}
  run(refresh)()
 },30000)
}
async function watchCluster(g){
 const space=ns.value.trim()
 if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
 const panel=$('#metrics')
 const historyOpen=sampleScope===space&&panel.querySelector('#alertHistory')?.open===true
 if(sampleScope!==space){samples=[];sampleScope=space}
 let data
 try{data=await api({action:'monitor',namespace:space,...(goEnabled?{includenodes:true,id:'alert-history'}:{})})}
 finally{queueMonitorRefresh(g)}
 if(g!==generation)return
 panel.replaceChildren()
 const put=(parent,tag,text,cls='')=>{const el=document.createElement(tag);el.textContent=text;el.className=cls;parent.append(el);return el}
 if(data.grafanaDashboard){
  const target=new URL(data.grafanaDashboard,location.href)
  if(target.protocol==='https:'||target.protocol==='http:'&&['localhost','127.0.0.1'].includes(target.hostname)){
   const link=put(panel,'a','Grafana 대시보드 열기')
   link.href=target.href
   link.target='_blank';link.rel='noopener noreferrer'
  }
 }
 const top=put(panel,'div','','metricGrid')
 const currentView=monitorSection
 const show=view=>currentView==='overview'||currentView===view
 const alerts=data.prometheus?.alerts
 if(show('alerts')&&alerts){
  const block=put(panel,'section','')
  put(block,'h3','Prometheus 활성 알림 · '+watchStatus(alerts))
  for(const alert of alerts.items){
   const row=put(block,'div','','reading')
   put(row,'span',[alert.namespace,alert.name].filter(Boolean).join(' / '))
   put(row,'b',[alert.state,alert.severity,alert.time?new Date(alert.time).toLocaleString('ko-KR'):''].filter(Boolean).join(' · '),alert.state==='firing'?'bad':'')
  }
 }
 const history=data.prometheus?.alertHistory
 if(show('alerts')&&history){
  const block=put(panel,'details','')
  block.id='alertHistory';block.open=historyOpen
  put(block,'summary','최근 1시간 발화 이력 · '+watchStatus(history))
  put(block,'p','처음과 마지막으로 관측한 발화 시각 · 1분 간격')
  put(block,'p','Prometheus 관측 기록입니다. 이메일, Slack, Webhook의 전달 결과는 이 화면에서 조회할 수 없습니다.')
  const key=alert=>JSON.stringify([alert.namespace||'',alert.name,alert.severity||''])
  const active=new Set((alerts?.items||[]).filter(alert=>alert.state==='firing').map(key))
  if(history.status===200&&!history.items.length)put(block,'p','조회 범위에 기록된 발화가 없습니다.')
  for(const item of history.items){
   const row=put(block,'div','','reading')
   put(row,'span',[item.namespace,item.name,item.severity].filter(Boolean).join(' · '))
   const format=value=>new Date(value*1000).toLocaleTimeString('ko-KR')
   const firing=active.has(key(item))
   const state=firing?'발화 중':alerts?.status===200&&!alerts.partial?'현재 발화 없음':'현재 상태 미확인'
   put(row,'b',format(item.first)+' ~ '+format(item.last)+' · '+state,firing?'bad':'')
  }
 }
 const warnings=data.events.items.filter(x=>x.type==='Warning')
 const current={}
 const metrics=[['cpu','Pod CPU','m',data.pods],['memory','Pod 메모리','MiB',data.pods]]
 if(data.nodes)metrics.push(['nodeCPU','노드 CPU (클러스터 전체)','m',data.nodes,'cpu'],['nodeMemory','노드 메모리 (클러스터 전체)','MiB',data.nodes,'memory'])
 if(data.prometheus)metrics.push(['rx','네트워크 수신','B/s'],['tx','네트워크 송신','B/s'],['storage','PVC 사용량 (CSI 보고)','B'],['storageRequested','PVC 요청 용량','B'])
 const viewByMetric={cpu:'pods',memory:'pods',nodeCPU:'nodes',nodeMemory:'nodes',rx:'network',tx:'network',storage:'storage',storageRequested:'storage'}
 for(const [key,label,unit,source,field=key] of metrics){
  const series=data.prometheus?.[key]
  const values=series?[series.value]:source?.items.map(x=>x[field])||[]
  const sourceName=series||!source?'Prometheus':source.source||'Metrics API'
  const reported=values.filter(Number.isFinite)
  const partial=source?.partial||reported.length<values.length
  current[key]=reported.length&&(source===data.nodes||reported.length===values.length)?reported.reduce((x,y)=>x+y,0):null
  current[key+'Source']=sourceName
  if(!show(viewByMetric[key]))continue
  const card=put(top,'div','','measure')
  put(card,'small',label+(partial&&!series?' 조회분 합계':' 합계'))
  const storage=unit==='B', value=storage&&current[key]!==null?current[key]/1048576:current[key]
  put(card,'strong',value===null?'—':value.toLocaleString('ko-KR',{maximumFractionDigits:2})+' '+(storage?'MiB':unit))
  put(card,'small',sourceName+' · '+(series?.status===200?(current[key]===null?'지표 미수집':'수집됨'):watchStatus(series||source)))
  const points=[...samples,current].slice(-20).map(x=>x[key+'Source']===sourceName?x[key]:null)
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
 if(!top.childElementCount)top.remove()
 if(!data.prometheus&&['network','storage'].includes(currentView))put(panel,'p','Prometheus 연결이 구성된 클러스터에서 이 지표를 조회할 수 있습니다.')
 if(currentView==='alerts'&&!alerts)put(panel,'p','Prometheus 활성 알림과 발화 이력을 조회할 수 없습니다.')
 if(currentView==='pods')panel.append(button('Pod 목록에서 로그 찾기',()=>menus.get('pods').item.click()))
 for(const [view,title,source,rows] of [
  ['nodes','노드 사용량 · 클러스터 전체',data.nodes,data.nodes?.items],['pods','Pod 사용량',data.pods,data.pods.items],
  ['pods','애드온 Pod',data.addons,data.addons.items],['alerts','경고 이벤트',data.events,warnings],['alerts','최근 이벤트',data.events,data.events.items.slice(0,15)]
 ]){
  if(!show(view)||!source)continue
  const block=put(panel,'section','')
  put(block,'h3',title+' · '+(source.source?source.source+' · ':'')+(source.status===200?rows.length+'개'+(source.partial?' · 일부 결과':''):watchStatus(source)))
  if(source.status===404&&[data.nodes,data.pods].includes(source))put(block,'p','Metrics API를 찾지 못했습니다. metrics-server 설치 상태를 확인하세요.')
  for(const x of rows){
   const item=put(block,'div','','reading')
   put(item,'span',[x.namespace,x.name].filter(Boolean).join(' / '))
   if('cpu' in x)put(item,'b',(x.cpu??'—')+' m · '+(x.memory??'—')+' MiB')
   else if('ready' in x)put(item,'b',x.ready?'준비됨':'준비 중',x.ready?'':'bad')
   else put(item,'b',[x.reason,x.count+'회',x.time?new Date(x.time).toLocaleString('ko-KR'):''].join(' · '),x.type==='Warning'?'bad':'')
   if(currentView==='pods'&&source===data.pods&&x.name&&x.namespace){
    item.append(button('로그 · 터미널',()=>openPodStreams({resource:'pods',namespace:x.namespace,name:x.name},g)))
   }
  }
 }
 message('최근 조회 '+new Date().toLocaleTimeString('ko-KR')+' · 30초마다 갱신 · 최근 20회')
}
document.addEventListener('visibilitychange',()=>{if(monitoring&&!document.hidden){
 if($('#streams').hidden)run(refresh)()
 else{clearTimeout(pollTimer);queueMonitorRefresh(generation)}
}})
function mode(on){
  home=false
  monitoring=false
  monitorNav.hidden=true
  $('#monitor').classList.remove('active')
  collapse();helm=on;$('#charts').hidden=!on;$('#kindLabel').hidden=on;$('#new').hidden=on
  $('#helm').classList.toggle('active',on);$('#resources').classList.toggle('active',!on)
  reset()
}
bind('resources',()=>{kind.value='all';mode(false);return refresh()})
bind('helm',()=>{mode(true);$('#helm').closest('.nav-area').open=true;return refresh()})
$('#helmRepositories').hidden=!goEnabled
bind('helmRepositories',()=>discoverResource('source.toolkit.fluxcd.io','HelmRepository'))
const repositoryCatalog=$('#repositoryCatalog')
$('#repositoryCatalogOpen').hidden=!goEnabled
$('#repositoryCatalogClose').onclick=()=>repositoryCatalog.close()
let repositoryCatalogRequest
repositoryCatalog.onclose=()=>repositoryCatalogRequest?.abort()
bind('repositoryCatalogOpen',()=>discoverResource('source.toolkit.fluxcd.io','HelmRepository',async item=>{
 const g=generation,space=ns.value.trim()
 if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
 const list=$('#repositoryCatalogItems'),status=$('#repositoryCatalogStatus')
 list.replaceChildren()
 status.textContent='저장소 조회 중…'
 repositoryCatalog.showModal()
 try{
  repositoryCatalogRequest?.abort()
  const {signal}=repositoryCatalogRequest=new AbortController()
  const data=await api({action:'list',resource:item.id,namespace:space},signal)
  if(signal.aborted||g!==generation||!repositoryCatalog.open)return
  status.textContent=[space||'전체 네임스페이스',data.items.length+'개',data.truncated?'일부만 표시됨':''].filter(Boolean).join(' · ')
  for(const repository of data.items){
   const namespace=repository.namespace||space
   if(!namespace)continue
   const row=document.createElement('li')
   const name=document.createElement('span')
   name.textContent=namespace+' / '+repository.name+(repository.phase?' · '+repository.phase:'')
   row.append(name,button('이 저장소에서 차트 선택',()=>{
    repositoryCatalog.close()
    return installFromHelmRepository({resource:item.id,namespace,name:repository.name})
   }))
   list.append(row)
  }
  if(!data.items.length)status.textContent+= ' · 등록된 Helm 저장소가 없습니다.'
 }catch(error){
  if(g===generation&&repositoryCatalog.open)status.textContent=error.status===403&&!space?'전체 조회 권한이 없습니다. 네임스페이스를 선택한 뒤 다시 열어 주세요.':error.message
 }
}))

const workloadDialog=$('#workloadDialog'),workloadForm=$('#workloadForm')
$('#workloadCancel').onclick=()=>workloadDialog.close()
async function manageWorkload(b,action,phase){
 const g=generation,scale=action==='scale'
 const replicas=workloadForm.elements.replicas,revision=workloadForm.elements.revision
 const title=$('#workloadTitle'),status=$('#workloadStatus'),submit=$('#workloadReview')
 title.textContent=scale?'복제본 수 조정':'Deployment 롤백'
 $('#workloadTarget').textContent=b.namespace+' / '+b.name
 replicas.closest('label').hidden=replicas.disabled=!scale
 revision.closest('label').hidden=revision.disabled=scale
 replicas.value=scale&&/^\d+$/.test(phase?.split('/')[1]||'')?phase.split('/')[1]:''
 revision.replaceChildren()
 status.textContent=scale?'':'이전 리비전 조회 중…'
 submit.disabled=!scale
 const controller=new AbortController()
 workloadDialog.onclose=()=>controller.abort()
 workloadDialog.showModal()
 workloadForm.onsubmit=async event=>{
  event.preventDefault()
  if(g!==generation||submit.disabled)return
  const values=scale?{replicas:replicas.valueAsNumber}:{revision:revision.value}
  submit.disabled=true
  workloadDialog.close()
  try{await compare({...b,...values,action})}
  catch(error){
   if(g!==generation||document.querySelector('dialog[open]'))return
   status.textContent=error.message
   submit.disabled=false
   workloadDialog.showModal()
  }
 }
 if(scale)return
 try{
  const {revisions:options}=await api({...b,action:'revisions'},controller.signal)
  if(controller.signal.aborted||g!==generation||!workloadDialog.open)return
  revision.replaceChildren(...options.map(value=>new Option('리비전 '+value,value)))
  status.textContent=options.length?'복원할 리비전을 선택하세요.':'복원할 이전 리비전이 없습니다.'
  submit.disabled=!options.length
 }catch(error){
  if(!controller.signal.aborted&&workloadDialog.open)status.textContent=error.message
 }
}
function chartEdit(chart,name,namespaceDefault=ns.value.trim()){
 const form=$('#chartForm')
 form.reset();$('#chartError').textContent=''
 $('#chartTitle').textContent=chart.id+(name?' 업그레이드':' 설치')
 form.elements.release.value=name||chart.id
 form.elements.namespace.value=namespaceDefault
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
const componentCharts=[
 {name:'Flux',ids:['flux','flux2'],namespace:'flux-system',description:'GitOps 동기화'},
 {name:'Tekton',ids:['tekton','tekton-pipelines'],namespace:'tekton-pipelines',description:'CI 파이프라인'},
 {name:'Gitea',ids:['gitea'],namespace:'gitea',description:'선택 · 클러스터 내부 Git 저장소'},
 {name:'Zot',ids:['zot'],namespace:'registry',description:'선택 · OCI 레지스트리 (기본 차트는 시험용 임시 저장소)'}
]
const componentsDialog=$('#componentsDialog')
$('#componentsClose').onclick=()=>componentsDialog.close()
$('#componentsOpen').onclick=()=>{
 const items=$('#componentsList')
 items.replaceChildren()
 for(const component of componentCharts){
  const chart=charts.find(item=>component.ids.includes(item.id))
  const row=document.createElement('li')
  const detail=document.createElement('div'),title=document.createElement('strong'),caption=document.createElement('small')
  title.textContent=component.name+(chart&&installedCharts.has(chart.name)?' · 설치됨':'')
  caption.textContent=component.description+' · '+(chart?chart.version:'카탈로그 미등록')
  detail.append(title,caption)
  const install=button('설치 검토',()=>{
   componentsDialog.close()
   chartEdit(chart,undefined,component.namespace)
  })
  install.disabled=!chart
  row.append(detail,install)
  items.append(row)
 }
 componentsDialog.showModal()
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
const installedCharts=new Map()
function showCharts(){
 const q=$('#chartFilter').value.trim().toLowerCase()
 const cards=charts.filter(c=>[c.id,c.name,c.description,c.version].join(' ').toLowerCase().includes(q))
 $('#catalog').replaceChildren(...cards.map(chart=>{
  const card=button('',()=>chartEdit(chart))
  const installed=installedCharts.get(chart.name)
  if(installed)card.title='설치됨 · '+installed.join(', ')
  for(const [tag,value] of [['strong',chart.id],['small',chart.description],['span',chart.version+(chart.source?' · '+chart.source:'')+(installed?' · 설치됨':' · 설치')]]){

   const text=document.createElement(tag);text.textContent=value
   if(tag==='span'&&installed)text.className='installed'
   card.append(text)
  }
  return card
 }))
 if(!cards.length)$('#catalog').textContent='조건에 맞는 차트가 없습니다.'
}
$('#chartFilter').oninput=showCharts
async function checkCreateAccess(resource,namespace,g,signal){
 const buttons=['#resourceCreate','#new'].map($).filter(button=>!button.hidden)
 if(!buttons.length)return
 for(const button of buttons){button.disabled=true;button.title='생성 권한 확인 중'}
 let denied=false
 try{
  const data=await api({action:'permissions',id:'create',resource,namespace},signal,{silentProbe:true})
  denied=data.items?.some(item=>item.verb==='create'&&item.status===403)===true
 }catch{}
 if(g!==generation||signal.aborted)return
 for(const button of buttons){button.disabled=denied;button.title=denied?'선택한 범위에서 이 자원을 생성할 권한이 없습니다.':''}
}
async function refresh(){
  reset()
  const g=generation
  message('조회 중…')
  if(monitoring)return watchCluster(g)
  if(helm){
    const c=await api({action:'catalog'})
    if(g!==generation)return
    installedCharts.clear()
    charts=c.charts
    $('#componentsOpen').disabled=false
    showCharts()

    const r=await api({action:'releases',namespace:ns.value.trim()})
    if(g!==generation)return
    message(r.items.length+'개 릴리스')
    for(const x of r.items){
      const b={name:x.name,namespace:x.namespace||ns.value.trim()}
      if(!b.namespace)continue
      const chart=x.chartName?charts.find(c=>c.name===x.chartName):charts.find(c=>x.chart===c.name+'-'+c.version)||charts.filter(c=>x.chart.startsWith(c.name+'-')).sort((a,b)=>b.name.length-a.name.length)[0]
      if(chart&&x.status==='deployed'&&(!x.chartName||x.chartName===chart.name)){
       if(!installedCharts.has(chart.name))installedCharts.set(chart.name,[])
       installedCharts.get(chart.name).push(b.namespace+'/'+x.name)
      }
      const actions=[button('이력 · 롤백',()=>helmHistory(b))]
      if(chart)actions.push(button('업그레이드',()=>chartEdit(chart,x.name,b.namespace)))
      row(b.namespace+' / '+x.name+' · '+x.chart+' · '+x.status+' · #'+x.revision,...actions,button('삭제',()=>compare({...b,action:'uninstall'}),'danger'))
    }
    showCharts()
    return filter()
  }
  const space=ns.disabled?'':ns.value.trim()
  if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
  if(kind.value==='all')return combined(space,g)
  if(goEnabled&&kind.value!==secretMetadataResource&&(space||ns.disabled))void checkCreateAccess(kind.value,space,g,listController.signal)
  let data
  const waiting=kind.value==='pods' ? setTimeout(()=>{
    if(g===generation)message('Pod 응답이 지연되고 있습니다. 조회를 기다리는 중입니다.')
  },10000) : null
  const pending=inventory(kind.value,space,ns.disabled,g,home)
  if(home)showHomeBoard(space,g,pending)
  try{data=await pending}
  catch(e){if(g!==generation)return;if(home&&e.status===403){message('');return}throw e}
  finally{clearTimeout(waiting)}
  if(g!==generation)return
  renderPage(kind.value,space,ns.disabled,data,g)
  void followResource(kind.value,space,ns.disabled,data,g)
  list.dataset.note=(data.partial?' · 권한이 확인된 범위만 표시':'')+(data.truncated?' · 일부 결과만 표시됨. 범위를 좁혀 보세요.':'')
  filter()
}
const graphicalDialog=$('#vmGraphical')
let stopGraphical, graphicalRequest=0
graphicalDialog.addEventListener('close',()=>{
 graphicalRequest++
 stopGraphical?.()
 stopGraphical=undefined
 $('#vmDisplay').replaceChildren()
})
$('#vmGraphicalClose').onclick=()=>graphicalDialog.close()
window.addEventListener('pagehide',()=>stopGraphical?.())
async function openGraphicalConsole(b,g){
 if(graphicalDialog.open)return
 const request=++graphicalRequest,target=$('#vmDisplay'),status=$('#vmGraphicalStatus')
 const active=()=>request===graphicalRequest&&graphicalDialog.open&&g===generation
 $('#vmGraphicalSubject').textContent=b.namespace+' / '+b.name
 target.replaceChildren()
 status.textContent='그래픽 콘솔 연결 중…'
 graphicalDialog.showModal()
 let id
 try{
  const {openViewer}=await import('./vnc.js')
  if(!active())return
  ;({id}=await api({action:'vmvnc',resource:'virtualmachineinstances',namespace:b.namespace,name:b.name}))
  if(!active()){void api({action:'close',id}).catch(()=>{});return}
  stopGraphical=openViewer(target,api,id,text=>{if(active())status.textContent=text})
 }catch(error){
  if(id)void api({action:'close',id}).catch(()=>{})
  if(active())status.textContent=error.message
 }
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
 const volumes=$('#vmStorageList')
 $('#vmStorage').open=false
 volumes.replaceChildren()
 for(const volume of spec.template.spec.volumes||[]){
  const item=document.createElement('li'),label=document.createElement('span')
  const claim=volume.persistentVolumeClaim?.claimName||volume.dataVolume?.name
  label.textContent=volume.name+(claim?' · PVC '+claim:volume.containerDisk?' · 컨테이너 이미지':'')
  item.append(label)
  if(claim)item.append(button('PVC 용량 확인',async()=>{
   vmSettings.close()
   try{await resizePVC({resource:'persistentvolumeclaims',namespace:b.namespace,name:claim},g)}
   catch(err){if(g===generation){error.textContent=err.message;vmSettings.showModal()}}
  }))
  volumes.append(item)
 }
 if(!volumes.children.length)volumes.textContent='연결된 볼륨이 없습니다.'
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

const backupRestoreScript=String.raw`set -eu
read_source() {
  relative=$1
  if ! printf '%s\n' "$relative" | grep -Eq '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,252}/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,252}/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,511}\.qcow2$'; then
    echo 'Invalid backup file path' >&2
    return 1
  fi
  source="/backup/$relative"
  directory=$(dirname "$source")
  for entry in "$(dirname "$directory")" "$directory" "$source"; do
    if test -L "$entry"; then
      echo 'Backup path contains a symbolic link' >&2
      return 1
    fi
  done
  test -f "$source"
}
check_target() {
  for entry in /restored/* /restored/.[!.]* /restored/..?*; do
    if ! test -e "$entry" && ! test -L "$entry"; then
      continue
    fi
    if test "$entry" = "$1"; then
      continue
    fi
    if test "$entry" = /restored/lost+found && test -d "$entry" && ! test -L "$entry"; then
      children=$(find "$entry" -mindepth 1 -maxdepth 1 -print -quit)
      if test -z "$children"; then
        continue
      fi
    fi
    echo 'Restore requires an empty destination volume' >&2
    exit 1
  done
}
check_target ""
temporary=$(mktemp /restored/.ki2-restore.XXXXXXXX)
scratch=''
cleanup_restore() {
  rm -f "$temporary"
  if test -n "$scratch"; then rm -f "$scratch"/*.qcow2; rmdir "$scratch"; fi
}
trap cleanup_restore EXIT
if printenv BACKUP_CHAIN >/dev/null; then
  chain=$BACKUP_CHAIN
else
  chain=$BACKUP_VM/$BACKUP_CHECKPOINT/$BACKUP_NAME-$BACKUP_VOLUME.qcow2
fi
previous=''
index=0
while IFS= read -r relative; do
  index=$((index+1))
  test "$index" -le 32
  read_source "$relative"
  info=$(qemu-img info -f qcow2 --output=json "$source")
  if printf '%s\n' "$info" | grep -Eq '"data-file"[[:space:]]*:'; then
    echo 'Backup requires an external data file' >&2
    exit 1
  fi
  if test "$index" -eq 1; then
    if printf '%s\n' "$info" | grep -Eq '"(backing-filename|full-backing-filename)"[[:space:]]*:'; then
      echo 'The base backup must be a complete image' >&2
      exit 1
    fi
    previous=$source
    continue
  fi
  if ! printf '%s\n' "$info" | grep -Eq '"backing-filename"[[:space:]]*:'; then
    echo 'Incremental backup is missing backing metadata' >&2
    exit 1
  fi
  if test -z "$scratch"; then scratch=$(mktemp -d /scratch/ki2.XXXXXXXX); fi
  layer="$scratch/$index.qcow2"
  cp --sparse=always "$source" "$layer"
  qemu-img rebase -u -f qcow2 -F qcow2 -b "$previous" "$layer"
  previous=$layer
done <<KI2_BACKUP_CHAIN
$chain
KI2_BACKUP_CHAIN
test -n "$previous"
source=$previous
qemu-img convert -f qcow2 -O raw "$source" "$temporary"
qemu-img compare -f qcow2 -F raw "$source" "$temporary"
chmod 0660 "$temporary"
check_target "$temporary"
ln -T "$temporary" /restored/disk.img
`
function restorableBackupVolume(backup,item){
 if(!valid(item.name))return false
 if(backup.sourceKind==='VirtualMachineBackupTracker')return Array.isArray(backup.restoreChains?.[item.name])&&backup.restoreChains[item.name].length>0
 return item.type==='Full'
}
function restoreBackup(b,g,backup){
 const dialog=$('#backupRestore'),form=$('#backupRestoreForm'),error=$('#backupRestoreError')
 const volumes=backup.volumes.filter(item=>restorableBackupVolume(backup,item))
 form.reset()
 form.elements.job.value=b.name.slice(0,44)+'-restore'
 form.elements.volume.replaceChildren(...volumes.map(item=>new Option(item.name,item.name)))
 $('#backupRestoreSource').textContent=[b.namespace,backup.pvc,backup.checkpoint].join(' / ')
 error.textContent=''
 dialog.showModal()
 form.onsubmit=async event=>{
  event.preventDefault()
  if(g!==generation)return dialog.close()
  const name=form.elements.job.value.trim(),target=form.elements.pvc.value.trim(),volume=form.elements.volume.value
  const image=form.elements.image.value.trim()
  const segment=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,252}$/.test(value)
  if(!valid(name)||!valid(target)||target===backup.pvc||!volumes.some(item=>item.name===volume)||
   ![backup.source,backup.checkpoint,b.name].every(segment)||!image||/\s/.test(image)){
   error.textContent='백업과 서로 다른 대상 PVC 및 복원 작업 설정을 확인하세요.'
   return
  }
  const chain=backup.sourceKind==='VirtualMachineBackupTracker'?backup.restoreChains?.[volume]:null
  const paths=chain?{BACKUP_CHAIN:chain.join('\n')}:{BACKUP_VM:backup.source,BACKUP_CHECKPOINT:backup.checkpoint,BACKUP_NAME:b.name,BACKUP_VOLUME:volume}
  const env=Object.entries(paths)
   .map(([name,value])=>({name,value}))
  const labels={'ki2console.io/workload':'vm-backup-restore','ki2console.io/backup-uid':backup.uid||''}
  const annotations=chain?{'ki2console.io/restore-backup-resource':b.resource,'ki2console.io/restore-backup-name':b.name,'ki2console.io/restore-backup-volume':volume}:undefined
  const manifest={apiVersion:'batch/v1',kind:'Job',metadata:{name,namespace:b.namespace,labels,annotations},
   spec:{backoffLimit:0,activeDeadlineSeconds:7200,template:{spec:{restartPolicy:'Never',automountServiceAccountToken:false,
    securityContext:{runAsNonRoot:true,runAsUser:107,runAsGroup:107,fsGroup:107,seccompProfile:{type:'RuntimeDefault'}},
    containers:[{name:'restore',image,command:['/bin/sh','-c',backupRestoreScript],env,terminationMessagePolicy:'FallbackToLogsOnError',
     securityContext:{allowPrivilegeEscalation:false,readOnlyRootFilesystem:true,capabilities:{drop:['ALL']}},
     volumeMounts:[{name:'backup',mountPath:'/backup',readOnly:true},{name:'restored',mountPath:'/restored'},{name:'scratch',mountPath:'/scratch'}]}],
    volumes:[{name:'backup',persistentVolumeClaim:{claimName:backup.pvc,readOnly:true}},{name:'restored',persistentVolumeClaim:{claimName:target}},{name:'scratch',emptyDir:{}}],
   }}}}
  dialog.close()
  try{await compare({resource:'jobs',action:'create',namespace:b.namespace,name,yaml:JSON.stringify(manifest)})}
  catch(err){if(g===generation&&!document.querySelector('dialog[open]')){error.textContent=err.message;dialog.showModal()}}
 }
}
$('#backupRestoreClose').onclick=()=>$('#backupRestore').close()

async function openBackupDetails(b,g){
 const data=await api({...b,action:'read',id:'backup-details'})
 if(g!==generation)return
 const backup=data.backup
 if(!backup)throw Error('백업 상태를 읽을 수 없습니다.')
 $('#backupDetailsName').textContent=[b.namespace,b.name,backup.phase].filter(Boolean).join(' / ')
 const list=$('#backupDetailsData')
 list.replaceChildren()
 const hasRestorableVolume=backup.volumes.some(item=>restorableBackupVolume(backup,item))
 const complete=backup.conditions.some(item=>item.type==='Complete'&&item.status==='True')
 let restoreStatus=''
 if(backup.filesPruned)restoreStatus='보존 정책에 따라 삭제된 백업 파일입니다.'
 else if(backup.filesRetiring)restoreStatus='보존 정책에 따라 정리 중인 백업입니다.'
 else if(!complete)restoreStatus='백업 완료 후 디스크를 복원할 수 있습니다.'
 else if(backup.mode!=='Push'||!backup.pvc||!backup.checkpoint)restoreStatus='복원에 필요한 백업 PVC 또는 체크포인트를 사용할 수 없습니다.'
 else if(!hasRestorableVolume){
  restoreStatus=backup.sourceKind==='VirtualMachineBackupTracker'&&backup.volumes.some(item=>item.type==='Full')
   ?'추적기로 생성한 백업의 원본 VM 경로가 확인되어야 복원할 수 있습니다.'
   :'이 백업을 복원하려면 원본 전체 백업과 증분 체인이 필요합니다.'
 }
 const rows=[
  ['디스크 복원',restoreStatus],
  [backup.sourceKind==='VirtualMachineBackupTracker'?'백업 추적기':'원본',backup.source],['전송 방식',backup.mode],['대상 PVC',backup.pvc],['체크포인트',backup.checkpoint],
  ['시작 시각',backup.started&&new Date(backup.started).toLocaleString('ko-KR')],
  ['백업 파일',backup.filesPruned?'보존 정책에 따라 삭제됨':''],
  ['포함된 볼륨',backup.volumes.map(item=>[item.name,item.type].filter(Boolean).join(' · ')).join(', ')],
  ...backup.conditions.map(item=>[item.type,[item.status,item.reason,item.time&&new Date(item.time).toLocaleString('ko-KR')].filter(Boolean).join(' · ')]),
 ]
 for(const [label,value] of rows){
  if(!value)continue
  const term=document.createElement('dt'),description=document.createElement('dd')
  term.textContent=label
  description.textContent=value
  list.append(term,description)
 }
 const jobs=data.restoreJobs
 $('#backupHistory').hidden=!jobs
 if(jobs){
  $('#backupHistoryStatus').textContent=jobs.status===200&&!jobs.items.length?'등록된 복원 작업이 없습니다.':watchStatus(jobs)
  const history=$('#backupHistoryList')
  history.replaceChildren()
  for(const job of jobs.items){
   const row=document.createElement('li')
   row.textContent=[job.name,job.phase,(job.finished||job.created)&&new Date(job.finished||job.created).toLocaleString('ko-KR')].filter(Boolean).join(' · ')
   row.append(button('작업 로그',()=>openRunPods({resource:'jobs',namespace:b.namespace,name:job.name},g,$('#backupDetails'))))
   history.append(row)
  }
 }
 $('#backupHistoryRefresh').onclick=run(()=>openBackupDetails(b,g))
 const restore=$('#backupRestoreOpen')
 restore.hidden=Boolean(restoreStatus)
 restore.onclick=()=>{$('#backupDetails').close();restoreBackup(b,g,backup)}
 if(!$('#backupDetails').open)$('#backupDetails').showModal()
}
$('#backupDetailsClose').onclick=()=>$('#backupDetails').close()
const migrationDialog=$('#migrationDetails')
$('#migrationDetailsClose').onclick=()=>migrationDialog.close()
function openMigrationDetails(b,g){
 const target=$('#migrationDetailsName'),list=$('#migrationDetailsData')
 const status=$('#migrationDetailsStatus'),refresh=$('#migrationDetailsRefresh')
 target.textContent=b.namespace+' / '+b.name
 let controller
 migrationDialog.onclose=()=>controller?.abort()
 async function load(){
  controller?.abort()
  const {signal}=controller=new AbortController()
  refresh.disabled=true
  status.textContent='마이그레이션 상태 조회 중…'
  try{
   const {migration}=await api({...b,action:'read',id:'migration-details'},signal)
   if(signal.aborted||g!==generation||!migrationDialog.open)return
   if(!migration)throw Error('이 서버에서 마이그레이션 상세 상태를 제공하지 않습니다.')
   const rows=[
    ['VM 인스턴스',migration.vmi],['상태',migration.phase],['출발 노드',migration.sourceNode],
    ['대상 노드',migration.targetNode],['시작 시각',migration.started&&new Date(migration.started).toLocaleString('ko-KR')],
    ['종료 시각',migration.finished&&new Date(migration.finished).toLocaleString('ko-KR')],
    ['실패 사유',migration.failureReason],
    ...migration.conditions.map(item=>[item.type,[item.status,item.reason,item.message].filter(Boolean).join(' · ')]),
   ]
   list.replaceChildren()
   for(const [label,value] of rows){
    if(!value)continue
    const term=document.createElement('dt'),description=document.createElement('dd')
    term.textContent=label;description.textContent=value
    list.append(term,description)
   }
   status.textContent=''
  }catch(error){
   if(!signal.aborted&&migrationDialog.open)status.textContent=error.message
  }finally{
   if(!signal.aborted)refresh.disabled=false
  }
 }
 list.replaceChildren()
 refresh.onclick=load
 migrationDialog.showModal()
 return load()
}


function newVMSchedule(b,g,backup){
 const dialog=$('#newVMSchedule'),form=$('#newVMScheduleForm'),error=$('#newVMScheduleError')
 const {name,cron,zone,image,pullSecret,keep,keepDays,pvc,suspended,incremental,tracker,fullEvery}=form.elements
 form.reset()
 name.value=b.name.slice(0,40).replace(/[^a-z0-9-]/g,'-')+(backup?'-backup':'-snapshot')
 if(backup)keep.value='0'
 $('#backupRetentionNote').hidden=!backup
 pvc.disabled=pvc.closest('label').hidden=!backup
 error.textContent=''
 $('#newVMScheduleTitle').textContent=backup?'백업 일정 등록':'스냅샷 일정 등록'
 $('#newVMScheduleSource').textContent=b.namespace+' / '+b.name
 const trackerStatus=$('#backupTrackerStatus')
 const trackerLabel=tracker.closest('label')
 let trackerRequest=0
 dialog.onclose=()=>{trackerRequest++}
 incremental.closest('label').hidden=!backup
 tracker.disabled=fullEvery.disabled=true
 trackerLabel.hidden=trackerStatus.hidden=fullEvery.closest('label').hidden=true
 keep.disabled=keepDays.disabled=false
 incremental.onchange=async()=>{
  const request=++trackerRequest,enabled=incremental.checked
  trackerLabel.hidden=trackerStatus.hidden=fullEvery.closest('label').hidden=!enabled
  fullEvery.disabled=!enabled
  tracker.disabled=true
  tracker.replaceChildren()
  if(!enabled)return
  trackerStatus.textContent='추적기 조회 중…'
  try{
   const result=await api({action:'snapshotschedules',id:'backuptrackers',namespace:b.namespace,name:b.name})
   if(request!==trackerRequest||g!==generation||!dialog.open)return
   tracker.replaceChildren(...result.items.map(item=>new Option(item.name,item.name)))
   tracker.disabled=!tracker.options.length
   trackerStatus.textContent=(tracker.disabled?'이 VM의 백업 추적기를 찾을 수 없습니다.':'보존할 복원 지점에 필요한 부모 백업도 함께 보관합니다.')+(result.partial?' 일부 결과만 표시합니다.':'')
  }catch(err){
   if(request===trackerRequest&&g===generation&&dialog.open)trackerStatus.textContent=err.message
  }
 }
 dialog.showModal()
 form.onsubmit=async event=>{
  event.preventDefault()
  if(g!==generation)return dialog.close()
  const release=name.value.trim(),workerImage=image.value.trim(),secret=pullSecret.value.trim()
  const schedule=cron.value.trim(),timeZone=zone.value.trim(),claim=pvc.value.trim()
  if(!valid(release)||!schedule||!timeZone||!workerImage||/\s/.test(workerImage)||(secret&&!valid(secret))||(backup&&!valid(claim))){
   error.textContent='이름, 실행 일정, 이미지 및 Secret 또는 PVC 참조를 확인하세요.'
   return
  }
  const tracked=backup&&incremental.checked
  if(tracked&&(tracker.disabled||!tracker.value)){
   error.textContent='이 VM의 백업 추적기를 선택하세요.'
   return
  }
  const row={name:release,vm:b.name,schedule,timeZone,suspend:suspended.checked}
  const values={
   image:workerImage,
   registry:{pullSecret:secret},
   snapshotSchedules:backup?[]:[{...row,keep:keep.valueAsNumber,keepDays:keepDays.valueAsNumber}],
   backupSchedules:backup?[{...row,pvc:claim,...(tracked?{tracker:tracker.value,fullEvery:fullEvery.valueAsNumber}:{}),...(keep.valueAsNumber>0?{keep:keep.valueAsNumber}:{}),...(keepDays.valueAsNumber>0?{keepDays:keepDays.valueAsNumber}:{})}]:[],
  }
  dialog.close()
  try{await compare({chart:'vm-schedule',action:'install',namespace:b.namespace,name:release,values:JSON.stringify(values)})}
  catch(err){if(g===generation&&!document.querySelector('dialog[open]')){error.textContent=err.message;dialog.showModal()}}
 }
}
$('#newVMScheduleClose').onclick=()=>$('#newVMSchedule').close()

async function manageVMSchedule(b,g,backup=false){
 const data=await api({action:'snapshotschedules',namespace:b.namespace,name:b.name,...(backup?{id:'backup'}:{})})
 if(g!==generation)return
 const dialog=$('#snapshotSchedule'),form=$('#snapshotScheduleForm')
 const select=form.elements.scheduleName,submit=form.querySelector('[type=submit]'),info=$('#snapshotScheduleInfo')
 let load=0
 form.reset()
 const label=backup?'백업':'스냅샷'
 $('#snapshotScheduleTitle').textContent='VM '+label+' 일정'
 form.elements.keep.closest('label').hidden=backup
 form.elements.keepDays.closest('label').hidden=backup
 select.replaceChildren(...data.items.map(item=>new Option(item.name,item.name)))
 select.disabled=!data.items.length
 submit.disabled=true
 form.elements.cron.disabled=form.elements.zone.disabled=form.elements.keep.disabled=form.elements.keepDays.disabled=form.elements.suspended.disabled=true
 info.textContent=data.items.length?'일정 선택 · Helm 업그레이드에서 동일 값을 유지하세요.':'이 VM에 연결된 '+label+' 일정이 없습니다.'
 if(data.partial)info.textContent+=' · 일부 결과'
 $('#snapshotScheduleNew').onclick=()=>{dialog.close();newVMSchedule(b,g,backup)}
 dialog.showModal()
 async function selectSchedule(){
  const revision=++load,name=select.value
  submit.disabled=true
  form.elements.cron.disabled=form.elements.zone.disabled=form.elements.keep.disabled=form.elements.keepDays.disabled=form.elements.suspended.disabled=true
  const target={resource:'cronjobs',namespace:b.namespace,name}
  const result=await api({...target,action:'read',id:'form'})
  if(g!==generation||revision!==load||!dialog.open)return
  const doc=result.manifest,spec=doc?.spec
  const container=spec?.jobTemplate?.spec?.template?.spec?.containers?.find(item=>item.command?.join(' ')=='/usr/local/bin/ki2-api snapshot-job')
  const retention=container?.env?.find(item=>item.name==='KI2_SNAPSHOT_KEEP')
  const retentionDays=container?.env?.find(item=>item.name==='KI2_SNAPSHOT_KEEP_DAYS')
  const pvc=container?.env?.find(item=>item.name==='KI2_BACKUP_PVC')?.value
  const tracker=container?.env?.find(item=>item.name==='KI2_BACKUP_TRACKER')?.value
  if(!retention||!!pvc!==backup||doc.metadata.annotations?.['ki2console.io/source-vm']!==b.name){
   info.textContent='선택한 CronJob의 VM과 '+label+' 설정을 확인할 수 없습니다.'
   return
  }
  const backupMount=container.volumeMounts?.some(volume=>volume.mountPath==='/backup-retention')===true
  if(backup){form.elements.keep.closest('label').hidden=!backupMount;form.elements.keepDays.closest('label').hidden=!backupMount}
  const canEdit=result.access===200,canRetain=backup?backupMount:Number(retention.value)>0||Number(retentionDays?.value)>0
  const latest=data.items.find(item=>item.name===name)?.lastSuccessfulTime
  info.textContent=(latest?'최근 성공 · '+new Date(latest).toLocaleString('ko-KR'):'성공한 일정 실행 기록 없음')+
   (pvc?' · 대상 PVC '+pvc:'')+(tracker?' · 추적기 '+tracker:'')+(canEdit?' · Helm 업그레이드에서 동일 값을 유지하세요.':' · 읽기 전용')
  form.elements.cron.value=spec.schedule
  form.elements.zone.value=spec.timeZone||'Etc/UTC'
  form.elements.suspended.checked=spec.suspend===true
  form.elements.keep.value=retention.value
  form.elements.keepDays.value=retentionDays?.value||'0'
  form.elements.cron.disabled=form.elements.zone.disabled=form.elements.suspended.disabled=!canEdit
  form.elements.keep.disabled=!canEdit||!canRetain
  form.elements.keepDays.disabled=!canEdit||!canRetain||!retentionDays
  submit.disabled=!canEdit
  form.onsubmit=async event=>{
   event.preventDefault()
   if(g!==generation||revision!==load||submit.disabled)return
   spec.schedule=form.elements.cron.value.trim()
   spec.timeZone=form.elements.zone.value.trim()
   spec.suspend=form.elements.suspended.checked
   if(canRetain){
    retention.value=form.elements.keep.value
    if(retentionDays)retentionDays.value=form.elements.keepDays.value
   }
   dialog.close()
   try{await compare({...target,action:'update',yaml:JSON.stringify(doc)})}
   catch(error){if(g===generation&&!document.querySelector('dialog[open]')){info.textContent=error.message;dialog.showModal()}}
  }
 }
 select.onchange=run(selectSchedule)
 if(select.value)await selectSchedule()
}
$('#snapshotScheduleClose').onclick=()=>$('#snapshotSchedule').close()

const vmJobs={
 backup:{kind:'VirtualMachineBackup',group:'backup.kubevirt.io',label:'VM 백업',note:'같은 네임스페이스의 전용 PVC에 전체 백업을 요청합니다. 기존 백업 데이터가 없는 저장소를 선택하세요.'},
 clone:{kind:'VirtualMachineClone',group:'clone.kubevirt.io',label:'VM 복제',note:'같은 네임스페이스에 새 VM을 생성합니다. 원본 VM과 다른 대상 이름을 지정하세요.'},
 snapshot:{kind:'VirtualMachineSnapshot',group:'snapshot.kubevirt.io',label:'스냅샷 생성',note:'스냅샷의 준비 상태와 포함된 볼륨을 확인한 뒤 복원하세요.'},
 migrate:{kind:'VirtualMachineInstanceMigration',group:'kubevirt.io',label:'라이브 마이그레이션',note:'실행 중인 VM 인스턴스의 이동을 요청합니다. 대상 노드는 클러스터가 선택합니다.'},
 restore:{kind:'VirtualMachineRestore',group:'snapshot.kubevirt.io',label:'스냅샷 복원',note:'같은 네임스페이스의 정지된 VM에 복원합니다. 대상 VM과 스냅샷 이름을 확인하세요.'}
}
function vmJobButton(type,b){
 const job=vmJobs[type]
 return button(job.label,()=>discoverResource(job.group,job.kind,async item=>{
  const dialog=$('#vmActionDialog'),form=$('#vmActionForm')
  form.reset()
  $('#vmActionTitle').textContent=job.label
  $('#vmActionSource').textContent=[b.namespace,b.name].join(' / ')
  const isBackup=type==='backup',g=generation
  const sourceClaims=new Set()
  $('#vmBackupOptions').hidden=!isBackup
  $('#vmBackupClaims').replaceChildren()
  form.elements.target.removeAttribute('list')
  $('#vmActionNote').textContent=job.note
  if(isBackup){
   const [vm,claims]=await Promise.allSettled([
    api({...b,action:'read'}),
    getList('persistentvolumeclaims',b.namespace),
   ])
   if(g!==generation)return
   if(vm.status==='rejected')throw vm.reason
   for(const volume of vm.value.vmObject?.spec?.template?.spec?.volumes||[]){
    const name=volume.persistentVolumeClaim?.claimName||volume.dataVolume?.name
    if(name)sourceClaims.add(name)
   }
   $('#vmActionNote').textContent=job.note+' 변경 블록 추적 · '+(vm.value.backupTracking||'확인되지 않음')
   if(claims.status==='fulfilled'){
    for(const claim of claims.value.items){
     if(!sourceClaims.has(claim.name))$('#vmBackupClaims').append(new Option(claim.name))
    }
    form.elements.target.setAttribute('list','vmBackupClaims')
   }
  }
  $('#vmActionError').textContent=''
  const needsTarget=type==='restore'||type==='clone'||type==='backup'
  $('#vmTargetLabel').textContent=type==='backup'?'백업 저장 PVC 이름':type==='clone'?'복제 대상 VM 이름':'복원 대상 VM 이름'
  $('#vmRestoreTarget').hidden=!needsTarget
  form.elements.target.required=needsTarget
  form.elements.job.value=b.name.slice(0,40)+'-'+type+'-'+Date.now().toString(36)
  dialog.showModal()
  form.onsubmit=async e=>{
   e.preventDefault()
   if(form.querySelector('[type=submit]').disabled)return
   const name=form.elements.job.value.trim(),target=form.elements.target.value.trim()
   if(!valid(name)||(needsTarget&&!valid(target))||(type==='clone'&&target===b.name)){$('#vmActionError').textContent='이름을 확인하세요.';return}
   if(isBackup&&sourceClaims.has(target)){$('#vmActionError').textContent='원본 디스크와 다른 PVC를 선택하세요.';return}
   const ref={apiGroup:'kubevirt.io',kind:'VirtualMachine',name:type==='restore'?target:b.name}
   const spec=type==='backup'?{source:ref,mode:'Push',pvcName:target,forceFullBackup:true,...(form.elements.skipQuiesce.checked?{skipQuiesce:true}:{})}:type==='snapshot'?{source:ref}:type==='restore'?{target:ref,virtualMachineSnapshotName:b.name}:type==='clone'?{source:ref,target:{...ref,name:target}}:{vmiName:b.name}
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

const rbacKinds=new Set(['Role','ClusterRole','RoleBinding','ClusterRoleBinding'])
const extensionFormKinds=new Set([...rbacKinds,'PrometheusRule','AlertmanagerConfig','EventListener','VolumeSnapshot','VolumeSnapshotClass','HelmRepository','HelmRelease'])
function rbacFormFields(fields,manifest,readonly){
 if(!rbacKinds.has(manifest.kind))return null
 const binding=manifest.kind.endsWith('Binding')
 const key=binding?'subjects':'rules'
 const box=document.createElement('fieldset'),title=document.createElement('legend')
 title.textContent=binding?'권한을 부여할 대상':'권한 규칙'
 box.append(title);fields.append(box)
 const rows=new Map()
 const add=(rule={})=>{
  const line=document.createElement('div');line.className='pairRow'
  const inputs=new Map()
  const labels=binding?{kind:'대상 종류',name:'대상 이름',namespace:'서비스 계정 네임스페이스'}:{apiGroups:'API 그룹',resources:'자원',verbs:'동작',resourceNames:'자원 이름',nonResourceURLs:'비자원 URL'}
  if(binding&&passwordMode&&!readonly){
   const pick=document.createElement('select')
   pick.setAttribute('aria-label','로컬 사용자 또는 그룹')
   pick.add(new Option('직접 입력',''))
   fetch('./accounts',{cache:'no-store'}).then(async res=>{
    if(!res.ok)return
    const data=await res.json()
    for(const [name,subject] of Object.entries(data.subjects))pick.add(new Option('사용자 · '+name,subject))
    for(const g of data.groups)pick.add(new Option('그룹 · '+g.Name,g.Subject))
    pick.onchange=()=>{
     if(!pick.value)return
     inputs.get('kind').value=pick.value.includes(':group:')?'Group':'User'
     inputs.get('name').value=pick.value;inputs.get('namespace').value=''
     inputs.get('kind').dispatchEvent(new Event('change',{bubbles:true}))
     inputs.get('name').dispatchEvent(new Event('input',{bubbles:true}))
    }
    line.prepend(pick)
   }).catch(()=>{})
  }
  for(const [field,label] of Object.entries(labels)){
   const wrap=document.createElement('label'),control=document.createElement(binding&&field==='kind'?'select':'input')
   wrap.textContent=label
   if(control.tagName==='SELECT'){
    control.setAttribute('aria-label',label)
    for(const type of ['User','Group','ServiceAccount'])control.add(new Option(type,type))
   }
   control.value=binding?(rule[field]??(field==='kind'?'User':'')):(rule[field]||[]).map(v=>v===''?'core':v).join(', ')
   if(!binding)control.placeholder=field==='apiGroups'?'core, apps':'쉼표로 구분'
   control.disabled=readonly;wrap.append(control);line.append(wrap);inputs.set(field,control)
  }
  const remove=button('제거',()=>{rows.delete(line);line.remove()})
  remove.type='button';remove.disabled=readonly;line.append(remove)
  box.insertBefore(line,plus);rows.set(line,{rule,inputs})
 }
 const plus=button(binding?'＋ 대상 추가':'＋ 규칙 추가',()=>add())
 plus.type='button';plus.disabled=readonly;box.append(plus)
 for(const rule of manifest[key]||[])add(rule)
 return {key,read(){
  return [...rows.values()].map(({rule,inputs})=>{
   const result=structuredClone(rule)
   for(const [field,control] of inputs){
    const v=control.value.trim()
    if(!v){delete result[field];continue}
    result[field]=binding?v:v.split(',').map(x=>x.trim()).filter(Boolean).map(x=>field==='apiGroups'&&x==='core'?'':x)
   }
   if(binding){
    if(!result.name||result.kind==='ServiceAccount'&&!valid(result.namespace||manifest.metadata.namespace||''))throw Error('권한 대상의 이름과 서비스 계정 네임스페이스를 확인하세요.')
    if(result.kind==='ServiceAccount'){result.namespace??=manifest.metadata.namespace;delete result.apiGroup}
    else{delete result.namespace;result.apiGroup='rbac.authorization.k8s.io'}
   }else if(!result.verbs?.length||!result.resources?.length&&!result.nonResourceURLs?.length)throw Error('규칙의 자원 또는 비자원 URL과 동작을 입력하세요.')
   return result
  })
 }}
}
function ingressRulesInput(fields,initial,readonly){
 const box=document.createElement('fieldset'),legend=document.createElement('legend')
 legend.textContent='Ingress 규칙';box.append(legend);fields.append(box)
 const rules=new Map()
 const input=(parent,label,value,options)=>{
  const wrap=document.createElement('label'),control=document.createElement(options?'select':'input')
  wrap.textContent=label
  if(options)for(const option of options)control.add(new Option(option,option))
  control.value=value??''
  control.disabled=readonly
  wrap.append(control);parent.append(wrap)
  return control
 }
 const addButton=(label,action)=>{
  const control=button(label,action);control.type='button';control.disabled=readonly
  return control
 }
 function addRule(source){
  const group=document.createElement('fieldset'),title=document.createElement('legend')
  title.textContent='호스트 규칙';group.append(title)
  const host=input(group,'호스트',source.host)
  host.placeholder='비우면 모든 호스트'
  const paths=new Map()
  function addPath(original){
   const line=document.createElement('div');line.className='pairRow'
   const path=input(line,'경로',original.path??'/')
   const type=input(line,'경로 유형',original.pathType??'Prefix',['Prefix','Exact','ImplementationSpecific'])
   const service=input(line,'대상 Service',original.backend?.service?.name)
   const port=input(line,'Service 포트',original.backend?.service?.port?.number??original.backend?.service?.port?.name)
   service.required=port.required=true
   line.append(addButton('경로 제거',()=>{paths.delete(line);line.remove()}))
   group.insertBefore(line,addPathButton)
   paths.set(line,{original,path,type,service,port})
  }
  const addPathButton=addButton('＋ 경로 추가',()=>addPath({}))
  group.append(addPathButton,addButton('호스트 제거',()=>{rules.delete(group);group.remove()}))
  box.insertBefore(group,addHostButton)
  rules.set(group,{source,host,paths})
  for(const entry of source.http?.paths||[])addPath(entry)
  if(!source.http?.paths?.length)addPath({})
 }
 const addHostButton=addButton('＋ 호스트 추가',()=>addRule({}))
 box.append(addHostButton)
 for(const source of initial)addRule(source)
 return ()=>{
  const result=[]
  for(const {source,host,paths} of rules.values()){
   if(!paths.size)throw Error('호스트 규칙에 경로를 하나 이상 추가하세요.')
   const rule=structuredClone(source)
   if(host.value.trim())rule.host=host.value.trim()
   else delete rule.host
   rule.http={...rule.http,paths:[]}
   for(const {original,path,type,service,port} of paths.values()){
    const name=service.value.trim(),value=port.value.trim(),urlPath=path.value.trim()
    if(!valid(name)||!value||type.value!=='ImplementationSpecific'&&!urlPath.startsWith('/')){
     throw Error('경로와 Service 이름·포트를 확인하세요.')
    }
    const isNumber=/^\d+$/.test(value)
    if(isNumber&&(Number(value)<1||Number(value)>65535))throw Error('Service 포트는 1~65535여야 합니다.')
    const entry=structuredClone(original)
    entry.path=urlPath
    entry.pathType=type.value
    entry.backend={...entry.backend,service:{...entry.backend?.service,name,port:isNumber?{number:Number(value)}:{name:value}}}
    rule.http.paths.push(entry)
   }
   result.push(rule)
  }
  return result
 }
}
function schedulingInputs(fields,spec,path,readonly){
 const box=document.createElement('fieldset'),legend=document.createElement('legend')
 legend.textContent='고급 배치 조건'
 box.append(legend);fields.append(box)
 const entries=[
  ['affinity','Affinity','object'],
  ['tolerations','Tolerations','array'],
 ].map(([key,title,format])=>{
  const label=document.createElement('label'),input=document.createElement('textarea')
  label.textContent=title+' · JSON'
  input.rows=4
  input.disabled=readonly
  input.placeholder=format==='array'?'[]':'{}'
  input.value=spec[key]===undefined?'':JSON.stringify(spec[key],null,2)
  label.append(input);box.append(label)
  return {key,input,format}
 })
 return {
  owns:entries.map(({key})=>path+'.'+key),
  apply(doc){
   const target=path.split('.').reduce((value,key)=>value[key],doc)
   for(const {key,input,format} of entries){
    const text=input.value.trim()
    if(!text){delete target[key];continue}
    let value
    try{value=JSON.parse(text)}catch{input.focus();throw Error(key+'의 JSON 형식을 확인하세요.')}
    const validFormat=format==='array'?Array.isArray(value):value!==null&&typeof value==='object'&&!Array.isArray(value)
    if(!validFormat){input.focus();throw Error(key+'에는 JSON '+(format==='array'?'배열':'객체')+'을 입력하세요.')}
    target[key]=value
   }
  },
 }
}
function gitPushInputs(fields,manifest,readonly){
 const base='spec.triggers.0.interceptors.'
 const triggers=manifest.spec?.triggers
 if(triggers?.length!==1)return null
 const interceptors=triggers[0].interceptors
 if(interceptors?.length!==2)return null
 const github=interceptors.findIndex(item=>item.ref?.name==='github')
 const cel=interceptors.findIndex(item=>item.ref?.name==='cel')
 if(github<0||cel<0)return null
 const gitParams=interceptors[github].params||[],celParams=interceptors[cel].params||[]
 const secretIndex=gitParams.findIndex(param=>param.name==='secretRef')
 const filterIndex=celParams.findIndex(param=>param.name==='filter')
 const secret=gitParams[secretIndex]?.value,filter=celParams[filterIndex]?.value
 const suffix=" && (!has(body.deleted) || body.deleted == false) && has(body.after) && body.after.matches('^[0-9a-f]{40}([0-9a-f]{24})?$') && !body.after.matches('^0+$')"
 if(!secret?.secretName||!secret.secretKey||typeof filter!=='string'||!filter.endsWith(suffix))return null
 const prefix=filter.slice(0,-suffix.length)
 const match=/^(?:body\.repository\.full_name == "([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)" && )?body\.ref == (?:'refs\/heads\/([^']+)'|"refs\/heads\/([^"]+)")$/.exec(prefix)
 if(!match)return null
 const group=document.createElement('fieldset'),legend=document.createElement('legend')
 legend.textContent='Git push 웹훅';group.append(legend);fields.append(group)
 function input(title,value,required=true){
  const label=document.createElement('label'),el=document.createElement('input')
  label.textContent=title;el.value=value;el.required=required;el.disabled=readonly
  label.append(el);group.append(label)
  return el
 }
 const branch=input('브랜치',match[2]||match[3])
 const repo=input('저장소 소유자/이름 (선택)',match[1]||'',false)
 const name=input('웹훅 Secret 이름',secret.secretName)
 const key=input('웹훅 Secret 키',secret.secretKey)
 return {
  owns:[base+github+'.params.'+secretIndex+'.value',base+cel+'.params.'+filterIndex+'.value'],
  apply(doc){
   const ref=branch.value.trim(),repository=repo.value.trim(),secretName=name.value.trim(),secretKey=key.value.trim()
   if(!/^[a-zA-Z0-9][a-zA-Z0-9_.\/-]{0,127}$/.test(ref)||ref.includes('..')||ref.split('/').some(part=>!part||part.startsWith('.')||part.endsWith('.lock'))||ref.endsWith('.'))throw Error('브랜치 이름을 확인하세요.')
   if(repository&&!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository))throw Error('저장소를 소유자/이름 형식으로 입력하세요.')
   if(secretName.length>253||!secretName.split('.').every(valid)||!/^[-._a-zA-Z0-9]+$/.test(secretKey))throw Error('웹훅 Secret 이름과 키를 확인하세요.')
   const items=doc.spec.triggers[0].interceptors
   Object.assign(items[github].params[secretIndex].value,{secretName,secretKey})
   const repositoryFilter=repository?'body.repository.full_name == '+JSON.stringify(repository)+' && ':''
   items[cel].params[filterIndex].value=repositoryFilter+'body.ref == '+JSON.stringify('refs/heads/'+ref)+suffix
  },
 }
}
function resourceForm(b,m,phase='',access,repository){
 const readonly=access!==undefined&&access!==200
 const dialog=$('#resourceForm'),form=$('#resourceInputs'),fields=$('#resourceFields'),error=$('#resourceError')
 const creating=b.action==='create',g=generation
 if(m.kind==='Node'&&!m.spec)m={...m,spec:{}}
 $('#resourceTitle').textContent=m.kind+' · '+(creating?'생성':b.name)
 $('#resourceInfo').textContent=[b.namespace||'클러스터 범위',phase,m.apiVersion,m.metadata.resourceVersion&&'버전 '+m.metadata.resourceVersion].filter(Boolean).join(' / ')
 const eventPanel=$('#resourceEvents'),eventStatus=$('#resourceEventStatus'),eventList=$('#resourceEventList')
 eventPanel.hidden=creating
 eventPanel.open=false
 eventList.replaceChildren()
 const usage=$('#resourceUsage')
 const metricType=({Pod:'pods',Node:'nodes'})[m.kind]
 usage.hidden=!metricType
 usage.textContent=''
 eventStatus.textContent=''
 eventPanel.ontoggle=async()=>{
  if(!eventPanel.open||eventPanel.hidden)return
  const load=eventPanel.ontoggle
  const current=()=>eventPanel.ontoggle===load&&dialog.open&&g===generation
  eventStatus.textContent='이벤트 조회 중…'
  eventList.replaceChildren()
  try{
   const data=await api({action:'monitor',namespace:b.namespace||'',eventuid:m.metadata.uid||''})
   if(!current())return
   if(metricType){
    const metrics=data[metricType]
    const sample=metrics?.items?.find(item=>item.name===b.name&&(!b.namespace||item.namespace===b.namespace))
    usage.textContent=sample?'CPU '+(sample.cpu??'—')+' m · 메모리 '+(sample.memory??'—')+' MiB':metrics?.status===200?'이 자원의 사용량이 수집되지 않았습니다.':watchStatus(metrics)
   }
   if(data.events.status!==200){eventStatus.textContent=watchStatus(data.events);return}
   const events=data.events.items.filter(event=>event.name===b.name&&event.kind===m.kind&&
    (b.namespace?event.namespace===b.namespace:!event.targetNamespace)&&
    (!event.uid||!m.metadata.uid||event.uid===m.metadata.uid))
   for(const event of events.slice(0,20)){
    const li=document.createElement('li')
    li.textContent=[event.type,event.reason,event.count+'회',event.time&&new Date(event.time).toLocaleString('ko-KR')].filter(Boolean).join(' · ')
    eventList.append(li)
   }
   eventStatus.textContent=(events.length?events.length+'건':'조회 범위에 기록된 이벤트가 없습니다.')+(data.events.partial?' · 일부 이벤트만 조회됨':'')
  }catch(error){if(current())eventStatus.textContent=error.message}
 }
 fields.replaceChildren();error.textContent=''
 const inputs=[]
 function field(path,value,disabled=false){
  const label=document.createElement('label'),large=typeof value==='string'&&(value.includes('\n')||value.length>100)
  const input=document.createElement(large?'textarea':'input')
  label.textContent=path.join('.')
  input.style.width='100%';input.disabled=disabled||readonly
  input.type=typeof value==='boolean'?'checkbox':typeof value==='number'?'number':'text'
  if(input.type==='checkbox')input.checked=value
  else input.value=String(value)
  if(input.type==='number')input.step='any'
  if(typeof value==='number'||path.join('.')==='metadata.name')input.required=true
  label.append(input);fields.append(label);inputs.push({path,input,value})
 }
 function walk(v,path){
  if(m.kind==='Node'&&path.join('.')==='spec.unschedulable')return
  if(m.kind==='HelmRepository'&&path.join('.')==='spec.secretRef')return
  if(b.id==='snapshot-restore'&&path.join('.')==='spec.dataSource')return
  if(v===null||inputs.length>=150||lists.some(x=>x.path===path.join('.'))||maps.some(x=>x.path.join('.')===path.join('.')))return
  if(typeof v!=='object'){field(path,v,!creating&&rbacKinds.has(m.kind)&&path[0]==='roleRef');return}
  for(const [k,x] of Object.entries(v))walk(x,[...path,k])
 }
 const maps=[]
 function pairs(title,path,source={}){
  const box=document.createElement('fieldset'),legend=document.createElement('legend'),rows=document.createElement('div')
  legend.textContent=title;box.append(legend,rows);fields.append(box)
  const add=(key='',val='')=>{
   const row=document.createElement('div'),k=document.createElement('input'),v=document.createElement('textarea')
   row.className='pairRow';k.value=key;k.placeholder='키';k.required=true;k.disabled=readonly
   v.value=val;v.rows=2;v.placeholder='값';v.disabled=readonly
   k.setAttribute('aria-label',title+' 키');v.setAttribute('aria-label',title+' 값')
   const remove=button('제거',()=>row.remove());remove.type='button'
   row.append(k,v,remove);rows.append(row)
  }
  for(const [k,v] of Object.entries(source))add(k,v)
  const plus=button('＋ '+title+' 추가',()=>{add();rows.lastChild.firstChild.focus()})
  plus.type='button';box.append(plus);maps.push({path,rows,title,source})
 }
 const lists=[]
 function repeated(title,path,items,defaults){
  const box=document.createElement('fieldset'),legend=document.createElement('legend'),rows=document.createElement('div')
  legend.textContent=title;box.append(legend,rows);fields.append(box)
  const records=new Map()
  function add(source){
   const row=document.createElement('div');row.className='pairRow'
   const values=[]
   for(const [key,initial] of Object.entries(defaults)){
    const label=document.createElement('label'),input=document.createElement(key==='effect'?'select':'input')
    if(key==='effect')for(const effect of ['NoSchedule','PreferNoSchedule','NoExecute'])input.add(new Option(effect,effect))
    label.textContent=key==='effect'?'적용 방식':key;input.value=source[key]??(key==='effect'?'NoSchedule':'');input.disabled=readonly
    input.placeholder=String(initial);input.required=key==='port'||key==='effect'||key==='key'||title==='컨테이너'
    if(key==='port'){input.type='number';input.min=1;input.max=65535}
    label.append(input);row.append(label);values.push({key,input})
   }
   const remove=button('제거',()=>{row.remove();records.delete(row)});remove.type='button'
   row.append(remove);rows.append(row);records.set(row,{source,values})
  }
  for(const item of items)add(item)
  const plus=button('＋ '+title+' 추가',()=>{add({});rows.lastChild.querySelector('input').focus()})
  plus.type='button';box.append(plus);lists.push({path,records,title})
 }
 field(['metadata','name'],m.metadata.name||'',!creating)
 if(m.kind==='Node'){
  field(['spec','unschedulable'],m.spec.unschedulable===true)
  repeated('노드 taint','spec.taints',m.spec.taints||[],{key:'maintenance',value:'true',effect:'NoSchedule'})
  const hint=document.createElement('small');hint.textContent='spec.unschedulable을 켜면 새 Pod 배치를 차단합니다. NoExecute taint는 기존 Pod를 퇴거시킬 수 있습니다.';fields.append(hint)
 }
 const podPath=({Pod:'spec',Deployment:'spec.template.spec',StatefulSet:'spec.template.spec',DaemonSet:'spec.template.spec',ReplicaSet:'spec.template.spec',Job:'spec.template.spec',CronJob:'spec.jobTemplate.spec.template.spec'})[m.kind]
 const podSpec=podPath?.split('.').reduce((o,key)=>o?.[key],m)
 const scheduling=podSpec?schedulingInputs(fields,podSpec,podPath,readonly):null
 if(scheduling)for(const path of scheduling.owns)lists.push({path,skip:true})
 if(podSpec)pairs('노드 선택 레이블',[...podPath.split('.'),'nodeSelector'],podSpec.nodeSelector)
 if(Array.isArray(podSpec?.containers))repeated('컨테이너',podPath+'.containers',podSpec.containers,{name:'web',image:'nginx:stable'})
 if(m.kind==='Service')repeated('서비스 포트','spec.ports',m.spec.ports||[],{name:'http',port:80,targetPort:8080})
 const originalRules=m.spec?.rules||[]
 const ingressEditor=m.kind==='Ingress'&&originalRules.every(rule=>rule.http?.paths?.every(path=>path.backend?.service))
  ?ingressRulesInput(fields,originalRules,readonly):null
 if(ingressEditor)lists.push({path:'spec.rules',skip:true})
 const smtpAuthorities=[]
 if(m.kind==='AlertmanagerConfig'){
  for(const [receiverIndex,receiver] of (m.spec?.receivers||[]).entries()){
   for(const [emailIndex,email] of (receiver.emailConfigs||[]).entries()){
    if(email.tlsConfig?.ca?.configMap)continue
    const path=['spec','receivers',receiverIndex,'emailConfigs',emailIndex]
    lists.push({path:[...path,'tlsConfig','ca','secret'].join('.'),skip:true})
    const box=document.createElement('fieldset'),legend=document.createElement('legend')
    legend.textContent='SMTP 서버 인증서 · '+(receiver.name||'이메일')+' '+(emailIndex+1)
    box.append(legend)
    const inputs=['SMTP CA Secret 이름 (선택)','SMTP CA Secret 키 (선택)'].map((title,index)=>{
     const label=document.createElement('label'),input=document.createElement('input')
     label.textContent=title
     input.value=email.tlsConfig?.ca?.secret?.[index?'key':'name']||''
     input.disabled=readonly;input.maxLength=253
     label.append(input);box.append(label)
     return input
    })
    fields.append(box);smtpAuthorities.push({path,inputs})
   }
  }
 }
 const webhook=m.kind==='EventListener'?gitPushInputs(fields,m,readonly):null
 if(webhook)for(const path of webhook.owns)lists.push({path,skip:true})
 const rbac=rbacFormFields(fields,m,readonly)
 if(m.kind==='ConfigMap')pairs('설정 데이터',['data'],m.data)
 pairs('어노테이션',['metadata','annotations'],m.metadata.annotations)
 for(const [k,v] of Object.entries(m))if(!['metadata','apiVersion','kind','status'].includes(k)&&k!==rbac?.key&&!(m.kind==='ConfigMap'&&k==='data'))walk(v,[k])
 const isRepository=m.kind==='HelmRepository'
 const repoSecretInput=isRepository?document.createElement('input'):null
 if(repoSecretInput){
  const label=document.createElement('label')
  label.textContent='인증 Secret 이름 (선택)'
  repoSecretInput.value=m.spec?.secretRef?.name||''
  repoSecretInput.disabled=readonly
  label.append(repoSecretInput);fields.append(label)
 }
 if(repository&&!readonly){
  const chart=inputs.find(f=>f.path.join('.')==='spec.chart.spec.chart')?.input
  const version=inputs.find(f=>f.path.join('.')==='spec.chart.spec.version')?.input
  if(chart&&version)attachHelmChartSearch(fields,dialog,repository,chart,version)
 }
 pairs('레이블',['metadata','labels'],m.metadata.labels)
 if(inputs.length>=150)error.textContent='처음 150개 필드만 표시합니다. 나머지 값은 원본에 유지됩니다.'
 for(const item of form.querySelectorAll('button'))item.disabled=readonly
 if(readonly)error.textContent=access===403?'읽기 전용 · 현재 사용자에게 변경 권한이 없습니다.':'권한 확인에 실패했습니다. 다시 열어 주세요.'
 form.onsubmit=async e=>{
  e.preventDefault()
  if(readonly)return
  if(g!==generation)return dialog.close()
  const doc=structuredClone(m)
  for(const {path,input,value} of inputs){
   const target=path.slice(0,-1).reduce((o,key)=>o[key],doc)
   const val=typeof value==='boolean'?input.checked:typeof value==='number'?input.valueAsNumber:input.value
   if(val!==value)target[path.at(-1)]=val
  }
  for(const {path,rows,title,source} of maps){
   const values=Object.create(null)
   for(const row of rows.children){
    const [k,v]=row.children,key=k.value.trim()
    if(!key||Object.hasOwn(values,key)){error.textContent=title+' 키가 비었거나 중복됐습니다.';k.focus();return}
    values[key]=v.value
   }
   const parent=path.slice(0,-1).reduce((obj,key)=>obj[key],doc)
   if(Object.keys(values).length||Object.keys(source).length)parent[path.at(-1)]=values
  }
  for(const {path,records,title,skip} of lists){
   if(skip)continue
   const items=[]
   for(const {source,values} of records.values()){
    const item=structuredClone(source)
    for(const {key,input} of values){
     const v=input.value.trim()
     if(!v)delete item[key]
     else if(key==='port'||key==='targetPort'&&/^\d+$/.test(v))item[key]=Number(v)
     else item[key]=v
    }
    items.push(item)
   }
   if(!items.length&&title==='컨테이너'){error.textContent='컨테이너를 하나 이상 지정하세요.';return}
   if(title==='노드 taint'&&new Set(items.map(x=>x.key+'\0'+x.effect)).size!==items.length){error.textContent='동일한 키와 적용 방식의 taint는 하나만 입력하세요.';return}
   if(title!=='노드 taint'&&items.length>1&&items.some(x=>!x.name||items.filter(y=>y.name===x.name).length!==1)){error.textContent=title+'마다 서로 다른 이름을 입력하세요.';return}
   const keys=path.split('.'),key=keys.pop()
   keys.reduce((obj,k)=>obj[k],doc)[key]=items
  }
  if(repoSecretInput){
   const url=URL.canParse(doc.spec.url)?new URL(doc.spec.url):null
   const protocol=doc.spec.type==='oci'?'oci:':'https:'
   if(!url?.hostname||url.protocol!==protocol||url.username||url.password||url.search||url.hash||!['default','oci'].includes(doc.spec.type||'default')){
    error.textContent='기본 저장소에는 HTTPS 주소, OCI 저장소에는 oci:// 주소를 입력하세요.';return
   }
   const name=repoSecretInput.value.trim()
   if(name){
    if(name.length>253||!name.split('.').every(valid)){error.textContent='인증 Secret 이름을 확인하세요.';return}
    doc.spec.secretRef={name}
   }else delete doc.spec.secretRef
  }
  for(const {path,inputs:[nameInput,keyInput]} of smtpAuthorities){
   const name=nameInput.value.trim(),key=keyInput.value.trim()
   const email=path.reduce((value,part)=>value[part],doc)
   if(name||key){
    if(!name||!name.split('.').every(valid)||!/^[-._a-zA-Z0-9]+$/.test(key)){
     error.textContent='SMTP CA Secret의 이름과 키를 함께 확인하세요.'
     return
    }
    email.tlsConfig??={};email.tlsConfig.ca={secret:{name,key}}
   }else if(email.tlsConfig?.ca?.secret){
    delete email.tlsConfig.ca
    if(!Object.keys(email.tlsConfig).length)delete email.tlsConfig
   }
  }
  if(scheduling){try{scheduling.apply(doc)}catch(err){error.textContent=err.message;return}}
  if(rbac){try{doc[rbac.key]=rbac.read()}catch(err){error.textContent=err.message;return}}
  if(webhook){try{webhook.apply(doc)}catch(err){error.textContent=err.message;return}}
  if(ingressEditor){
   try{
    const rules=ingressEditor()
    if(rules.length)doc.spec.rules=rules
    else delete doc.spec.rules
   }catch(err){error.textContent=err.message;return}
  }
  if(creating&&m.apiVersion==='snapshot.storage.k8s.io/v1'&&m.kind==='VolumeSnapshot'){
   if(!doc.spec.source?.persistentVolumeClaimName?.trim()){error.textContent='원본 PVC 이름을 입력하세요.';return}
   if(!doc.spec.volumeSnapshotClassName?.trim())delete doc.spec.volumeSnapshotClassName
  }
  if(creating&&m.kind==='PersistentVolumeClaim'&&doc.spec?.dataSource?.kind==='VolumeSnapshot'&&!doc.spec.storageClassName?.trim())delete doc.spec.storageClassName
  if(m.kind==='HelmRelease'&&creating&&(!doc.spec.chart?.spec?.chart?.trim()||!doc.spec.chart.spec.sourceRef?.name?.trim())){error.textContent='차트 이름과 저장소 이름을 입력하세요.';return}
  if(!doc.metadata.name.trim()){error.textContent='이름을 입력하세요.';return}
  const request={...b,name:doc.metadata.name,yaml:JSON.stringify(doc,null,2)}
  dialog.close()
  if(e.submitter?.id==='resourceYaml')return edit(request,'YAML Studio · '+request.name,request.yaml)
  try{await compare(request)}catch(err){if(g===generation&&!document.querySelector('dialog[open]')){dialog.showModal();error.textContent=err.message}}
 }
 dialog.showModal()
}
$('#resourceClose').onclick=()=>$('#resourceForm').close()
function chooseAlertChannel(){
 const dialog=$('#alertChannel')
 dialog.returnValue=''
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true})
  dialog.showModal()
 })
}
$('#resourceCreate').onclick=run(async()=>{
 const g=generation,namespace=await targetNamespace()
 if(namespace===null||g!==generation)return
 const b={resource:kind.value,namespace,action:'create'}
 const result=await api({...b,action:'template',id:'form'})
 if(g!==generation)return
 if(!result.manifest)return edit(b,'YAML Studio · '+result.kind,result.yaml)
 if(result.manifest.kind==='AlertmanagerConfig'&&result.access===200){
  const channel=await chooseAlertChannel()
  if(g!==generation||!['webhook','slack','email'].includes(channel))return
  const spec=result.manifest.spec
  if(channel==='slack'){
   spec.route.receiver='slack'
   spec.receivers=[{name:'slack',slackConfigs:[{channel:'#alerts',apiURL:{name:'alert-slack',key:'url'},sendResolved:true}]}]
  }
  if(channel==='email'){
   spec.route.receiver='email'
   spec.receivers=[{name:'email',emailConfigs:[{
    to:'ops@example.com',from:'alerts@example.com',smarthost:'smtp.example.com:587',
    authUsername:'alerts@example.com',authPassword:{name:'alert-email',key:'password'},
    requireTLS:true,sendResolved:true,
   }]}]
  }
 }
 resourceForm(b,result.manifest,'',result.access)
})
async function manageCronJob(b,g,mode){
 const info=await api({...b,action:'read',id:'form'})
 if(g!==generation)return
 const doc=info.manifest
 if(!doc||doc.kind!=='CronJob')throw Error('CronJob의 현재 명세를 읽을 수 없습니다.')
 if(mode==='toggle'){
  if(info.access!==200)throw Error('이 CronJob의 수정 권한이 없습니다.')
  doc.spec.suspend=doc.spec.suspend!==true
  await compare({...b,action:'update',yaml:JSON.stringify(doc)})
  return
 }
 const template=doc.spec.jobTemplate
 if(!template?.spec?.template)throw Error('Job 템플릿을 확인하세요.')
 const dialog=$('#cronRun'),form=$('#cronRunForm'),error=$('#cronRunError')
 form.reset()
 form.elements.job.value=b.name.slice(0,42)+'-manual-'+Date.now().toString(36)
 $('#cronRunSource').textContent=b.namespace+' / '+b.name
 error.textContent=''
 dialog.showModal()
 form.onsubmit=async event=>{
  event.preventDefault()
  if(g!==generation)return dialog.close()
  const name=form.elements.job.value.trim()
  if(!valid(name)){error.textContent='Job 이름을 확인하세요.';return}
  const manifest={apiVersion:'batch/v1',kind:'Job',metadata:{
   name,namespace:b.namespace,labels:template.metadata?.labels,
   annotations:{...template.metadata?.annotations,'cronjob.kubernetes.io/instantiate':'manual','ki2console.io/source-cronjob':b.name},
  },spec:template.spec}
  dialog.close()
  try{await compare({action:'create',resource:'jobs',name,namespace:b.namespace,yaml:JSON.stringify(manifest)})}
  catch(err){if(g===generation&&!document.querySelector('dialog[open]')){error.textContent=err.message;dialog.showModal()}}
 }
}
$('#cronRunClose').onclick=()=>$('#cronRun').close()

let latestPodAccess
async function openPodStreams(b,g){
 const info=await api({...b,action:'read',id:'stream-access'})
 if(g!==generation)return
 disconnect()
 latestPodAccess=info.streamAccess
 $('#logSearch').hidden=!info.loki||latestPodAccess?.log===403
 for(const id of ['container','follow','shell'])$('#'+id).hidden=false
 $('#recentLogs').hidden=!goEnabled||sampleMode
 $('#logSearch').reset()
 activePod=b
 $('#streams').hidden=false
 $('#pod').textContent=b.namespace+' / '+b.name
 $('#container').replaceChildren(...info.containers.map(n=>new Option(n,n)))
 updatePodStreamState()
 $('#streams').scrollIntoView({block:'nearest'})
}
const runPodsDialog=$('#runPodsDialog')
$('#closeRunPods').onclick=()=>runPodsDialog.close()
async function reviewFluxChange(b,g,change){
 for(let attempt=0;attempt<3&&g===generation;attempt++){
  const data=await api({...b,action:'read',id:'form'})
  if(g!==generation)return
  if(data.access!==200||!data.manifest)throw Error('이 Flux 리소스의 수정 권한을 확인하세요.')
  const manifest=data.manifest
  if(change==='reconcile'){
   if(manifest.spec?.suspend)throw Error('먼저 자동 동기화를 재개하세요.')
   manifest.metadata.annotations={...manifest.metadata.annotations,'reconcile.fluxcd.io/requestedAt':new Date().toISOString()}
  }else{
   manifest.spec={...manifest.spec,suspend:change==='suspend'}
  }
  try{
   await compare({...b,action:'update',yaml:JSON.stringify(manifest)})
   return
  }catch(error){
   if(error.status!==409||attempt===2)throw error
   await new Promise(resolve=>setTimeout(resolve,150))
  }
 }
}
function attachHelmChartSearch(fields,dialog,repository,chart,version){
 const panel=document.createElement('fieldset')
 const legend=document.createElement('legend')
 legend.textContent='저장소 차트 검색'
 const search=document.createElement('input')
 search.type='search';search.maxLength=128
 search.setAttribute('aria-label','저장소 차트 검색')
 const status=document.createElement('p')
 status.setAttribute('role','status')
 const results=document.createElement('select')
 results.setAttribute('aria-label','찾은 차트')
 results.hidden=true
 const versions=document.createElement('datalist')
 versions.id='helmRepositoryVersions'
 version.setAttribute('list',versions.id)
 let request=0
 const find=button('검색',async()=>{
  const active=++request
  results.hidden=true
  status.textContent='저장소 차트 조회 중…'
  try{
   const data=await api({...repository,action:'repositorycharts',input:search.value.trim()})
   if(!dialog.open||active!==request||!panel.isConnected)return
   results.replaceChildren(new Option('차트 선택',''))
   for(const item of data.items){
    const option=new Option(item.name,item.name)
    option.versions=item.versions
    results.add(option)
   }
   results.hidden=!data.items.length
   status.textContent=data.hint||(data.items.length+'개'+(data.partial?' · 일부 결과만 표시됨':''))
  }catch(error){
   if(dialog.open&&active===request&&panel.isConnected)status.textContent=error.message
  }
 })
 find.type='button'
 search.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();find.click()}}
 chart.addEventListener('input',()=>{versions.replaceChildren();version.value='';results.value=''})
 results.onchange=()=>{
  const option=results.selectedOptions[0]
  if(!option?.value)return
  chart.value=option.value
  versions.replaceChildren(...option.versions.map(value=>new Option(value,value)))
  version.value=option.versions[0]||''
 }
 panel.append(legend,search,find,status,results,versions)
 fields.prepend(panel)
}
async function installFromHelmRepository(repository){
 return discoverResource('helm.toolkit.fluxcd.io','HelmRelease',async item=>{
  const g=generation
  const request={action:'create',resource:item.id,namespace:repository.namespace}
  const result=await api({...request,action:'template',id:'form'})
  if(g!==generation)return
  const source=result.manifest?.spec?.chart?.spec?.sourceRef
  if(!source)throw Error('이 클러스터에서 HelmRelease 저장소 템플릿을 찾을 수 없습니다.')
  source.name=repository.name
  resourceForm(request,result.manifest,'',result.access,repository)
 })
}
async function openRunPods(b,g,sourceDialog){
 const data=await api({...b,action:'runpods'})
 if(g!==generation||sourceDialog&&!sourceDialog.open)return
 sourceDialog?.close()
 const list=$('#runPodsList')
 $('#runPodsTitle').textContent=b.namespace+' / '+b.name
 $('#runPodsStatus').textContent=data.items.length?data.items.length+'개'+(data.truncated?' · 일부 결과':''):'아직 생성된 작업 Pod가 없습니다.'
 list.replaceChildren()
 for(const pod of data.items){
  const item=document.createElement('li')
  const label=document.createElement('span')
  label.textContent=pod.name+' · '+pod.phase
  item.append(label,button('로그 열기',()=>{
   runPodsDialog.close()
   return openPodStreams({resource:'pods',namespace:b.namespace,name:pod.name},g)
  }))
  list.append(item)
 }
 runPodsDialog.showModal()
}
async function resizePVC(b,g){
 const info=await api({...b,action:'read',id:'resize'})
 if(g!==generation)return
 const dialog=$('#pvcResize'),form=$('#pvcResizeForm'),submit=form.querySelector('button'),cap=info.capacity
 const input=form.elements.size,status=$('#pvcResizeStatus'),error=$('#pvcResizeError')
 form.reset()
 $('#pvcResizeName').textContent=b.namespace+' / '+b.name
 error.textContent=''
 const enabled=info.access===200&&cap?.phase==='Bound'&&cap?.expand===true
 input.disabled=submit.disabled=!enabled
 input.placeholder=cap?.requested||'예: 10Gi'
 status.textContent=cap?[
  cap.class||'StorageClass 없음',
  cap.phase||'상태 미확인',
  '요청 '+(cap.requested||'—'),
  '실제 용량 '+(cap.actual||'—'),
  ...cap.conditions.map(condition=>({FileSystemResizePending:'파일시스템 확장 대기 중',Resizing:'스토리지 용량 확장 중',ControllerResizeError:'스토리지 컨트롤러 확장 오류',NodeResizeError:'노드 파일시스템 확장 오류'})[condition]||condition),
  info.access===403?'수정 권한 없음':cap.classStatus===403?'StorageClass 조회 권한 없음':cap.expand?'확장 허용':'확장 허용 확인 불가'
 ].join(' · '):'확장 정보를 조회할 수 없습니다.'
 form.onsubmit=async event=>{
  event.preventDefault()
  if(!enabled||g!==generation)return
  const desired=structuredClone(info.manifest)
  desired.spec.resources.requests.storage=input.value.trim()
  dialog.close()
  try{await compare({...b,action:'update',id:'resize',yaml:JSON.stringify(desired)})}
  catch(err){if(g===generation&&!document.querySelector('dialog[open]')){error.textContent=err.message;dialog.showModal()}}
 }
 dialog.showModal()
}
$('#closePVCResize').onclick=()=>$('#pvcResize').close()
const hpaDialog=$('#hpaDialog')
$('#hpaClose').onclick=()=>hpaDialog.close()
function recommendVPA(b,g){
 return discoverResource('autoscaling.k8s.io','VerticalPodAutoscaler',item=>{
  if(g!==generation)return
  const name=b.name
  const manifest={
   apiVersion:item.version,kind:item.kind,metadata:{name,namespace:b.namespace},
   spec:{targetRef:{apiVersion:'apps/v1',kind:'Deployment',name:b.name},updatePolicy:{updateMode:'Off'}}
  }
  return compare({resource:item.id,name,namespace:b.namespace,action:'create',yaml:JSON.stringify(manifest)})
 })
}
function openHPA(b,g){
 return discoverResource('autoscaling','HorizontalPodAutoscaler',item=>{
  if(g!==generation)return
  const form=$('#hpaForm'),error=$('#hpaError')
  form.reset()
  form.elements.name.value=b.name
  $('#hpaTarget').textContent=b.namespace+' / '+b.name
  error.textContent=''
  form.onsubmit=async event=>{
   event.preventDefault()
   const name=form.elements.name.value.trim()
   const min=form.elements.min.valueAsNumber,max=form.elements.max.valueAsNumber,cpu=form.elements.cpu.valueAsNumber
   if(!valid(name)||min>max||![min,max,cpu].every(n=>Number.isSafeInteger(n)&&n>0)){
    error.textContent='이름, 최소·최대 복제본 수와 CPU 목표를 확인하세요.';return
   }
   const manifest={
    apiVersion:item.version,kind:item.kind,metadata:{name,namespace:b.namespace},
    spec:{scaleTargetRef:{apiVersion:'apps/v1',kind:'Deployment',name:b.name},minReplicas:min,maxReplicas:max,
    metrics:[{type:'Resource',resource:{name:'cpu',target:{type:'Utilization',averageUtilization:cpu}}}]}
   }
   hpaDialog.close()
   try{await compare({resource:item.id,name,namespace:b.namespace,action:'create',yaml:JSON.stringify(manifest)})}
   catch(err){if(g===generation){error.textContent=err.message;hpaDialog.showModal()}}
  }
  hpaDialog.showModal()
 })
}
function createPVCSnapshot(b,g){
 return discoverResource('snapshot.storage.k8s.io','VolumeSnapshot',async item=>{
  if(g!==generation)return
  const request={resource:item.id,namespace:b.namespace,action:'create'}
  const result=await api({...request,action:'template',id:'form'})
  if(g!==generation)return
  if(!result.manifest?.spec?.source)throw Error('이 서버에서 PVC 스냅샷 폼을 지원하지 않습니다.')
  result.manifest.metadata.name=b.name.slice(0,48)+'-snapshot'
  result.manifest.spec.source.persistentVolumeClaimName=b.name
  resourceForm(request,result.manifest,'',result.access)
 })
}
async function createPVCFromSnapshot(b,g){
 const result=await api({...b,action:'read',id:'snapshot-restore'})
 if(g!==generation)return
 if(!result.snapshot?.ready)throw Error('사용 가능한 상태의 CSI 스냅샷인지 확인하세요.')
 const request={resource:'persistentvolumeclaims',namespace:b.namespace,action:'create',id:'snapshot-restore'}
 const {manifest,access}=await api({...request,action:'template',id:'form'})
 if(g!==generation)return
 if(!manifest?.spec)throw Error('이 서버에서 PVC 입력 폼을 지원하지 않습니다.')
 manifest.metadata.name=b.name.slice(0,48)+'-restored'
 manifest.spec.storageClassName=result.snapshot.class||''
 manifest.spec.volumeMode=result.snapshot.volumeMode||'Filesystem'
 manifest.spec.resources.requests.storage=result.snapshot.size||''
 manifest.spec.dataSource={apiGroup:'snapshot.storage.k8s.io',kind:'VolumeSnapshot',name:b.name}
 resourceForm(request,manifest,'원본 스냅샷 '+b.name,access)
}
const connectivityDialog=$('#connectivityDialog'), connectivityBody=$('#connectivityBody')
bind('connectivityClose',()=>connectivityDialog.close())
function openConnectivity(title){
 $('#connectivityTitle').textContent=title
 connectivityBody.replaceChildren()
 if(!connectivityDialog.open)connectivityDialog.showModal()
}
function textElement(tag,text){
 const node=document.createElement(tag)
 node.textContent=text
 return node
}
async function openServiceBackends(b,g){
 const data=await api({...b,action:'servicebackends'})
 if(g!==generation)return
 openConnectivity(b.namespace+' / '+b.name+' · Service 백엔드')
 const ready=data.items.filter(item=>item.ready===true).length
 connectivityBody.append(textElement('p','준비 '+ready+' / '+data.items.length))
 const rows=document.createElement('ul')
 for(const item of data.items){
  const label=item.ready===true?'준비':item.ready===false?'준비 안 됨':'준비 상태 미확인'
  const row=textElement('li',[item.name,...(item.addresses||[]),label].filter(Boolean).join(' · '))
  if(item.kind==='Pod'&&item.name)row.append(button('Pod 상세',async()=>{
   const target={resource:'pods',namespace:b.namespace,name:item.name,action:'read',id:'form'}
   const result=await api(target)
   if(g!==generation||!connectivityDialog.open)return
   connectivityDialog.close()
   resourceForm({...target,action:'update'},result.manifest,'',result.access)
  }))
  rows.append(row)
 }
 connectivityBody.append(rows)
}
async function openPVCConnections(b,g){
 const {items}=await api({...b,action:'pvcpods'})
 if(g!==generation)return
 openConnectivity(b.namespace+' / '+b.name+' · PVC 연결')
 const rows=document.createElement('ul')
 for(const item of items){
  const row=textElement('li',[item.name,item.container,item.path,item.phase].join(' · '))
  if(item.phase==='Running')row.append(button('Pod 터미널',async()=>{
   connectivityDialog.close()
   await openPodStreams({resource:'pods',namespace:b.namespace,name:item.name},g)
   if(g!==generation)return
   $('#container').value=item.container
   if(latestPodAccess?.exec===200)await start('exec')
  }))
  rows.append(row)
 }
 connectivityBody.append(textElement('p',items.length?'연결 Pod와 마운트 경로':'연결된 Pod 없음'),rows)
 const description=textElement('p','검사 Pod가 PVC를 읽기 전용으로 마운트합니다. 사용 중인 PVC는 연결 Pod 또는 스냅샷 복원본에서 확인하세요.')
 const browser=document.createElement('section'),path=document.createElement('input')
 path.value='.';path.maxLength=1024;path.setAttribute('aria-label','PVC 상대 경로')
 const result=document.createElement('div')
 let loading=false
 async function browse(value){
  if(loading||g!==generation||!connectivityDialog.open)return
  loading=true;path.value=value
  result.textContent='읽기 전용 검사 Pod 시작 중…'
  try{
   const response=await api({...b,action:'pvcbrowse',input:value})
   if(!result.isConnected||!connectivityDialog.open||g!==generation)return
   result.replaceChildren()
   if(response.truncated)result.append(textElement('p','표시 한도에 도달했습니다.'))
   if(response.entries){
    const entries=document.createElement('ul')
    if(value!=='.')result.append(button('상위 폴더',()=>browse(value.split('/').slice(0,-1).join('/')||'.')))
    for(const entry of response.entries){
     const li=document.createElement('li')
     if(entry.kind==='directory'||entry.kind==='file')li.append(button(entry.name+(entry.kind==='directory'?'/':''),()=>browse((value==='.'?'':value+'/')+entry.name)))
     else li.textContent=entry.name
     entries.append(li)
    }
    result.append(entries)
   }else result.append(textElement('pre',response.binary?'바이너리 파일은 미리보기에서 열 수 없습니다.':response.text||''))
  }catch(error){if(result.isConnected)result.textContent=error.message}
  finally{loading=false}
 }
 browser.append(path,button('읽기 전용 열기',()=>browse(path.value.trim()||'.')),result)
 connectivityBody.append(description,browser)
}


function renderPage(resource,space,global,data,g){
  remember(data.items.map(x=>resource==='namespaces'?x.name:x.namespace))
  if(space)remember([space])
  for(const x of data.items){
    const b={resource,name:x.name,namespace:global?undefined:space}
    if(!global&&!space){if(!valid(x.namespace))throw Error('자원의 네임스페이스가 누락됐습니다.');b.namespace=x.namespace}
    if(resource===secretMetadataResource){
     resourceRow(x,b,[button('메타데이터',()=>showSecretMetadata(b,g)),button('값 교체',()=>secretForm(b)),button('삭제',()=>compare({...b,resource:'v1/secrets',action:'secretdelete'}),'danger')]);continue
    }
    const actions=resource==='namespaces'?[button('네임스페이스 관리',()=>manageNamespace(b,g))]:[button('YAML 수정',async()=>{const d=await api({...b,action:'read'});if(g===generation)edit({...b,action:'update'},'YAML Studio · '+[b.namespace,x.name].filter(Boolean).join(' / '),d.yaml)})]
    if(goEnabled&&resource!=='namespaces'&&(!extraKinds.has(resource)||extensionFormKinds.has(extraKinds.get(resource).kind)))actions.unshift(button('상세 · 편집',async()=>{
     const result=await api({...b,action:'read',id:'form'})
     if(g!==generation)return
     if(!result.manifest)return edit({...b,action:'update'},'YAML Studio · '+b.name,result.yaml)
     resourceForm({...b,action:'update'},result.manifest,x.phase,result.access)
    }))
    const entry=extraKinds.get(resource)
    if(goEnabled&&entry?.kind==='HelmRepository'&&entry.version.startsWith('source.toolkit.fluxcd.io/'))actions.push(button('이 저장소에서 차트 설치',()=>installFromHelmRepository(b)))
    if(goEnabled&&resource==='services')actions.push(button('백엔드 상태',()=>openServiceBackends(b,g)))
    if(goEnabled&&resource==='persistentvolumeclaims')actions.push(button('연결 · 파일',()=>openPVCConnections(b,g)))
    if(goEnabled&&resource==='persistentvolumeclaims')actions.push(button('용량 확장',()=>resizePVC(b,g)),button('스냅샷 생성',()=>createPVCSnapshot(b,g)))
    if(entry?.kind==='VolumeSnapshot'&&entry.version==='snapshot.storage.k8s.io/v1'&&x.phase==='Ready')actions.push(button('새 PVC로 복원',()=>createPVCFromSnapshot(b,g)))
    if(goEnabled&&((entry?.kind==='HelmRelease'&&entry.version.startsWith('helm.toolkit.fluxcd.io/'))||(entry?.kind==='Kustomization'&&entry.version.startsWith('kustomize.toolkit.fluxcd.io/'))||(['GitRepository','OCIRepository'].includes(entry?.kind)&&entry.version.startsWith('source.toolkit.fluxcd.io/')))){
     actions.push(button('지금 동기화',()=>reviewFluxChange(b,g,'reconcile')),button('일시 중지',()=>reviewFluxChange(b,g,'suspend')),button('재개',()=>reviewFluxChange(b,g,'resume')))
    }
    if(b.resource==='jobs'||entry&&['PipelineRun','TaskRun'].includes(entry.kind)&&entry.version.startsWith('tekton.dev/'))actions.push(button('작업 로그',()=>openRunPods(b,g)))
    if(entry&&['VirtualMachine','VirtualMachineInstance'].includes(entry.kind)&&entry.version.startsWith('kubevirt.io/'))actions.push(button('웹 콘솔',()=>{
      disconnect();activePod={resource:'virtualmachineinstances',namespace:b.namespace,name:b.name}
      for(const id of ['container','recentLogs','follow','shell','logSearch'])$('#'+id).hidden=true
      $('#streams').hidden=false;$('#pod').textContent=b.namespace+' / '+b.name+' · 직렬 콘솔'
      $('#streams').scrollIntoView({block:'nearest'})
      return start('vmconsole')
    }),button('그래픽 콘솔',()=>openGraphicalConsole(b,g)))
    if(entry?.kind==='VirtualMachine'&&entry.version.startsWith('kubevirt.io/'))actions.push(button('전원 · 사양',()=>manageVM(b,g)),vmJobButton('snapshot',b),button('스냅샷 일정',()=>manageVMSchedule(b,g)),vmJobButton('backup',b),button('백업 일정',()=>manageVMSchedule(b,g,true)),vmJobButton('clone',b),vmJobButton('migrate',b))
    if(entry?.kind==='Pipeline'&&entry.version.startsWith('tekton.dev/'))actions.push(button('단계 편집',()=>managePipeline(b,g)),button('파이프라인 실행',()=>runPipeline(b)))
    if(entry?.kind==='VirtualMachineInstanceMigration'&&entry.version.startsWith('kubevirt.io/'))actions.unshift(button('이동 상세',()=>openMigrationDetails(b,g)))
    if(entry?.kind==='VirtualMachineBackup'&&entry.version.startsWith('backup.kubevirt.io/'))actions.unshift(button('백업 상세',()=>openBackupDetails(b,g)))
    if(entry?.kind==='VirtualMachineSnapshot'&&entry.version.startsWith('snapshot.kubevirt.io/'))actions.push(vmJobButton('restore',b))
    if(['deployments','statefulsets','daemonsets'].includes(b.resource))actions.push(button('재시작',()=>compare({...b,action:'restart'})))
    if(['deployments','statefulsets'].includes(b.resource))actions.push(button('스케일',()=>manageWorkload(b,'scale',x.phase)))
    if(b.resource==='deployments')actions.push(button('롤백',()=>manageWorkload(b,'rollback')))
    if(goEnabled&&b.resource==='deployments')actions.push(button('HPA 생성',()=>openHPA(b,g)),button('VPA 추천',()=>recommendVPA(b,g)))
    if(goEnabled&&b.resource==='cronjobs')actions.push(button(x.phase==='Suspended'?'일정 재개':'일정 중지',()=>manageCronJob(b,g,'toggle')),button('지금 실행',()=>manageCronJob(b,g,'run')))
    if(b.resource==='pods')actions.push(button('로그 · 터미널',()=>openPodStreams(b,g)))
    resourceRow(x,b,[...actions,button('삭제',()=>compare({...b,action:'delete'}),'danger')])
  }
}
function updatePodStreamState(){
 const available=$('#container').options.length>0
 const access=latestPodAccess
 $('#recentLogs').disabled=$('#follow').disabled=!available||access?.log===403
 $('#shell').disabled=!available||access?.exec===403
 const state=$('#streamState')
 if(!available){state.textContent='이 Pod에서 선택할 컨테이너가 없습니다.';return}
 const notices=[]
 if(access?.log===403)notices.push('실시간 로그 권한 없음')
 if(access?.exec===403)notices.push('터미널 연결 권한 없음')
 if(access&&[access.log,access.exec].some(code=>code!==200&&code!==403))notices.push('일부 권한을 확인하지 못했습니다. 연결 시 다시 확인합니다.')
 state.textContent=notices.join(' · ')||(goEnabled&&!sampleMode?'최근 로그, 실시간 로그 또는 터미널 연결을 누르세요.':'실시간 로그 또는 터미널 연결을 누르세요.')
}
let logSearchRequest
function disconnect(){
  logSearchRequest?.abort();logSearchRequest=null
  $('#logSearch button').disabled=false
  if(connection?.id)api({action:'close',id:connection.id}).catch(()=>{})
  connection=null;term?.dispose();term=null;$('#tty').replaceChildren();$('#tty').hidden=true
  $('#logs').hidden=true;$('#logs').textContent=''
  $('#alertDelivery').hidden=true;$('#alertDelivery ul').replaceChildren()
  if(activePod?.resource==='pods')updatePodStreamState()
 else $('#streamState').textContent=''
}
const registryDialog=$('#registryDialog')
$('#registryClose').onclick=()=>registryDialog.close()
bind('registry',async()=>{
 collapse()
 registryDialog.showModal()
 const repos=$('#registryRepos'),tags=$('#registryTags'),status=$('#registryStatus')
 const detail=$('#registryDetail')
 repos.replaceChildren();tags.replaceChildren();detail.replaceChildren()
 status.textContent='Zot 저장소 조회 중…'
 try{
  const result=await api({action:'registry'})
  if(!registryDialog.open)return
  status.textContent=result.items.length+'개 저장소'+(result.partial?' · 일부 결과':'')
  for(const name of result.items)repos.add(new Option(name,name))
  repos.disabled=!result.items.length
  let request=0
  repos.onchange=async()=>{
   const id=++request,name=repos.value
   tags.replaceChildren();detail.replaceChildren();status.textContent=name+' 태그 조회 중…'
   try{
    const data=await api({action:'registrytags',name})
    if(id!==request||!registryDialog.open)return
    status.textContent=name+' · '+data.items.length+'개 태그'+(data.partial?' · 일부 결과':'')
    for(const tag of data.items){
     const li=document.createElement('li')
     li.append(button(name+':'+tag,async()=>{
      const selected=++request
      detail.textContent='매니페스트 조회 중…'
      try{
       const data=await api({action:'registrydetail',name,version:tag})
       if(selected!==request||!registryDialog.open)return
       const title=document.createElement('h3'),digest=document.createElement('code'),meta=document.createElement('p')
       title.textContent=name+':'+tag;digest.textContent=data.digest
       meta.textContent=[data.mediaType,data.manifests?data.manifests+'개 매니페스트':data.layers+'개 레이어'].join(' · ')
       detail.replaceChildren(title,digest,meta)
       const related=document.createElement('p')
       related.textContent=data.referrerStatus!==200?'연결된 아티팩트 조회 실패 · HTTP '+data.referrerStatus:data.referrers.length?'연결된 아티팩트 · 서명 검증 미실행':'연결된 아티팩트 없음'
       detail.append(related)
       for(const artifact of data.referrers){
        const value=document.createElement('div');value.textContent=[artifact.type,artifact.digest].filter(Boolean).join(' · ');detail.append(value)
       }
      }catch(err){if(selected===request&&registryDialog.open)detail.textContent=err.message}
     }))
     tags.append(li)
    }
   }catch(err){if(id===request&&registryDialog.open)status.textContent=err.message}
  }
  if(result.items.length)await repos.onchange()
 }catch(err){if(registryDialog.open){status.textContent=err.message;repos.disabled=true}}
})
const logSearch=$('#logSearch')
logSearch.onsubmit=event=>{
 event.preventDefault()
 return run(async()=>{
 if(!activePod)return
 disconnect()
 const pod=activePod,container=$('#container').value
 const logs=$('#logs'),submit=event.submitter,request=logSearchRequest=new AbortController()
 submit.disabled=true
 logs.hidden=false
 $('#streamState').textContent='Loki 로그 검색 중…'
 try{
  const data=await api({...pod,action:'searchlogs',container,input:logSearch.elements.text.value},request.signal)
  if(request.signal.aborted||activePod!==pod||$('#container').value!==container||connection)return
  $('#streamState').textContent='Loki 최근 1시간 검색 결과'
  if(Array.isArray(data.deliveries)){
   const delivery=$('#alertDelivery'),entries=delivery.querySelector('ul')
   delivery.hidden=false
   const add=text=>{const row=document.createElement('li');row.textContent=text;entries.append(row)}
   for(const item of data.deliveries){
    const when=new Date(Number(item.time)/1e6).toLocaleString('ko-KR')
    const state={delivered:'전달 성공',retrying:'재시도 예정',failed:'전달 실패'}[item.state]
    if(!state)continue
    const fields=[when,item.receiver,item.integration,state]
    if(item.attempts)fields.push(item.attempts+'회 시도')
    add(fields.join(' · '))
   }
   if(!data.deliveries.length)add('검색 범위에서 채널 기록을 찾지 못했습니다.')
  }
  logs.textContent=data.items.length?data.items.map(item=>new Date(Number(item.time)/1e6).toLocaleString('ko-KR')+' '+item.line).join('\n'):'최근 1시간에 일치하는 로그가 없습니다.'
 }catch(error){
  if(request.signal.aborted)return
  if(activePod===pod&&!connection){logs.hidden=true;$('#streamState').textContent=error.message}
  throw error
 }finally{
  if(logSearchRequest===request){logSearchRequest=null;submit.disabled=false}
 }
 })()
}
async function start(action,recent=false){
  disconnect()
  const current=connection={input:''}
  const state=$('#streamState'),terminal=action==='exec'||action==='vmconsole',log=$('#logs')
  const label=terminal?'터미널':recent?'최근 로그':'실시간 로그'
  state.textContent=label+' 연결 중…'
  try{
    const opened=await api({...activePod,action,container:$('#container').value,...(recent?{id:'recent'}:{})},undefined,{inlineForbidden:true})
    if(current!==connection)return api({action:'close',id:opened.id})
    current.id=opened.id
    $('#tty').hidden=!terminal
    if(terminal){
      term=new Terminal({cols:80,rows:24,cursorBlink:true,scrollback:2000,fontSize:14})
      term.open($('#tty'));term.onData(data=>{current.input+=data});term.focus()
    }
    const decoder=new TextDecoder()
    state.textContent=terminal?'터미널 연결됨':'첫 로그 대기 중…'
    while(current===connection){
      const input=current.input.slice(0,8192)
      current.input=current.input.slice(input.length)
      const response=await api({action:'poll',id:current.id,input},undefined,{inlineForbidden:true})
      if(current!==connection)break
      const bytes=Uint8Array.from(atob(response.output),c=>c.charCodeAt(0))
      if(terminal)term.write(bytes)
      else if(bytes.length||response.done){
        log.textContent=(log.textContent+decoder.decode(bytes,{stream:!response.done})).slice(-250000)
        if(log.textContent){log.hidden=false;state.textContent=label+' 수신 중';log.scrollTop=log.scrollHeight}
      }
      if(response.done){
        connection=null
        state.textContent=recent?(log.hidden?'표시할 최근 로그가 없습니다.':'최근 로그 조회 완료'):!terminal&&log.hidden?'수신한 로그 없이 연결 종료':'연결 종료'
        break
      }
      await new Promise(resolve=>setTimeout(resolve,terminal?120:800))
    }
  }catch(error){
    if(current!==connection)return
    if(current.id)void api({action:'close',id:current.id}).catch(()=>{})
    connection=null
    state.textContent=error.status===403?label+' 권한이 없습니다.':label+' · '+error.message
  }
}
bind('recentLogs',()=>start('log',true))
bind('follow',()=>start('log'))
bind('shell',()=>start('exec'))
bind('disconnect',()=>{disconnect();$('#streams').hidden=true})
$('#container').onchange=disconnect
window.addEventListener('pagehide',disconnect)
function reset(){
  for(const dialog of [$('#targetNamespaceDialog'),componentsDialog,$('#chartDialog')])if(dialog.open)dialog.close()
  $('#componentsOpen').disabled=true
  if(graphicalDialog.open)graphicalDialog.close()
  $('#homeBoard').hidden=!home
  $('#home').classList.toggle('active',home)
  if(home){$('#homeInventory').replaceChildren();$('#homeEvents').replaceChildren()}
  $('#watchState').hidden=true
  clearTimeout(pollTimer)
  $('#monitor').classList.toggle('active',monitoring)
  $('#metrics').hidden=!monitoring
  $('#metrics').replaceChildren()
  $('#search').hidden=monitoring
  $('#searchScope').hidden=monitoring
  $('#searchScope').textContent='현재 '+(helm?'Helm 릴리스':kind.selectedOptions[0].text)+' 목록에서 검색'
  $('#resourceCreate').hidden=!goEnabled||helm||monitoring||['all','namespaces'].includes(kind.value)||(extraKinds.has(kind.value)&&!extensionFormKinds.has(extraKinds.get(kind.value).kind))
  $('#secretCreate').hidden=helm||monitoring||kind.value!==secretMetadataResource
  $('#new').hidden=helm||monitoring||kind.value===secretMetadataResource
  for(const id of ['#resourceCreate','#new']){$(id).disabled=false;$(id).title=''}
  listController?.abort();listController=new AbortController();namespacePage=null
  $('#overview').hidden=true;$('#overview').replaceChildren()
  $('#scopeNote').hidden=true
  generation++;list.replaceChildren();message('');editor.hidden=true;$('#streams').hidden=true;disconnect()
  ns.disabled=!monitoring&&!helm&&globalKinds.has(kind.value)
  $('#nsLabel').hidden=ns.disabled;restoreNamespaceDraft();heading();$('#blank').hidden=true;list.dataset.note='';$('#search').value='';$('#catalog').replaceChildren()
}
const diagnosisDialog=$('#diagnosisDialog'),incident=$('#incident')
const discussions=new Map()
let diagnosisController,diagnosisLLMRequest
function adviceFor(reason,phase){
 if(/BackOff|ImagePull|ErrImage/.test(reason)&&/Image|Pull/.test(reason))return '이미지 이름·태그와 레지스트리 접근 권한, imagePullSecrets 참조를 확인하세요.'
 if(/FailedScheduling|Unschedulable/.test(reason)||phase==='Pending')return '노드 자원 여유, 배치 조건과 PVC 바인딩 상태를 확인하세요.'
 if(/Mount|AttachVolume/.test(reason))return '대상 PVC와 StorageClass, 볼륨 연결 이벤트를 확인하세요.'
 if(/Unhealthy/.test(reason))return '준비·생존 프로브의 포트와 경로를 컨테이너 로그와 대조하세요.'
 if(/BackOff|OOM|Failed|Evict/.test(reason+' '+phase))return '컨테이너 종료 사유와 이전 로그, 메모리 제한을 확인하세요.'
 return '같은 시각의 경고 이벤트와 자원 상태를 비교하세요. 현재 근거만으로 원인을 확정할 수 없습니다.'
}
function presentIncident(entry){
 diagnosisLLMRequest?.abort()
 diagnosisLLMRequest=null
 const remote=$('#askLLM'),allowRemote=!!entry.pod&&entry.llm===true
 remote.hidden=!allowRemote;remote.disabled=false
 $('#diagnosisLLMNotice').hidden=!allowRemote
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
 $('#clearThread').onclick=()=>{diagnosisLLMRequest?.abort();diagnosisLLMRequest=null;remote.disabled=false;history.length=0;discussions.delete(key);ask.value='';refreshPrompt();draw()}
 ask.value='';refreshPrompt();draw()
 $('#askForm').onsubmit=async e=>{
  e.preventDefault()
  const question=$('#ask').value.trim()
  if(!question||/bearer\s+|sk-[\w-]{10,}|-----BEGIN |(?:password|token|api[_ -]?key)\s*[:=]/i.test(question)){
   $('#askError').textContent='질문을 입력하고 인증 정보는 제외하세요.';return
  }
  if(e.submitter===remote){
   if(!allowRemote||remote.disabled)return
   const request=diagnosisLLMRequest=new AbortController()
   remote.disabled=true
   $('#askError').textContent='LLM 응답 대기 중…'
   try{
    const {answer}=await api({action:'diagnose-pod',resource:'pods',namespace:pod.namespace,name:pod.name,input:question},request.signal)
    if(request.signal.aborted)return
    history.unshift({question,answer:'LLM · '+answer})
    history.length=Math.min(history.length,10)
    discussions.set(key,history)
    if(ask.value.trim()===question)ask.value=''
    refreshPrompt();draw()
   }catch(error){if(!request.signal.aborted)$('#askError').textContent=error.message}
   finally{if(diagnosisLLMRequest===request){diagnosisLLMRequest=null;remote.disabled=false}}
   return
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
 const list=(pods.value?.items||[]).map(pod=>({...pod,namespace:pod.namespace||space}))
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
 incident.onchange=()=>presentIncident({...entries[incident.selectedIndex],llm:data?.diagnosisLLM})
 incident.onchange()
}
const securityDialog=$('#securityDialog'),securityResults=$('#securityResults')
let securityRequest
$('#securityClose').onclick=()=>securityDialog.close()
securityDialog.onclose=()=>{securityRequest?.abort();securityResults.replaceChildren()}
$('#securitySearch').oninput=event=>{
 const query=event.target.value.trim().toLowerCase()
 for(const row of securityResults.children)row.hidden=!row.textContent.toLowerCase().includes(query)
}
function securityLine(parent,tag,value){
 const line=document.createElement(tag)
 line.textContent=value
 parent.append(line)
 return line
}
bind('securityOpen',async()=>{
 const namespace=ns.value.trim()
 const scope=namespace||'전체 네임스페이스'
 const status=$('#securityStatus')
 securityRequest?.abort()
 securityRequest=new AbortController()
 const {signal}=securityRequest
 securityResults.replaceChildren()
 $('#securitySearch').value=''
 status.textContent=scope+' · Pod 조회 중…'
 securityDialog.showModal()
 try{
  const result=await api({action:'imagesecurity',namespace},signal)
  if(signal.aborted)return
  const images=Object.entries(result.images).sort(([a],[b])=>a.localeCompare(b))
  status.textContent=scope+' · 이미지 '+images.length+'개'
  for(const [key,image] of images){
   const item=document.createElement('details')
   securityLine(item,'summary',image.image+' · 컨테이너 '+image.pods.length+'개')
   securityLine(item,'small',image.digest||'이미지 다이제스트 확인 불가')
   securityLine(item,'strong','사용 중인 Pod / 컨테이너')
   for(const pod of image.pods)securityLine(item,'p',pod)
   const report=document.createElement('div')
   item.append(report)
   item.ontoggle=async()=>{
    if(!item.open||report.childElementCount)return
    const state=securityLine(report,'p','Harbor 검사 결과 조회 중…')
    try{
     const data=await api({action:'imagesecurity',namespace,input:key},signal)
     if(signal.aborted)return
     state.textContent=[data.state,data.scanned,data.items?'취약점 '+data.items.length+'건':''].filter(Boolean).join(' · ')
     for(const entry of data.items||[]){
      securityLine(report,'p',[entry.severity,entry.id,entry.package,entry.version,'수정 버전 '+(entry.fix||'미제공')].join(' · '))
     }
    }catch(error){if(!signal.aborted)state.textContent=error.message}
   }
   securityResults.append(item)
  }
 }catch(error){if(!signal.aborted)status.textContent=scope+' · '+error.message}
})
bind('diagnose',diagnose)
bind('homeDiagnosis',diagnose)
$('#closeDiagnosis').onclick=()=>diagnosisDialog.close()
diagnosisDialog.onclose=()=>{diagnosisController?.abort();diagnosisLLMRequest?.abort()}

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
 if(finder.open)finder.close()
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
  const section=el.closest('.nav-area')?.querySelector('summary')?.textContent
  const group=el.closest('details:not(.nav-area)')?.querySelector('summary')?.textContent
  const label=[section,group,el.textContent].filter(Boolean).map(text=>text.replace(/›/g,'').trim()).join(' / ')
  if(matchesQuery(label,q))finderButton('메뉴 · '+label,()=>{finder.close();el.click()})
 }
 for(const row of list.children){
  if(!row.dataset.name||!matchesQuery(row.dataset.filter||'',q))continue
  const {resource,name,namespace}=row.dataset
  finderButton('현재 목록 · '+[resource,namespace,name].filter(Boolean).join(' / '),()=>selectFoundResource(resource,name,namespace))
 }
 $('#finderStatus').textContent='메뉴 및 현재 목록 · '+finderList.children.length+'개'
}
function openFinder(){
 if(document.querySelector('dialog[open]'))return
 finderInput.value='';$('#finderScope').textContent='입력하면 메뉴와 현재 목록을 검색합니다. 클러스터에서 검색하면 '+(ns.disabled?'전체 네임스페이스':ns.value||'전체 네임스페이스')+'의 자원을 조회합니다.';finder.showModal();localMatches();finderInput.focus()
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

function updateNamespaceDraft(){
 nsDraft.setCustomValidity('')
 $('#nsApply').disabled=nsDraft.value.trim()===ns.value
}
function restoreNamespaceDraft(){
 nsDraft.value=ns.value
 updateNamespaceDraft()
}
function applyNamespace(value){
 const target=value.trim()
 if(target&&!known.has(target)&&[...known].some(name=>name.startsWith(target))){
  nsDraft.setCustomValidity('목록에서 네임스페이스 이름 전체를 선택하세요.')
  nsDraft.reportValidity()
  return
 }
 if(target&&!valid(target)){
  nsDraft.setCustomValidity('네임스페이스 이름을 확인하세요.')
  nsDraft.reportValidity()
  return
 }
 if(target===ns.value){restoreNamespaceDraft();return}
 ns.value=target
 return refresh()
}
kind.onchange=run(()=>{home=false;return refresh()})
nsDraft.oninput=updateNamespaceDraft
nsDraft.onfocus=()=>{
 const current=generation
 namespaceList().then(data=>{
  if(current===generation)remember(data.items.map(item=>item.name))
 }).catch(()=>{})
}
nsDraft.onkeydown=event=>{
 if(event.isComposing)return
 if(event.key==='Escape')restoreNamespaceDraft()
 if(event.key==='Enter'){
  event.preventDefault()
  run(()=>applyNamespace(nsDraft.value))()
 }
}
bind('nsApply',()=>applyNamespace(nsDraft.value))
bind('all',()=>applyNamespace(''))
$('#search').oninput=filter
$('#search').onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing)event.preventDefault()}
$('#kind').form.onsubmit=e=>{e.preventDefault();run(refresh)()}

const navigationAreas=[
 ['운영','M2 10h4l3-6 3 12 3-6h3',['alerts','home','securityOpen','diagnose','topologyOpen','monitor',monitorNav],['알림 관리']],
 ['리소스','M2 6l8-4 8 4-8 4z M2 6v9l8 4 8-4V6M10 10v9',['resources','studio','discover'],['실행 자원 (Workloads)','네트워크','스토리지','설정 및 Secret','CSI 스냅샷','자동 확장','VPA']],
 ['가상머신 관리','M2 3h16v11H2zM6 18h8m-4-4v4',[],['가상머신','VM 복제','VM 스냅샷·복원','VM 백업']],
 ['배포','M3 16l7-12 7 12zM10 10v10',['helm','registry'],['CI 파이프라인','CI 이벤트','GitOps 배포','GitOps Helm','GitOps 소스']],
 ['클러스터 운영','M2 3h16v6H2zM2 12h16v6H2zM5 6h2M5 15h2',['connectionsButton','localUsersButton','localAccessButton'],['클러스터 관리','사용자 및 권한']],
]
const navigation=$('#nav')
const submenus=new Map(Array.from(navigation.children,group=>[group.querySelector('summary').textContent,group]))
for(const [label,icon,items,labels] of navigationAreas){
 const area=document.createElement('details'),summary=document.createElement('summary')
 area.className='nav-area'
 area.name='ki2-navigation'
 summary.innerHTML='<svg viewBox="0 0 20 21" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="'+icon+'"/></svg>'
 summary.append(label)
 area.append(summary,...items.map(item=>typeof item==='string'?$('#'+item):item),...labels.map(label=>submenus.get(label)).filter(Boolean))
 for(const submenu of area.querySelectorAll(':scope>details'))submenu.name='ki2-navigation-'+label
 navigation.append(area)
}
if($('#examples'))navigation.lastElementChild.append($('#examples'))
navigation.firstElementChild.open=true
prepareNavigation()
ns.value=document.body.dataset.defaultNamespace||''
remember([ns.value])
kind.value='pods'
if(localMode&&!portalPath){$('#page').textContent='클러스터 연결';void openConnections()}
else run(refresh)()

const topologyDialog=$('#topologyDialog'),topologyForm=$('#topologyForm')
const topologySymbols={Ingress:'⇥',Service:'⇄',Pod:'⬡',PersistentVolumeClaim:'▤',NetworkPolicy:'◇'}
const topologyRelations={owner:'소유',route:'라우팅 구성',volume:'볼륨 사용',endpoint:'서비스 백엔드'}
const topologyStates={ready:'준비', 'not-ready':'준비되지 않음',terminating:'종료 중'}
let topologyRequest,topologyDetailRequest,topologyData,topologySelected,topologyNodeElements
const topologyColumns=$('#topologyColumns'),topologyStatus=$('#topologyStatus')
const topologyNamespace=topologyForm.elements.namespace
const topologyFlowStatus=$('#topologyFlowStatus'),topologyFlowList=$('#topologyFlowList')
let topologyFlowTimer,topologyObserved=new Map()
function renderTopologyFlows(data){
 const verdicts=new Map()
 for(const flow of data.flows || []){
  const key='Pod/'+flow.pod
  const statuses=verdicts.get(key)||new Set()
  statuses.add(flow.verdict)
  verdicts.set(key,statuses)
 }
 for(const [id,el] of topologyNodeElements||[]){
  const statuses=verdicts.get(id)
  el.classList.toggle('flow-forwarded',statuses?.has('FORWARDED')||false)
  el.classList.toggle('flow-dropped',statuses?.has('DROPPED')||false)
 }
 topologyObserved=verdicts
 const origin=$('#topologyIngressOrigin')
 if(data.connected&&!origin&&topologyColumns.firstElementChild){
  const label=document.createElement('strong');label.id='topologyIngressOrigin'
  label.textContent='⇢ 외부 유입'
  topologyColumns.firstElementChild.children[0].after(label)
 }else if(!data.connected){origin?.remove()}
 requestAnimationFrame(drawTopology)
 topologyFlowList.hidden=!verdicts.size
 const entries=[]
 for(const [id,statuses] of verdicts){
  const li=document.createElement('li')
  const labels=[statuses.has('FORWARDED')?'전달':null,statuses.has('DROPPED')?'차단':null].filter(Boolean)
  li.textContent='네임스페이스 외부 → '+id+' · '+labels.join(' / ')
  entries.push(li)
 }
 topologyFlowList.replaceChildren(...entries)
 topologyFlowStatus.textContent=data.connected
  ?'Hubble · 최근 10초 외부 유입'+(entries.length?' · 초록 전달 / 빨강 차단':' · 관측된 흐름 없음')
  :'실시간 트래픽 관측 미연결'
}
async function pollTopologyFlows(namespace,signal){
 try{
  const data=await api({action:'topologyflows',namespace},signal,{silentProbe:true})
  if(signal.aborted||!topologyDialog.open)return
  renderTopologyFlows(data)
  if(data.connected)topologyFlowTimer=setTimeout(()=>pollTopologyFlows(namespace,signal),2000)
 }catch(err){
  if(signal.aborted||!topologyDialog.open)return
  renderTopologyFlows({connected:false})
  if(err.status!==400&&err.status!==404){
   topologyFlowStatus.textContent=err.message
   if(err.status===502)topologyFlowTimer=setTimeout(()=>pollTopologyFlows(namespace,signal),5000)
  }
 }
}

function drawTopology(){
 if(!topologyDialog.open||!topologyData)return
 const canvas=$('#topologyCanvas'),map=$('#topologyMap'),rect=map.getBoundingClientRect()
 const scale=devicePixelRatio||1
 canvas.style.width=rect.width+'px';canvas.style.height=rect.height+'px'
 canvas.width=Math.ceil(rect.width*scale);canvas.height=Math.ceil(rect.height*scale)
 const ctx=canvas.getContext('2d')
 ctx.scale(scale,scale)
 for(const edge of topologyData.edges){
  const from=topologyNodeElements.get(edge.from)?.getBoundingClientRect(),to=topologyNodeElements.get(edge.to)?.getBoundingClientRect()
  if(!from||!to)continue
  const active=!topologySelected||[edge.from,edge.to].includes(topologySelected)
  ctx.globalAlpha=active?0.9:0.12
  const color=edge.kind==='endpoint'?(edge.state==='ready'?'#198553':'#c06912'):edge.kind==='route'?'#2876bd':'#777a87'
  ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=active?1.8:1
  const sameColumn=Math.abs(from.left-to.left)<5
  const x=from.right-rect.left,y=from.top+from.height/2-rect.top
  const tx=(sameColumn?to.right:to.left)-rect.left,ty=to.top+to.height/2-rect.top
  const mid=sameColumn?x+10:(x+tx)/2
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(mid,y);ctx.lineTo(mid,ty);ctx.lineTo(tx,ty);ctx.stroke()
  ctx.beginPath();ctx.arc(tx,ty,2.5,0,Math.PI*2);ctx.fill()
 }
 const origin=$('#topologyIngressOrigin')?.getBoundingClientRect()
 if(origin){
  for(const [id,verdicts] of topologyObserved){
   const target=topologyNodeElements.get(id)?.querySelector('span')?.getBoundingClientRect()
   if(!target)continue
   for(const verdict of verdicts){
    const offset=verdict==='DROPPED'?5:-5
    const x=origin.right-rect.left,y=origin.top+origin.height/2-rect.top+offset
    const tx=target.left-rect.left,ty=target.top+target.height/2-rect.top+offset
    ctx.globalAlpha=topologySelected&&topologySelected!==id?0.25:0.95
    ctx.strokeStyle=verdict==='DROPPED'?'#bf3939':'#198553'
    ctx.lineWidth=3
    ctx.setLineDash(verdict==='DROPPED'?[5,4]:[])
    ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x+40,y,tx-40,ty,tx,ty);ctx.stroke()
   }
  }
 }
}
function selectTopology(node,namespace){
 topologyDetailRequest?.abort()
 topologySelected=node.id
 for(const [id,element] of topologyNodeElements)element.setAttribute('aria-pressed',String(id===node.id))
 $('#topologySelection').textContent=node.kind+' / '+node.name
 const relations=topologyData.edges.filter(e=>e.from===node.id||e.to===node.id)
 const lines=relations.map(edge=>{
  const li=document.createElement('li')
  li.textContent=edge.from+' → '+edge.to+' · '+topologyRelations[edge.kind]+(edge.state?' · '+topologyStates[edge.state]:'')
  return li
 })
 if(!lines.length){const li=document.createElement('li');li.textContent='조회한 범위에 표시할 연결이 없습니다.';lines.push(li)}
 $('#topologyLinks').replaceChildren(...lines)
 const pre=$('#topologyDetails'),read=$('#topologyRead')
 pre.hidden=true;pre.textContent='';read.hidden=false
 read.onclick=async()=>{
  topologyDetailRequest?.abort()
  const controller=new AbortController();topologyDetailRequest=controller
  pre.hidden=false;pre.textContent='조회 중…'
  try{
   const data=await api({action:'read',resource:node.resource,namespace,name:node.name},controller.signal,{inlineForbidden:true})
   if(!controller.signal.aborted)pre.textContent=data.yaml||'표시할 상세 정보가 없습니다.'
  }catch(err){if(!controller.signal.aborted)pre.textContent=err.message}
 }
 drawTopology()
}
function renderTopology(data,namespace){
 topologyData=data;topologySelected=null;topologyNodeElements=new Map()
 $('#topologySelection').textContent='자원을 선택하면 연결을 확인할 수 있습니다'
 $('#topologyLinks').replaceChildren();$('#topologyRead').hidden=$('#topologyDetails').hidden=true
 const groups=[
  ['유입·서비스',['Ingress','Service']],
  ['실행 자원',['Deployment','StatefulSet','DaemonSet','CronJob','Job','ReplicaSet']],
  ['Pods',['Pod']],
  ['스토리지·정책',['PersistentVolumeClaim','NetworkPolicy']],
 ]
 topologyColumns.replaceChildren(...groups.map(([title,kinds])=>{
  const column=document.createElement('div');column.className='topology-column'
  const heading=document.createElement('h3');heading.textContent=title;column.append(heading)
  const nodes=data.nodes.filter(node=>kinds.includes(node.kind))
  if(!nodes.length)column.append(textElement('small','표시할 자원 없음'))
  for(const node of nodes){
   const card=document.createElement('button');card.type='button';card.className='topology-node'
   card.setAttribute('aria-pressed','false')
   const icon=document.createElement('span');icon.textContent=topologySymbols[node.kind]||'▣';icon.setAttribute('aria-hidden','true')
   const name=document.createElement('strong');name.textContent=node.name
   const detail=document.createElement('small');detail.textContent=[node.kind,node.status].filter(Boolean).join(' · ')
   card.append(icon,name,detail);card.onclick=()=>selectTopology(node,namespace);column.append(card);topologyNodeElements.set(node.id,card)
  }
  return column
 }))
 requestAnimationFrame(drawTopology)
}
async function loadTopology(){
 const namespace=topologyNamespace.value.trim()
 const issuePanel=$('#topologyIssues');issuePanel.hidden=true;issuePanel.open=false
 topologyRequest?.abort();topologyDetailRequest?.abort();clearTimeout(topologyFlowTimer)
 renderTopologyFlows({connected:false})
 topologyData=null;topologyColumns.replaceChildren();$('#topologyCanvas').width=0
 $('#topologyLinks').replaceChildren();$('#topologyRead').hidden=$('#topologyDetails').hidden=true
 $('#topologySelection').textContent='자원을 선택하면 연결을 확인할 수 있습니다'
 if(!valid(namespace)){topologyStatus.textContent='네임스페이스를 지정하세요.';return}
 const controller=new AbortController();topologyRequest=controller
 topologyStatus.textContent='조회 중…'
 try{
  const data=await api({action:'topology',namespace},controller.signal,{inlineForbidden:true})
  if(controller.signal.aborted||!topologyDialog.open)return
  renderTopology(data,namespace)
  void pollTopologyFlows(namespace,controller.signal)
  const issues=data.issues.map(i=>i.kind+' '+(i.partial?'일부':i.status===403?'권한 없음':i.status===404?'API 없음':'조회 실패'))
  topologyStatus.textContent=(data.simulated?'DEV 예시 · ':'')+'자원 '+data.nodes.length+'개 · 연결 '+data.edges.length+'개'+(data.truncated?' · 표시 한도 도달':'')
  if(issues.length){
   issuePanel.querySelector('summary').textContent='조회 제한 · '+issues.length+'개 유형'
   issuePanel.querySelector('ul').replaceChildren(...issues.map(issue=>textElement('li',issue)))
   issuePanel.hidden=false
  }
 }catch(err){if(!controller.signal.aborted)topologyStatus.textContent=err instanceof TypeError
  ?'콘솔 서버에 연결할 수 없습니다. 연결을 확인한 뒤 다시 조회하세요.':err.message}
}
$('#topologyOpen').hidden=$('#homeTopology').hidden=!goEnabled
for(const shortcut of $('#homeMapRoutes').querySelectorAll('[data-kind]')){
 shortcut.onclick=run(()=>{kind.value=shortcut.dataset.kind;mode(false);return refresh()})
}
function openTopology(){
 topologyNamespace.value=ns.disabled?'':ns.value.trim()
 topologyDialog.showModal()
 return loadTopology()
}
bind('topologyOpen',openTopology)
bind('homeTopology',openTopology)
topologyForm.onsubmit=event=>{event.preventDefault();void loadTopology()}
$('#topologyClose').onclick=()=>topologyDialog.close()
topologyDialog.addEventListener('close',()=>{topologyRequest?.abort();topologyDetailRequest?.abort();clearTimeout(topologyFlowTimer)})
new ResizeObserver(drawTopology).observe($('#topologyMap'))

if(passwordMode){
 const open=$('#localUsersButton'),dialog=$('#localUsers'),form=$('#userEdit'),message=$('#userNotice'),rows=$('#userRows'),filter=$('#filterUser')
 let users=[],groups=[],subjects={},action,target
 fetch('./targets',{cache:'no-store'}).then(async res=>{
  if(!res.ok)throw Error()
  const {current,clusters,admin,username}=await res.json()
  open.hidden=!admin
  clusterSelect.replaceChildren(...clusters.map(key=>new Option(key,key)))
  clusterSelect.value=current;clusterSelect.disabled=clusters.length<2
  clusterSelect.onchange=()=>location.assign(clusterSelect.value==='primary'?'/console/':'/console/clusters/'+encodeURIComponent(clusterSelect.value)+'/')
  accountButton.title=username
  bindAccess(admin,username,current)
 }).catch(()=>{clusterSelect.title='클러스터 연결 정보를 읽지 못했습니다.'})
 const labels={profile:'정보 수정',create:'사용자 생성',password:'비밀번호 변경',lock:'계정 잠금',unlock:'잠금 해제',delete:'계정 삭제'}
 function edit(key,user){
  action=key;target=user
  form.reset();form.hidden=false;message.textContent=''
  $('#userAction').textContent=labels[key]
  form.elements.username.value=user?.Name||''
  form.elements.username.readOnly=!!user
  for(const field of [form.elements.display,form.elements.expires])field.parentElement.hidden=key!=='profile'
  form.elements.display.value=user?.Display||''
  if(user?.Expires){
   const time=new Date(user.Expires*1000)
   form.elements.expires.value=new Date(time.getTime()-time.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  const secret=form.elements.password
  secret.disabled=!['create','password'].includes(key)
  secret.parentElement.hidden=secret.disabled
  if(key==='delete')message.textContent='삭제한 계정은 복구할 수 없습니다.'
  if(!user)form.elements.username.focus()
  else if(!secret.disabled)secret.focus()
 }
 function render(){
  rows.replaceChildren()
  for(const u of users.filter(u=>u.Name.includes(filter.value.trim()))){
   const row=document.createElement('div'),name=document.createElement('strong'),state=document.createElement('span')
   row.className='row';row.style.cssText='padding:14px 0;border-bottom:1px solid #8884;flex-wrap:wrap;overflow-wrap:anywhere'
   const external=/^(ldap|oidc):/.test(u.Name)&&!u.Admin
   name.textContent=u.Display?u.Display+' ('+u.Name+')':u.Name;state.textContent=u.Admin?'관리자 · '+(u.Source==='secret'?'Secret 관리':'초기 계정'):u.Disabled?'잠김':'활성'
   if(u.Expires)state.textContent+=(u.Expires*1000<=Date.now()?' · 만료됨 ':' · 만료 예정 ')+new Date(u.Expires*1000).toLocaleString()
   if(external)state.textContent=u.Name.split(':')[0].toUpperCase()+' · '+state.textContent
   row.append(name,state)
   if(!u.Admin)row.append(identifier(subjects[u.Name]))
   for(const key of u.Admin?(u.Source==='secret'?[]:['password']):['profile',...(external?[]:['password']),u.Disabled?'unlock':'lock','delete']){
    const b=document.createElement('button');b.textContent=labels[key];b.onclick=()=>edit(key,u);row.append(b)
   }
   rows.append(row)
  }
  if(!rows.childElementCount)rows.textContent='일치하는 사용자가 없습니다.'
 }
 async function request(body){
  const res=await fetch('./accounts',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
  if(res.status===401){location.assign('/login');throw Error('다시 로그인하세요.')}
  const data=await res.json()
  if(!res.ok)throw Error(data.error||'계정 요청 실패')
  return data
 }
 function identifier(value){
  const code=document.createElement('code')
  code.textContent=value;code.style.cssText='flex-basis:100%;overflow-wrap:anywhere;user-select:all'
  return code
 }
 const groupForm=$('#groupEdit'),groupRows=$('#groupRows')
 let groupAction,groupTarget
 function editGroup(key,g){
  groupAction=key;groupTarget=g
  groupForm.hidden=false
  $('#groupAction').textContent={'group-create':'새 그룹','group-delete':'그룹과 구성원 연결을 삭제합니다. Kubernetes 바인딩은 별도로 정리하세요.','group-rename':'그룹 이름 변경'}[key]
  groupForm.elements.groupName.value=g?.Name||''
  groupForm.elements.groupName.readOnly=key==='group-delete'
  groupForm.elements.groupName.focus()
 }
 $('#newGroup').onclick=()=>editGroup('group-create')
 $('#cancelGroup').onclick=()=>groupForm.hidden=true
 async function updateGroup(payload){
  try{await request(payload);groupForm.hidden=true;message.textContent='그룹 변경 완료';await reload()}
  catch(err){message.textContent=err.message;message.scrollIntoView({block:'nearest'})}
 }
 groupForm.onsubmit=e=>{
  e.preventDefault()
  void updateGroup({action:groupAction,name:groupForm.elements.groupName.value,groupID:groupTarget?.ID})
 }
 function renderGroups(){
  groupRows.replaceChildren()
  for(const g of groups){
   const row=document.createElement('div'),title=document.createElement('strong')
   row.className='row';row.style.cssText='padding:16px 0;gap:10px;flex-wrap:wrap;overflow-wrap:anywhere;border-top:1px solid #8884'
   title.textContent=g.Name+' · '+g.Members.length+'명';row.append(title)
   const button=(text,fn)=>{const b=document.createElement('button');b.textContent=text;b.onclick=fn;row.append(b)}
   button('이름 변경',()=>editGroup('group-rename',g));button('삭제',()=>editGroup('group-delete',g));row.append(identifier(g.Subject))
   const select=document.createElement('select')
   select.setAttribute('aria-label',g.Name+'에 추가할 사용자')
   for(const u of users.filter(u=>!u.Admin)){
    if(g.Members.includes(u.ID))button(u.Name+' · 제외',()=>updateGroup({action:'leave',id:u.ID,groupID:g.ID}))
    else select.add(new Option(u.Name,u.ID))
   }
   if(select.length){
    row.append(select);button('구성원 추가',()=>updateGroup({action:'join',id:Number(select.value),groupID:g.ID}))
   }
   groupRows.append(row)
  }
  if(!groups.length)groupRows.textContent='등록한 그룹이 없습니다.'
 }
 async function reload(){({users,groups,subjects}=await request());render();renderGroups()}
 open.onclick=()=>{dialog.showModal();groupForm.hidden=true;groupRows.replaceChildren();rows.replaceChildren();users=[];filter.value='';message.textContent='';reload().catch(e=>message.textContent=e.message)}
 filter.oninput=render
 $('#usersClose').onclick=()=>dialog.close()
 dialog.onclose=$('#cancelUser').onclick=()=>{form.reset();form.hidden=true}
 $('#newUser').onclick=()=>edit('create')
 form.onsubmit=async e=>{
  e.preventDefault()
  const button=form.querySelector('[type=submit]')
  button.disabled=true
  try{
   await request({action,name:form.elements.username.value,password:form.elements.password.value,display:form.elements.display.value,expires:Math.floor((form.elements.expires.value?new Date(form.elements.expires.value).getTime():0)/1000),id:target?.ID,version:target?.Version})
   form.hidden=true;message.textContent=labels[action]+' 완료';filter.value='';await reload()
  }catch(err){message.textContent=err.message}
  finally{form.elements.password.value='';button.disabled=false}
 }
}

function bindAccess(admin,username,current){
 const button=$('#localAccessButton'),modal=$('#localAccess'),form=$('#reviewAccess'),info=$('#accessInfo'),result=$('#reviewResult'),list=$('#sessionList')
 button.hidden=false
 const call=async(path,payload)=>{
  const res=await fetch('./'+path,payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{cache:'no-store'})
  if(res.status===401){location.assign('/login');throw Error('다시 로그인하세요.')}
  const data=await res.json()
  if(!res.ok)throw Error(data.error||'요청 실패')
  return data
 }
 async function refresh(){
  list.replaceChildren()
  try{
   const data=await call('sessions')
   for(const entry of data.sessions.sort((a,b)=>b.started.localeCompare(a.started))){
    const row=document.createElement('div'),text=document.createElement('span'),end=document.createElement('button')
    row.className='row';row.style.cssText='padding:12px 0;gap:10px;flex-wrap:wrap;border-top:1px solid #8884'
    text.textContent=entry.name+(entry.current?' · 현재 세션':'')+' · 로그인 '+new Date(entry.started).toLocaleString()+' · 만료 '+new Date(entry.expires).toLocaleString()
    end.className='push';end.textContent='세션 종료'
    end.onclick=async()=>{
     end.disabled=true
     try{await call('sessions',{id:entry.id});if(entry.current)location.assign('/login');else await refresh()}
     catch(e){info.textContent=e.message;end.disabled=false}
    }
    row.append(text,end);list.append(row)
   }
  }catch(e){list.textContent=e.message}
 }
 button.onclick=async()=>{
  modal.showModal();form.reset();result.textContent=''
  info.textContent='클러스터 '+current+' · '+(admin?'전체 사용자':'내 계정')
  const pick=form.elements.namedItem('name')
  pick.replaceChildren(new Option(username,username))
  form.elements.namespace.value=ns.value
  void refresh()
  if(admin)try{
   const data=await call('accounts')
   for(const u of data.users)if(!u.Disabled&&u.Name!==username)pick.add(new Option(u.Name,u.Name))
  }catch(e){info.textContent=e.message}
 }
 form.oninput=()=>{result.textContent=''}
 form.onsubmit=async e=>{
  e.preventDefault()
  const query=Object.fromEntries(new FormData(form))
  result.textContent='확인 중…'
  try{
   const data=await call('access-review',query)
   if(JSON.stringify(query)===JSON.stringify(Object.fromEntries(new FormData(form))))result.textContent=[data.allowed?'허용':'거부',current,query.name,query.namespace||'전체 범위',query.verb,query.resource,query.subresource,query.object].filter(Boolean).join(' · ')
  }catch(err){result.textContent=err.message}
 }
 if(admin){
  const box=$('#policyBox'),policy=$('#policyForm'),events=$('#accountEvents'),status=$('#policyInfo')
  box.hidden=false
  const labels={'factor-confirm':'2단계 인증 등록','factor-disable':'2단계 인증 해제','login':'로그인','login-failed':'로그인 실패','login-locked':'연속 실패로 잠금','login-blocked':'로그인 차단',logout:'로그아웃','policy-update':'정책 변경','session-end':'세션 종료',create:'사용자 생성',lock:'계정 잠금',unlock:'계정 잠금 해제',password:'비밀번호 변경',delete:'계정 삭제','group-create':'그룹 생성','group-delete':'그룹 삭제','group-rename':'그룹 이름 변경',join:'그룹 가입',leave:'그룹 제외'}
  async function loadPolicy(body){
   try{
    const data=await call('policy',body)
    for(const [key,value] of Object.entries(data.policy))policy.elements.namedItem(key).value=value
    events.replaceChildren()
    for(const item of data.events){
     const line=document.createElement('p')
     line.textContent=[new Date(item.at).toLocaleString(),item.actor,labels[item.action]||item.action,item.target].filter(Boolean).join(' · ')
     events.append(line)
    }
    status.textContent=body?'정책을 저장했습니다.':'최근 10,000건까지 보관합니다.'
   }catch(err){status.textContent=err.message}
  }
  box.ontoggle=()=>{if(box.open)void loadPolicy()}
  $('#policyRefresh').onclick=()=>loadPolicy()
  policy.onsubmit=e=>{e.preventDefault();void loadPolicy(Object.fromEntries(Array.from(new FormData(policy),([k,v])=>[k,Number(v)])))}
  modal.onclose=()=>box.open=false
 }
 const panel=$('#factorPanel'),factor=$('#factorForm'),help=$('#factorHelp'),value=$('#factorValue'),state=$('#factorStatus'),back=$('#factorReturn')
 panel.hidden=!admin&&/^(ldap|oidc):/.test(username)
 const submit=factor.querySelector('button')
 let step='',done=false
 function clearFactor(){
  factor.reset();value.textContent='';help.textContent='';state.textContent='';step=''
 }
 panel.ontoggle=async()=>{
  if(!panel.open){if(!done)clearFactor();return}
  if(done)return
  clearFactor();submit.disabled=true;factor.elements.password.disabled=true
  try{
   const data=await call('factor')
   step=data.enabled?'disable':'start'
   help.textContent=data.recovered?'복구 코드로 로그인했습니다. 비밀번호로 기존 인증을 해제하고 다시 등록하세요.':data.enabled?'현재 비밀번호와 인증 앱 코드로 해제할 수 있습니다.':'비밀번호를 확인한 후 인증 앱 등록 키를 발급합니다.'
   factor.elements.code.disabled=!data.enabled||data.recovered
   factor.elements.code.required=!factor.elements.code.disabled
   factor.elements.password.disabled=false
   submit.textContent=data.enabled?'인증 해제':'등록 시작'
   submit.disabled=false
  }catch(e){state.textContent=e.message}
 }
 factor.onsubmit=async e=>{
  e.preventDefault();submit.disabled=true
  try{
   const data=await call('factor',{action:step,password:factor.elements.password.value,code:factor.elements.code.value.trim()})
   if(!modal.open||!panel.open){if(data.recovery)location.assign('/login');return}
   if(data.secret){
    step='confirm';value.textContent=data.secret
    help.textContent='인증 앱에 아래 키를 시간 기반(SHA-1, 6자리, 30초)으로 추가하고 10분 안에 코드를 입력하세요.'
    factor.elements.code.disabled=false;factor.elements.code.required=true;submit.textContent='등록 확인';factor.elements.code.focus()
   }else{
    clearFactor();done=true;factor.hidden=true;back.hidden=false
    state.textContent=data.recovery?'한 번만 표시되는 일회용 복구 코드를 안전하게 보관하세요. 다음 인증 앱 코드로 다시 로그인하세요. 복구 코드 · '+data.recovery:'인증이 해제되었습니다. 다시 로그인하세요.'
   }
  }catch(err){state.textContent=err.message}
  finally{submit.disabled=false}
 }
 modal.addEventListener('close',()=>{panel.open=false;clearFactor();if(done)location.assign('/login')})
 $('#refreshSessions').onclick=refresh
 $('#accessClose').onclick=()=>{clearFactor();modal.close()}
}
