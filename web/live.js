// The installed console has no Playground lease.
const labRequests=document.body.dataset.playground==='full'?new AbortController():null
const $=s=>document.querySelector(s)
const navLabels=new Map([
 ['적용', 'Apply'],
 ['접속 정보', 'Connection info'],
 ['☆\u3000내 작업 공간', '☆\u3000My workspace'],
 ['알림 센터', 'Notifications'],
 ['작업 센터', 'Tasks'],
 ['보안 점검', 'Security'],
 ['자원 토폴로지', 'Resource topology'],
 ['노드 사용량', 'Node usage'],
 ['Pod 사용량', 'Pod usage'],
 ['네트워크 사용량', 'Network usage'],
 ['스토리지 사용량', 'Storage usage'],
 ['알림 및 이벤트', 'Alerts & events'],
 ['CSI 스냅샷', 'CSI snapshots'],
 ['VM 백업', 'VM backups'],
 ['구성요소 마켓플레이스', 'Marketplace'],
 ['레지스트리 · Zot', 'Registry · Zot'],
 ['CI 이벤트', 'CI events'],
 ['GitOps 소스', 'GitOps sources'],
 ['AI 서비스 관리', 'AI services'],
 ['클러스터 연결', 'Cluster connections'],
 ['사용자 관리', 'Users'],
 ['유효 권한 · 세션', 'Permissions & sessions'],
 ['내 권한', 'My permissions'],
 ['English · 탐색 메뉴', 'English navigation'],
 ['보안 점검 보고서', 'Security report'],
 ['이전 화면', 'Back'],
 ['새로고침', 'Refresh'],
 ['보고서 10개씩 조회', 'Review 10 reports'],
 ['닫기', 'Close'],
 ['내 작업 공간', 'My workspace'],

 ['클러스터 라이프사이클','Cluster lifecycle'],['사용 매뉴얼','User guide'],['학습 모드','Learning mode'],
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
 const selector='#sidebar summary,#sidebar button,header button,header label,#layoutDialog label,#layoutDialog button,#layoutTitle,#homeTitle,#homeDiagnosis,.home-events h2,#lifeTitle,#lifeBack,#securityTitle,#securityRefresh,#reviewImages,#personal h2,#personalClose,#taskPage h1,#taskPanel h2'
 for(const element of document.querySelectorAll(selector)){
  for(const node of element.childNodes){
   if(node.nodeType===Node.TEXT_NODE&&navLabels.has(node.data))translatedNodes.push([node,node.data])
  }
 }
 applyNavigation()
}
function englishUI(){return document.body.classList.contains('englishNav')}
function uiText(ko,en){return englishUI()?en:ko}
function statusEnglish(code){
 if(!englishUI())return ''
 return ({401:'Session expired. Sign in again.',403:'Permission denied.',404:'Resource not found. Check the selected scope.',409:'Resource changed. Refresh and review again.',429:'Request limit reached. Try again later.',502:'Cluster connection failed. Try again later.',503:'Service temporarily unavailable.',504:'Request timed out.'})[code]||''
}
function applyNavigation(){
 const english=englishUI()
 setNavCompact($('#navSize').getAttribute('aria-expanded')==='false')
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
$('#layoutButton').title='화면 설정'
$('#themeToggle').title='화면 테마 전환'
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
const portalPath=location.pathname.match(/^\/api\/infrastructure\/clusters\/([1-9]\d*)\/ki2\/?$/)
// The selector can already show the destination while requests still use this document's URL.
let noticeClusterId=portalPath?.[1]||clusterSelect.value
let noticeClusterName=portalPath?'클러스터 '+noticeClusterId:clusterSelect.selectedOptions[0]?.textContent||'현재 클러스터'
let leavingCluster=false
function switchCluster(url){
 leavingCluster=true
 location.assign(url)
}
window.addEventListener('pagehide',()=>{leavingCluster=true})
window.addEventListener('pageshow',event=>{
 if(event.persisted){leavingCluster=false;clusterSelect.value=noticeClusterId}
})
function noticeScope(entry){
 const i=entry.scope.indexOf(' / ')
 return i<0?entry.scope:noticeClusterName+entry.scope.slice(i)
}
async function loadClusterChoices(){
  if(!portalPath||document.body.dataset.passwordAuth==='true')return
  const current=portalPath[1]
  clusterSelect.replaceChildren(new Option('클러스터 '+current,current))
  try{
    const response=await fetch('/api/infrastructure/clusters',{cache:'no-store'})
    if(!response.ok)throw Error()
    const {clusters}=await response.json()
    const allowed=new Map(clusters.filter(c=>c.ki2Console===true && /^[1-9]\d*$/.test(String(c.id))).map(c=>[String(c.id),c.name||('클러스터 '+c.id)]))
    if(!allowed.has(current))return
    clusterSelect.replaceChildren(...Array.from(allowed,([id,name])=>new Option(name,id)))
    noticeClusterName=allowed.get(current)
    renderAlerts()
    clusterSelect.value=current
    clusterSelect.title=clusterSelect.selectedOptions[0]?.textContent||''
    clusterSelect.disabled=false
    clusterSelect.onchange=()=>{
      const id=clusterSelect.value
      if(id!==current&&allowed.has(id))switchCluster('/api/infrastructure/clusters/'+id+'/ki2/')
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
const notices=[],stack=$('#toastStack'),inbox=$('#noticeDrawer'),account=$('#accountDialog')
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
  const response=await fetch('/api/infrastructure/clusters',{cache:'no-store'})
  if(!response.ok)throw Error('연결 목록을 조회할 수 없습니다.')
  const {clusters}=await response.json()
  if(!clusters.length)list.textContent='등록된 클러스터가 없습니다.'
  for(const cluster of clusters){
   const item=document.createElement('li')
   const link=document.createElement('a')
   link.textContent=cluster.name
   link.href='/api/infrastructure/clusters/'+cluster.id+'/ki2/'
   const remove=button('연결 해제',async()=>{
    if(!confirm(cluster.name+' 연결을 해제할까요? 콘솔 연결 정보만 제거하며 실제 클러스터와 데이터는 유지됩니다.'))return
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
  location.assign('/api/infrastructure/clusters/'+result.id+'/ki2/')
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
 $('#accountInfo').textContent=sampleMode?'현재 베타는 예시 데이터로 열람 중입니다. 계정별 권한은 별도의 JS 데모에서 체험할 수 있습니다. 실제 인증 정보는 입력하지 마세요.':(localMode||passwordMode)?'설치 계정으로 로그인했습니다. Kubernetes 권한은 선택한 kubeconfig 컨텍스트를 따릅니다.':portalPath?'연결 포털 로그인 세션과 클러스터 권한을 사용합니다. 포털에서 로그인 후 콘솔을 다시 열어 주세요.':'현재 서버의 인증 프록시에서 로그인합니다.'
 $('#signIn').textContent=sampleMode?'예시 로그인 열기':(localMode||passwordMode)?'로그아웃':portalPath?'연결 포털로 이동':'다시 접속'
 $('#signIn').onclick=run(async()=>{
  account.close()
  if((localMode||passwordMode)&&!sampleMode){
   try{sessionStorage.removeItem('ki2.started')}catch{}
   const response=await fetch('/logout',{method:'POST',cache:'no-store'})
   if(!response.ok)throw Error('로그아웃 요청이 실패했습니다.')
   location.assign('/')
   return
  }
  if(sampleMode){if(preview)preview.click();else if(location.hostname==='127.0.0.1'&&location.port==='18742')location.assign('http://127.0.0.1:18744'+location.pathname+'?demo=login');else location.assign('./?demo=login')}
  else if(!localMode){if(portalPath)location.assign('/?view=infrastructure');else location.reload()}
 })
 account.showModal()
}
accountButton.textContent=sampleMode?'로그인':(localMode||passwordMode)?'접속 정보':portalPath?'SSO 계정':'로그인'
accountButton.onclick=openAccount
$('#closeAccount').onclick=()=>account.close()
const topologyPage=$('#topologyPage'),diagnosisPage=$('#diagnosisPage'),securityPage=$('#securityPage'),bell=$('#noticeBell'),noticePage=$('#noticePage'),noticeMain=$('main')
const alertOffset=()=>document.documentElement.style.setProperty('--notice-top',Math.ceil($('header').getBoundingClientRect().height)+'px')
new ResizeObserver(alertOffset).observe($('header'))
let noticeQueue=Promise.resolve()
function syncNotices(command){
 if(sampleMode||document.body.dataset.backend!=='go'){
  $('#noticeStorage').textContent='미리보기에서는 이 탭에만 알림이 표시됩니다.'
  return
 }
 const input=JSON.stringify(command)
 noticeQueue=noticeQueue.then(async()=>{
  const result=await api({action:'notifications',input},undefined,{silentProbe:true})
  if(command.op==='list'){
   const seen=new Set(notices.map(n=>n.id))
   for(const entry of result.items)if(!seen.has(entry.id))notices.push(entry)
   notices.sort((a,b)=>b.time-a.time)
   notices.length=Math.min(notices.length,50)
   renderAlerts()
  }
 }).catch(()=>{
  $('#noticeStorage').textContent='알림 이력을 동기화하지 못했습니다. 새로고침 후 다시 확인하세요.'
  $('#noticeStorageWarning').hidden=false
 })
}
function closeDrawer(){
 inbox.hidden=true
 bell.setAttribute('aria-expanded','false')
}
function showNotice(entry,toast){
 const card=document.createElement('article'),body=document.createElement('div'),meta=document.createElement('small')
 card.dataset.type=entry.type
 card.classList.toggle('success',!!entry.success)
 card.classList.toggle('unread',!entry.read)
 const label=document.createElement('strong')
 label.textContent=entry.type+(entry.count>1?' × '+entry.count:'')
 body.append(label,document.createTextNode(entry.title))
 meta.textContent=noticeScope(entry)+' · '+new Date(entry.time).toLocaleString('ko-KR')
 body.append(meta);card.append(body)
 if(entry.code===401)card.append(button('로그인',()=>{closeDrawer();reconnectConsole()}))
 if(toast){
  const close=button('×',()=>card.remove());close.setAttribute('aria-label','알림 닫기');card.append(close)
  stack.prepend(card);if(stack.childElementCount>3)stack.lastElementChild.remove()
  setTimeout(()=>card.remove(),6500)
 }else{
  const mark=button(entry.read?'읽지 않음으로':'읽음 처리',()=>{
   entry.read=!entry.read
   syncNotices({op:'read',ids:[entry.id],read:entry.read})
   entry.card?.remove()
   renderAlerts()
  })
  const actions=document.createElement('div')
  actions.className='row noticeLinks'
  if(entry.resource&&Array.from(kind.options).some(o=>o.value===entry.resource)&&(!entry.space||valid(entry.space))){
   actions.append(button('자원 목록',()=>{
    closeDrawer();exitNoticePage()
    ns.value=entry.space||'';kind.value=entry.resource;mode(false)
    return refresh()
   }))
   if(entry.resource==='pods'&&entry.code!==403&&entry.code!==401)actions.append(button('장애 분석',()=>{
    closeDrawer();exitNoticePage()
    ns.value=entry.space||'';kind.value='pods';mode(false)
    return refresh().then(diagnose)
   }))
  }
  actions.append(mark);card.append(actions)
 }
 return card
}
function renderAlerts(){
 const unread=notices.filter(n=>!n.read).length
 $('#alertCount').hidden=!unread
 $('#alertCount').textContent=unread
 bell.setAttribute('aria-label','알림 · 읽지 않음 '+unread+'건')
 $('#drawerCount').textContent='읽지 않음 '+unread+'건'
 $('#drawerRead').disabled=$('#pageRead').disabled=!unread
 $('#clearAlerts').disabled=!notices.length
 const fill=(target,entries)=>{
  target.replaceChildren(...entries.map(n=>showNotice(n,false)))
  if(!entries.length)target.textContent=notices.length?'조건에 맞는 알림이 없습니다.':'받은 알림이 없습니다.'
 }
 if(!inbox.hidden)fill($('#drawerList'),notices.slice(0,10))
 if(noticePage.hidden)return
 const q=$('#noticeQuery').value.trim().toLowerCase(),type=$('#noticeType').value
 const matches=notices.filter(n=>(!$('#onlyUnread').checked||!n.read)&&(!type||n.type===type)&&[n.title,noticeScope(n),n.type].join(' ').toLowerCase().includes(q))
 $('#noticeSummary').textContent='검색 결과 '+matches.length+'건 · 전체 '+notices.length+'건 · 읽지 않음 '+unread+'건'
 fill($('#alertList'),matches)
}
function queryScope(target,space){
 const cluster=noticeClusterName
 const range=space||(englishUI()?(globalKinds.has(target)?'Cluster-wide':'All namespaces'):(globalKinds.has(target)?'클러스터 범위':'전체 네임스페이스'))
 return {cluster,range}
}
function queryDenied(target,space){
 const {cluster,range}=queryScope(target,space)
 if(englishUI())return 'Permission denied. Cluster '+cluster+' · Scope '+range
 return '조회 권한이 없습니다. 클러스터 '+cluster+' · 조회 범위 '+range
}
function reportError(code,target,space=ns.value.trim()){
 if(!code&&leavingCluster)return
 const title=statusEnglish(code)||({401:'세션이 만료됐습니다. 다시 로그인하세요.',403:'권한이 없습니다.',404:'대상을 찾을 수 없습니다. 조회 범위를 확인하세요.',502:'클러스터 연결에 실패했습니다. 잠시 후 다시 조회하세요.',409:'자원이 변경됐습니다. 다시 조회하세요.',429:'요청 한도를 확인하고 잠시 후 다시 시도하세요.',503:'서비스가 일시적으로 응답하지 않습니다.',504:'응답 시간이 초과됐습니다.'})[code]||'요청을 처리하지 못했습니다.'+(code?' (HTTP '+code+')':'')
 const {cluster,range}=queryScope(target,space)
 const scope=[cluster,range,target].filter(Boolean).join(' / ')
 const key=[noticeClusterId,range,target].join('|')
 const now=Date.now(),prev=notices.find(n=>n.key===key&&n.code===code&&now-n.time<8000)
 if(prev){prev.card?.remove();notices.splice(notices.indexOf(prev),1)}
 const item={id:prev?.id,title,scope,key,code,resource:target,space,time:now,count:(prev?.count||0)+1}
 storeNotice(item)
}
function storeNotice(item){
 if(item.success||item.type==='정보')item.scope=[noticeClusterName,item.scope].filter(Boolean).join(' / ')
 item.type=item.success?'성공':item.code===403?'권한':item.code===409?'경고':item.type||'오류'
 item.read=false
 item.id??=crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(18)),v=>v.toString(16).padStart(2,'0')).join('')
 syncNotices({op:'add',item})
 notices.unshift(item);notices.length=Math.min(50,notices.length)
 if(inbox.hidden&&noticePage.hidden)item.card=showNotice(item,true)
 renderAlerts()
}
bell.onclick=()=>{
 hideTasks()
 if(!inbox.hidden){closeDrawer();return}
 collapse();stack.replaceChildren();inbox.hidden=false
 bell.setAttribute('aria-expanded','true');renderAlerts()
 $('#closeAlerts').focus()
}
$('#closeAlerts').onclick=()=>{closeDrawer();bell.focus()}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!inbox.hidden){closeDrawer();bell.focus()}
})
document.addEventListener('pointerdown',e=>{
 if(!inbox.hidden&&!inbox.contains(e.target)&&!bell.contains(e.target))closeDrawer()
})
const taskPage=$('#taskPage'),taskDrawer=$('#taskDrawer'),taskPanel=$('#taskPanel')
const taskLabels={partial:'일부 미확인',running:'진행 중',done:'완료',failed:'실패',stopped:'중단',interrupted:'작업 확인 필요'}
const taskLabelsEn={partial:'Partially verified',running:'Running',done:'Completed',failed:'Failed',stopped:'Stopped',interrupted:'Check result'}
function taskLabel(t){
 if(t.State==='running'&&t.StopRequested)return uiText('중단 요청됨','Stop requested')
 return (englishUI()?taskLabelsEn:taskLabels)[t.State]||t.State
}
function taskOutcome(t,single){
 if(t.State==='running'&&t.StopRequested)return single?
  uiText('추적 중단 요청을 받았습니다. 이미 반영된 변경은 유지됩니다.','Stop requested. Changes already applied will remain.'):
  uiText('현재 항목이 끝나면 후속 작업을 중단합니다.','Remaining steps will stop after the current one.')
 if(t.State==='stopped')return single?
  uiText('추적을 중단했습니다. 이미 적용된 변경은 유지됩니다. 대상 상태를 확인하세요.','Tracking stopped. Applied changes remain. Check the resource status.'):
  uiText('후속 작업을 중단했습니다. 완료한 항목은 유지됩니다.','Remaining steps stopped. Completed steps are retained.')
 if(t.State==='partial')return uiText('일부 보고서를 확인하지 못했습니다. 로그에서 해당 이미지를 확인하세요.','Some reports were unavailable. Check the log for affected images.')
 if(t.State==='failed'||t.State==='interrupted')return uiText('로그와 실제 대상 상태를 확인하세요. 다시 실행하려면 새로 검토하고 승인해야 합니다.','Check the log and current state. Review and approve again before retrying.')
 return ''
}
let authPaused=false
let lastTaskState='',selectedTask='',taskTimer,taskVersion=0,taskSignature='',taskAvailable=false
const taskAPI=cmd=>api({action:'helmtasks',input:JSON.stringify(cmd)},undefined,{silentProbe:true})
function hideTasks(){
 taskDrawer.hidden=true
 $('#taskBell').setAttribute('aria-expanded','false')
}
function openTasks(full){
 if(authPaused)return
 collapse();closeDrawer();hideTasks()
 if(full){
  exitNoticePage();noticeMain.hidden=true;taskPage.hidden=false;taskPage.append(taskPanel)
  $('#tasks').closest('.nav-area').open=true;syncNavigation();window.scrollTo(0,0)
 }else if(taskPage.hidden){
  taskDrawer.append(taskPanel);taskDrawer.hidden=false;$('#taskBell').setAttribute('aria-expanded','true')
 }
 $('#taskFull').hidden=!taskPage.hidden
 taskPanel.querySelector('h2').textContent=uiText('작업 센터','Task center')
 $('#taskFull').textContent=uiText('전체 이력','Full history')
 $('#taskDetail .row strong').textContent=uiText('작업 단계','Steps')
 $('#taskStages').nextElementSibling.textContent=uiText('작업 로그 · 최근 500줄','Log · Last 500 lines')
 $('#taskReview').textContent=uiText('대상 다시 검토','Review target')
 $('#taskClose').textContent=taskPage.hidden?uiText('닫기','Close'):uiText('이전 화면','Back')
 pollTasks()
}
$('#taskBell').onclick=()=>taskDrawer.hidden?openTasks(false):hideTasks()
$('#tasks').onclick=$('#taskFull').onclick=()=>openTasks(true)
$('#taskClose').onclick=()=>{if(taskPage.hidden)hideTasks();else exitNoticePage();$('#taskBell').focus()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!taskDrawer.hidden)hideTasks()})
async function enqueueTasks(tickets){
 const result=await taskAPI({op:'start',tickets})
 if(!result.id)throw Error('작업 등록 결과를 확인하세요.')
 selectedTask=result.id
 taskSignature=''
 openTasks(false)
}
async function pollTasks(){
 if(authPaused||labRequests?.signal.aborted)return
 clearTimeout(taskTimer)
 const version=++taskVersion
 let busy=false
 try{
  const {items}=await taskAPI({op:'list'})
  if(version!==taskVersion||!Array.isArray(items))return
  taskAvailable=true
  for(const id of ['taskBell','tasks','marketBackgroundLabel'])$('#'+id).hidden=false
  const state=JSON.stringify(items.map(t=>[t.ID,t.State]))
  if(lastTaskState&&lastTaskState!==state&&items.some(t=>t.State!=='running'))syncNotices({op:'list'})
  lastTaskState=state
  const active=items.filter(x=>x.State==='running')
  busy=active.length>0
  $('#taskBadge').hidden=!busy
  $('#taskBadge').textContent=active.length
  $('#taskSummary').textContent=noticeClusterName+uiText(' · 진행 '+active.length+'건 · 최근 '+items.length+'건',' · Running '+active.length+' · Recent '+items.length)
  $('#taskError').textContent=''
  if(taskPage.hidden&&taskDrawer.hidden)return
  const chosen=items.find(x=>x.ID===selectedTask)||items[0]
  const signature=JSON.stringify([items,chosen?.ID,englishUI()])
  if(taskSignature!==signature){
   taskSignature=signature
   const list=$('#taskRows')
   list.replaceChildren()
   for(const t of items){
    const row=document.createElement('button')
    row.setAttribute('aria-pressed',String(t===chosen))
    row.onclick=()=>{selectedTask=t.ID;pollTasks()}
    const title=document.createElement('strong'),meta=document.createElement('small'),meter=document.createElement('progress')
    title.textContent=t.Releases[0]+(t.Releases.length>1?uiText(' 외 '+(t.Releases.length-1)+'개',' + '+(t.Releases.length-1)):'')
    meta.textContent=taskLabel(t)+' · '+t.Done+'/'+t.Releases.length+' · '+new Date(t.Started).toLocaleString(uiText('ko-KR','en-US'))
    meter.max=t.Releases.length;meter.value=t.Done
    row.append(title,meta,meter);list.append(row)
   }
   if(!chosen)list.textContent=uiText('아직 등록된 작업이 없습니다.','No tasks yet.')
   $('#taskDetail').hidden=!chosen
   if(chosen){
    $('#taskStages').replaceChildren(...chosen.Releases.map((label,i)=>textElement('li',(i<chosen.Done?(chosen.State==='partial'?uiText('조회 시도','Attempted'):taskLabel({State:'done'})):i===chosen.Done?taskLabel(chosen):chosen.State==='running'?uiText('대기','Waiting'):uiText('미실행','Not started'))+' · '+label)))
    const resourceTask=chosen.Releases[0].split(' · ')
    const single=resourceTask.length===3&&resourceTask[0]!=='CVE'
    $('#taskStop').hidden=chosen.State!=='running'||(!single&&chosen.Done+1>=chosen.Releases.length)
    $('#taskOutcome').textContent=taskOutcome(chosen,single)
    $('#taskStop').textContent=chosen.StopRequested?uiText('중단 요청됨','Stop requested'):single?uiText('추적 중단 · 변경 유지','Stop tracking · Keep changes'):uiText('현재 항목 완료 후 중단','Stop after current step')
    $('#taskReview').hidden=!single||chosen.State==='running'||!menus.has(resourceTask[1])
    $('#taskReview').onclick=run(async()=>{
     const [namespace,name]=resourceTask[2].split('/')
     exitNoticePage()
     await selectFoundResource(resourceTask[1],name,namespace)
    })
    const stop=$('#taskStop')
    stop.disabled=!!chosen.StopRequested
    stop.onclick=run(async()=>{
     stop.disabled=true
     try{await taskAPI({op:'stop',id:chosen.ID})}
     finally{
      if($('#taskLog').dataset.task===chosen.ID){
       taskSignature=''
       await pollTasks()
      }
     }
    })
    if($('#taskLog').dataset.task!==chosen.ID){$('#taskLog').dataset.task=chosen.ID;$('#taskLog').textContent=''}
   }
  }
  if(chosen){
   const {lines}=await taskAPI({op:'logs',id:chosen.ID})
   if(version!==taskVersion)return
   const el=$('#taskLog'),tail=el.scrollHeight-el.scrollTop-el.clientHeight<32
   const content=lines.join('\n')||(chosen.State==='running'?uiText('로그 수신 대기 중…','Waiting for logs…'):uiText('기록된 로그가 없습니다.','No logs recorded.'))
   if(el.textContent!==content){el.textContent=content;if(tail)el.scrollTop=el.scrollHeight}
  }
 }catch(err){if(version===taskVersion)$('#taskError').textContent=uiText('작업 조회 실패 · ','Failed to load tasks · ')+(statusEnglish(err.status)||err.message)}
 finally{if(version===taskVersion&&taskAvailable)taskTimer=setTimeout(pollTasks,busy?1300:12000)}
}
if(document.body.dataset.backend==='go'&&!sampleMode)pollTasks()

function exitNoticePage(){
 if(!$('#aiPage').hidden){$('#aiPage').hidden=true;noticeMain.hidden=false;syncNavigation()}
 if(!$('#lifePage').hidden)leaveLifecycle()
 if(!$('#guidePage').hidden){$('#guidePage').hidden=true;noticeMain.hidden=false;syncNavigation()}
 hideTasks()
 if(!taskPage.hidden){taskPage.hidden=true;noticeMain.hidden=false;syncNavigation()}
 if(noticePage.hidden&&securityPage.hidden&&diagnosisPage.hidden&&topologyPage.hidden)return
 if(!topologyPage.hidden){
  if(document.fullscreenElement===topologyPage)void document.exitFullscreen()
  topologyPage.hidden=true
  topologyRequest?.abort();topologyDetailRequest?.abort();clearTimeout(topologyFlowTimer)
  closeTopologyOptions()
 }
 if(!diagnosisPage.hidden){
  diagnosisController?.abort();diagnosisLLMRequest?.abort()
  diagnosisPage.hidden=true
 }
 if(!securityPage.hidden){
  securityRequest?.abort()
  securityPage.hidden=true
  securityResults.replaceChildren()
  $('#reviewImages').onclick=null
 }
 noticePage.hidden=true;noticeMain.hidden=false
 syncNavigation()
}
$('#sidebar').addEventListener('click',e=>{
 if(e.target.closest('button:not([aria-expanded])')&&!e.target.closest('#alerts'))exitNoticePage()
},true)
$('#alerts').onclick=$('#openAllAlerts').onclick=()=>{
 exitNoticePage();collapse();closeDrawer();stack.replaceChildren()
 noticeMain.hidden=true;noticePage.hidden=false
 $('#alerts').closest('.nav-area').open=true
 syncNavigation()
 $('#noticeQuery').value='';$('#noticeType').value='';$('#onlyUnread').checked=false
 renderAlerts();window.scrollTo(0,0);$('#noticeHeading').focus({preventScroll:true})
}
$('#noticeBack').onclick=()=>{exitNoticePage();bell.focus()}
$('#noticeQuery').oninput=$('#noticeType').onchange=$('#onlyUnread').onchange=renderAlerts
$('#drawerRead').onclick=$('#pageRead').onclick=()=>{
 syncNotices({op:'read',ids:notices.map(n=>n.id),read:true})
 for(const n of notices)n.read=true
 stack.replaceChildren();renderAlerts()
}
$('#clearAlerts').onclick=()=>{
 syncNotices({op:'clear',ids:notices.map(n=>n.id)})
 notices.length=0;stack.replaceChildren();renderAlerts()
}
syncNotices({op:'list'})
const message=(s,bad=false)=>{notice.textContent=s;notice.className=bad?'bad':'';if(bad&&(!notices[0]||Date.now()-notices[0].time>500))reportError(0,$('#page').textContent)}
function run(fn){return async()=>{try{await fn()}catch(e){if(e.name!=='AbortError')message(e.message,true)}}}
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
function setNavCompact(compact){
 const toggle=$('#navSize')
 toggle.closest('.shell').classList.toggle('compact',compact)
 toggle.textContent=compact?'☰':englishUI()?'‹ Collapse menu':'‹ 메뉴 접기'
 toggle.title=englishUI()?(compact?'Expand menu':'Collapse menu'):(compact?'메뉴 펼치기':'메뉴 접기')
 toggle.setAttribute('aria-label',toggle.title)
 toggle.setAttribute('aria-expanded',String(!compact))
}
try{setNavCompact(localStorage.getItem('ki2.navCompact')==='1')}catch{}
$('#navSize').onclick=()=>{
 const compact=$('#navSize').getAttribute('aria-expanded')==='true'
 setNavCompact(compact)
 try{localStorage.setItem('ki2.navCompact',compact?'1':'0')}catch{}
}
const navigationDialogs={

 studioDialog:'studio',componentsDialog:'marketOpen',registryDialog:'registry',
 connectionsDialog:'connectionsButton'
}
function syncNavigation(){
 const opened=Object.keys(navigationDialogs).find(id=>document.getElementById(id)?.open)
 let selected
 if(opened)selected=document.getElementById(navigationDialogs[opened])
 else if(!$('#aiPage').hidden)selected=$('#aiOpen')
 else if(!$('#lifePage').hidden)selected=$('#lifeOpen')
 else if(!$('#guidePage').hidden)selected=$('#manualOpen')
 else if(!taskPage.hidden)selected=$('#tasks')
 else if(!topologyPage.hidden)selected=$('#topologyOpen')
 else if(!diagnosisPage.hidden)selected=$('#diagnose')
 else if(!securityPage.hidden)selected=$('#securityOpen')
 else if(!noticePage.hidden)selected=$('#alerts')
 else if(monitoring)selected=monitorSection==='overview'?$('#monitor'):Array.from(monitorNav.children).find(item=>item.dataset.view===monitorSection)
 else if(home)selected=$('#home')
 else if(helm)selected=$('#helm')
 else selected=menus.get(kind.value)?.item||$('#resources')
 for(const item of document.querySelectorAll('#sidebar button.active,#sidebar button[aria-current]')){
  if(item===selected)continue
  item.classList.remove('active')
  item.removeAttribute('aria-current')
 }
 if(selected){
  selected.classList.add('active')
  selected.setAttribute('aria-current','page')
 }
}
function heading(){
 $('#guideOpen').hidden=monitoring||helm||kind.value==='all'
 const help=guideCatalog.get(kind.value===secretMetadataResource?'secrets':kind.value.split('/').pop())
 $('#guideHint').textContent=help&&!$('#guideOpen').hidden?help.title+' · '+help.summary+' '+help.tip:''
 syncNavigation()
 if(monitoring){
  $('#page').textContent=monitorSection==='overview'?'모니터링':'모니터링 / '+monitorViews.get(monitorSection)
  $('#crumb').textContent='운영 현황  /  '+(ns.value.trim()||'전체 네임스페이스')
  for(const id of ['#columns','#kindLabel'])$(id).hidden=true
  $('#all').hidden=false
  return
 }
 const {group,label}=menus.get(kind.value)||{label:'자원 관리'}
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
 if($('#search').value.trim())$('#blank').append(button('검색 초기화',()=>{$('#search').value='';filter();$('#search').focus()}))
 else if(!$('#guideOpen').hidden)$('#blank').append(button('자원 설명 보기',()=>$('#guideOpen').click()))
}
function filter(){
 const q=$('#search').value.trim().toLowerCase()
 let count=0
 for(const li of list.children){li.hidden=!li.dataset.filter.includes(q);if(!li.hidden)count++}
 $('#blank').hidden=true
 if(!count&&!notice.classList.contains('bad')&&!list.hasAttribute('aria-busy'))empty(q?'검색 결과가 없습니다.':'표시할 자원이 없습니다.',q?'검색어를 바꿔 보세요.':'조회 범위와 자원 종류를 확인하세요.')
 if(!notice.classList.contains('bad'))message((q?count+' / ':'')+list.children.length+'개'+(list.dataset.note||''))
}
function scaleBar(label,value,limit,warning=false){
 const box=document.createElement('span')
 box.className='scaleBar'
 const text=document.createElement('span')
 text.textContent=label
 const bar=document.createElement('span')
 bar.className='scaleTrack'
 const fill=document.createElement('span')
 fill.style.width=Math.min(100,Math.max(0,100*value/Math.max(1,limit)))+'%'
 fill.style.background=warning?'#dc692d':'#168668'
 bar.append(fill)
 bar.setAttribute('aria-hidden','true')
 box.append(text,bar)
 return box
}
function scaleGraphs(phase,x){
 const r=/^(\d+)\/(\d+)$/.exec(x.phase)
 if(r)phase.append(scaleBar('Ready '+r[1]+' / '+r[2],Number(r[1]),Number(r[2]),r[1]!==r[2]))
 if(x.hpa){
  const {current,desired,min,max}=x.hpa
  phase.append(scaleBar('현재 '+current+'개 · 범위 '+min+'–'+max,current,max),scaleBar('목표 '+desired+'개',desired,max,desired!==current))
 }
 for(const v of x.vpa||[])phase.append(scaleBar(v.label+' 권장 '+v.target+' / 상한 '+v.upper,v.ratio,1))
}
function replicaSteps(b,x){
 if(x.scaleOwner){
  const hint=document.createElement('small')
  hint.textContent=x.scaleOwner+'에서 조정'
  return [hint]
 }
 const count=Number(/^\d+\/(\d+)$/.exec(x.phase)?.[1])
 return [1,-1].map(step=>{
  const next=count+step
  const name=step>0?'Pod 늘리기':'Pod 줄이기'
  const btn=button('',()=>compare({...b,action:'scale',expectedreplicas:count,replicas:next}))
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg')
  icon.setAttribute('viewBox','0 0 16 16')
  icon.setAttribute('aria-hidden','true')
  const path=document.createElementNS(icon.namespaceURI,'path')
  path.setAttribute('d',step>0?'M3 10.5 8 5.5 13 10.5':'M3 5.5 8 10.5 13 5.5')
  icon.append(path);btn.append(icon)
  btn.disabled=!Number.isInteger(count)||next<0||next>2147483647
  btn.title=x.name+' · '+name+' · '+count+' → '+next
  btn.setAttribute('aria-label',name+' '+x.name)
  return btn
 })
}
const widgetNames=['노드','Pods','Services','PVC','가상머신','Pod CPU','Pod 메모리']
function personalDefaults(){return {pins:[],recent:[],widgets:[...widgetNames],hidden:[],menus:[]}}
let prefKey='',preferences=personalDefaults()
function personalRef(x){
 if(!x||!menus.has(x.resource)||['secrets','secret-metadata'].includes(x.resource)||typeof x.name!=='string'||!x.name||x.name.length>253)return null
 if(x.namespace!=null&&typeof x.namespace!=='string')return null
 return {resource:x.resource,name:x.name,namespace:x.namespace||''}
}
function savePersonal(){
 if(prefKey)try{localStorage.setItem(prefKey,JSON.stringify(preferences))}catch{message(uiText('브라우저 설정을 저장할 수 없습니다.','Unable to save browser preferences.'),true)}
}
function applyPersonal(){
 for(const card of document.querySelectorAll('#homeInventory [data-widget]')){
  card.style.order=String(preferences.widgets.indexOf(card.dataset.widget))
  card.hidden=preferences.hidden.includes(card.dataset.widget)
 }
 for(const [id,menu] of menus)menu.item.classList.toggle('pref-hidden',preferences.menus.includes(id))
}
let preferredKey=''
let fleetRequest
function configureFleet(ids){
 const targets=[...new Set(ids.filter(id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)))]
 const panel=$('#fleetPanel'),rows=$('#fleetRows'),refresh=$('#fleetRefresh')
 fleetRequest?.abort();rows.replaceChildren()
 panel.hidden=targets.length<2
 if(panel.hidden)return
 panel.querySelector('h2').textContent=uiText('연결 클러스터','Connected clusters')
 refresh.textContent=uiText('전체 상태 조회','Check all clusters')
 refresh.onclick=async()=>{
  fleetRequest?.abort()
  const request=fleetRequest=new AbortController()
  rows.replaceChildren()
  const queue=targets.map(id=>{
   const card=document.createElement('article'),info=guideEl('p',uiText('조회 대기','Queued'))
   const link=guideEl('a',uiText('클러스터 열기','Open cluster'))
   link.href=localClusterPath(id)
   card.append(guideEl('strong',id),info,link);rows.append(card)
   return {id,info}
  })
  async function worker(){
   while(queue.length&&!request.signal.aborted){
    const {id,info}=queue.shift()
    info.textContent=uiText('조회 중…','Checking…')
    const timer=new AbortController(),cancel=()=>timer.abort()
    request.signal.addEventListener('abort',cancel,{once:true})
    const timeout=setTimeout(cancel,25000)
    try{
     const res=await consoleRequest(localClusterPath(id)+'api/operations',{method:'POST',signal:timer.signal,cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-KI2-Action':'1','X-KI2-Client':document.body.dataset.apiClient||'v0.2.0-beta.1'},body:JSON.stringify({action:'cluster-preflight'})})
     if(res.status===401){if(!request.signal.aborted)pauseForLogin();return}
     if(!res.ok){info.textContent=res.status===403?uiText('조회 권한 없음','Access denied'):'HTTP '+res.status;continue}
     const data=await res.json()
     if(request.signal.aborted)return
     const count=x=>x?.status===403?uiText('권한 없음','Denied'):x?.status===200&&!x.partial&&Array.isArray(x.items)?x.items.length:'—'
     const {score}=clusterHealth(data)
     info.textContent='Nodes '+count(data.nodes)+' · Pods '+count(data.pods)+' · Health '+(score===null?'—':score+'%')
    }catch{if(!request.signal.aborted)info.textContent=timer.signal.aborted?uiText('시간 초과','Timeout'):uiText('조회 실패','Failed')}
    finally{clearTimeout(timeout);request.signal.removeEventListener('abort',cancel)}
   }
  }
  await Promise.all([worker(),worker(),worker()])
 }
}
function localClusterPath(id){
 return id==='primary'?'/console/':'/console/clusters/'+encodeURIComponent(id)+'/'
}
function loadPersonal(username,current){
 preferences=personalDefaults()
 prefKey=username&&current?'ki2.prefs.1.'+JSON.stringify([username,current]):''
 preferredKey=prefKey?'ki2.start.1.'+username:''
 $('#personalBody').replaceChildren()
 if($('#personal').open)$('#personal').close()
 try{
  const data=prefKey&&JSON.parse(localStorage.getItem(prefKey))
  if(data&&Object.keys(preferences).every(k=>Array.isArray(data[k]))){
   for(const key of ['pins','recent'])preferences[key]=data[key].map(personalRef).filter(Boolean).slice(0,key==='pins'?20:8)
   preferences.widgets=[...new Set([...data.widgets.filter(x=>widgetNames.includes(x)),...widgetNames])]
   preferences.hidden=data.hidden.filter(x=>widgetNames.includes(x))
   preferences.menus=data.menus.filter(x=>menus.has(x))
  }
 }catch{}
 applyPersonal()
 for(const el of document.querySelectorAll('[data-star]'))el.setAttribute('aria-pressed',String(preferences.pins.some(x=>resourceKey(x)===el.dataset.star)))
}
const resourceKey=x=>JSON.stringify([x.resource,x.namespace||'',x.name])
function rememberRecent(b){
 const ref=personalRef(b)
 if(!ref)return
 preferences.recent=[ref,...preferences.recent.filter(x=>resourceKey(x)!==resourceKey(b))].slice(0,8)
 savePersonal()
}
function starControl(b){
 const key=resourceKey(b),star=button('☆',()=>{
  const include=!preferences.pins.some(x=>resourceKey(x)===key)
  if(include&&preferences.pins.length>=20)throw Error(uiText('즐겨찾기는 최대 20개까지 저장됩니다.','You can save up to 20 favorites.'))
  preferences.pins=include?[personalRef(b),...preferences.pins]:preferences.pins.filter(x=>resourceKey(x)!==key)
  star.setAttribute('aria-pressed',String(include));savePersonal()
 })
 star.dataset.star=key
 star.setAttribute('aria-label',b.name+uiText(' 즐겨찾기',' favorite'))
 star.setAttribute('aria-pressed',String(preferences.pins.some(x=>resourceKey(x)===key)))
 return star
}
function drawPersonal(){
 $('#personal h2').textContent=uiText('내 작업 공간','My workspace')
 $('#personalClose').textContent=uiText('닫기','Close')
 $('#personal p').textContent=uiText('현재 브라우저의 계정·클러스터별 설정입니다. 공용 기기에서는 이용 후 기록을 지워 주세요.','Preferences are stored in this browser by account and cluster. Clear your history on shared devices.')
 const root=$('#personalBody');root.replaceChildren()
 if(preferredKey&&clusterSelect.options.length>1){
  const select=document.createElement('select'),field=guideEl('label',uiText('로그인 기본 클러스터','Default cluster at sign-in'))
  select.add(new Option(uiText('기본 설정 사용','Use default'),''))
  for(const option of clusterSelect.options)select.add(new Option(option.text,option.value))
  try{select.value=localStorage.getItem(preferredKey)||''}catch{}
  select.onchange=()=>{try{localStorage.setItem(preferredKey,select.value)}catch{select.value=''}}
  field.append(select);root.append(field)
 }
 root.append(button(uiText('즐겨찾기와 최근 기록 지우기','Clear favorites and recent history'),()=>{
  preferences.pins=[];preferences.recent=[];savePersonal()
  for(const el of document.querySelectorAll('[data-star]'))el.setAttribute('aria-pressed','false')
  drawPersonal()
 }))
 for(const [key,title] of [['pins',uiText('즐겨찾기','Favorites')],['recent',uiText('최근 사용','Recently used')]]){
  root.append(guideEl('h3',title))
  for(const x of preferences[key]){
   const line=guideEl('div','');line.className='row'
   const link=button([x.resource,x.namespace,x.name].filter(Boolean).join(' / '),()=>{
    $('#personal').close();collapse();return selectFoundResource(x.resource,x.name,x.namespace)
   })
   line.append(link,button(uiText('제거','Remove'),()=>{
    preferences[key]=preferences[key].filter(y=>resourceKey(y)!==resourceKey(x))
    for(const el of document.querySelectorAll('[data-star]'))if(key==='pins'&&el.dataset.star===resourceKey(x))el.setAttribute('aria-pressed','false')
    savePersonal();drawPersonal()
   }))
   root.append(line)
  }
  if(!preferences[key].length)root.append(guideEl('small',uiText('저장된 자원이 없습니다.','No saved resources.')))
 }
 function choice(key,id,label){
  const field=guideEl('label',''),input=document.createElement('input')
  input.type='checkbox';input.checked=!preferences[key].includes(id)
  input.onchange=()=>{
   preferences[key]=input.checked?preferences[key].filter(x=>x!==id):[...preferences[key],id]
   savePersonal();applyPersonal()
  }
  field.append(input,label);return field
 }
 root.append(guideEl('h3',uiText('운영 개요 카드','Overview cards')))
 preferences.widgets.forEach((name,i)=>{
  const label=uiText(name,({'노드':'Nodes','가상머신':'Virtual machines','Pod 메모리':'Pod memory'})[name]||name)
  const line=guideEl('div','');line.className='row';line.append(choice('hidden',name,label))
  for(const step of [-1,1]){
   const move=button(step<0?'↑':'↓',()=>{
    preferences.widgets.splice(i,1);preferences.widgets.splice(i+step,0,name)
    applyPersonal();savePersonal();drawPersonal()
   })
   move.disabled=!preferences.widgets[i+step];move.setAttribute('aria-label',label+(step<0?uiText(' 위로',' up'):uiText(' 아래로',' down')))
   line.append(move)
  }
  root.append(line)
 })
 root.append(guideEl('h3',uiText('자원 메뉴 표시','Visible resource menus')))
 const group=guideEl('div','');group.className='pref-menu'
 for(const [id,{item}] of menus)group.append(choice('menus',id,item.textContent))
 root.append(group)
}
$('#personalOpen').onclick=()=>{drawPersonal();$('#personal').showModal()}
$('#personalClose').onclick=()=>$('#personal').close()

function resourceRow(x,b,actions){

 const li=document.createElement('li'),title=document.createElement('strong'),space=document.createElement('span'),phase=document.createElement('span'),buttons=document.createElement('div')
 if(personalRef(b)){
  li.addEventListener('click',ev=>{if(ev.target.closest('button:not([data-star])'))rememberRecent({...b})},true)
  actions.unshift(starControl({...b}))
 }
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
 if(replicas)phase.replaceChildren()
 scaleGraphs(phase,x)
 if(goEnabled&&replicas&&['deployments','replicasets'].includes(b.resource)){
  if(x.scaleOwner)actions.unshift(...replicaSteps(b,x))
  else{
   const stepper=document.createElement('span')
   stepper.className='replicaStepper'
   stepper.setAttribute('role','group')
   stepper.setAttribute('aria-label',x.name+' 복제본 조정')
   stepper.append(...replicaSteps(b,x))
   phase.classList.add('replicaControl')
   phase.append(stepper)
  }
 }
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
 const info=button('',()=>showGuide(b.resource,{...b,phase:x.phase}),'guideInfo')
 info.setAttribute('aria-label',x.name+' 자원 설명');info.title='자원 설명'
 title.insertBefore(info,title.querySelector('.network-address'))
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
$('#secretFormDialog').addEventListener('close',()=>{
 if($('#secretFormDialog').open)return
 $('#secretEntries').replaceChildren()
 $('#secretForm').reset()
 $('#secretForm').onsubmit=null
})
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
 const r=await consoleRequest('./api/v1/'+resource+(space?'?namespace='+encodeURIComponent(space):''),{cache:'no-store',signal})
 if(!r.ok&&r.status!==404&&!(options?.inlineForbidden&&r.status===403)&&!signal?.aborted)reportError(r.status,resource,space||'')
 if(r.status===401)pauseForLogin()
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
const resumeKey='ki2.resume:'+location.pathname
function consoleRequest(url,options){
 if(!labRequests)return fetch(url,options)
 const session=labRequests.signal
 if(session.aborted)return Promise.reject(session.reason)
 const signal=options.signal&&AbortSignal.any?AbortSignal.any([session,options.signal]):session
 return fetch(url,{...options,signal})
}
function clearSessionHistory(){
 fleetRequest?.abort()
 $('#fleetPanel').hidden=true
 $('#fleetRows').replaceChildren()
 $('#fleetRefresh').onclick=null
 taskVersion++
 clearTimeout(taskTimer)
 taskAvailable=false
 selectedTask=taskSignature=lastTaskState=''
 hideTasks()
 if(!taskPage.hidden){taskPage.hidden=true;noticeMain.hidden=false;syncNavigation()}
 $('#taskBadge').hidden=$('#taskDetail').hidden=true
 $('#taskBell').hidden=$('#tasks').hidden=$('#marketBackgroundLabel').hidden=true
 for(const id of ['taskRows','taskLog','taskStages','taskOutcome','taskSummary','taskError','entries','journalRows','journalName'])$('#'+id).replaceChildren()
 delete $('#taskLog').dataset.task
 $('#auditFilter').value=''
 $('#auditCount').textContent=''
 for(const id of ['auditNamespace','auditStatus']){
  const el=$('#'+id);el.replaceChildren();el.onchange=null
 }
 for(const id of ['auditFilter','auditCSV','auditJSON','taskStop','taskReview']){
  const el=$('#'+id)
  el.onclick=el.oninput=null
 }
 for(const id of ['trail','specJournal'])$('#'+id).close()
}
function stopLabRefresh(){
 if(!labRequests||labRequests.signal.aborted)return
 authPaused=true
 generation++
 clearSessionHistory()
 clearTimeout(pollTimer)
 clearTimeout(topologyFlowTimer)
 listController?.abort()
 labRequests.abort()
 window.dispatchEvent(new Event('ki2-lab-stop'))
}
function reconnectConsole(){
 const view=!$('#lifePage').hidden?'lifecycle':home?'home':helm?'helm':monitoring?'monitor':'resources'
 try{sessionStorage.setItem(resumeKey,JSON.stringify({view,kind:kind.value,at:Date.now()}))}catch{}
 if(!localMode&&!passwordMode&&portalPath)location.assign('/?view=infrastructure')
 else location.reload()
}
function resumeView(){
 let state
 try{state=JSON.parse(sessionStorage.getItem(resumeKey));sessionStorage.removeItem(resumeKey)}catch{return false}
 if(!state||!Number.isFinite(state.at)||Date.now()-state.at>600000)return false
 if(state.view==='lifecycle'&&goEnabled){$('#lifeOpen').click();return true}
 if(state.view==='monitor'&&document.getElementById('monitor')){document.getElementById('monitor').click();return true}
 if(state.view==='helm'&&!$('#helm').hidden){$('#helm').click();return true}
 if(state.view==='resources'&&[...kind.options].some(o=>o.value===state.kind)){kind.value=state.kind;home=false}
 return false
}
function pauseForLogin(){
 if(authPaused)return
 authPaused=true
 generation++
 clearSessionHistory()
 const bar=$('#sessionResume')
 bar.hidden=false
 bar.querySelector('button').onclick=reconnectConsole
}
async function api(body,signal,{inlineForbidden=false,silentProbe=false}={}) {
  const response=await consoleRequest('./api/operations',{signal,keepalive:body.action==='notifications',method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1','X-KI2-Client':document.body.dataset.apiClient||'v0.2.0-beta.1'},body:JSON.stringify(body),cache:'no-store'})
  const data=await response.json().catch(()=>({}))
  if(response.status===401&&!signal?.aborted)pauseForLogin()
  if(!silentProbe&&!response.ok&&response.status!==404&&!(response.status===403&&(body.action==='watch'||inlineForbidden))&&!signal?.aborted)reportError(response.status,body.resource||body.action,body.namespace)
  if(!response.ok)throw Object.assign(Error(response.status===403&&body.action==='list'?queryDenied(body.resource,body.namespace):(data.error||data.message||statusEnglish(response.status)||({401:'로그인이 필요합니다.',403:'이 작업을 수행할 권한이 없습니다.',404:'요청한 대상이 없습니다.',502:'클러스터 연결에 실패했습니다.',504:'응답 대기 시간이 초과됐습니다.'})[response.status]||'요청 실패 · '+response.status)),{status:response.status})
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
const journalKinds=new Set(['deployments','statefulsets','daemonsets','replicasets','cronjobs','services','ingresses','networkpolicies'])
$('#journalClose').onclick=()=>$('#specJournal').close()
let journalRequest=0
async function openJournal(b,g){
 if(authPaused)return
 const request=++journalRequest
 const modal=$('#specJournal'),rows=$('#journalRows')
 const result=await api({...b,action:'read',id:'spec-history'})
 if(g!==generation||request!==journalRequest||modal.open)return
 modal.querySelector('h2').textContent=uiText('변경 이력','Change history')
 $('#journalClose').textContent=uiText('닫기','Close')
 $('#journalName').nextElementSibling.textContent=uiText('내 작업의 변경 전 spec을 현재 설정과 비교합니다. 복원 전 차이를 확인하세요. 이 API 프로세스에서 최근 24시간, 전체 최대 100건까지 보관됩니다.','Compare the previous spec from your change with the current configuration before restoring. This API process retains up to 100 changes in total for 24 hours.')
 $('#journalName').textContent=[b.namespace,b.resource,b.name].join(' / ')
 const feedback=guideEl('p','')
 feedback.setAttribute('role','status')
 rows.replaceChildren(feedback)
 const active=()=>g===generation&&request===journalRequest&&modal.open
 for(const entry of result.items||[]){
  const review=button(uiText('복원 비교','Compare for restore'),async()=>{
   const controls=rows.querySelectorAll('button')
   controls.forEach(control=>control.disabled=true)
   feedback.textContent=uiText('현재 설정과 비교하는 중…','Comparing with current configuration…')
   try{
    const d=await api({...b,action:'read',id:'spec-history',input:entry.id})
    if(!active())return
    await compare({...b,action:'update',yaml:d.yaml},()=>{
     if(!active())return false
     modal.close()
     return true
    })
   }catch(error){
    if(!active())return
    feedback.textContent=error.status===403?queryDenied(b.resource,b.namespace):statusEnglish(error.status)||error.message
   }finally{
    controls.forEach(control=>control.disabled=false)
   }
  })
  const line=guideEl('p',new Date(entry.at).toLocaleString(uiText('ko-KR','en-US'))+' · '+entry.subject+'　')
  line.append(review);rows.append(line)
 }
 if(!rows.querySelector("button"))feedback.textContent=uiText('현재 사용할 수 있는 변경 기록이 없습니다.','No changes available for this resource.')
 modal.showModal()
}
bind('audit',async()=>{
 if(authPaused)return
 const start=generation
 const {items,partial}=await api({action:'audit'})
 if(start!==generation||$('#trail').open)return
 $('#trail h2').textContent=uiText('내 작업 기록','My activity')
 $('#trail p').textContent=uiText('현재 세션의 최근 작업을 최대 100건까지 표시합니다.','Up to 100 recent actions from this session.')
 $('#hideAudit').textContent=uiText('닫기','Close')
 $('#auditFilter').placeholder=uiText('사용자·자원·작업 검색','Search users, resources or actions')
 $('#auditFilter').setAttribute('aria-label',$('#auditFilter').placeholder)
 const target=$('#entries'),filter=$('#auditFilter')
 const selectors=[['auditNamespace','namespace',uiText('전체 네임스페이스','All namespaces')],['auditStatus','status',uiText('모든 응답','All statuses')]]
 for(const [id,key,title] of selectors){
  const el=$('#'+id)
  el.setAttribute('aria-label',title)
  const values=[...new Set(items.map(x=>String(x[key]??'')))].sort()
  el.replaceChildren(new Option(title,''),...values.map(v=>new Option(v||uiText('미지정','Unspecified'),'='+v)))
  el.onchange=draw
 }
 const columns=['time','subject','stage','action','namespace','resource','name','status']
 let selected=[]
 function draw(){
  const q=filter.value.trim().toLowerCase()
  target.replaceChildren()
  selected=items.filter(x=>{
   const line=[new Date(x.time).toLocaleString(uiText('ko-KR','en-US')),...columns.slice(1).map(k=>x[k])].join(' · ')
   if(!line.toLowerCase().includes(q)||selectors.some(([id,key])=>{
    const chosen=$('#'+id).value
    return chosen&&chosen!=='='+String(x[key]??'')
   }))return false
   target.append(guideEl('li',line));return true
  })
  $('#auditCount').textContent=selected.length+' / '+items.length
  if(!selected.length)target.textContent=uiText('일치하는 작업 기록이 없습니다.','No matching activity.')
  if(partial)target.prepend(uiText('일부 작업 기록을 가져오지 못했습니다.','Some activity records could not be loaded.'))
 }
 function save(ext){
  const cell=value=>'"'+String(value??'').replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"'
  const content=ext==='json'?JSON.stringify(selected,null,2):'\uFEFF'+[columns.join(','),...selected.map(x=>columns.map(k=>cell(x[k])).join(','))].join('\r\n')
  const link=document.createElement('a')
  link.download='ki2-audit.'+ext
  link.href=URL.createObjectURL(new Blob([content],{type:ext==='json'?'application/json':'text/csv;charset=utf-8'}))
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 }
 filter.value='';filter.oninput=draw;draw()
 $('#auditCSV').onclick=()=>save('csv')
 $('#auditJSON').onclick=()=>save('json')
 $('#trail').showModal()
})
bind('hideAudit',()=>$('#trail').close())
async function compare(b,beforeReview){
  const g=generation
  if(dlg.open)return
  if(!beforeReview)message(uiText('변경 사항 검증 중…','Validating changes…'))
  const result=await api(b)
  if(g!==generation||dlg.open||(beforeReview&&!beforeReview()))return
  ticket=result.ticket
  dlg.querySelector('h2').textContent=uiText('변경 사항 확인','Review changes')
  const [beforeTitle,afterTitle]=dlg.querySelectorAll('.compare strong')
  beforeTitle.textContent=uiText('현재','Current')
  afterTitle.textContent=uiText('변경 후','Proposed')
  $('#helmBackgroundLabel span').textContent=uiText('백그라운드 실행 · 요청 처리 결과를 작업 센터에서 확인하세요','Run in the background and check the result in the task center.')
  dlg.dataset.helmAction=['install','upgrade','helmRollback','uninstall'].includes(b.action)?b.action:''
  $('#helmLog').textContent='';$('#helmMeter').hidden=true
  $('#back').textContent=uiText('취소','Cancel');$('#apply').hidden=false;$('#apply').disabled=false
  secretConfirmation=['secretcreate','secretrotate'].includes(b.action)?b.yaml:undefined
  $('#target').textContent=[b.namespace||uiText('클러스터','Cluster'),b.chart||b.resource,result.name||b.name,b.action].filter(Boolean).join(' / ')
  if(b.action==='scale')$('#target').textContent+=' · '+(b.expectedreplicas!=null?b.expectedreplicas+' → ':'')+b.replicas+uiText('개 · 자동 확장 설정에 따라 다시 변경될 수 있습니다.',' replicas · Autoscaling may change this value again.')
  dlg.dataset.noticeResource=b.resource||'';dlg.dataset.noticeSpace=b.namespace||''
  $('#riskWarning').hidden=!result.scaleRisk
  $('#riskWarning').textContent=uiText(result.scaleRisk,result.scaleRiskEn||result.scaleRisk)||''
  const storage=$('#storageReview')
  storage.textContent=b.action==='uninstall'?(result.storage||'데이터 유지 여부 확인 불가 · 삭제 전 PVC를 확인하세요.'):''
  storage.hidden=!storage.textContent
  storage.dataset.warning=String(/삭제 예정|삭제 위험|삭제 중|확인 불가|확인 필요|손실 위험/.test(storage.textContent))
  highlight($('#before'),result.before,result.after,uiText('새 자원','New resource'))
  highlight($('#after'),result.after,result.before,uiText('삭제 예정','Will be deleted'))
  $('#apply').textContent=['delete','uninstall','secretdelete'].includes(b.action)?uiText('삭제 확인','Confirm deletion'):uiText('확인 후 적용','Apply changes')
  const queueResource=passwordMode&&['create','update','apply','scale','restart','rollback'].includes(b.action)&&
   (journalKinds.has(b.resource)||(b.resource==='jobs'&&b.action==='create')||b.resource==='persistentvolumeclaims'||/^(?:(?:snapshot|backup)\.)?kubevirt\.io\/|^velero\.io\//.test(b.resource))
  $('#helmBackgroundLabel').hidden=!taskAvailable||!(queueResource||['install','upgrade'].includes(b.action))
  $('#helmBackground').checked=false
  dlg.showModal()
  message(uiText('비교 결과는 2분 동안 유효합니다.','This comparison is valid for two minutes.'))
}
bind('apply',async()=>{
  const current=ticket
  if(!current)return
  const helmAction=dlg.dataset.helmAction,log=$('#helmLog'),meter=$('#helmMeter')
  let keep=false,timer
  if(helmAction){
    meter.hidden=false;meter.removeAttribute('value');meter.scrollIntoView({block:'nearest'})
    const start=Date.now()
    logStep(log,'변경 검증 완료 · Helm '+helmAction+' 요청 전송')
    timer=setInterval(()=>logStep(log,'서버 응답 대기 · '+Math.floor((Date.now()-start)/1000)+'초'),5000)
  }
  const target=$('#target').textContent
  const appliedResource=dlg.dataset.noticeResource,appliedSpace=dlg.dataset.noticeSpace
  const sealedInput=secretConfirmation
  const apply=$('#apply'),back=$('#back')
  ticket=null;secretConfirmation=undefined
  apply.disabled=true;back.disabled=true
  apply.textContent='적용 중…'
  message('적용 중…')
  let g=generation
  try{
    if($('#helmBackground').checked&&!$('#helmBackgroundLabel').hidden){
     await enqueueTasks([current]);editor.hidden=true;message('작업 센터에 등록했습니다.');return
    }
    if(helmAction)await confirmHelm(current,log)
    else await api({action:'confirm',ticket:current,...(sealedInput?{yaml:sealedInput}:{})})
    if(helmAction){clearInterval(timer);logStep(log,'적용 응답 수신 · 목록 갱신 중')}
    storeNotice({title:'변경을 적용했습니다.',scope:target,resource:appliedResource,space:appliedSpace,time:Date.now(),count:1,success:true})
    if(g!==generation)return
    editor.hidden=true
    apply.textContent='목록 갱신 중…'
    if(!lifePage.hidden)await checkLifecycle()
    else{
      if(helm&&helmAction==='install'&&appliedSpace)ns.value=appliedSpace
      const pendingRefresh=refresh()
      // reset() advances the generation synchronously for this refresh.
      g=generation
      await pendingRefresh
    }
    if(g!==generation)return
    message('적용했습니다. '+notice.textContent)
    if(studioDialog.open&&$('#studioHistory').open)void refreshStudioHistory()
    if(helmAction&&g===generation){
      meter.value=1;logStep(log,'적용 완료 · 자원 준비 상태는 별도로 확인하세요.')
      keep=true;back.textContent='닫기'
    }
  }catch(e){
    if(helmAction&&g===generation){keep=true;meter.hidden=true;logStep(log,'오류 · '+e.message);back.textContent='닫기'}
    throw e
  }finally{
    clearInterval(timer)
    if(!keep)dlg.close()
    apply.hidden=keep;apply.disabled=false;back.disabled=false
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
 editor.scrollIntoView({block:'start'})
}
const editedYaml=()=>codeEditor?.getValue()??yaml.value
function edit(b,title,text) {
  $('#ssa').hidden=!goEnabled||!!b.chart||!['update','create'].includes(b.action);draft=b;$('#title').textContent=title;yaml.value=text;editor.hidden=false;if(codeEditor){codeEditor.setValue(text);codeEditor.clearHistory();codeEditor.refresh()}yaml.scrollTop=0;yaml.setSelectionRange(0,0);refreshYamlEditor()
  if(codeEditor)codeEditor.focus()
  else yaml.focus({preventScroll:true})
  editor.scrollIntoView({block:'start'})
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

function creationForm(){
  const entry=extraKinds.get(kind.value)
  if(entry?.kind==='Pipeline'&&entry.version.startsWith('tekton.dev/'))return {label:'파이프라인 생성',open:()=>openPipeline()}
  if(entry?.kind==='VirtualMachine'&&entry.version.startsWith('kubevirt.io/'))return {label:'가상머신 생성',open:()=>openVM()}
  if(kind.value==='namespaces')return {label:'네임스페이스 생성',open:()=>openNamespace(null)}
  if(kind.value==='all')return {label:'자원 생성',open:()=>$('#chooseKind').showModal()}
}
async function create(){
  const special=creationForm()
  if(special)return special.open()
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
  const description=definition.description||guideFieldHints[key]
  if(typeof description==='string') {
   const hint=guideEl('small',description);hint.className='guideHint';label.append(hint)
  }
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
  card.dataset.widget=title;card.append(value,detail);grid.append(card);applyPersonal()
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
  collapse();helm=on;$('#charts').hidden=!on;$('#kindLabel').hidden=on;$('#new').hidden=on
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
  if(ns.value.trim()!==namespace)message('설치 대상 네임스페이스 · '+namespace)
  edit({namespace,action:name?'upgrade':'install',chart:chart.id,name:release},'Helm · '+release+(name?' 업그레이드 · 기존 값을 교체합니다':' 설치'),chart.values)
 }
}
const marketDefinitions=[
 ['flux','Flux','CI/CD','GitOps 동기화','flux-system','공식 YAML','source-controller'],
 ['tekton','Tekton','CI/CD','파이프라인 · 기본 lite 프로필','tekton-operator','Operator','tekton-operator'],
 ['gitea','Gitea','CI/CD','Git 저장소 · SQLite 단일 인스턴스','gitea'],
 ['zot','Zot','CI/CD','OCI 이미지 레지스트리','registry'],
 ['metrics-server','Metrics Server','모니터링','노드·Pod CPU 및 메모리 사용량 · HPA용 Metrics API','kube-system','Helm','metrics-server'],
 ['prometheus','Prometheus','모니터링','메트릭과 알림 수집','monitoring'],
 ['alertmanager','Alertmanager','모니터링','알림 그룹화·전송','monitoring'],
 ['grafana','Grafana','모니터링','대시보드와 시각화','monitoring'],
 ['loki','Loki','로그','단일 인스턴스 · 파일시스템','logging'],
 ['alloy','Grafana Alloy','로그','로그·메트릭 수집 에이전트','logging'],
 ['cilium','Cilium · Hubble','네트워크','CNI 및 네트워크 흐름 관측','kube-system','Helm','cilium-operator'],
 ['metallb','MetalLB','네트워크','LoadBalancer · 별도 IP 풀 필요','metallb-system'],
 ['traefik','Traefik','네트워크','Ingress Controller','traefik'],
 ['cert-manager','cert-manager','보안','TLS 인증서 관리','cert-manager'],
 ['trivy-operator','Trivy Operator','보안','취약점 보고서와 정책 점검','trivy-system'],
 ['longhorn','Longhorn','스토리지','분산 스토리지 · 노드 의존성 확인','longhorn-system'],
 ['local-path-provisioner','Local Path Provisioner','스토리지','노드 로컬 PV','local-path-storage','공식 YAML','local-path-provisioner'],
 ['kubevirt','KubeVirt','가상화','가상머신 관리 · KVM 필요','kubevirt','Operator','virt-operator'],
 ['cdi','CDI','가상화','가상머신 디스크 가져오기','cdi','Operator','cdi-operator'],
 ['velero','Velero','백업','백업·복원 · 저장소와 플러그인 필요','velero']
].map(([key,name,category,description,namespace,type='Helm',controller])=>({key,name,category,description,namespace,type,controller}))
const componentsDialog=$('#componentsDialog'),marketConfig=$('#marketConfig'),marketForm=$('#marketForm')
const marketStatus=$('#marketStatus'),marketProgress=$('#marketProgress'),marketPlans=$('#marketPlans'),marketApply=$('#marketApply'),marketCheck=$('#marketCheck')
let marketPackages={},marketMirror=false,marketInstalled=[],marketScope='',marketRequest,marketBusy=false,marketChanged=false
const marketSelected=new Map(),marketDetected=new Set()
let marketReviews=[]
for(const category of new Set(marketDefinitions.map(d=>d.category)))$('#marketCategory').add(new Option(category,category))

function marketInvalidate(){
 marketReviews=[];marketApply.disabled=true;marketPlans.replaceChildren();marketProgress.textContent='';$('#marketMeter').hidden=true;$('#marketStep').textContent=''
 $('#marketCount').textContent=marketSelected.size+'개 선택'
 marketCheck.disabled=!marketSelected.size||marketBusy
}
function marketLock(busy){
 marketBusy=busy
 for(const control of componentsDialog.querySelectorAll('button,input,select')){if(busy){control.dataset.wasDisabled=String(control.disabled);control.disabled=true}else control.disabled=control.dataset.wasDisabled==='true'}
}
function marketRender(){
 const items=$('#componentsList'),q=$('#marketQuery').value.trim().toLowerCase(),cat=$('#marketCategory').value
 items.replaceChildren()
 const profile=$('#marketProfile').value
 $('#profileNote').textContent=({Minimal:'콘솔 단독 사용 가능 · Zot는 선택 사항',Standard:'외부 Git · OCI 사용 가능 / 필요한 구성요소만 선택 · 검사는 파이프라인에서 설정',Enterprise:'외부 Git · OCI 연동 가능 / 서명 및 노드 점검은 별도 구성'})[profile]||''
 for(const d of marketDefinitions){
  if(profile==='Minimal'&&d.key!=='zot'||profile==='Standard'&&!baseKeys.includes(d.key))continue
  if((cat&&cat!==d.category)||![d.key,d.name,d.type,d.description,d.category].join(' ').toLowerCase().includes(q))continue
  const versions=marketPackages[d.key]||[],fallback=!versions.length&&charts.find(c=>c.id===d.key)
  const chosen=marketSelected.get(d.key),li=document.createElement('li'),label=document.createElement('label'),check=document.createElement('input')
  check.type='checkbox';check.checked=!!chosen;check.disabled=!versions.length;check.setAttribute('aria-label',d.name+' 선택')
  check.onchange=()=>{if(!check.checked){marketSelected.delete(d.key);marketInvalidate();marketRender()}else{check.checked=false;marketSettings(d)}}
  label.append(check,d.name);li.append(label)
  const line=(text,style='')=>{const node=document.createElement('small');node.className=style;node.textContent=text;li.append(node)}
  line(d.category+' · '+d.type+' · '+(versions[0]?.version||fallback?.version||'설치 소스 없음'))
  line(d.description)
  const releases=marketMatches(d)
  for(const r of releases){
   const running=r.status==='deployed'
   line((running?'설치됨':r.status)+' · '+r.namespace+'/'+r.name+' · '+r.chart,running?'installed':'')
  }
  if(!releases.length&&marketDetected.has(d.key))line('설치 감지 · 컨트롤러 확인됨','installed')
  if(chosen)line((chosen.upgrade?'업그레이드':'설치 예정')+' · '+chosen.namespace+' / '+chosen.release+' · '+chosen.version.version)
  const tools=document.createElement('div');tools.className='row'
  if(versions.length){
   const source=document.createElement('a');source.href=(chosen?.version||versions[0]).url;source.target='_blank';source.rel='noopener noreferrer';source.textContent='공식 파일 ↗'
   tools.append(source,button('설정',()=>marketSettings(d)))
   for(const r of releases.filter(x=>x.status==='deployed'&&x.chartName===d.key)){
    if(d.key==='zot'&&r.chart==='zot-0.1.0'){line('기존 시험용 차트 · 별도 이름으로 설치하세요.');continue}
    tools.append(button('업그레이드 · '+r.name,()=>marketSettings(d,r)))
   }
  }else{
   const review=button('설치 검토',()=>{componentsDialog.close();chartEdit(fallback,undefined,d.namespace)})
   review.disabled=!fallback;tools.append(review)
   if(fallback&&d.key==='zot')line('시험용 · 임시 저장소 및 인증 없음')
  }
  for(const r of releases){
   tools.append(button('삭제 검토 · '+r.namespace+'/'+r.name,()=>{
    if(marketBusy)return
    componentsDialog.close()
    return compare({namespace:r.namespace,name:r.name,action:'uninstall'})
   },'danger'))
  }
  li.append(tools);items.append(li)
 }
 if(!items.childElementCount)items.textContent='일치하는 구성요소가 없습니다.'
}
function marketSettings(d,release){
 const f=marketForm.elements,versions=marketPackages[d.key],old=release?null:marketSelected.get(d.key)
 marketForm.reset()
 $('#marketConfigTitle').textContent=d.name+' · '+(release||old?.upgrade?'업그레이드':'설치 설정')
 f.version.replaceChildren(...versions.map(v=>new Option(v.version,v.id)))
 f.version.value=old?.version.id||versions[0].id
 f.namespace.value=release?.namespace||old?.namespace||d.namespace
 f.release.value=release?.name||old?.release||d.key
 f.release.readOnly=!!(release||old?.upgrade)
 f.namespace.readOnly=f.release.readOnly||d.type!=='Helm'
 const storage=['gitea','zot','grafana','loki','prometheus'].includes(d.key)
 const auth=['gitea','zot','grafana'].includes(d.key)
 const fields={size:storage,storage,auth,host:auth,tls:auth,hubble:d.key==='cilium'}
 for(const [key,show] of Object.entries(fields)){
  const el=f[key];el.disabled=!show;el.parentElement.hidden=!show
  if(key==='hubble')el.checked=old?.settings.hubble??true
  else el.value=old?.settings[key]??(key==='size'?'10Gi':'')
 }
 f.auth.required=auth;f.size.required=storage
 f.extra.value=old?.settings.extra||'{}'
 const hint={'metrics-server':'클러스터당 하나만 설치하세요. kubelet 인증서와 10250 포트 연결을 확인하세요.',gitea:'기존 Secret 키 username, password 필요. 외부 DB는 고급 설정에서 지정하세요.',zot:'기존 Secret의 htpasswd 키를 사용합니다. 기본 서비스는 ClusterIP입니다.',grafana:'기존 Secret 키 admin-user, admin-password 필요.',cilium:'기존 CNI 교체는 지원하지 않습니다. 신규 클러스터의 CNI 설치 또는 기존 Cilium 업그레이드만 검토하세요.',velero:'고급 설정에 configuration.backupStorageLocation과 공급자 플러그인, 기존 인증 Secret을 지정하세요.',tekton:'Operator와 TektonConfig를 설치합니다. 기본 profile은 lite입니다.'}
 $('#marketHint').textContent=[hint[d.key]||d.description,auth?'Ingress 사용 시 호스트와 TLS Secret을 함께 지정하세요.':'',f.release.readOnly?'기존 Values를 교체합니다. 필요한 값을 모두 다시 입력하세요.':''].filter(Boolean).join(' ')
 $('#marketError').textContent=''
 marketForm.onsubmit=e=>{
  e.preventDefault()
  try{
   const namespace=f.namespace.value.trim(),releaseName=f.release.value.trim()
   if(!valid(namespace)||!valid(releaseName))throw Error('네임스페이스와 릴리스 이름을 확인하세요.')
   const settings=Object.fromEntries(Object.keys(fields).map(k=>[k,k==='hubble'?f.hubble.checked:f[k].value.trim()]))
   settings.extra=f.extra.value
   const values=marketValues(d.key,settings)
   marketSelected.set(d.key,{d,settings,namespace,release:releaseName,version:versions.find(v=>v.id===f.version.value),upgrade:f.release.readOnly,values})
   marketConfig.close();marketInvalidate();marketRender()
  }catch(err){$('#marketError').textContent=err.message}
 }
 marketConfig.showModal()
}
function marketValues(key,{storage,size,auth,host,tls,hubble,extra}){
 if(size&&!/^[1-9]\d*(Mi|Gi|Ti)$/.test(size))throw Error('PVC 용량 예시 · 10Gi')
 if((host&&!tls)||(!host&&tls))throw Error('Ingress 호스트와 TLS Secret을 함께 입력하세요.')
 for(const field of [auth,tls,host,storage])if(field&&!field.split('.').every(valid))throw Error('이름과 호스트 형식을 확인하세요.')
 const pvc={enabled:true,size,...(storage?{storageClass:storage}:{})}
 let values={}
 if(key==='zot')values={service:{type:'ClusterIP'},persistence:true,pvc:{create:true,storage:size,...(storage?{storageClassName:storage}:{})},mountConfig:true,configFiles:{'config.json':JSON.stringify({storage:{rootDirectory:'/var/lib/registry'},http:{address:'0.0.0.0',port:'5000',auth:{htpasswd:{path:'/auth/htpasswd'}}}})},externalSecrets:[{secretName:auth,mountPath:'/auth'}]}
 if(key==='gitea')values={persistence:pvc,gitea:{admin:{existingSecret:auth},config:{database:{DB_TYPE:'sqlite3'},session:{PROVIDER:'file'},cache:{ADAPTER:'memory'},queue:{TYPE:'level'}}},'postgresql-ha':{enabled:false},postgresql:{enabled:false},'valkey-cluster':{enabled:false},valkey:{enabled:false}}
 if(key==='grafana')values={admin:{existingSecret:auth},persistence:{enabled:true,size,...(storage?{storageClassName:storage}:{})}}
 if(key==='prometheus')values={server:{persistentVolume:pvc}}
 if(key==='cert-manager')values={crds:{enabled:true}}
 if(key==='cilium')values={hubble:{enabled:hubble,relay:{enabled:hubble}}}
 if(key==='tekton')values={profile:'lite'}
 if(key==='loki')values={singleBinary:{replicas:1,persistence:{enabled:true,size,...(storage?{storageClass:storage}:{})}},read:{replicas:0},write:{replicas:0},backend:{replicas:0},loki:{commonConfig:{replication_factor:1},storage:{type:'filesystem'},schemaConfig:{configs:[{from:'2024-04-01',store:'tsdb',object_store:'filesystem',schema:'v13',index:{prefix:'index_',period:'24h'}}]}}}
 if(host)values.ingress={enabled:true,hosts:key==='grafana'?[host]:[{host,paths:[{path:'/'}]}],tls:[{secretName:tls,hosts:[host]}]}
 const overrides=JSON.parse(extra||'{}')
 if(!overrides||Array.isArray(overrides)||typeof overrides!=='object')throw Error('고급 설정은 JSON 객체로 입력하세요.')
 function merge(base,changes){
  for(const [k,v] of Object.entries(changes)){
   if(['__proto__','constructor','prototype'].includes(k))throw Error('허용되지 않은 설정 키입니다.')
   if(v&&typeof v==='object'&&!Array.isArray(v))base[k]=merge(Object.hasOwn(base,k)&&base[k]&&typeof base[k]==='object'?base[k]:{},v)
   else base[k]=v
  }
  return base
 }
 return JSON.stringify(merge(values,overrides))
}

const kitForm=$('#kitForm'),kitOpen=$('#kitOpen')
const baseKeys=['metrics-server','flux','tekton','gitea','zot']
function marketMatches(d){
 const alias=({flux:'flux2',tekton:'tekton-pipelines'})[d.key]
 return marketInstalled.filter(r=>r.chartName===d.key||(alias&&r.chartName===alias)||r.chart===d.key+'-'+marketPackages[d.key]?.[0]?.version)
}
function kitMissing(){
 return baseKeys.map(key=>marketDefinitions.find(d=>d.key===key)).filter(d=>!marketMatches(d).length&&!marketDetected.has(d.key))
}
function kitHide(){
 kitForm.hidden=true
 kitOpen.setAttribute('aria-expanded','false')
}
$('#kitClose').onclick=kitHide
kitOpen.onclick=()=>{
 if(!kitForm.hidden)return kitHide()
 const missing=kitMissing()
 const blocked=baseKeys.filter(key=>{
  const releases=marketMatches(marketDefinitions.find(d=>d.key===key))
  return releases.length&&!releases.some(r=>r.status==='deployed')
 })
 const skipped=baseKeys.filter(key=>!blocked.includes(key)&&!missing.some(d=>d.key===key))
 const unsupported=missing.filter(d=>!marketPackages[d.key]?.length)
 const storage=missing.some(d=>['gitea','zot'].includes(d.key))
 kitForm.hidden=false
 kitOpen.setAttribute('aria-expanded','true')
 for(const el of kitForm.querySelectorAll('input')){
  el.disabled=['storage','size'].includes(el.name)?!storage:!missing.some(d=>d.key===el.name)
  el.parentElement.hidden=el.disabled
 }
 $('#kitSummary').textContent=[missing.length?'설치 대상 · '+missing.map(d=>d.name+' ('+d.namespace+')').join(', '):blocked.length?'추가 설치 대상이 없습니다.':'모든 기본 패키지가 감지되었습니다.',blocked.length?'설치 상태 확인 필요 · '+blocked.join(', ')+' (실패 또는 대기 중인 릴리스는 자동 재설치하지 않습니다.)':'',skipped.length?'기존 설치 제외 · '+skipped.join(', '):'',storage?'각 네임스페이스에 준비한 Secret 이름을 입력하세요.':'','사전 점검 시 기존 선택을 이 구성으로 교체합니다.'].filter(Boolean).join(' / ')
 $('#kitError').textContent=unsupported.length?'설치 소스 없음 · '+unsupported.map(d=>d.name).join(', '):''
 kitForm.querySelector('[type=submit]').disabled=!missing.length||!!unsupported.length
 kitForm.scrollIntoView({block:'nearest'})
}
kitForm.onsubmit=async e=>{
 e.preventDefault()
 if(marketBusy||kitOpen.disabled||kitForm.hidden)return
 try{
  const f=kitForm.elements
  const entries=kitMissing().map(d=>{
   const needs=['gitea','zot'].includes(d.key)
   const auth=needs?f.namedItem(d.key).value.trim():''
   if(needs&&!auth)throw Error(d.name+' 인증 Secret 이름을 입력하세요.')
   const settings={auth,size:needs?f.namedItem('size').value.trim():'',storage:needs?f.namedItem('storage').value.trim():'',host:'',tls:'',extra:'{}'}
   return {d,settings,namespace:d.namespace,release:d.key,version:marketPackages[d.key][0],upgrade:false,values:marketValues(d.key,settings)}
  })
  if(!entries.length)return
  marketSelected.clear()
  for(const entry of entries)marketSelected.set(entry.d.key,entry)
  for(const id of ['marketQuery','marketCategory','marketProfile'])$('#'+id).value=''
  kitHide();marketInvalidate();marketRender()
  await marketCheck.onclick()
 }catch(e){$('#kitError').textContent=e.message}
}
async function confirmHelm(ticket,log){
 const response=await consoleRequest('./api/operations',{method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1','X-KI2-Client':document.body.dataset.apiClient||'v0.2.0-beta.1'},body:JSON.stringify({action:'confirm',ticket,helmstream:true}),cache:'no-store'})
 const check=([status,data])=>{
  if(!Number.isInteger(status)||status<200||status>=300)throw Object.assign(Error(data?.error||data?.message||'Helm 응답 오류 · '+status),{status})
  return data
 }
 if(!response.headers.get('content-type')?.includes('application/x-ndjson')){
  return check([response.status,await response.json().catch(()=>({}))])
 }
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer=''
 try{
  while(true){
   const {value,done}=await reader.read()
   if(done)throw Error('로그 연결 종료 · 릴리스 상태 확인 후 다시 시도하세요.')
   buffer+=value
   let idx
   while((idx=buffer.indexOf('\n'))!==-1){
    const frame=JSON.parse(buffer.slice(0,idx))
    buffer=buffer.slice(idx+1)
    if(frame[0]!==102)return check(frame)
    if(typeof frame[1]?.log==='string')logStep(log,frame[1].log)
   }
   if(buffer.length>1048576)throw Error('Helm 응답 크기 초과')
  }
 }finally{await reader.cancel().catch(()=>{})}
}
function logStep(node,text){
 const follow=node.scrollHeight-node.scrollTop-node.clientHeight<24
 node.append('['+new Date().toLocaleTimeString('ko-KR',{hour12:false})+'] '+text+'\n')
 if(follow)node.scrollTop=node.scrollHeight
}
function marketLog(text){
 logStep(marketProgress,text)
 if(marketProgress.clientHeight&&marketProgress.scrollHeight<=marketProgress.clientHeight)marketProgress.scrollIntoView({block:'nearest'})
}
function showMarketStep(stage,done,total,name=''){
 const meter=$('#marketMeter')
 meter.hidden=false;meter.max=total;meter.value=done
 $('#marketStep').textContent=[stage,done+' / '+total,name].filter(Boolean).join(' · ')
}
async function marketInventory(){
 marketRequest?.abort()
 const request=marketRequest=new AbortController()
 kitHide();kitOpen.disabled=true
 marketInstalled=[];marketDetected.clear()
 marketStatus.textContent='전체 네임스페이스에서 설치 상태 조회 중…'
 const probe=body=>api(body,request.signal,{silentProbe:true})
 const [releases,deployments]=await Promise.allSettled([probe({action:'releases',namespace:''}),probe({action:'list',resource:'deployments',namespace:''})])
 if(request.signal.aborted||!componentsDialog.open)return
 if(releases.status==='fulfilled')marketInstalled=releases.value.items||[]
 const scope=ns.value.trim()
 let scoped=false
 if(releases.status==='rejected'&&scope){
  try{
   const local=await probe({action:'releases',namespace:scope})
   if(request.signal.aborted||!componentsDialog.open)return
   marketInstalled=local.items||[]
   scoped=true
  }catch{if(request.signal.aborted||!componentsDialog.open)return}
 }
 if(deployments.status==='fulfilled'){
  for(const d of marketDefinitions)if(d.controller&&deployments.value.items?.some(item=>item.name===d.controller&&item.namespace===d.namespace))marketDetected.add(d.key)
 }
 kitOpen.disabled=releases.status!=='fulfilled'||deployments.status!=='fulfilled'||!!deployments.value.truncated||!!releases.value.truncated
 kitOpen.title=kitOpen.disabled?'전체 설치 현황을 확인한 후 다시 시도하세요.':'기본 패키지 설정 열기'
 marketScope=releases.status==='fulfilled'?'전체 릴리스 '+marketInstalled.length+'개':scoped?scope+' 릴리스만 표시 · 전체 조회 제한':'전체 릴리스 확인 불가 · 네임스페이스를 선택하고 다시 여세요.'
 marketStatus.textContent=marketScope+(deployments.status==='rejected'||deployments.value.truncated?' · 컨트롤러 조회 제한':'')
 marketRender()
}
async function openMarket(){
 if(componentsDialog.open)return
 kitHide();kitForm.reset();kitOpen.disabled=true;marketSelected.clear();marketInvalidate();marketInstalled=[];marketDetected.clear()
 $('#marketQuery').value='';$('#marketCategory').value=''
 $('#marketContext').textContent=(clusterSelect.selectedOptions[0]?.textContent||'현재 클러스터')+' · '+(marketMirror?'내부 미러':'공식 배포처')+' · SHA-256 고정 · 필요한 네임스페이스는 설치 시 생성합니다.'
 marketRender();componentsDialog.showModal()
 if(Object.keys(marketPackages).length)await marketInventory()
 else marketStatus.textContent='이 서버는 기본 카탈로그만 제공합니다.'
}
$('#componentsOpen').onclick=run(openMarket)
bind('marketOpen',async()=>{
 const g=generation,c=await api({action:'catalog'})
 if(g!==generation)return
 charts=c.charts;marketPackages=c.market||{};marketMirror=c.mirror
 return openMarket()
})
$('#componentsClose').onclick=()=>componentsDialog.close()
$('#marketCancel').onclick=()=>marketConfig.close()
$('#marketQuery').oninput=marketRender
$('#marketProfile').onchange=marketRender
$('#marketCategory').onchange=marketRender
$('#marketRefresh').onclick=run(async()=>{marketInvalidate();await marketInventory()})
componentsDialog.oncancel=e=>{if(marketBusy)e.preventDefault()}
componentsDialog.onclose=()=>{marketRequest?.abort();marketSelected.clear();marketInvalidate();if(marketChanged&&helm){marketChanged=false;run(refresh)()}}
for(const [id,resource] of [['marketGit','GitRepository'],['marketOCI','OCIRepository']])bind(id,()=>{componentsDialog.close();return discoverResource('source.toolkit.fluxcd.io',resource)})
$('#marketZot').onclick=()=>{componentsDialog.close();$('#registry').click()}
marketCheck.onclick=async()=>{
 if(marketBusy||!marketSelected.size)return
 kitHide();marketInvalidate();marketLock(true)
 showMarketStep('사전 점검',0,marketSelected.size);marketProgress.scrollIntoView({block:'nearest'})
 const g=generation
 try{
  const targets=new Set()
  for(const entry of marketSelected.values()){
   const {d,namespace,release,upgrade,version,values}=entry,key=namespace+'/'+release
   if(targets.has(key))throw Error(key+' · 중복된 설치 대상입니다.')
   targets.add(key)
   if(!upgrade&&d.controller&&marketDetected.has(d.key))throw Error(d.name+' · 기존 컨트롤러가 감지됐습니다. 기존 설치 방식을 확인하세요.')
   marketLog('점검 중 · '+d.name+' · '+key)
   const rel=await api({action:'releases',namespace})
   if(g!==generation||!componentsDialog.open)return
   const existing=rel.items.find(r=>r.name===release)
   if(!upgrade&&existing)throw Error(key+' · 이미 설치된 릴리스입니다.')
   if(upgrade&&(!existing||existing.chartName!==d.key))throw Error(key+' · 기존 릴리스가 바뀌었습니다.')
   const body={action:upgrade?'upgrade':'install',namespace,name:release,chart:version.id,values}
   const plan=await api(body)
   if(!plan.ticket||!plan.after)throw Error(key+' · 변경안이 비어 있습니다.')
   if(g!==generation||!componentsDialog.open)return
   marketReviews.push({body,plan,entry,expires:Date.now()+100000})
   showMarketStep('사전 점검',marketReviews.length,marketSelected.size,d.name)
   const box=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre')
   summary.textContent=[d.name,version.version,key,upgrade?'업그레이드':'설치','변경 내용'].join(' · ')
   pre.textContent='SHA-256 '+version.sha256+'\n'+(plan.before?'기존\n'+plan.before+'\n':'')+'적용 예정\n'+plan.after
   box.append(summary,pre);marketPlans.append(box)
  }
  marketLog('사전 점검 완료 · 릴리스 권한 및 렌더링 확인. 클러스터 자원 권한과 실제 준비 상태는 설치 중 달라질 수 있습니다.')
  if(marketSelected.has('cilium')){
   const label=document.createElement('label'),risk=document.createElement('input')
   risk.type='checkbox';risk.id='marketCniApproval'
   label.append(risk,' 기존 CNI와의 충돌 가능성 및 네트워크 중단 위험을 확인했습니다.');marketPlans.prepend(label)
  }
 }catch(e){showMarketStep('점검 중단',marketReviews.length,marketSelected.size);marketReviews=[];marketLog('점검 중단 · '+e.message)}
 finally{
  marketLock(false);marketApply.disabled=!marketReviews.length
  marketApply.textContent=marketReviews.some(({entry})=>entry.upgrade)?'선택 변경 적용':'선택 항목 일괄 설치'
  marketProgress.scrollIntoView({block:'nearest'})
 }
}
marketApply.onclick=async()=>{
 if(marketBusy||!marketReviews.length)return
 if(marketSelected.has('cilium')&&!$('#marketCniApproval')?.checked){marketLog('CNI 변경 위험을 확인해 주세요.');return}
 const g=generation
 marketLock(true)
 if(taskAvailable&&$('#marketBackground').checked){
  try{
   const tickets=[]
   for(const {plan,body,expires} of marketReviews){
    const current=Date.now()>=expires?await api(body):plan
    if(current.before!==plan.before||current.after!==plan.after)throw Error('변경안이 달라졌습니다. 다시 검토하세요.')
    tickets.push(current.ticket)
   }
   await enqueueTasks(tickets)
   componentsDialog.close()
  }catch(err){marketLog('작업 등록 실패 · '+err.message);marketReviews=[]}
  finally{marketLock(false);marketApply.disabled=true}
  return
 }
 let completed=0
 storeNotice({type:'정보',title:'마켓플레이스 적용 시작',scope:marketReviews.length+'개 릴리스',time:Date.now(),count:1})
 showMarketStep('적용 중',0,marketReviews.length);marketProgress.scrollIntoView({block:'nearest'})
 try{
  for(const {entry,plan,body,expires} of marketReviews){
   if(g!==generation||!componentsDialog.open)return
   showMarketStep('적용 중',completed,marketReviews.length,entry.d.name)
   marketLog('적용 중 '+(completed+1)+'/'+marketReviews.length+' · '+entry.d.name)
   let target=plan
   if(Date.now()>=expires){
    target=await api(body)
    if(target.before!==plan.before||target.after!==plan.after)throw Error('변경안이 달라졌습니다. 다시 검토하세요.')
   }
   if(g!==generation||!componentsDialog.open)return
   const started=Date.now()
   const wait=setInterval(()=>marketLog(entry.d.name+' · 서버 응답 대기 '+Math.floor((Date.now()-started)/1000)+'초'),5000)
   try{await confirmHelm(target.ticket,marketProgress)}finally{clearInterval(wait)}
   completed++;marketChanged=true;marketSelected.delete(entry.d.key)
   showMarketStep(completed===marketReviews.length?'적용 완료':'적용 중',completed,marketReviews.length)
   storeNotice({title:entry.d.name+' 적용 완료',scope:entry.namespace+'/'+entry.release,time:Date.now(),count:1,success:true})
   marketLog('완료 · '+entry.namespace+'/'+entry.release)
  }
  marketLog('전체 적용 완료 · Operator가 관리하는 자원의 준비 상태는 별도 확인하세요.')
 }catch(e){showMarketStep('적용 중단',completed,marketReviews.length);marketLog('적용 중단 · '+e.message+' · 완료된 릴리스는 유지됩니다.')}
 finally{
  marketLock(false);marketReviews=[];marketApply.disabled=true;marketCheck.disabled=!marketSelected.size
  $('#marketCount').textContent=marketSelected.size+'개 선택'
  marketPlans.replaceChildren()
  if(componentsDialog.open)await marketInventory()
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
 if(document.body.dataset.playground==='full')return // Lab actions use the session API and its own resource allowlist.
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
  if(labRequests?.signal.aborted)return
  reset()
  const g=generation
  message('조회 중…')
  if(monitoring)return watchCluster(g)
  if(helm){
    const c=await api({action:'catalog'},listController.signal)
    if(g!==generation)return
    installedCharts.clear()
    charts=c.charts;marketPackages=c.market||{};marketMirror=c.mirror
    $('#componentsOpen').disabled=false
    showCharts()

    const r=await api({action:'releases',namespace:ns.value.trim()},listController.signal)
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
      if(marketPackages[x.chartName]&&!(x.chartName==='zot'&&x.chart==='zot-0.1.0'))actions.push(button('업그레이드',async()=>{await openMarket();marketSettings(marketDefinitions.find(d=>d.key===x.chartName),x)}))
      else if(chart)actions.push(button('업그레이드',()=>chartEdit(chart,x.name,b.namespace)))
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
  listBusy(true)
  try{
    const pending=inventory(kind.value,space,ns.disabled,g,home)
    if(home)showHomeBoard(space,g,pending)
    data=await pending
  }
  catch(e){if(g!==generation)return;if(home&&e.status===403){message('');return}throw e}
  finally{clearTimeout(waiting);if(g===generation)listBusy(false)}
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
function backupRestoreManifest(b,backup,name,target,volume,image){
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
  return manifest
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
  const manifest=backupRestoreManifest(b,backup,name,target,volume,image)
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
   const tracking=vm.value.backupTracking
   const hint=tracking==='Enabled'?'사용 중':tracking==='PendingRestart'?'VM 재시작 필요 · 실행 중인 작업을 확인한 뒤 재시작하세요.':tracking==='Initializing'?'초기화 중 · 활성화 후 다시 확인하세요.':'사용 여부 미확인 · KubeVirt의 VM 또는 네임스페이스 CBT 선택 조건을 확인하세요.'
   $('#vmActionNote').textContent=job.note+' 변경 블록 추적(CBT) · '+hint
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
   group.insertBefore(line,actions)
   paths.set(line,{original,path,type,service,port})
  }
  const actions=document.createElement('div')
  actions.className='rule-actions'
  actions.append(addButton('＋ 경로 추가',()=>addPath({})),addButton('호스트 제거',()=>{rules.delete(group);group.remove()}))
  group.append(actions)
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
 fields.replaceChildren();fields.scrollTop=0;error.textContent=''
 const inputs=[]
 function field(path,value,disabled=false){
  const label=document.createElement('label'),large=typeof value==='string'&&(value.includes('\n')||value.length>100)
  const input=document.createElement(large?'textarea':'input')
  label.textContent=path.join('.')
  input.style.width='100%';input.disabled=disabled||readonly
  if(!large)input.type=typeof value==='boolean'?'checkbox':typeof value==='number'?'number':'text'
  if(input.type==='checkbox')input.checked=value
  else input.value=String(value)
  if(input.type==='number'){
   input.step='any'
   if(path.join('.')==='spec.replicas'&&['Deployment','StatefulSet','ReplicaSet'].includes(m.kind)){
    input.min='0';input.step='1';input.max='2147483647'
   }
  }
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
 if(creating&&m.kind==='PersistentVolume'&&m.spec&&m.spec.storageClassName===undefined)field(['spec','storageClassName'],'')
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
    if(goEnabled&&journalKinds.has(resource))actions.push(button(uiText('변경 이력','Change history'),()=>openJournal(b,g)))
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
    if(goEnabled&&['deployments','replicasets','statefulsets','autoscaling/v2/horizontalpodautoscalers','autoscaling.k8s.io/v1/verticalpodautoscalers'].includes(b.resource))actions.push(button('스케일링 이력',()=>openScaleHistory(b)))
    if(!x.scaleOwner&&['deployments','statefulsets','replicasets'].includes(b.resource))actions.push(button('스케일',()=>manageWorkload(b,'scale',x.phase)))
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
function listBusy(busy){
 $('#loadingRows').hidden=!busy
 if(busy)list.setAttribute('aria-busy','true')
 else list.removeAttribute('aria-busy')
}
function reset(){
  listBusy(false)
  for(const dialog of [$('#targetNamespaceDialog'),componentsDialog,$('#chartDialog')])if(dialog.open)dialog.close()
  $('#componentsOpen').disabled=true
  if(graphicalDialog.open)graphicalDialog.close()
  $('#homeBoard').hidden=!home
  if(home){$('#homeInventory').replaceChildren();$('#homeEvents').replaceChildren()}
  $('#watchState').hidden=true
  clearTimeout(pollTimer)
  $('#metrics').hidden=!monitoring
  $('#metrics').replaceChildren()
  $('#search').hidden=monitoring
  $('#searchScope').hidden=monitoring
  $('#searchScope').textContent='현재 '+(helm?'Helm 릴리스':kind.selectedOptions[0].text)+' 목록에서 검색'
  $('#resourceCreate').hidden=!goEnabled||helm||monitoring||['all','namespaces'].includes(kind.value)||(extraKinds.has(kind.value)&&!extensionFormKinds.has(extraKinds.get(kind.value).kind))
  $('#secretCreate').hidden=helm||monitoring||kind.value!==secretMetadataResource
  $('#new').hidden=helm||monitoring||kind.value===secretMetadataResource
  $('#new').textContent=creationForm()?.label||'YAML 생성'
  for(const id of ['#resourceCreate','#new']){$(id).disabled=false;$(id).title=''}
  listController?.abort();listController=new AbortController();namespacePage=null
  $('#overview').hidden=true;$('#overview').replaceChildren()
  $('#scopeNote').hidden=true
  generation++;list.replaceChildren();message('');editor.hidden=true;$('#streams').hidden=true;disconnect()
  ns.disabled=!monitoring&&!helm&&globalKinds.has(kind.value)
  $('#nsLabel').hidden=ns.disabled;restoreNamespaceDraft();heading();$('#blank').hidden=true;list.dataset.note='';$('#search').value='';$('#catalog').replaceChildren()
}
const incident=$('#incident')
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
 $('#incidentName').textContent=[entry.namespace,event?.kind||'Pod',entry.name].filter(Boolean).join(' / ')
 $('#incidentAdvice').textContent=adviceFor(event?.reason||'',pod?.phase||'')
 const facts=[]
 if(pod)facts.push('Pod 상태 · '+pod.phase)
 if(event)facts.push([event.reason,event.count+'회',event.time?new Date(event.time).toLocaleString('ko-KR'):''].filter(Boolean).join(' · '))
 if(sample)facts.push('CPU '+(sample.cpu??'—')+' m · 메모리 '+(sample.memory??'—')+' MiB')
 for(const fact of facts){const li=document.createElement('li');li.textContent=fact;evidence.append(li)}
 $('#incidentTarget').hidden=!pod
 $('#incidentTarget').onclick=()=>{exitNoticePage();return run(()=>selectFoundResource('pods',pod.name,pod.namespace))()}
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
 const space=ns.value.trim()
 if(space&&!valid(space))throw Error('네임스페이스를 확인하세요.')
 exitNoticePage();collapse();closeDrawer()
 diagnosisController?.abort()
 diagnosisController=new AbortController()
 const {signal}=diagnosisController
 const status=$('#diagnosisStatus')
 $('#diagnosisBody').hidden=true
 $('#diagnosisScope').textContent=noticeClusterName+' / '+(space||'전체 네임스페이스')+' · 조회 '+new Date().toLocaleString('ko-KR')
 const stats=$('#diagnosisStats').querySelectorAll('strong')
 stats.forEach(el=>el.textContent='—')
 status.textContent='Pod 상태와 경고 이벤트 조회 중…'
 noticeMain.hidden=true;diagnosisPage.hidden=false
 syncNavigation();window.scrollTo(0,0);$('#diagnosisTitle').focus({preventScroll:true})
 const [pods,monitor]=await Promise.allSettled([getList('pods',space,signal),api({action:'monitor',namespace:space},signal)])
 if(signal.aborted||diagnosisPage.hidden)return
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
 if(pods.status==='fulfilled'){
  stats[0].textContent=list.length
  stats[1].textContent=list.filter(p=>p.phase==='Running').length
  stats[2].textContent=list.filter(p=>['Pending','Failed'].includes(p.phase)).length
 }
 if(data?.events?.status===200)stats[3].textContent=warnings.length
 status.textContent=issues.join(' · ')||(entries.length?'분석 대상을 선택하면 관측 근거와 점검 순서를 확인할 수 있습니다.':'조회된 Pod와 경고 이벤트가 없습니다.')
 if(!entries.length)return
 $('#diagnosisBody').hidden=false
 incident.onchange=()=>presentIncident({...entries[incident.selectedIndex],llm:data?.diagnosisLLM})
 incident.onchange()
}
const securityResults=$('#securityResults')
let securityRequest
$('#securityClose').onclick=()=>{exitNoticePage();refresh()}
$('#securityPrint').onclick=()=>window.print()
let printRows=[]
window.addEventListener('beforeprint',()=>{
 if(securityPage.hidden)return
 printRows=Array.from(securityResults.querySelectorAll(':scope > details:not([hidden]):not([open])'))
 for(const row of printRows){row.ontoggle=null;row.open=true}
})
window.addEventListener('afterprint',()=>{
 for(const row of printRows){row.open=false;row.ontoggle=row.reviewOnOpen}
 printRows=[]
})
$('#securitySearch').oninput=event=>{
 const query=event.target.value.trim().toLowerCase()
 let count=0
 for(const row of securityResults.children){
  row.hidden=!row.textContent.toLowerCase().includes(query)
  if(!row.hidden)count++
 }
 $('#securityCount').textContent=(query?'검색 «'+query+'» · ':'')+'표시 '+count+' / '+securityResults.childElementCount+'개'
}
function renderPackageRisk(list,packages,items){
 const risks=new Map()
 for(const item of items||[]){
  if(!item?.package||!item.version||!item.id)continue
  const key=JSON.stringify([item.package,item.version])
  if(!risks.has(key))risks.set(key,new Set())
  risks.get(key).add(item.id)
 }
 let unknown=0,review=0,affected=0
 const rows=packages.map(pkg=>{
  const license=[pkg?.licenseConcluded,pkg?.licenseDeclared].find(x=>typeof x==='string'&&x.trim()&&!['NONE','NOASSERTION'].includes(x.trim()))
  const check=/\b(?:A?GPL|LGPL|SSPL)-/i.test(license||'')
  const ids=risks.get(JSON.stringify([pkg?.name,pkg?.versionInfo]))
  if(!license)unknown++
  if(check)review++
  if(ids)affected++
  return {text:[pkg?.name||'이름 미상',pkg?.versionInfo,license||'미확인',check?'정책 검토':'',ids?[...ids].join(', '):''].filter(Boolean).join(' · '),priority:ids?3:check?2:!license?1:0}
 }).sort((a,b)=>b.priority-a.priority)
 securityLine(list,'summary','패키지 '+rows.length+'개 · 라이선스 미확인 '+unknown+' · 정책 검토 '+review+' · '+(Array.isArray(items)?'취약점 이름·버전 일치 '+affected:'취약점 보고서 없음'))
 let offset=0
 function more(){
  for(const row of rows.slice(offset,offset+50))securityLine(list,'p',row.text)
  offset+=50
  if(offset<rows.length){
   const button=securityLine(list,'button','더 보기 · 남은 패키지 '+(rows.length-offset))
   button.type='button'
   button.onclick=()=>{button.remove();more()}
  }
 }
 more()
}
function securityLine(parent,tag,value){
 const line=document.createElement(tag)
 line.textContent=value
 parent.append(line)
 return line
}
bind('securityOpen',openSecurityReport)
bind('securityRefresh',openSecurityReport)
async function openSecurityReport(){
 const namespace=ns.value.trim()
 const scope=noticeClusterName+' / '+(namespace||'전체 네임스페이스')
 const status=$('#securityStatus')
 securityRequest?.abort()
 securityRequest=new AbortController()
 const {signal}=securityRequest
 securityResults.replaceChildren()
 $('#securitySearch').value=''
 $('#securityContext').textContent=scope+' · 조회 '+new Date().toLocaleString('ko-KR')
 $('#securityCount').textContent=''
 const stats=$('#securityStats').querySelectorAll('strong')
 stats.forEach(el=>el.textContent='—')
 status.textContent='Pod 조회 중…'
 const bg=$('#queueReports');bg.hidden=true;bg.onclick=null
 const batch=$('#reviewImages'),queue=[],levels=new Map(),affected=new Set()
 let reviewed=0,latest=''
 batch.disabled=true
 closeDrawer();collapse()
 noticePage.hidden=true;noticeMain.hidden=true;securityPage.hidden=false
 syncNavigation();window.scrollTo(0,0);$('#securityTitle').focus({preventScroll:true})
 try{
  const result=await api({action:'imagesecurity',namespace},signal)
  if(signal.aborted)return
  const images=Object.entries(result.images).sort(([a],[b])=>a.localeCompare(b))
  const reports=images.filter(([,v])=>v.digest)
  let offset=0
  function prepareBatch(){
   bg.hidden=!passwordMode||!taskAvailable||offset>=reports.length
   bg.textContent='백그라운드 보고서 조회 '+(offset+1)+'–'+Math.min(offset+10,reports.length)+' / '+reports.length
  }
  prepareBatch()
  bg.onclick=run(async()=>{
   if(signal.aborted||offset>=reports.length)return
   const keys=reports.slice(offset,offset+10).map(([key])=>key)
   const result=await taskAPI({op:'reports',namespace,images:keys})
   if(signal.aborted)return
   if(!result.id)throw Error('작업 등록 결과를 확인하세요.')
   offset+=keys.length;prepareBatch()
   selectedTask=result.id;taskSignature='';openTasks(false)
  })
  let risky=0
  function summarize(){
   const values=[images.length,reviewed,reviewed?risky:'—',reviewed?affected.size:'—']
   stats.forEach((el,i)=>el.textContent=values[i])
   status.textContent=images.length?['미확인 '+(images.length-reviewed)+'개',...Array.from(levels,([k,n])=>k+' '+n+'개'),latest&&'최근 검사 '+latest].filter(Boolean).join(' · '):'사용 중인 이미지가 없습니다.'
  }
  summarize()
  for(const [key,image] of images){
   const item=document.createElement('details')
   const summary=securityLine(item,'summary',image.image+' · 컨테이너 '+image.pods.length+'개')
   const badge=securityLine(summary,'span',image.digest?'미조회':'다이제스트 없음')
   securityLine(item,'small',image.digest||'이미지 다이제스트 확인 불가')
   securityLine(item,'strong','사용 중인 Pod / 컨테이너')
   for(const pod of image.pods)securityLine(item,'p',[image.owners?.[pod.split(' · ')[0]],pod].filter(Boolean).join(' → '))
   const report=document.createElement('div')
   item.append(report)
   const review=async()=>{
    if(signal.aborted||report.childElementCount)return
    badge.textContent='조회 중'
    const state=securityLine(report,'p','검사 결과 조회 중…')
    try{
     const data=await api({action:'imagesecurity',namespace,input:key},signal)
     if(signal.aborted)return
     state.textContent=[data.scannerSource,data.state,data.sbomSource,data.sbomState,data.scanned,data.items?'취약점 '+data.items.length+'건':''].filter(Boolean).join(' · ')
     badge.textContent=data.items?'취약점 '+data.items.length+'건':data.state||'결과 미확인'
     if(data.items?.some(x=>/^(critical|high)$/i.test(x.severity)))badge.className='risk'
     if(data.sources?.length>1)securityLine(report,'small',data.sources.join(' / '))
     if(data.items){
      reviewed++
      if(data.scanned&&data.scanned>latest)latest=data.scanned
      for(const level of new Set(data.items.map(x=>x.severity)))levels.set(level,(levels.get(level)||0)+1)
      if(data.items.length)for(const pod of image.pods)affected.add(pod.split(' · ')[0])
      if(data.items.some(x=>/^(critical|high)$/i.test(x.severity)))risky++
      summarize()
     }
     if(data.items?.length)securityLine(report,'p','수정 버전 확인 후 이미지를 재빌드하고 새 digest로 재배포하세요.')
     if(data.sbom){
      const save=securityLine(report,'button','SPDX JSON 다운로드')
      save.onclick=()=>{
       const a=document.createElement('a')
       a.href=URL.createObjectURL(new Blob([JSON.stringify(data.sbom,null,2)],{type:'application/json'}))
       a.download=image.digest.slice(7)+'.spdx.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
      }
      const list=securityLine(report,'details','')
      renderPackageRisk(list,data.sbom.packages,data.items)
     }
     for(const entry of data.items||[]){
      securityLine(report,'p',[entry.severity,entry.id,entry.package,entry.version,'수정 버전 '+(entry.fix||'미제공')].join(' · '))
     }
    }catch(error){if(!signal.aborted){badge.textContent='조회 실패';state.textContent=error.message}}
   }
   item.ontoggle=item.reviewOnOpen=()=>{if(item.open)review()}
   if(image.digest)queue.push(review)
   securityResults.append(item)
  }
  $('#securitySearch').dispatchEvent(new Event('input'))
  batch.disabled=!queue.length
  batch.onclick=async()=>{
   batch.disabled=true
   for(const review of queue.splice(0,10))await review()
   if(!signal.aborted){batch.disabled=!queue.length;$('#securitySearch').dispatchEvent(new Event('input'))}
  }
 }catch(error){if(!signal.aborted)status.textContent=scope+' · '+error.message}
}
bind('diagnose',diagnose)
bind('homeDiagnosis',diagnose)
bind('diagnosisRefresh',diagnose)
$('#diagnosisPrint').onclick=()=>window.print()
bind('closeDiagnosis',()=>{exitNoticePage();return refresh()})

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
 closeNsOptions()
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
 restoreNamespaceDraft()
 if(!topologyPage.hidden)return openTopology()
 if(!diagnosisPage.hidden)return diagnose()
 if(!securityPage.hidden)return openSecurityReport()
 return refresh()
}
kind.onchange=run(()=>{home=false;return refresh()})
function namespacePicker(nsDraft,nsOptions,currentValue,choose,restore,update,includeAll=false){
 let nsIndex=-1
 function closeNsOptions(){
  nsOptions.hidden=true
  nsDraft.setAttribute('aria-expanded','false')
  nsDraft.removeAttribute('aria-activedescendant')
  nsIndex=-1
 }
 function showNsOptions(){
  const q=nsDraft.value.trim().toLowerCase()
  const names=[...known].sort().filter(name=>q===currentValue()||name.includes(q))
  if(includeAll&&(!q||q===currentValue()))names.unshift('')
  const active=nsOptions.children[nsIndex]?.dataset.name
  nsOptions.replaceChildren()
  for(const name of names){
   const item=document.createElement('div')
   item.id=nsOptions.id+'Choice'+nsOptions.childElementCount
   item.dataset.name=name
   item.setAttribute('role','option')
   item.setAttribute('aria-selected',String(name===currentValue()))
   item.textContent=name||'전체 네임스페이스'
   nsOptions.append(item)
  }
  if(!names.length)nsOptions.textContent='일치하는 네임스페이스 없음'
  nsOptions.hidden=false
  nsDraft.setAttribute('aria-expanded','true')
  focusNsOption(names.indexOf(active))
 }
 function focusNsOption(index){
  nsOptions.children[nsIndex]?.classList.remove('current')
  nsIndex=index
  const item=nsOptions.children[index]
  if(!item){nsDraft.removeAttribute('aria-activedescendant');return}
  item.classList.add('current')
  nsDraft.setAttribute('aria-activedescendant',item.id)
  item.scrollIntoView({block:'nearest'})
 }
 nsOptions.onmousedown=e=>e.preventDefault()
 nsOptions.onclick=e=>{
  const name=e.target.dataset.name
  if(name!==undefined)run(()=>choose(name))()
 }
 nsDraft.onblur=closeNsOptions
 nsDraft.onclick=showNsOptions
 nsDraft.oninput=()=>{update();nsIndex=-1;showNsOptions()}
 nsDraft.onfocus=()=>{
  showNsOptions()
  const current=generation
  namespaceList().then(data=>{
   if(current!==generation)return
   remember(data.items.map(item=>item.name))
   if(!nsOptions.hidden)showNsOptions()
  }).catch(()=>{})
 }
 nsDraft.onkeydown=event=>{
  if(event.isComposing)return
  if(event.key==='Escape'){event.preventDefault();closeNsOptions();restore();return}
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
   event.preventDefault()
   if(nsOptions.hidden)showNsOptions()
   const n=nsOptions.childElementCount
   if(n)focusNsOption(event.key==='ArrowDown'?(nsIndex+1)%n:nsIndex<=0?n-1:nsIndex-1)
  }
  if(event.key==='Enter'){
   event.preventDefault()
   const name=nsOptions.children[nsIndex]?.dataset.name??nsDraft.value
   run(()=>choose(name))()
  }
 }
 return closeNsOptions
}
const closeNsOptions=namespacePicker(nsDraft,$('#nsOptions'),()=>ns.value,applyNamespace,restoreNamespaceDraft,updateNamespaceDraft,true)
bind('nsApply',()=>applyNamespace(nsDraft.value))
bind('all',()=>applyNamespace(''))
$('#search').oninput=filter
$('#search').onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing)event.preventDefault()}
$('#kind').form.onsubmit=e=>{e.preventDefault();run(refresh)()}

const guideFieldHints={replicas:'유지할 Pod 수입니다.',selector:'대상을 찾는 레이블 조건입니다.',template:'생성할 Pod의 레이블과 실행 사양입니다.',containers:'컨테이너 이름과 이미지, 포트를 정의합니다.',ports:'서비스 포트와 대상 포트를 연결합니다.',resources:'CPU, 메모리 또는 저장 공간 요청량입니다.',storageClassName:'볼륨을 제공하는 스토리지 클래스입니다.',accessModes:'볼륨을 연결하고 읽고 쓰는 방식을 지정합니다.',schedule:'작업을 실행할 cron 일정입니다.'}
// KI² Guide — local reference first, optional API lookups only on demand.
const guideCatalog=new Map(`Pods|파드|컨테이너가 함께 실행되는 최소 단위입니다. 같은 Pod의 컨테이너는 IP와 포트를 공유합니다.|상태와 재시작 횟수를 살펴보고 로그와 이벤트에서 원인을 확인하세요. 관리자가 있는 Pod는 삭제해도 다시 생길 수 있습니다.|containers,restartPolicy,volumes|Deployments,Services|workloads/pods
Deployments|무상태 앱 배포|ReplicaSet을 통해 원하는 수의 Pod를 유지하고 버전을 교체합니다.|이미지를 변경한 뒤 준비된 복제본 수를 확인하세요. 실패하면 이전 리비전을 검토하세요.|replicas,selector,template,strategy|ReplicaSets,Pods,Services|workloads/controllers/deployment
StatefulSets|상태 저장 앱|각 Pod에 고유한 순번과 안정적인 이름을 부여합니다.|축소하거나 삭제하기 전에 PVC 보존 정책과 백업을 확인하세요.|serviceName,replicas,volumeClaimTemplates|PersistentVolumeClaims,Services|workloads/controllers/statefulset
DaemonSets|노드별 실행|대상 노드마다 로그 수집기 같은 Pod를 배치합니다.|대상 노드 수와 준비 수가 다르면 레이블과 테인트를 확인하세요.|selector,template|Nodes,Pods|workloads/controllers/daemonset
ReplicaSets|복제본 유지|레이블이 일치하는 Pod 수를 유지합니다.|Deployment가 소유하면 상위 Deployment에서 복제본 수를 수정하세요.|replicas,selector,template|Deployments,Pods|workloads/controllers/replicaset
Jobs|일회성 작업|지정한 수의 작업이 성공할 때까지 Pod를 실행합니다.|재시도 시 데이터가 중복 처리되지 않는지 확인하세요.|completions,parallelism,backoffLimit|Pods,CronJobs|workloads/controllers/job
CronJobs|예약 작업|일정에 따라 Job을 만듭니다.|시간대와 중복 실행 정책을 확인하세요. 일시 중지는 이미 실행 중인 Job에 영향을 주지 않습니다.|schedule,timeZone,concurrencyPolicy,suspend|Jobs|workloads/controllers/cron-jobs
Services|서비스 주소|변하는 백엔드 Pod에 안정적인 네트워크 접점을 제공합니다.|백엔드가 0개이면 selector와 Pod 레이블, 준비 상태, 대상 포트를 대조하세요.|type,selector,ports|Pods,Ingresses|services-networking/service
Ingresses|HTTP 진입 경로|호스트와 경로에 따라 HTTP 요청을 Service로 전달합니다.|Ingress Controller가 설치됐는지, 클래스와 TLS 인증서가 맞는지 확인하세요.|ingressClassName,rules,tls|Services,Secrets|services-networking/ingress
NetworkPolicies|통신 정책|Pod별로 허용할 수신·송신 트래픽을 정의합니다.|정책을 지원하는 CNI가 필요합니다. 송신을 제한할 때 DNS도 확인하세요.|podSelector,ingress,egress|Pods,Namespaces|services-networking/network-policies
PersistentVolumeClaims|영구 볼륨 요청 · PVC|Pod가 사용할 저장 공간과 접근 방식을 요청합니다.|Pending이면 StorageClass와 이벤트를 확인하세요. 삭제 전 연결 Pod, PV 회수 정책과 백업을 확인하세요.|storageClassName,accessModes,resources|Pods,PersistentVolumes,StorageClasses|storage/persistent-volumes
PersistentVolumes|영구 볼륨 · PV|클러스터가 관리하는 실제 스토리지의 연결 정보입니다.|Delete 회수 정책이면 PVC 삭제 시 실제 저장소도 사라질 수 있습니다.|capacity,claimRef,persistentVolumeReclaimPolicy|PersistentVolumeClaims,StorageClasses|storage/persistent-volumes
StorageClasses|스토리지 클래스|동적 볼륨을 만드는 드라이버와 기본 정책을 지정합니다.|확장 전 드라이버와 클래스 모두 확장을 지원하는지 확인하세요.|provisioner,allowVolumeExpansion,reclaimPolicy|PersistentVolumes,PersistentVolumeClaims|storage/storage-classes
ConfigMaps|애플리케이션 설정|일반 설정을 파일이나 환경 변수로 제공합니다.|환경 변수로 주입한 값은 Pod를 다시 만들어야 갱신됩니다.|data,binaryData|Pods,Secrets|configuration/configmap
Secrets|인증 정보|암호나 토큰처럼 접근을 제한할 값을 관리합니다.|Base64는 암호화가 아닙니다. 실제 값은 질문이나 예제에 넣지 마세요.|type,data|ServiceAccounts,Pods|configuration/secret
ServiceAccounts|워크로드 계정|Pod가 Kubernetes API를 사용할 때의 신원입니다.|RoleBinding으로 필요한 권한만 부여하고 불필요한 토큰 마운트를 끄세요.|automountServiceAccountToken,imagePullSecrets|Pods,RoleBindings|security/service-accounts
ResourceQuotas|네임스페이스 총량 제한|자원 개수와 CPU·메모리 등의 총량을 제한합니다.|생성이 거절되면 사용량과 남은 한도를 비교하세요.|hard,scopes|Namespaces,LimitRanges|policy/resource-quotas
LimitRanges|개별 자원 제한|컨테이너나 PVC에 기본값 또는 허용 범위를 적용합니다.|신규 Pod에 자동으로 적용되는 요청량과 한도를 확인하세요.|limits|ResourceQuotas,Pods|policy/limit-range
Namespaces|네임스페이스|프로젝트별로 자원 이름과 관리 범위를 구분합니다.|삭제하면 내부 자원도 함께 삭제됩니다. 통신 격리는 별도 정책이 필요합니다.|metadata.name,metadata.labels|ResourceQuotas,NetworkPolicies|overview/working-with-objects/namespaces
Nodes|클러스터 노드|Pod를 실행하는 서버입니다.|Ready 상태와 메모리·디스크 압박을 확인하세요. 유지보수 전에 실행 중인 Pod를 살펴보세요.|taints,unschedulable|Pods,DaemonSets|architecture/nodes
HorizontalPodAutoscalers|수평 자동 확장 · HPA|메트릭에 따라 복제본 수를 조절합니다.|CPU 사용률 기반이면 CPU 요청량과 Metrics API를 확인하세요.|scaleTargetRef,metrics,maxReplicas|Deployments,Pods|workloads/autoscaling/horizontal-pod-autoscale
VirtualMachines|가상머신 · KubeVirt|Kubernetes에서 가상머신의 사양과 실행 정책을 관리합니다.|전원 · 사양에서 시작하고 Running 이후 웹 콘솔로 접속하세요. 임시 디스크는 VM 인스턴스 종료 시 변경분이 사라집니다.|runStrategy,template|VirtualMachineInstances,PersistentVolumeClaims|https://kubevirt.io/user-guide/
VirtualMachineInstances|실행 중인 VM|현재 실행 중인 가상머신 인스턴스입니다.|이동 전 LiveMigratable 조건과 대상 노드의 KVM 가용량을 확인하세요.|domain,volumes,networks|VirtualMachines,Nodes|https://kubevirt.io/user-guide/compute/live_migration/
CustomResourceDefinitions|사용자 정의 자원 정의 · CRD|클러스터에 새로운 API 종류와 스키마를 등록합니다.|정의를 삭제하면 해당 종류의 기존 자원도 삭제됩니다.|group,versions,names,scope|Namespaces|extend-kubernetes/api-extension/custom-resources`.split('\n').map(line=>{
 const [name,title,summary,tip,fields,related,path]=line.split('|')
 return [name.toLowerCase(),{name,title,summary,tip,fields,related,path}]
}))
for(const [resource,label] of [['Roles','네임스페이스 역할'],['ClusterRoles','클러스터 역할'],['RoleBindings','네임스페이스 권한 연결'],['ClusterRoleBindings','클러스터 권한 연결']]){
 const binding=resource.endsWith('Bindings')
 guideCatalog.set(resource.toLowerCase(),{name:resource,title:label,summary:binding?'역할을 사용자, 그룹 또는 서비스 계정에 연결합니다.':'허용할 API 그룹, 자원, 동작을 정의합니다.',tip:'대상 계정과 적용 범위를 확인하고 필요한 권한만 부여하세요.',fields:binding?'subjects,roleRef':'rules',related:'ServiceAccounts',path:'https://kubernetes.io/docs/reference/access-authn-authz/rbac/'})
}
const guideChapters=[
 ['클러스터 운영','클러스터 라이프사이클','클러스터 운영에서 현재 연결의 노드 버전과 준비 상태를 확인하세요. 사전 점검은 전체 네임스페이스 기준입니다.','연결 포털 소유자 화면에서는 CAPO 프로파일과 노드 사양을 선택하고 검토 후 요청하세요. 자동 승인 시 비용이 발생할 수 있습니다.','목록 조회는 저장된 상태를 표시합니다. 원격 식별자가 있는 경우 상태 갱신으로 공급자에 다시 확인하세요.','축소 전 Pod와 PDB, 삭제 전 볼륨과 백업을 확인하세요. 조회할 수 없는 항목은 점검이 끝나지 않은 상태입니다.'],
 ['개요','KI² Console의 역할','KI² Console은 연결된 Kubernetes API를 통해 자원을 조회하고 변경합니다. 각 동작에는 현재 계정의 권한이 적용됩니다.','연결 포털에서는 CAPO가 OpenStack 클러스터를 구성합니다. 독립 설치에서는 기존 클러스터를 연결하세요.','자원 제목 옆에서 기본 설명을 열거나 자원 이름 옆 ⓘ를 눌러 선택한 대상의 상태를 확인하세요.'],
 ['처음 시작하기','로그인과 조회 범위','상단에서 클러스터를 선택하세요.','네임스페이스를 검색하고 항목을 선택하거나 Enter로 적용하세요.','전체 보기는 모든 네임스페이스를 요청합니다. 권한이 부족하면 허용된 범위를 선택하세요.'],
 ['리소스','Pod 배포와 문제 해결','실행 자원에서 Deployments를 열고 네임스페이스를 지정하세요.','생성 화면에서 이미지와 복제본을 입력하세요. 변경 비교에서 대상과 명세를 확인하고 적용하세요.','Pods에서 상태와 로그를 확인하세요. 오류는 운영 → 장애 분석에서 경고 이벤트와 함께 검토하세요.'],
 ['리소스','YAML Studio와 사용자 정의 자원','API 탐색에서 그룹과 버전을 고르고 자원 목록을 여세요.','자원 설명에서 CRD 필드를 확인하세요. 읽기 권한에 따라 설명이 생략될 수 있습니다.','YAML Studio에서 종류를 고르고 필드를 입력하세요. 기존 자원은 이름과 네임스페이스를 함께 확인하세요.','변경 비교 전까지 클러스터에 적용되지 않습니다. 비교 후 적용 대상을 다시 확인하세요.'],
 ['운영','서비스와 자원 토폴로지','Services에서 주소와 준비된 백엔드 수를 확인하세요.','운영 → 자원 토폴로지에서 네임스페이스를 선택하세요.','Ingress → Service → Pod 경로를 확인하세요. 구성 관계와 실제 트래픽은 다릅니다. 실시간 흐름에는 Hubble 연결이 필요합니다.'],
 ['스토리지','PVC 파일 확인과 데이터 보존','PersistentVolumeClaims에서 Bound 상태와 연결된 Pod를 확인하세요.','읽기 전용 탐색 전에 접근 모드와 검사 Pod 생성 권한을 확인하세요.','삭제하기 전에 PV 회수 정책과 복구 가능한 백업을 확인하세요.'],
 ['가상머신 관리','KubeVirt VM 생성과 이동','KubeVirt와 KVM 지원 노드를 확인하고 VirtualMachine에서 생성 버튼을 누르세요.','이미지, 메모리와 디스크를 지정하세요. 데이터를 보존하려면 영구 디스크를 선택하세요.','Running 이후 웹 콘솔에서 로그인하세요. 게스트 부팅이 더 걸릴 수 있습니다.','라이브 마이그레이션 전 대상 노드, 공유 스토리지와 LiveMigratable 조건을 확인하고 이동 상세에서 결과를 검토하세요.'],
 ['배포','Helm과 구성요소 마켓플레이스','배포에서 마켓플레이스를 열고 설치 상태와 요구 사항을 확인하세요.','설치 대상과 네임스페이스를 확인하고 백그라운드 실행을 선택하세요.','작업 센터에서 진행 로그를 확인하세요. 삭제 전 보존 대상 PVC를 검토하세요.'],
 ['배포','CI/CD와 이미지 보안','CI 파이프라인에서 빌드 이미지와 실행 명령을 확인하세요.','GitOps 소스와 배포 대상을 선택하고 동기화 상태를 확인하세요.','보안 점검에서 이미지 digest와 사용 중인 Pod를 대조하세요. 보고서가 없으면 검사 여부부터 확인하세요.'],
 ['클러스터 운영','사용자 초대와 접근 기간','클러스터 소유자 계정으로 사용자 초대 · 그룹 관리를 여세요.','초대 수락 기한과 실제 권한 만료일을 각각 지정하세요.','그룹과 대상 네임스페이스를 확인하세요. 회수 후에는 기존 터미널과 로그 세션 종료도 확인하세요.'],
 ['운영','학습 모드와 로컬 AI','화면 설정에서 학습 모드를 켜면 자원 목록과 YAML Studio에 설명이 표시됩니다.','목록에서 이름 옆 ⓘ를 열면 해당 자원을 기준으로 질문할 수 있습니다.','로컬 모델은 서버의 KI2_DIAGNOSIS_LLM_URL과 KI2_DIAGNOSIS_LLM_MODEL 설정을 사용합니다. 주소는 루프백만 허용합니다. 비밀번호나 토큰은 입력하지 마세요.']
]
const manual=$('#guidePage'),guide=$('#guidePanel')
const guideEl=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el}
function renderManual(){
 const q=$('#guideSearch').value.trim().toLowerCase(),target=$('#guideIndex'),chapters=$('#guideChapters')
 target.replaceChildren();chapters.replaceChildren()
 for(const [category,title,...steps] of guideChapters){
  if(![category,title,...steps].join(' ').toLowerCase().includes(q))continue
  const details=document.createElement('details'),summary=guideEl('summary',''),ol=document.createElement('ol')
  summary.append(guideEl('small',category),title)
  for(const text of steps)ol.append(guideEl('li',text))
  details.append(summary,ol);chapters.append(details)
  details.open=!!q||chapters.childElementCount===1
 }
 for(const [id,a] of guideCatalog){
  if(!Object.values(a).join(' ').toLowerCase().includes(q))continue
  const item=button('',()=>showGuide(id))
  item.append(guideEl('strong',a.name),guideEl('small',a.title));target.append(item)
 }
 $('#guideCount').textContent=chapters.childElementCount+target.childElementCount?'사용법 '+chapters.childElementCount+'개 · 자원 '+target.childElementCount+'개':'일치하는 항목이 없습니다. 다른 검색어를 입력하세요.'
}
function openManual(){
 guide.close();exitNoticePage();collapse();closeDrawer()
 noticeMain.hidden=true;manual.hidden=false;syncNavigation()
 $('#guideSearch').value='';renderManual();window.scrollTo(0,0);$('#guideTitle').focus({preventScroll:true})
}
$('#guideSearch').oninput=renderManual
$('#manualOpen').onclick=openManual
$('#guideReturn').onclick=run(()=>{exitNoticePage();return refresh()})
$('#guideClose').onclick=()=>guide.close()
let guideRequest
guide.onclose=()=>{guideRequest?.abort();$('#guideBody').replaceChildren()}
function showGuide(id,selected){
 if(id==='all'||!id)return openManual()
 guideRequest?.abort()
 const {signal}=guideRequest=new AbortController()
 const extra=extraKinds.get(id),key=id===secretMetadataResource?'secrets':id.split('/').pop(),a=guideCatalog.get(key)
 if(!a&&!extra)return openManual()
 const title=extra?.kind||a?.name||key,space=selected?.namespace||ns.value.trim()
 $('#guideName').textContent=title
 const content=$('#guideBody')
 content.replaceChildren()
 const add=(tag,text)=>{const el=guideEl(tag,text);content.append(el);return el}
 if(selected)add('small',[selected.namespace,selected.name,selected.phase].filter(Boolean).join(' / '))
 if(a){
  add('h3',a.title);add('p',a.summary);add('h3','운영 시 확인할 점');add('p',a.tip)
  add('h3','주요 필드');add('code',a.fields.split(',').join(' · '))
  add('h3','관련 자원')
  const links=add('div','');links.className='row'
  for(const other of a.related.split(','))links.append(button(other,()=>showGuide(other.toLowerCase())))
  const link=add('a','공식 문서 ↗');link.href=a.path.startsWith('https:')?a.path:'https://kubernetes.io/docs/concepts/'+a.path+'/'
  link.target='_blank';link.rel='noopener noreferrer'
 }
 const schema=add('div','')
 const template=()=>api({action:'template',resource:id,namespace:(extra?.namespaced??!globalKinds.has(id))?(space||'default'):undefined},signal,{silentProbe:true})
 let loaded
 const fetchTemplate=()=>loaded||(loaded=template().catch(e=>{loaded=null;throw e}))
 if(extra&&!extra.metadataOnly){
  schema.textContent='API 스키마 확인 중…'
  fetchTemplate().then(data=>{
   const spec=data.specSchema
   schema.textContent=data.resourceDescription||spec?.description||(!a?'이 자원의 스키마 설명이 없거나 조회 권한이 없습니다.':'')
   if(!spec?.properties||typeof spec.properties!=='object')return
   schema.append(guideEl('h3','CRD 필드 · '+extra.version))
   for(const [k,v] of Object.entries(spec.properties)){
    schema.append(guideEl('code','spec.'+k+(Array.isArray(spec.required)&&spec.required.includes(k)?' · 필수':'')),guideEl('p',v?.description||v?.type||'설명 없음'))
   }
  }).catch(()=>{schema.textContent='현재 스키마를 확인할 수 없습니다.'})
 }
 const tools=add('div','');tools.className='row'
 const example=add('pre','');example.hidden=true
 if((menus.has(id)||extra)&&!extra?.metadataOnly&&key!=='secrets'){
  tools.append(button('YAML 예제',async()=>{
   if(!example.hidden){example.hidden=true;return}
   example.hidden=false;example.textContent='예제 불러오는 중…'
   try{example.textContent=(await fetchTemplate()).yaml||'예제가 없습니다.'}catch{example.textContent='예제를 불러올 수 없습니다. API 연결과 권한을 확인하세요.'}
  }))
 }
 if(goEnabled&&['pods','services','ingresses','deployments','statefulsets','daemonsets','replicasets','jobs','cronjobs','persistentvolumeclaims','networkpolicies'].includes(key))tools.append(button('자원 토폴로지',()=>{guide.close();return openTopology(space)}))
 tools.append(button('매뉴얼',openManual))
 if(goEnabled&&(menus.has(id)||extra)&&key!=='secrets'){
  add('h3','AI에게 질문')
  const allowance=add('small','')
  let busy=false
  const usage=async()=>{
   if(signal.aborted||busy)return
   busy=true
   try{
    const u=await api({action:'ai-usage'},signal,{silentProbe:true})
    allowance.textContent='최근 60초 · '+u.used+' / '+u.limit+'회'+(u.position?' · 대기 순서 '+u.position+'번':u.running?' · 응답 생성 중':'')
   }catch{allowance.textContent='사용량을 조회할 수 없습니다.'}finally{busy=false}
  }
  void usage()
  add('small',selected?'질문과 자원 종류, 조회 가능한 일부 상태만 전송합니다. 인증 정보는 입력하지 마세요.':'질문과 자원 종류만 전송합니다. 인증 정보는 입력하지 마세요.')
  const q=add('textarea','');q.placeholder=title+'에 대해 궁금한 점을 입력하세요';q.maxLength=500;q.rows=3;q.setAttribute('aria-label','자원 질문')
  const ask=button('질문 보내기',async()=>{
   if(!q.value.trim())return
   ask.disabled=true;answer.textContent='선택한 모델 응답 대기 중…'
   const tick=setInterval(()=>{if(!document.hidden)void usage()},2000)
   try{answer.textContent=(await api({action:'guide',resource:id,namespace:(extra?.namespaced??!globalKinds.has(id))?(space||'default'):undefined,name:selected?.name,input:q.value.trim()},signal,{silentProbe:true})).answer}
   catch(err){answer.textContent=err.status===403?'이 자원을 조회할 권한이 없습니다.':err.message}
   finally{clearInterval(tick);ask.disabled=false;void usage()}
  },'primary')
  content.append(ask)
  const answer=add('p','');answer.setAttribute('role','status')
 }
 if(!guide.open)guide.showModal()
 guide.scrollTop=0;$('#guideClose').focus({preventScroll:true})
}
$('#guideOpen').onclick=()=>showGuide(kind.value)

// Provider actions are explicitly enabled on the owner's portal page only.
// Local DEV also uses /api/infrastructure/clusters/:id/ki2/ so never infer capabilities from the URL.
const lifePage=$('#lifePage')
function scaleTimeline(root,samples,windowMs=86400000,attempt=false){
 root.replaceChildren()
 const data=(samples||[]).filter(s=>s.at>=Date.now()-windowMs)
 if(!data.length){root.textContent='이 구간에 기록이 없습니다.';return}
 const keys=[...new Set(data.flatMap(s=>Object.keys(s.values)))]
 const groups=keys.some(k=>k.endsWith('(MiB)'))?[keys.filter(k=>k.endsWith('(m)')),keys.filter(k=>k.endsWith('(MiB)'))]:[keys]
 const format=at=>new Date(at).toLocaleTimeString('ko-KR',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})
 const start=data[0].at,end=data.at(-1).at
 for(const group of groups.filter(g=>g.length)){
  const svg=(tag,attrs)=>{
   const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
   for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v)
   return el
  }
  const chart=svg('svg',{viewBox:'0 0 600 130',role:'img','aria-label':group.join(' · ')+' 시간별 변화'})
  const legend=guideEl('div','')
  legend.className='scaleLegend'
  const peak=Math.max(1,...group.map(k=>data.reduce((n,s)=>Math.max(n,s.values[k]||0),0)))
  for(const n of [0,peak/2,peak]){
   const y=114-100*n/peak
   chart.append(svg('line',{x1:58,y1:y,x2:590,y2:y,stroke:'currentColor',opacity:.15}))
   const text=svg('text',{x:52,y:y+4,'text-anchor':'end',fill:'currentColor','font-size':13})
   text.textContent=+n.toFixed(2)
   chart.append(text)
  }
  group.forEach((k,i)=>{
   const color=['#158a77','#cf8410','#467bd3','#be536d'][i%4]
   let path='',last=null
   for(const s of data){
    const value=s.values[k]
    if(!Number.isFinite(value))continue
    const x=58+532*(s.at-start)/Math.max(1,end-start),y=114-100*value/peak
    path+=!last||(!attempt&&s.at-last.at>60000)?'M'+x+' '+y:'H'+x+'V'+y
    if(data.length<100||s===data.at(-1)||!last||s.at-last.at>60000){
     const dot=svg('circle',{cx:x,cy:y,r:3.5,fill:color})
     const tip=svg('title',{})
     tip.textContent=format(s.at)+' · '+k+' '+value
     dot.append(tip);chart.append(dot)
    }
    last=s
   }
   chart.append(svg('path',{d:path,stroke:color,'stroke-width':2.5,fill:'none','stroke-dasharray':i%2?'6 3':'none'}))
   const item=guideEl('span',k+' '+Number(last?.values[k]?.toFixed(2)))
   item.style.borderLeft='4px solid '+color
   legend.append(item)
  })
  const axis=guideEl('div','')
  axis.className='scaleAxis'
  axis.append(guideEl('span',format(start)),guideEl('span',data.length+'개 기록'),guideEl('span',format(end)))
  root.append(legend,chart,axis)
 }
}
function scalePanel(root,body){
 const select=document.createElement('select')
 select.setAttribute('aria-label','스케일링 이력 구간')
 for(const h of [1,6,24])select.add(new Option('최근 '+h+'시간',h))
 const chart=guideEl('div',''),state=guideEl('small','')
 const row=guideEl('div','')
 row.className='row'
 row.append(select,button('새로고침',refresh))
 root.append(row,chart,state)
 const metric=guideEl('div','')
 if(body.action==='cluster-info')root.append(metric)
 let data=[],busy=false,usage=[],metricStatus
 select.onchange=()=>{
  const span=Number(select.value)*3600000
  scaleTimeline(chart,data,span)
  if(metricStatus===200)scaleTimeline(metric,usage,span)
  else metric.textContent=metricStatus===403?'노드 메트릭 조회 권한 없음':'노드 메트릭을 사용할 수 없습니다.'
 }
 async function refresh(){
  if(busy)return
  busy=true
  try{
   const result=await api(body,undefined,{silentProbe:true})
   data=result.history||[]
   usage=result.usageHistory||[]
   metricStatus=result.metricStatus
   if(body.action==='cluster-info'){
    const text=[result.version,result.platform,result.endpoint,
     result.control!=null?'제어 노드 '+result.control+'대':'노드 정보 조회 불가',
     result.kubernetes?'API Service '+result.kubernetes:null,result['kube-dns']?'DNS '+result['kube-dns']:null].filter(Boolean).join(' · ')
    $('#clusterSummary').textContent=$('#lifeClusterInfo').textContent=text||'클러스터 정보 미지원'
    for(const el of [$('#clusterSummary'),$('#lifeClusterInfo')]){
     if(result.values)el.append(guideEl('strong',' · 워커 Ready '+result.values.Ready+' / '+result.values['전체 워커']))
    }
   }
   select.onchange()
   state.textContent=result.unavailable?'이력 저장소 연결 불가': (result.portalBackground?'연결 포털 세션과 권한이 유효한 동안 30초 간격으로 수집':result.background?'백그라운드 30초 간격 · 재시작 후 자동 복구 · 최근 24시간에 조회한 최대 32개 자원':'화면을 보는 동안 30초마다 관측')+' · 24시간 보관 · 브라우저 현지 시각'
  }catch(e){data=[];usage=[];metricStatus=null;metric.replaceChildren();chart.replaceChildren();state.textContent=e.message
   if(body.action==='cluster-info')$('#clusterSummary').textContent=$('#lifeClusterInfo').textContent='클러스터 정보 조회 실패 · '+e.message
  }finally{busy=false}
 }
 return refresh
}
function openScaleHistory(b){
 const dialog=$('#scaleHistoryDialog'),panel=$('#scaleDetail')
 $('#scaleDetailTitle').textContent=b.namespace+' / '+b.name+' · 스케일링 이력'
 panel.replaceChildren()
 const refresh=scalePanel(panel,{...b,action:'scale-history'})
 dialog.showModal()
 void refresh()
 const timer=setInterval(()=>{if(!document.hidden)void refresh()},30000)
 dialog.addEventListener('close',()=>clearInterval(timer),{once:true})
}
const refreshWorkerHistory=scalePanel($('#workerTimeline'),{action:'cluster-info'})
if(goEnabled&&!sampleMode&&document.body.dataset.playground!=='full'){
 void refreshWorkerHistory()
 setInterval(()=>{if(!authPaused&&!document.hidden&&(!lifePage.hidden||!$('#homeBoard').hidden))void refreshWorkerHistory()},30000)
}

const lifeCapo=!!portalPath&&goEnabled&&!localMode&&!passwordMode&&!sampleMode&&document.body.dataset.clusterProvider==='external'
let lifeRead,lifeCheck,lifePending=false,lifeRecords=[],lifeProfiles=[],lifePlan=null
const lifeForm=$('#lifeForm'),lifeField=k=>lifeForm.elements.namedItem(k)
function leaveLifecycle(){
 clearRestoreCheck();mapData=mapWorker=null;mapSelected='';mapReview=false;mapNotice='';lifeCheckPending=false
 $('#clusterMap').replaceChildren()
 lifeRead?.abort();lifeCheck?.abort()
 lifePage.hidden=true;noticeMain.hidden=false;lifeForm.hidden=true
 invalidatePlan();syncNavigation()
}
function invalidatePlan(){lifePlan=null;$('#lifeReview').hidden=true}
function lifeText(root,text,warn=false){
 const node=guideEl('p',text)
 if(warn)node.className='lifeRisk'
 root.append(node)
}
function clusterHealth(data){
 const checks=[],t=uiText
 const readiness=x=>typeof x.ready==='boolean'&&x.readyKnown!==false
 const phase=x=>typeof x.phase==='string'&&!!x.phase&&x.phase!=='Unknown'
 function add(key,label,select,healthy,advice,required=false,evidence=()=>true){
  const r=data[key]
  const known=r?.status===200&&Array.isArray(r.items)
  const rows=known?r.items.filter(select):[]
  const observed=rows.filter(evidence),bad=observed.filter(x=>!healthy(x))
  const missing=!known||!!r.partial||(!rows.length&&required)||observed.length!==rows.length
  let status
  if(!known)status=r?.status===403?t('조회 권한 없음','Access denied'):t('조회 불가','Unavailable')
  else if(r.partial)status=t('일부 조회','Partial results')
  else if(!rows.length)status=required?t('대상 확인 필요','Check target'):t('미사용','Not in use')
  else if(!observed.length)status=t('미확인 ','Unknown ')+rows.length
  else status=(observed.length-bad.length)+'/'+observed.length+(missing?t(' · 미확인 ',' · Unknown ')+(rows.length-observed.length):'')
  const affected=bad.slice(0,3).map(x=>[x.namespace,x.name].filter(Boolean).join('/')).join(', ')
  checks.push({label,status,missing,ratio:missing||!rows.length?null:1-bad.length/rows.length,
   advice:bad.length?advice+' · '+affected:missing?t('조회 범위와 점검 권한을 확인하세요.','Check scope and permissions.') :''})
 }
 add('nodes',t('Ready 노드','Ready nodes'),()=>true,n=>n.ready,t('노드 상태와 이벤트 확인','Check node conditions and events'),true,readiness)
 add('pods',t('시스템 Pod','System pods'),p=>p.namespace==='kube-system',p=>p.phase==='Running'&&p.ready,t('컨테이너 상태와 로그 확인','Check containers and logs'),true,p=>readiness(p)&&phase(p))
 add('persistentvolumeclaims',t('볼륨 요청','Volume claims'),()=>true,p=>p.phase==='Bound',t('스토리지 클래스와 소비 Pod 확인','Check storage classes and consuming pods'),false,phase)
 add('persistentvolumes',t('볼륨','Volumes'),()=>true,p=>['Available','Bound'].includes(p.phase),t('회수 정책과 연결 상태 확인','Check reclaim policy and attachment'),false,phase)
 const system=p=>p.namespace==='kube-system'
 add('pods',t('네트워크 · DNS Pod Ready','Network · DNS pod readiness'),p=>system(p)&&p.dns!==false,
  p=>p.ready,t('CoreDNS 및 서비스 엔드포인트 확인','Check CoreDNS and service endpoints'),true,p=>p.dns===true&&readiness(p))
 add('pods',t('보안 · 비특권 Pod','Security · Unprivileged pods'),p=>!['kube-system','kube-node-lease','kube-public'].includes(p.namespace),
  p=>!p.privileged,t('특권 컨테이너 필요 여부 검토','Review privileged containers'),false,p=>typeof p.privileged==='boolean')
 const cert=data.apiCertificate
 const valid=cert?.status===200&&Number.isInteger(cert.days)&&typeof cert.expires==='string'&&Number.isFinite(Date.parse(cert.expires))
 checks.push({label:t('API TLS 인증서','API TLS certificate'),missing:!valid,ratio:valid?Number(cert.days>=30):null,
  status:valid?cert.days+t('일 남음 · ',' days left · ')+cert.expires.slice(0,10)+t(' UTC 만료',' UTC expiry'):cert?.status===403?t('조회 권한 없음','Access denied'):t('인증서 검증 불가','Cannot verify certificate'),
  advice:!valid||cert.days<30?t('갱신과 신뢰 체인 확인','Check renewal and trust chain'):''})
 const tls=data.ingressTLS
 const complete=tls?.status===200&&[tls.total,tls.unknown,tls.warning].every(n=>Number.isInteger(n)&&n>=0)&&tls.unknown+tls.warning<=tls.total
 const missing=!complete||tls.unknown>0
 checks.push({label:'Ingress TLS · cert-manager',missing,ratio:missing||!tls.total?null:(tls.total-tls.warning)/tls.total,
  status:tls?.status===403?t('조회 권한 없음','Access denied'):!complete?t('조회 미완료','Incomplete'):!tls.total?t('미사용','Not in use'):t(tls.total+'건 · 만료 임박 또는 미준비 '+tls.warning+'건 · 확인 불가 '+tls.unknown+'건',tls.total+' total · Expiring or not ready '+tls.warning+' · Unknown '+tls.unknown),
  advice:tls?.certificateStatus===403&&tls.total?t('Certificate 목록 조회 권한 확인','Check Certificate list permissions'):missing||tls.warning?t('실제 제공 인증서를 확인하세요.','Verify the certificate served by the endpoint.') :''})
 const ratios=checks.filter(c=>c.ratio!==null)
 const score=checks.some(c=>c.missing)||!ratios.length?null:Math.round(100*ratios.reduce((n,c)=>n+c.ratio,0)/ratios.length)
 return {score,checks}
}
function renderLifecycle(data){
 const root=$('#lifeChecks');root.replaceChildren()
 function panel(title){
  const box=document.createElement('section');box.append(guideEl('h3',title));root.append(box);return box
 }
 function list(box,key,label){
  const result=data[key],status=result?.status
  if(status!==200||!Array.isArray(result.items)){
   lifeText(box,label+' · '+(status===403?'전체 조회 권한 없음':status===404?'API 미설치 또는 미지원':'조회 실패')+' · 확인 필요',true)
   return null
  }
  if(result.partial)lifeText(box,label+' · 일부만 조회됨. 전체 수량을 확인하세요.',true)
  return result.items
 }
 const health=clusterHealth(data)
 const summary=panel(uiText('클러스터 Health Check · ','Cluster health · ')+(health.score===null?uiText('점수 보류','Score withheld'):health.score+' / 100'))
 lifeText(summary,uiText('항목별 정상 비율 평균 · DNS는 Pod 준비 상태, 보안은 기본 시스템 영역 외 특권 설정, API 인증서는 잔여 30일 기준입니다. 미사용 항목은 제외합니다.','Mean of observed check ratios. DNS measures pod readiness, security checks non-system pods, and API TLS requires 30 days remaining. Unused checks are excluded.'))
 for(const c of health.checks){
  lifeText(summary,c.label+' · '+c.status+(c.advice?' — '+c.advice:''),c.missing||!!c.advice)
 }
 const tls=data.ingressTLS
 if(tls?.findings?.length){
  const detail=document.createElement('details')
  const total=tls.unknown+tls.warning
  detail.append(guideEl('summary',englishUI()?'Ingress TLS findings ('+total+')':'Ingress TLS 확인 대상 '+total+'건'))
  const reasons=englishUI()?{unknown:'Certificate unavailable','no-expiry':'No expiry','not-ready':'Not ready',expiring:'Expires within 30 days',expired:'Expired'}:{unknown:'인증서 연결 확인 불가','no-expiry':'만료일 미확인','not-ready':'인증서 미준비',expiring:'30일 이내 만료',expired:'만료됨'}
  for(const row of tls.findings){
   lifeText(detail,[row.namespace+'/'+row.ingress,'TLS #'+(row.index+1),reasons[row.reason]||row.reason,row.expiry&&row.expiry.slice(0,10)+' UTC'].filter(Boolean).join(' · '),true)
  }
  if(total>tls.findings.length)lifeText(detail,englishUI()?'First 50 entries shown':'최대 50건까지 표시합니다.')
  summary.append(detail)
 }
 const nodesBox=panel('노드 상태와 버전'),nodes=list(nodesBox,'nodes','노드')
 if(nodes){
  const cp=nodes.filter(n=>n.controlPlane).length
  lifeText(nodesBox,'제어 노드 '+cp+'대 · 그 외 노드 '+(nodes.length-cp)+'대 · Ready '+nodes.filter(n=>n.ready).length+'/'+nodes.length)
  if(new Set(nodes.map(n=>n.version)).size>1)lifeText(nodesBox,'서로 다른 kubelet 버전이 있습니다. 업그레이드 진행 상황을 확인하세요.',true)
 }
 const impact=panel('워커 축소 · 퇴거 영향'),pods=list(impact,'pods','Pod'),budgets=list(impact,'poddisruptionbudgets','PodDisruptionBudget')
 if(nodes)for(const n of nodes){
  const line=guideEl('div','');line.className='lifeLine'
  line.append(guideEl('strong',n.name),guideEl('span',n.version),guideEl('span',(n.readyKnown===false?uiText('준비 상태 미확인','Readiness unknown'):n.ready?'Ready':uiText('준비 안 됨','Not ready'))+(n.cordoned?' · 스케줄 중지':'')))
  nodesBox.append(line)
  if(n.controlPlane||!pods)continue
  const active=pods.filter(x=>x.node===n.name),movable=active.filter(x=>!['DaemonSet','Node'].includes(x.owner))
  const detail=document.createElement('details')
  detail.append(guideEl('summary',n.name+' · 실행 대상 '+active.length+'개 · 퇴거 검토 '+movable.length+'개'))
  for(const x of movable)lifeText(detail,x.namespace+' / '+x.name+' · '+(x.owner||'관리자 없음')+(x.local?' · 노드 로컬 데이터 확인':''),!x.owner||x.local)
  impact.append(detail)
 }
 if(budgets){
  const limited=budgets.filter(x=>!(x.allowed>0))
  lifeText(impact,'PDB '+budgets.length+'개 중 중단 여유가 없거나 미확인 '+limited.length+'개. 실제 적용 여부는 Pod 선택자와 퇴거 시점에 따라 달라집니다.',limited.length>0)
  for(const x of limited)lifeText(impact,x.namespace+' / '+x.name+' · 허용 중단 '+(x.allowed??'미확인'))
 }
 const storage=panel('삭제 전 · 볼륨과 백업')
 for(const [key,label] of [['persistentvolumeclaims','PVC'],['persistentvolumes','PV'],['backups','Velero 백업'],['schedules','예약'],['restores','복원 이력']]){
  const rows=list(storage,key,label)
  if(!rows)continue
  const detail=document.createElement('details')
  const count=key==='persistentvolumes'?' · Delete 정책 '+rows.filter(x=>x.policy==='Delete').length+'개':key==='backups'?' · 완료 '+rows.filter(x=>x.phase==='Completed').length+'개':''
  detail.append(guideEl('summary',label+' '+rows.length+'개'+count))
  for(const x of rows)lifeText(detail,[x.namespace,x.name,x.phase,x.policy,x.completed,x.schedule,x.warnings?'경고 '+x.warnings+'건':'',x.errors?'오류 '+x.errors+'건':''].filter(Boolean).join(' / '),x.policy==='Delete'||x.warnings||x.errors||/Failed/.test(x.phase))
  storage.append(detail)
 }
 lifeText(storage,'백업 목록만으로 복원 가능 여부나 etcd 보존 여부를 확인할 수 없습니다.')
}
function veleroManifest(){
 const f=$('#veleroPlan')
 const val=k=>f.elements.namedItem(k).value.trim()
 const type=val('operation'),name=val('objectName'),namespace=val('controller')
 const target=val('source'),dest=val('destination')
 const validName=s=>/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(s)&&s.length<=63
 if(![namespace,name,target].every(validName))throw Error('이름과 네임스페이스를 확인하세요.')
 const restore=type==='Restore'
 if(restore&&(!validName(dest)||!validName(val('backup'))||dest===target))throw Error('백업 이름과 원본과 다른 복원 네임스페이스를 입력하세요.')
 const volume=val('volumeMode'),withPV=f.elements.namedItem('restorePV').checked
 const template={includedNamespaces:[target],...(volume==='none'?{includeClusterResources:false,excludedResources:['persistentvolumeclaims']}:{}),ttl:val('ttl'),snapshotVolumes:volume==='snapshot',defaultVolumesToFsBackup:volume==='files'}
 const spec=restore?{backupName:val('backup'),includedNamespaces:[target],namespaceMapping:{[target]:dest},...(withPV?{}:{includeClusterResources:false,excludedResources:['persistentvolumeclaims']}),restorePVs:withPV}:type==='Schedule'?{schedule:val('cron'),template}:template
 if(type==='Schedule'&&val('cron').split(/\s+/).length!==5)throw Error('예약은 5개 필드 cron 형식으로 입력하세요.')
 const manifest={apiVersion:'velero.io/v1',kind:type,metadata:{name,namespace},spec}
 return manifest
}
function planVelero(){
 const manifest=veleroManifest(),{name,namespace}=manifest.metadata
 return compare({action:'create',resource:'velero.io/v1/'+manifest.kind.toLowerCase()+'s',namespace,name,yaml:JSON.stringify(manifest)})
}
let restoreCheck=0
function clearRestoreCheck(){
 restoreCheck++
 $('#restoreResult').replaceChildren()
}
$('#veleroPlan').addEventListener('input',clearRestoreCheck)
$('#restorePreview').onclick=async()=>{
 clearRestoreCheck()
 const check=restoreCheck, epoch=generation, output=$('#restoreResult')
 const current=()=>check===restoreCheck&&epoch===generation&&!$('#lifePage').hidden
 try{
  const manifest=veleroManifest()
  if(manifest.kind!=='Restore')return
  const {backupName,namespaceMapping,restorePVs}=manifest.spec
  const [[src,dest]]=Object.entries(namespaceMapping)
  output.textContent='원본 백업과 대상 네임스페이스 확인 중…'
  const data=await api({action:'cluster-preflight'},undefined,{silentProbe:true})
  if(!current())return
  const backup=data.backups?.items?.find(item=>item.name===backupName&&item.namespace===manifest.metadata.namespace)
  const warnings=[]
  if(data.backups?.status!==200||data.backups.partial)warnings.push('백업 목록 불완전 · 조회 권한과 Velero 설치 확인 필요')
  else if(!backup)warnings.push('선택한 백업을 찾을 수 없습니다.')
  else if(backup.phase!=='Completed')warnings.push('백업 완료 여부 확인 필요')
  let state='존재함'
  try{
   await api({action:'read',resource:'namespaces',name:dest,id:'namespace-form'},undefined,{silentProbe:true})
   warnings.push('기존 네임스페이스에 같은 이름의 자원이 있으면 복원이 건너뛰어질 수 있습니다.')
  }catch(e){
   if(e.status===404)state='없음'
   else{state='확인 불가';warnings.push('대상 네임스페이스 상태를 확인할 수 없습니다.')}
  }
  if(!current())return
  output.replaceChildren()
  output.append(guideEl('h3',src+' → '+dest))
  lifeText(output,'백업 '+manifest.metadata.namespace+'/'+backupName+' · '+(backup?.phase||'미확인')+' · 대상 '+state)
  lifeText(output,restorePVs?'볼륨 복원 요청 · 스냅샷과 스토리지 호환성을 확인하세요.':'리소스만 복원 · PVC와 클러스터 범위 자원 제외')
  for(const [key,label] of [['pods','Pod'],['persistentvolumeclaims','PVC']]){
   const group=data[key]
   const count=ns=>group?.status===200&&!group.partial?group.items.filter(x=>x.namespace===ns).length:'미확인'
   lifeText(output,'현재 '+label+' · 원본 '+count(src)+' / 대상 '+count(dest))
  }
  for(const message of warnings)lifeText(output,message,true)
  lifeText(output,'읽기 전용 예상 결과입니다. 백업 내부 파일과 실제 복원 성공 여부는 별도 확인이 필요합니다.')
  output.append(guideEl('pre',JSON.stringify(manifest,null,2)))
 }catch(e){if(current())output.textContent=e.message}

}
$('#veleroPlan').onchange=()=>{
 clearRestoreCheck()
 const type=$('#veleroPlan').elements.namedItem('operation').value
 for(const el of document.querySelectorAll('#veleroPlan [data-for]'))el.hidden=!el.dataset.for.split(' ').includes(type)
}
$('#veleroPlan').onchange()
$('#veleroPlan').onsubmit=async e=>{
 e.preventDefault()
 const output=$('#veleroFeedback')
 output.textContent='Velero API 검토 중…'
 try{await planVelero();output.textContent='검토 결과를 확인하세요.'}
 catch(err){output.textContent=err.status===404?'Velero API가 없습니다. 마켓플레이스에서 설치와 백업 저장소 구성을 확인하세요.':err.message}
}
$('#scaleRiskCheck').onclick=run(async()=>{
 const out=$('#scaleRiskReport'),scope=ns.value.trim()
 out.textContent='확인 중…'
 try{const data=await api({action:'scale-risk',namespace:scope})
 out.textContent=(scope||'전체 네임스페이스')+' · '+data.report}catch(e){out.textContent=e.message}
})
let nodeZoom=100
function changeZoom(delta){
 nodeZoom=delta?Math.max(70,Math.min(160,nodeZoom+delta)):100
 $('#clusterMap').style.setProperty('--node-zoom',nodeZoom+'%')
 $('#nodeZoom').textContent=nodeZoom+'%'
}
$('#zoomIn').onclick=()=>changeZoom(10)
$('#zoomOut').onclick=()=>changeZoom(-10)
$('#nodeZoom').onclick=()=>changeZoom(0)
let mapData, mapWorker, mapSelected=''
let mapReview=false,mapNotice=''
function nodeRings(n,usage,el){
 const row=el('div','cmRings')
 for(const [key,title,limit,unit] of [['cpu','CPU',n.cpuLimit,'m'],['memory','메모리',n.memLimit,'MiB']]){
  const v=usage?.[key],pct=Number.isFinite(v)&&limit>0?v*100/limit:null
  const text=pct===null?'—':(pct<10?pct.toFixed(1):Math.round(pct))+'%'
  const ring=el('span','cmRing',text)
  ring.style.setProperty('--amount',Math.min(100,pct??0)+'%')
  ring.style.setProperty('--tone',pct>=90?'#d54234':pct>=75?'#e89813':key==='cpu'?'#09896b':'#417cdc')
  ring.title=title+' · '+(pct===null?'사용량 미확인':v.toFixed(1)+' / '+limit.toFixed(1)+' '+unit+' (할당 가능량 기준)')
  const col=el('span','cmGauge');col.append(ring,el('small','',title));row.append(col)
 }
 return row
}
function nodeDetail(n,usage,pods,el,box){
 const state=el('div','cmResult',mapNotice)
 state.setAttribute('role','status')
 box.replaceChildren(el('strong','',n.name),el('small','',(n.controlPlane?uiText('제어 노드','Control plane'):uiText('워커','Worker'))+' · '+n.version+' · '+(n.cordoned?uiText('스케줄 중지','Scheduling disabled'):uiText('스케줄 허용','Scheduling enabled'))),nodeRings(n,usage,el))
 if(usage){
  for(const gauge of box.querySelectorAll('.cmRing'))box.append(el('small','',gauge.title))
  if(usage.time)box.append(el('small','',uiText('측정 ','Measured ')+new Date(usage.time).toLocaleTimeString(uiText('ko-KR','en-US'))))
 }else box.append(el('small','',mapData.nodeUsage?.status===403?uiText('Metrics API 조회 권한 없음','Metrics API access denied'):uiText('노드 메트릭 미수신','No node metrics')))
 const tools=el('div','cmTools')
 tools.append(button(uiText('레이블 · Taint','Labels and taints'),async()=>{
  const b={name:n.name,resource:'nodes'}
  const d=await api({...b,action:'read',id:'form'})
  if(mapSelected!==n.name||lifePage.hidden||mapReview)return
  if(!d.manifest)throw Error(uiText('노드 상세 정보가 없습니다.','Node details unavailable.'))
  resourceForm({...b,action:'update'},d.manifest,n.ready?'Ready':'NotReady',d.access)
 }),button(uiText('노드 장애 분석','Analyze node'),()=>{showGuide('nodes',{name:n.name,phase:(n.signals||[]).join(' · ')})
 const q=$('#guideBody textarea');if(q)q.value='노드 상태와 압박 신호를 근거로 원인 후보와 안전한 점검 순서를 알려주세요.'}))
 box.append(tools)
 for(const signal of n.signals||[])box.append(el('p','bad',signal))
 if(!n.controlPlane)box.append(el('small','',!n.cordoned?uiText('유지보수 1/4 · Cordon으로 신규 배치를 중지하세요.','Maintenance 1/4 · Cordon to stop new scheduling.'):!pods||mapData.pods.partial?uiText('퇴거 범위 확인 필요','Review eviction scope'):pods.some(p=>!['DaemonSet','Node'].includes(p.owner))?uiText('유지보수 2/4 · 퇴거 대상을 검토한 뒤 Drain을 실행하세요.','Maintenance 2/4 · Review evictions before draining.'):uiText('유지보수 3/4 · 재배치를 확인하세요. 작업 종료 후 4/4 Uncordon을 실행하세요.','Maintenance 3/4 · Verify rescheduling. Finish with 4/4 Uncordon.')))
 const actions=el('div','cmActions'),review=el('div','cmReview')
 box.append(actions,review,state)
 function ask(op){
  mapReview=true
  actions.hidden=true
  const drain=op==='Drain'
  const message=drain?uiText('DaemonSet과 미러 Pod는 유지합니다. PDB를 준수하며 로컬 볼륨 또는 보호 대상이 있으면 중단합니다. 일부 Pod만 퇴거될 수 있고 Cordon은 유지됩니다.','DaemonSet and mirror pods stay. Drain respects PDBs and stops for local volumes or protected pods. Evictions may be partial. The node stays cordoned.'):op==='Cordon'?uiText('새 Pod 스케줄을 중지합니다. 기존 Pod는 유지됩니다.','Stop new scheduling. Existing pods stay.'):uiText('새 Pod를 다시 배치할 수 있게 합니다.','Allow scheduling again.')
  review.replaceChildren(el('strong','',op+uiText(' 확인',' confirmation')),el('p','',noticeClusterName+' / '+n.name),el('p','',message))
  const input=el('input','')
  const cancel=button(uiText('취소','Cancel'),()=>{mapReview=false;drawClusterMap()})
  const apply=button(op+uiText(' 실행',' now'),async()=>{
   apply.disabled=cancel.disabled=true
   state.textContent=uiText('처리 중…','Working…')
   const session=mapData
   try{
    const result=await api({action:'node-'+op.toLowerCase(),resource:'nodes',name:n.name,version:n.uid,input:drain?input.value:n.name})
    if(session===mapData)mapNotice=drain?uiText('퇴거 접수 ','Evictions accepted: ')+result.accepted+uiText('개 · 남은 Pod와 재배치 상태를 확인하세요.',' · Check remaining pods and rescheduling.'):op+uiText(' 적용 완료',' complete')
   }catch(e){if(session===mapData)mapNotice=e.message}
   finally{if(session===mapData){mapReview=false;await checkLifecycle()}}
  },'primary')
  if(drain){
   apply.disabled=true
   input.placeholder=uiText('노드 이름 입력','Enter node name')
   input.setAttribute('aria-label',uiText('Drain 확인용 노드 이름','Node name to confirm drain'))
   input.oninput=()=>{apply.disabled=input.value!==n.name}
   review.append(input)
  }
  review.append(cancel,apply)
 }
 if(!n.controlPlane&&n.uid){
  const op=n.cordoned?'Uncordon':'Cordon'
  actions.append(button(op,()=>ask(op)))
  if(n.cordoned&&pods&&!mapData.pods.partial)actions.append(button('Drain',()=>ask('Drain')))
 }else actions.textContent=uiText('제어 노드 변경은 지원하지 않습니다.','Control plane changes are unsupported.')
 if(!pods){box.append(el('p','',mapData.pods?.status===403?uiText('Pod 조회 권한 없음','Pod access denied'):uiText('Pod 조회 실패','Failed to list pods')));return}
 const remaining=pods.filter(p=>!['DaemonSet','Node'].includes(p.owner))
 box.append(el('strong','','Pod '+pods.length+uiText('개 · 퇴거 검토 ',' · Review for eviction: ')+remaining.length+uiText('개','')))
 const scroll=el('div','cmPodList')
 for(const p of pods)scroll.append(el('small','',p.namespace+' / '+p.name+' · '+p.phase+' · '+(p.owner||uiText('관리자 없음','Unmanaged'))+(p.local?uiText(' · 로컬 볼륨',' · Local volume'):'')))
 box.append(scroll)
}
function drawClusterMap(){
 if(mapReview)return
 const root=$('#clusterMap'), data=mapData
 if(!data||lifePage.hidden)return
 const read=k=>data[k]?.status===200&&Array.isArray(data[k].items)?data[k].items:null
 const nodes=read('nodes'),pods=read('pods')
 const denied=k=>data[k]?.status===403?uiText('권한 없음','Access denied'):uiText('조회 실패','Request failed')
 root.classList.toggle('cmMessage',!nodes)
 if(!nodes){root.textContent=uiText('노드 · ','Nodes · ')+denied('nodes');return}
 const count=(k,n)=>n+(data[k].partial?uiText(' 이상',' or more'):'')
 const workers=nodes.filter(n=>!n.controlPlane),ready=workers.filter(n=>n.ready).length
 const groups=new Map()
 for(const p of pods||[]){
  if(!groups.has(p.node))groups.set(p.node,[])
  groups.get(p.node).push(p)
 }
 const el=(tag,cls,text='')=>{const e=guideEl(tag,text);e.className=cls;return e}
 const icon=path=>{
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true')
  p.setAttribute('d',path);svg.append(p);return svg
 }
 const graph=el('div','cmGraph'),hub=el('div','cmHub'),orb=el('button','cmOrb')
 orb.append(icon('M8 2h8v6H8zM12 8v4M5 16v-4h14v4M2 16h6v6H2zM16 16h6v6h-6z'))
 orb.setAttribute('aria-label',noticeClusterName+uiText(' 요약',' summary'));orb.setAttribute('aria-expanded','false')
 const tip=el('div','cmTip')
 for(const [label,value] of [[uiText('등록 노드','Registered nodes'),count('nodes',nodes.length)],[uiText('제어 노드','Control plane'),count('nodes',nodes.length-workers.length)],[uiText('워커 Ready','Ready workers'),count('nodes',ready)],[uiText('실행 Pod','Running pods'),pods?count('pods',pods.filter(p=>p.phase==='Running').length):denied('pods')]]){
  tip.append(el('span','',label),el('b','',String(value)))
 }
 orb.onclick=()=>orb.setAttribute('aria-expanded',String(orb.getAttribute('aria-expanded')!=='true'))
 orb.onblur=()=>orb.setAttribute('aria-expanded','false')
 orb.onkeydown=e=>{if(e.key==='Escape')orb.onblur()}
 hub.append(orb,tip,el('strong','',noticeClusterName))
 const list=el('div','cmNodes'),detail=el('div','cmDetail')
 const metrics=new Map((read('nodeUsage')||[]).map(m=>[m.name,m]))
 const choose=n=>{
  if(mapReview)return
  if(mapSelected!==n.name)mapNotice=''
  mapSelected=n.name
  for(const b of list.children)b.setAttribute('aria-pressed',String(b.dataset.node===n.name))
  nodeDetail(n,metrics.get(n.name),pods?(groups.get(n.name)||[]):null,el,detail)
 }
 for(const n of [...nodes].sort((a,b)=>Number(b.controlPlane)-Number(a.controlPlane)||a.name.localeCompare(b.name))){
  const b=el('button','cmNode'),tone=!n.ready?'bad':n.cordoned?'wait':'ok'
  b.dataset.node=n.name
  b.append(icon(n.controlPlane?'M12 2L3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6':'M2 3h20v7H2zM2 14h20v7H2zM5 6h3M5 17h3'),el('b','',n.name),el('span',tone,(n.readyKnown===false?'Unknown':!n.ready?'NotReady':'Ready')+(n.cordoned?' · 스케줄 중지':'')),el('small','','Pod '+(pods?count('pods',groups.get(n.name)?.length||0):denied('pods'))))
  for(const signal of n.signals||[])if(signal!=='NotReady')b.append(el('span','bad',signal))
  b.append(nodeRings(n,metrics.get(n.name),el))
  b.onclick=()=>{choose(n);if(!mapReview&&window.innerWidth<=1100)detail.scrollIntoView({block:'nearest'})};list.append(b)
 }
 const active=nodes.find(n=>n.name===mapSelected)
 if(active)choose(active)
 else detail.textContent=nodes.length?uiText('노드를 선택하면 버전과 배치된 Pod를 확인할 수 있습니다.','Select a node to view its version and pods.'):uiText('등록된 노드가 없습니다.','No registered nodes.')
 graph.append(hub,list)
 const panel=el('div','cmPanel'),s=mapWorker
 panel.append(el('strong','',uiText('워커 Ready / 등록','Workers ready / registered')),el('h2','',ready+' / '+workers.length+(data.nodes.partial?uiText(' (일부)',' (partial)'):'')))
 if(workers.length)panel.append(scaleBar(uiText('등록 워커 준비 상태','Worker readiness'),ready,workers.length,ready!==workers.length))
 panel.append(el('p','',uiText('등록 노드 ','Registered nodes ')+count('nodes',nodes.length)+uiText(' · 조회된 Pod ',' · Listed pods ')+(pods?count('pods',pods.length):denied('pods'))))
 if(groups.has(''))panel.append(el('p','wait',uiText('미배치 Pod ','Unscheduled pods ')+groups.get('').length))
 if(lifeCapo){
  panel.append(el('strong','','CAPO 워커 변경'))
  if(s&&Number.isInteger(s.target)){
   panel.append(el('p','',s.phase+' · 목표 '+s.target+'대'))
   if(Number.isInteger(s.ready)&&s.target>0)panel.append(scaleBar('CAPO Ready '+s.ready+' / '+s.target,s.ready,s.target,s.ready!==s.target))
   if(s.reason||s.last?.reason)panel.append(el('p','wait',s.reason||'최근 실패 · '+s.last.reason))
   if(!data.nodes.partial&&s.target>workers.length&&!s.stable&&!s.reason)list.append(el('div','cmPending','등록 전 · 목표까지 '+(s.target-workers.length)+'대'))
  }else panel.append(el('p','',s?.error||'변경 정보 없음'))
 }
 if(data.nodes.partial||data.pods?.partial)panel.append(el('p','wait',uiText('일부 자원만 조회되었습니다.','Partial results only.')))
 panel.append(el('small','',uiText('노드 관측 ','Observed ')+data.observed))
 panel.append(detail)
 root.replaceChildren(graph,panel)
}

$('#mapRefresh').onclick=()=>{void checkLifecycle();if(lifeCapo)$('#lifeRecords .mapWorkerRefresh')?.click()}
setInterval(()=>{if(!authPaused&&!document.hidden&&!lifePage.hidden&&!lifeCheckPending)void checkLifecycle(true)},30000)
let lifeCheckPending=false
async function checkLifecycle(auto=false){
 if(mapReview)return
 lifeCheck?.abort()
 const {signal}=lifeCheck=new AbortController()
 lifeCheckPending=true
 if(auto!==true){
  $('#lifeChecks').replaceChildren()
  $('#clusterMap').classList.add('cmMessage')
  $('#clusterMap').textContent='클러스터 조회 중…'
  mapData=null
 }
 const status=$('#lifeStatus')
 status.textContent='현재 계정으로 클러스터 전체 범위를 조회하고 있습니다.'
 try{
  const data=await api({action:'cluster-preflight'},signal,{silentProbe:true})
  if(signal.aborted)return
  if(mapReview)return
  mapData={...data,observed:new Date().toLocaleTimeString(uiText('ko-KR','en-US'))}
  drawClusterMap()
  if(auto!==true||!$('#lifeChecks details[open]'))renderLifecycle(data)
  status.textContent='전체 네임스페이스 · '+new Date().toLocaleString('ko-KR')+' · 읽기 전용'
 }catch(e){if(!signal.aborted){
  mapData=null
  const map=$('#clusterMap')
  map.classList.add('cmMessage')
  if(e.status===401){
   const local=localMode||passwordMode||!portalPath
   const info=guideEl('div','')
   info.append(guideEl('strong','클러스터 인증을 확인해 주세요.'),guideEl('small',local?'다시 접속한 뒤에도 문제가 계속되면 클러스터 인증 정보를 확인하세요.':'연결 포털에서 로그인 상태를 확인하고 콘솔을 다시 열어 주세요.'))
   map.replaceChildren(info,button(local?'다시 접속':'연결 포털로 이동',reconnectConsole,'primary'))
  }else map.textContent='클러스터 지도 조회 실패 · '+e.message
  $('#lifeChecks').replaceChildren()
 }
 if(!signal.aborted)status.textContent=e.status===401?'인증을 확인한 뒤 다시 조회하세요.':e.status===403?'클러스터 점검 권한이 없습니다.':'점검 실패 · '+e.message}
 finally{if(!signal.aborted)lifeCheckPending=false}
}
async function capoRequest(path,signal,payload){
 if(!lifeCapo)throw Error('연결된 공급자가 없습니다.')
 const response=await fetch('/api/infrastructure/'+path,{signal,credentials:'same-origin',cache:'no-store',redirect:'error',...(payload?{method:'POST',headers:{'Content-Type':'application/json','x-ki2-action':'1'},body:JSON.stringify(payload)}:{})})
 const data=await response.json().catch(()=>null)
 if(!response.ok||!data)throw Error(response.status===401?'연결 포털 세션이 만료됐습니다.':response.status===403?'요청 권한이 없습니다.':data?.message||'연결 포털 응답을 확인할 수 없습니다.')
 return data
}
function lifeOptions(name,options,selected){
 const el=lifeField(name)
 el.replaceChildren(...options.map(([value,text])=>new Option(text,value)))
 if(options.some(([v])=>v===selected))el.value=selected
 el.disabled=options.length===0
}
function chooseProfile(){
 invalidatePlan()
 const profile=lifeProfiles.find(x=>String(x.id)===lifeField('profile').value)
 if(!profile)return
 lifeOptions('version',(profile.kubernetesVersions||[]).map(x=>[x.minor||x.version,x.version||x.minor]),profile.defaultKubernetesVersion)
 for(const [name,values,preferred] of [['cp',profile.allowedControlPlaneFlavors,profile.masterFlavorId],['worker',profile.allowedWorkerFlavors,profile.flavorId]])lifeOptions(name,(values||[]).map(v=>[v,v]),preferred)
}
const lifeMessage=$('#lifeMessage')
function workerControls(record){
 const box=document.createElement('fieldset')
 box.style.cssText='margin:16px 0;padding:16px;border:1px solid var(--line,#ddd);border-radius:10px;min-width:0'
 const row=document.createElement('div')
 row.style.cssText='display:flex;gap:12px;align-items:end;flex-wrap:wrap'
 const label=guideEl('label','목표 워커 수 (1~100)')
 const count=document.createElement('input')
 Object.assign(count,{type:'number',min:'1',max:'100',step:'1',value:String(record.nodeCount),required:true})
 label.append(count)
 const output=guideEl('div','확장 전에 프로젝트 쿼터와 인프라 여유를 점검합니다.')
 output.setAttribute('role','status')
 const confirmLabel=guideEl('label','적용하려면 클러스터 이름 입력 · '+record.name)
 const confirm=document.createElement('input')
 confirm.autocomplete='off'
 confirmLabel.append(confirm)
 const statusLine=guideEl('p','워커 상태 조회 중…')
 const attempts=guideEl('div','')
 attempts.className='scaleTimeline'
 attempts.hidden=true
 statusLine.setAttribute('aria-live','polite')
 let timer,busy=false
 async function track(){
  clearTimeout(timer)
  if(!box.isConnected||lifePage.hidden||busy)return
  busy=true
  try{
   const s=await capoRequest('clusters/'+record.id+'/workers',undefined,{action:'status'})
   if(!box.isConnected||lifePage.hidden)return
   mapWorker=s;drawClusterMap()
   const recent=(s.attempts||[]).filter(o=>Date.parse(o.started)>=Date.now()-86400000)
   attempts.hidden=!recent.length
   if(recent.length){
    const graph=guideEl('div','')
    attempts.replaceChildren(guideEl('strong','확장·축소 요청 · 최근 24시간'),graph)
    scaleTimeline(graph,recent.map(o=>({at:Date.parse(o.started),values:{'요청 전':o.before,'목표':o.target}})),86400000,true)
    for(const o of [...recent].reverse().slice(0,8))attempts.append(guideEl('div',new Date(o.started).toLocaleString('ko-KR')+' · '+o.before+' → '+o.target+' · '+(o.reason||(!o.at?'진행 중':'완료'))))
   }
   const reason=s.reason||(s.last?.reason?'최근 실패 · 목표 '+s.last.target+'대 · '+s.last.reason:'')
   statusLine.textContent=s.phase+' · Ready '+s.ready+'대 / 목표 '+s.target+'대 · 현재 설정 '+s.desired+'대'+(reason?' · '+reason:'')
   if(Number.isInteger(s.ready)&&s.target>0)statusLine.append(scaleBar('준비된 워커 '+s.ready+' / '+s.target,s.ready,s.target,s.ready!==s.target))
   if(!s.stable||s.phase==='예약 유지'||s.pending)timer=setTimeout(track,5000)
   if(s.phase==='변경 완료')output.textContent='워커 '+s.ready+'대 준비 완료 · 워크로드 배치를 확인하세요.'
  }catch(e){statusLine.textContent='워커 상태 조회 실패 · '+e.message
   if(box.isConnected&&!lifePage.hidden){mapWorker={error:statusLine.textContent};drawClusterMap()}
  }
  finally{busy=false}
 }
 const refresh=button('워커 상태 확인',track,'mapWorkerRefresh')
 const preview=button('워커 사전 점검',()=>send(false))
 const apply=button('워커 수 변경',()=>send(true),'primary')
 let plan=null
 function reset(){
  plan=null
  confirm.value=''
  confirmLabel.hidden=apply.hidden=true
  apply.disabled=true
  output.textContent='목표 수를 확인한 뒤 다시 점검하세요.'
 }
 count.oninput=reset
 confirm.oninput=()=>{apply.disabled=!plan||confirm.value!==record.name}
 async function send(commit){
  const target=count.valueAsNumber
  if(!count.reportValidity()||box.disabled||!box.isConnected)return
  if(commit&&(!plan||plan.target!==target||confirm.value!==record.name))return
  const payload=commit?{action:'apply',target,revision:plan.revision,confirm:confirm.value}:{action:'preview',target}
  reset()
  box.disabled=true
  output.textContent=commit?'변경 요청 중…':'점검 중…'
  try{
   const data=await capoRequest('clusters/'+record.id+'/workers',undefined,payload)
   if(commit){output.textContent=data.message;return}
   if(!data.revision||data.target!==target)throw Error('점검 결과를 확인할 수 없습니다.')
   const q=data.quota
   output.textContent='워커 '+data.current+' → '+target+'대 · '+(q?
    '추가 필요량 · VM '+q.instances+'대 · CPU '+q.cores+'코어 · 메모리 '+q.ram+' MB · 볼륨 '+q.volumes+'개 ('+q.volumeStorage+' GB) · 포트 최대 '+q.ports+'개':
    '축소 시 Pod가 퇴거될 수 있습니다. 아래의 PDB와 잔여 노드 용량을 먼저 확인하세요.')
   if(q?.available){
    const table=document.createElement('table')
    table.style.cssText='width:100%;max-width:480px;text-align:left;margin-top:12px'
    const head=table.createTHead().insertRow()
    for(const title of ['자원','추가 필요','현재 가용'])head.append(guideEl('th',title))
    const body=table.createTBody()
    for(const [key,title] of Object.entries({instances:'VM',cores:'CPU',ram:'메모리 (MB)',volumes:'볼륨',volumeStorage:'용량 (GB)',ports:'포트'})){
     const item=body.insertRow()
     for(const val of [title,q[key],q.available[key]??'무제한'])item.insertCell().textContent=val
    }
    output.replaceChildren('워커 '+data.current+' → '+target+'대 · 예약 및 대기량을 제외한 프로젝트 쿼터',table)
   }
   if(data.impact){
    const a=data.impact
    const list=guideEl('details','')
    list.append(guideEl('summary','퇴거 후보 '+a.pods.length+'개 · PDB '+a.budgets.length+'개 · 제거 조합 '+a.cases+'개'))
    for(const p of a.pods)list.append(guideEl('div',p.node+' · '+p.id+' · PDB '+(p.budgets.join(', ')||'없음')))
    output.replaceChildren(guideEl('strong','워커 '+data.current+' → '+target+'대 · '+(a.blocked?'축소 보류':'축소 예상 영향')))
    if(a.worst)output.append(guideEl('p','재배치 후 최소 여유 · CPU '+a.worst[0]+'m · 메모리 '+Math.floor(a.worst[1]/1048576)+' MiB · Pod '+a.worst[2]+'개'))
    if(a.capacity?.length===3&&a.worst){
     for(const [i,name] of ['CPU','메모리','Pod 슬롯'].entries()){
      const unit=i===0?'m':i===1?' MiB':'개'
      const fmt=n=>Math.ceil(n/(i===1?1048576:1))+unit
      const used=a.capacity[i]-a.worst[i]
      output.append(scaleBar(name+' · 예상 요청 '+fmt(used)+' / '+fmt(a.capacity[i])+(a.worst[i]<0?' · 부족':''),used,a.capacity[i],a.worst[i]<0))
     }
    }
    output.append(guideEl('p','리소스 요청량 기준 추정치입니다. 실제 스케줄링과 볼륨 연결은 달라질 수 있습니다.'))
    for(const b of a.budgets)output.append(guideEl('div',b.id+' · 최대 중단 '+b.needed+' / 허용 '+b.allowed))
    for(const reason of a.reasons)lifeText(output,reason,true)
    output.append(list)
    if(a.blocked){output.prepend(scaleBar('축소 검토 '+data.current+' → '+target+'대',target,data.current,true));return}
   }
   const maxWorkers=Math.max(data.current,target)
   output.prepend(scaleBar('현재 워커 '+data.current+'대',data.current,maxWorkers),scaleBar('변경 후 '+target+'대',target,maxWorkers))
   plan=data
   confirmLabel.hidden=apply.hidden=false
  }catch(e){output.textContent=e.message}
  finally{box.disabled=false;if(commit)timer=setTimeout(track,500)}
 }
 confirmLabel.hidden=apply.hidden=true
 row.append(label,preview,confirmLabel,apply)
 box.append(guideEl('legend','워커 확장 · 축소'),statusLine,refresh,attempts,row,output)
 timer=setTimeout(track,0)
 return box
}
async function loadLifecycleRequests(){
 if(lifePending||!lifeCapo)return
 lifeRead?.abort()
 const {signal}=lifeRead=new AbortController()
 lifeForm.hidden=true;invalidatePlan()
 $('#lifeNew').disabled=true
 mapWorker=null;drawClusterMap()
 const root=$('#lifeRecords');root.replaceChildren()
 lifeMessage.textContent='요청 목록 조회 중…'
 const [records,profiles]=await Promise.allSettled(['clusters','templates'].map(path=>capoRequest(path,signal)))
 if(signal.aborted)return
 if(!Array.isArray(records.value?.clusters)||records.value.serviceEnabled===false){
  lifeMessage.textContent=records.reason?.message||'클러스터 서비스를 이용할 수 없습니다.';return
 }
 lifeRecords=records.value.clusters
 for(const record of lifeRecords){
  const detail=document.createElement('details')
  detail.open=String(record.id)===portalPath[1]||!!record.errorMessage
  detail.append(guideEl('summary',record.name+' · '+record.status))
  lifeText(detail,[record.kubernetesVersion,'제어 노드 '+(record.masterCount??'—'),'워커 '+(record.nodeCount??'—')].filter(Boolean).join(' · '))
  if(record.errorMessage||record.statusReason)lifeText(detail,String(record.errorMessage||record.statusReason).slice(0,600),!!record.errorMessage)
  if(String(record.id)===portalPath[1]&&record.status==='create_complete'&&record.clusterUuid&&record.clusterTemplateId!=='external-capo')detail.append(workerControls(record))
  if(record.clusterUuid&&/^[1-9]\d*$/.test(String(record.id)))detail.append(button('CAPO 상태 갱신',()=>submitLifecycle('clusters/'+record.id+'/refresh',{})))
  else lifeText(detail,'원격 식별자가 없습니다. 승인 또는 실패 사유를 확인하세요. 중복 생성을 피하려면 관리자에게 기존 요청 재개를 문의하세요.')
  root.append(detail)
 }
 const p=profiles.value
 lifeProfiles=p?.available&&Array.isArray(p.templates)?p.templates:[]
 lifeMessage.textContent='조회된 요청 '+lifeRecords.length+'건'+(lifeProfiles.length?'':' · '+(profiles.reason?.message||p?.message||'사용 가능한 프로파일 없음'))
 $('#lifeNew').disabled=!lifeProfiles.length
 $('#lifeProfileInfo').textContent=p?.message||''
 lifeOptions('profile',lifeProfiles.map(x=>[String(x.id),x.name||x.id]))
}
async function submitLifecycle(path,payload){
 if(lifePending||lifePage.hidden||!lifeCapo)return
 lifePending=true;invalidatePlan();lifeForm.hidden=true
 $('#lifeNew').disabled=true;$('#lifeList').disabled=true
 $('#lifeRecords').replaceChildren()
 lifeMessage.textContent='연결 포털 응답 대기 중…'
 let message
 try{
  const result=await capoRequest(path,undefined,payload)
  message=result.message||'요청을 처리했습니다.'
 }catch(e){message=e.message+' · 새 요청을 보내기 전에 목록에서 기존 요청을 확인하세요.'}
 finally{lifePending=false;$('#lifeList').disabled=false}
 if(!lifePage.hidden){await loadLifecycleRequests();lifeMessage.textContent=message+' '+lifeMessage.textContent}
}
lifeField('profile').onchange=chooseProfile
lifeForm.oninput=lifeForm.onchange=invalidatePlan
$('#lifeCancel').onclick=()=>{lifeForm.hidden=true;invalidatePlan()}
$('#lifeNew').onclick=()=>{
 lifeForm.reset();lifeForm.hidden=false;chooseProfile();lifeField('clusterName').focus()
}
lifeForm.onsubmit=event=>{
 event.preventDefault();invalidatePlan()
 const value=k=>lifeField(k).value.trim(),name=value('clusterName')
 if(lifeRecords.some(x=>x.name===name)){lifeMessage.textContent='같은 이름의 기존 요청을 확인하세요.';return}
 if(['profile','version','cp','worker'].some(k=>!value(k))||!Number.isSafeInteger(Number(value('workers')))){lifeMessage.textContent='버전, 사양과 노드 수를 확인하세요.';return}
 const profile=lifeField('profile').selectedOptions[0].text
 lifePlan={name,clusterTemplateId:value('profile'),clusterTemplateName:profile,kubernetesVersion:value('version'),masterCount:Number(value('masters')),nodeCount:Number(value('workers')),controlPlaneFlavor:value('cp'),workerFlavor:value('worker')}
 $('#lifePlan').textContent=[name,profile,lifeField('version').selectedOptions[0].text,'제어 노드 '+value('cp')+' × '+value('masters'),'워커 '+value('worker')+' × '+value('workers')].join(' · ')
 $('#lifeReview').hidden=false
}
$('#lifeSubmit').onclick=()=>{if(lifePlan)void submitLifecycle('clusters',lifePlan)}
$('#lifeRefresh').onclick=checkLifecycle
$('#lifeList').onclick=loadLifecycleRequests
$('#lifeConnections').onclick=openConnections
$('#lifeBack').onclick=()=>{leaveLifecycle();return run(refresh)()}
$('#lifeOpen').hidden=!goEnabled
$('#lifeOpen').onclick=()=>{
 exitNoticePage();closeDrawer();collapse()
 noticeMain.hidden=true;lifePage.hidden=false;syncNavigation()
 $('#lifeScope').textContent=noticeClusterName+' / '+(lifeCapo?'연결 포털 · CAPO':'Kubernetes')
 $('#lifePortal').hidden=!lifeCapo
 void refreshWorkerHistory()
 $('#lifeConnections').hidden=!localMode
 $('#lifeLimits').textContent=lifeCapo?'업그레이드 및 실제 삭제는 연결 포털에서 별도로 진행하세요.':'현재 연결에는 인프라 변경 기능이 제공되지 않습니다.'
 window.scrollTo(0,0);$('#lifeTitle').focus({preventScroll:true})
 void checkLifecycle()
 if(lifeCapo)void loadLifecycleRequests()
}

const navigationAreas=[
 ['운영','M2 10h4l3-6 3 12 3-6h3',['manualOpen','alerts','tasks','home','securityOpen','diagnose','topologyOpen','monitor',monitorNav],['알림 관리']],
 ['리소스','M2 6l8-4 8 4-8 4z M2 6v9l8 4 8-4V6M10 10v9',['resources','studio','discover'],['실행 자원 (Workloads)','네트워크','스토리지','설정 및 Secret','CSI 스냅샷','자동 확장','VPA']],
 ['가상머신 관리','M2 3h16v11H2zM6 18h8m-4-4v4',[],['가상머신','VM 복제','VM 스냅샷·복원','VM 백업']],
 ['배포','M3 16l7-12 7 12zM10 10v10',['helm','marketOpen','registry'],['CI 파이프라인','CI 이벤트','GitOps 배포','GitOps Helm','GitOps 소스']],
 ['클러스터 운영','M2 3h16v6H2zM2 12h16v6H2zM5 6h2M5 15h2',['lifeOpen','aiOpen','connectionsButton','localUsersButton','localAccessButton'],['클러스터 관리','사용자 및 권한']],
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
const navigationObserver=new MutationObserver(syncNavigation)
for(const id of Object.keys(navigationDialogs)){
 const dialog=document.getElementById(id)
 if(dialog)navigationObserver.observe(dialog,{attributes:true,attributeFilter:['open']})
}
// Shared dialogs must stay visible when a full-page view hides main.
for(const modal of [$('#resourceForm'),$('#diff')])document.body.append(modal)
prepareNavigation()
ns.value=document.body.dataset.defaultNamespace||''
remember([ns.value])
kind.value='pods'
if(localMode&&!portalPath){$('#page').textContent='클러스터 연결';void openConnections()}
else if(!resumeView())run(refresh)()

const topologyForm=$('#topologyForm')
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
  if(signal.aborted||topologyPage.hidden)return
  renderTopologyFlows(data)
  if(data.connected)topologyFlowTimer=setTimeout(()=>pollTopologyFlows(namespace,signal),2000)
 }catch(err){
  if(signal.aborted||topologyPage.hidden)return
  renderTopologyFlows({connected:false})
  if(err.status!==400&&err.status!==404){
   topologyFlowStatus.textContent=err.message
   if(err.status===502)topologyFlowTimer=setTimeout(()=>pollTopologyFlows(namespace,signal),5000)
  }
 }
}

function drawTopology(){
 if(topologyPage.hidden||!topologyData)return
 const canvas=$('#topologyCanvas'),map=$('#topologyMap'),rect=map.getBoundingClientRect()
 canvas.replaceChildren()
 function shape(tag,attrs){
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value)
  canvas.append(el)
 }
 const columns=Array.from(topologyColumns.children)
 const laneY=(columns[0]?.querySelector('h3')?.getBoundingClientRect().bottom||rect.top)-rect.top+12
 let bypass=0
 function connect(x,y,tx,ty,fromColumn,toColumn,color,opacity,trace=false,dropped=false){
  const direction=Math.sign(toColumn-fromColumn)
  let d='M'+x+' '+y
  if(Math.abs(toColumn-fromColumn)>1){
   const track=laneY+(bypass++%6)*8
   d+=' H'+(x+direction*22)+' V'+track+' H'+(tx-direction*22)+' V'+ty+' H'+tx
  }else{
   const bend=direction?(tx-x)*.55:36
   d+=' C'+[x+bend,y,tx+(direction?-bend:bend),ty,tx,ty].join(' ')
  }
  shape('path',{d,fill:'none',stroke:color,opacity,'stroke-width':trace?3:1.8,'stroke-dasharray':dropped?'5 4':'none',class:trace?'trace':''})
  shape('circle',{cx:tx,cy:ty,r:3,fill:color,opacity})
 }
 for(const edge of topologyData.edges){
  const from=topologyNodeElements.get(edge.from)?.getBoundingClientRect(),to=topologyNodeElements.get(edge.to)?.getBoundingClientRect()
  if(!from||!to)continue
  const active=!topologySelected||[edge.from,edge.to].includes(topologySelected)

  const color=edge.kind==='endpoint'?(edge.state==='ready'?'#198553':'#c06912'):edge.kind==='route'?'#2876bd':'#777a87'

  const a=columns.indexOf(topologyNodeElements.get(edge.from).parentElement)
  const b=columns.indexOf(topologyNodeElements.get(edge.to).parentElement)
  const x=(a>b?from.left:from.right)-rect.left,y=from.top+from.height/2-rect.top
  const tx=(a>=b?to.right:to.left)-rect.left,ty=to.top+to.height/2-rect.top
  connect(x,y,tx,ty,a,b,color,active ? 0.9 : 0.13,!!topologySelected&&active)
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
    const dropped=verdict==='DROPPED'
    connect(x,y,tx,ty,0,columns.indexOf(topologyNodeElements.get(id).parentElement),
     dropped?'#bf3939':'#198553',topologySelected&&topologySelected!==id ? 0.25 : 0.95,false,dropped)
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
  ['Pods',['Pod']],
  ['실행 자원',['Deployment','StatefulSet','DaemonSet','CronJob','Job','ReplicaSet']],
  ['스토리지·정책',['PersistentVolumeClaim','NetworkPolicy']],
 ]
 // Order controllers by their actual owner chain, including generated ReplicaSet names.
 const parent=new Map(data.edges.filter(e=>e.kind==='owner').map(e=>[e.to,e.from]))
 const byId=new Map(data.nodes.map(n=>[n.id,n]))
 const services=data.nodes.filter(n=>n.kind==='Service').sort((a,b)=>a.name.localeCompare(b.name))
 const rank=new Map(services.map((node,index)=>[node.id,index]))
 const families=new Map()
 function order(node){
  if(families.has(node.id))return families.get(node.id)
  const id=node.id
  const path=[node.name],visited=new Set([node.id])
  while(parent.has(node.id)){
   node=byId.get(parent.get(node.id))
   if(!node||visited.has(node.id))break
   visited.add(node.id);path.unshift(node.name)
  }
  const family={root:node.id,path:path.join('/')}
  families.set(id,family)
  return family
 }
 const priorities=new Map()
 for(const edge of data.edges){
  if(edge.kind!=='endpoint'||!rank.has(edge.from)||!byId.has(edge.to))continue
  const {root}=order(byId.get(edge.to))
  priorities.set(root,Math.min(priorities.get(root)??services.length,rank.get(edge.from)))
 }
 function compareNodes(a,b){
  const x=order(a),y=order(b)
  return (priorities.get(x.root)??services.length)-(priorities.get(y.root)??services.length)||x.path.localeCompare(y.path)
 }
 topologyColumns.replaceChildren(...groups.map(([title,kinds])=>{
  const column=document.createElement('div');column.className='topology-column'
  const heading=document.createElement('h3');heading.textContent=title;column.append(heading)
  const nodes=data.nodes.filter(node=>kinds.includes(node.kind)).sort(compareNodes)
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
let mappedNamespace=''
const closeTopologyOptions=namespacePicker(topologyNamespace,$('#topologyOptions'),()=>mappedNamespace,name=>{
 topologyNamespace.value=name
 return loadTopology()
},()=>{topologyNamespace.value=mappedNamespace},()=>{})
async function loadTopology(){
 closeTopologyOptions()
 const namespace=topologyNamespace.value.trim()
 mappedNamespace=valid(namespace)?namespace:''
 $('#topologyScope').textContent=noticeClusterName+' / '+(mappedNamespace||'네임스페이스 선택')
 const issuePanel=$('#topologyIssues');issuePanel.hidden=true;issuePanel.open=false
 topologyRequest?.abort();topologyDetailRequest?.abort();clearTimeout(topologyFlowTimer)
 renderTopologyFlows({connected:false})
 topologyData=null;topologyColumns.replaceChildren();$('#topologyCanvas').replaceChildren()
 $('#topologyLinks').replaceChildren();$('#topologyRead').hidden=$('#topologyDetails').hidden=true
 $('#topologySelection').textContent='자원을 선택하면 연결을 확인할 수 있습니다'
 if(!valid(namespace)){topologyStatus.textContent='네임스페이스를 지정하세요.';return}
 const controller=new AbortController();topologyRequest=controller
 topologyStatus.textContent='조회 중…'
 try{
  const data=await api({action:'topology',namespace},controller.signal,{inlineForbidden:true})
  if(controller.signal.aborted||topologyPage.hidden)return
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
function openTopology(space=ns.value.trim()){
 exitNoticePage();closeDrawer();collapse()
 topologyNamespace.value=space
 noticeMain.hidden=true;topologyPage.hidden=false
 syncNavigation();window.scrollTo(0,0);$('#topologyTitle').focus({preventScroll:true})
 return loadTopology()
}
bind('topologyOpen',openTopology)
bind('homeTopology',openTopology)
topologyForm.onsubmit=event=>{event.preventDefault();void loadTopology()}
const expandMap=$('#topologyExpand')
expandMap.hidden=!document.fullscreenEnabled
expandMap.onclick=run(()=>document.fullscreenElement?document.exitFullscreen():topologyPage.requestFullscreen())
document.addEventListener('fullscreenchange',()=>{expandMap.textContent=document.fullscreenElement?'전체 화면 종료':'전체 화면'})
bind('topologyClose',()=>{exitNoticePage();return refresh()})
new ResizeObserver(drawTopology).observe($('#topologyMap'))

if(passwordMode){
 const open=$('#localUsersButton'),dialog=$('#localUsers'),form=$('#userEdit'),message=$('#userNotice'),rows=$('#userRows'),filter=$('#filterUser')
 let users=[],groups=[],subjects={},action,target
 fetch('./targets',{cache:'no-store'}).then(async res=>{
  if(!res.ok)throw Error()
  const {current,clusters,admin,username}=await res.json()
  open.hidden=!admin
  clusterSelect.replaceChildren(...clusters.map(key=>new Option(key,key)))
  if(!authPaused)configureFleet(clusters)
  noticeClusterName=noticeClusterId=current
  renderAlerts()
  clusterSelect.value=current;clusterSelect.disabled=clusters.length<2
  clusterSelect.onchange=()=>switchCluster(localClusterPath(clusterSelect.value))
  if(username){
   preferredKey='ki2.start.1.'+username
   try{
    const preferred=localStorage.getItem(preferredKey)
    const first=sessionStorage.getItem('ki2.started')!==username
    sessionStorage.setItem('ki2.started',username)
    if(first&&location.pathname==='/console/'&&!location.search&&!location.hash&&preferred&&preferred!==current&&clusters.includes(preferred)){
     switchCluster(localClusterPath(preferred));return
    }
   }catch{}
  }
  accountButton.title=username
  loadPersonal(username,current)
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
 const mailPanel=$('#userMail'),delivery=$('#userDelivery'),hint=$('#mailHint')
 const {profile,operation,account,recipient}=delivery.elements
 let activeProfile='',busy=false
 function updateDelivery(){
  const needsName=operation.value!=='test'
  account.required=needsName
  account.parentElement.hidden=!needsName
  $('#mailSave').disabled=busy||!profile.value||profile.value===activeProfile
  delivery.querySelector('[type=submit]').disabled=busy||!activeProfile||activeProfile==='disabled'||profile.value!==activeProfile
 }
 async function mailCall(payload){
  if(busy)return
  busy=true;updateDelivery()
  try{
   const response=await fetch('./account-mail',{cache:'no-store',...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})})
   const result=await response.json()
   if(!response.ok)throw Error(result.error||'메일 처리 실패')
   if(!payload){
    activeProfile=result.active
    profile.replaceChildren(new Option('발송 비활성화','disabled'),...result.profiles.map(key=>new Option(key,key)))
    profile.value=activeProfile
    hint.textContent=result.profiles.length?'발송 프로필을 선택한 뒤 저장하세요.':'Helm auth.mailSecret에 SMTP 또는 Webhook 프로필을 등록하세요.'
   }else if(payload.action==='select'){
    activeProfile=payload.profile;profile.value=activeProfile;hint.textContent='발송 설정을 저장했습니다.'
   }else{
    hint.textContent='발송 서버가 메일을 접수했습니다.'
    recipient.value='';account.value=''
   }
  }catch(e){hint.textContent=e.message}
  finally{busy=false;updateDelivery()}
 }
 profile.onchange=operation.onchange=updateDelivery
 mailPanel.ontoggle=()=>{if(mailPanel.open)void mailCall()}
 $('#mailSave').onclick=()=>mailCall({action:'select',profile:profile.value})
 delivery.onsubmit=e=>{
  e.preventDefault()
  if(operation.value==='reset'&&!confirm('본인 확인을 마친 사용자에게 비밀번호 재설정 코드를 보내시겠습니까?'))return
  void mailCall({action:operation.value,name:operation.value==='test'?'':account.value.trim(),to:recipient.value.trim()})
 }
 dialog.addEventListener('close',()=>{delivery.reset();mailPanel.open=false;hint.textContent=''})
 updateDelivery()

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
   const runtime=$('#runtimeStatus')
   runtime.hidden=!admin||document.body.dataset.preview==='true'
   if(!runtime.hidden){
    runtime.textContent='콘솔 상태 확인 중…'
    const before=performance.now()
    try{
     const state=await call('runtime-status')
     const row=guideEl('p','활성 세션 '+data.sessions.length+' / '+state.maxSessions+' · 가동 '+Math.floor(state.uptimeSeconds/60)+'분')
     const busy=Number.isFinite(state.runtimeBusy)?state.runtimeBusy.toFixed(1)+'%':'측정 대기'
     runtime.replaceChildren(row,guideEl('p','Go 런타임 누적 비유휴 비율 '+busy+' · 힙 '+(state.heapBytes/1048576).toFixed(1)+' MiB · 고루틴 '+state.goroutines),
       guideEl('p',state.database+' 연결 '+state.dbBusy+'/'+state.dbOpen+' · DB 조회 '+(state.dbMicros/1000).toFixed(2)+' ms · 상태 API '+Math.round(performance.now()-before)+' ms'))
    }catch(err){runtime.textContent=err.message}
   }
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
    if(body)void refresh()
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

function setupQuickTour(){
 const steps=[
  ['조회 범위 선택','상단에서 클러스터와 네임스페이스를 선택하세요. 전체 보기는 현재 계정이 조회할 수 있는 범위에서 동작합니다.'],
  ['자원 찾기','운영 개요의 Pods 카드를 눌러 목록을 여세요. 목록 검색은 현재 목록에서, Ctrl K는 여러 자원 종류에서 찾습니다.'],
  ['변경 전 확인','상세 화면에서 상태와 이벤트를 확인하세요. 변경할 때는 대상 클러스터와 네임스페이스를 확인하고 적용 내용을 검토하세요.']
 ]
 let i=0
 const panel=$('#quickTour'),launch=$('#quickStart')
 function draw(){
  $('#tourTitle').textContent=(i+1)+' / '+steps.length+'　'+steps[i][0]
  $('#tourText').textContent=steps[i][1]
  $('#tourBack').disabled=i===0
  $('#tourNext').textContent=i===steps.length-1?'완료':'다음'
 }
 function close(){
  panel.hidden=true
  try{localStorage.setItem('ki2.tour.v1','done')}catch{}
  launch.focus()
 }
 launch.hidden=false
 launch.onclick=()=>{i=0;draw();panel.hidden=false;$('#tourNext').focus()}
 $('#tourClose').onclick=close
 $('#tourNext').onclick=()=>{if(i===steps.length-1)return close();i++;draw()}
 $('#tourBack').onclick=()=>{if(i>0)i--;draw()}
 draw()
 try{panel.hidden=localStorage.getItem('ki2.tour.v1')==='done'}catch{}
}
setupQuickTour()

function setupAIServices(){
 if(!goEnabled||sampleMode)return
 const page=$('#aiPage'),form=$('#aiForm'),base=$('#aiBase'),model=$('#aiModel'),name=$('#aiName'),pick=$('#aiPick'),status=$('#aiStatus')
 let polling=false
 async function refreshUsage(){
  if(polling||document.hidden||page.hidden||authPaused)return
  polling=true
  const stamp=$('#aiStamp'),counters=$('#aiCounters'),gpu=$('#aiGpu')
  function metric(parent,title,value,note,pct){
   const card=document.createElement('article')
   const caption=document.createElement('small'),num=document.createElement('strong'),hint=document.createElement('small')
   caption.textContent=title;num.textContent=value;hint.textContent=note
   card.append(caption,num,hint)
   if(Number.isFinite(pct)){
    const bar=document.createElement('progress')
    bar.setAttribute('aria-label',title);bar.max=100;bar.value=pct;bar.classList.toggle('high',pct>=90);card.append(bar)
   }
   parent.append(card)
  }
  try{
   const data=await api({action:'ai-usage'},undefined,{silentProbe:true}),q=data.queue
   if(page.hidden)return
   counters.replaceChildren();gpu.replaceChildren()
   metric(counters,'실행 중',q.running+' / '+q.capacity,'동시 실행 한도')
   metric(counters,'대기 중',q.waiting+' / '+q.depth,'최대 '+q.timeout+'초 대기')
   metric(counters,'내 요청',data.used+' / '+data.limit+'회','최근 60초')
   metric(counters,'누적 실행',q.started+'회','거절·취소 '+q.rejected+'회 · 시작 이후')
   for(const g of data.gpu||[]){
    metric(gpu,g.name,g.util+'%','GPU '+g.index+' 사용률',g.util)
    metric(gpu,'GPU '+g.index+' 메모리',g.used+' MiB','전체 '+g.total+' MiB',100*g.used/g.total)
   }
   if(!gpu.children.length)gpu.textContent='GPU 지표 미연결 · 호스트 설정과 드라이버를 확인하세요.'
   stamp.textContent=new Date().toLocaleTimeString()+' · 5초마다 갱신'
  }catch{counters.replaceChildren();gpu.replaceChildren();stamp.textContent='사용량 조회 실패 · 자동 재시도 중'}
  finally{polling=false}
 }
 setInterval(refreshUsage,5000)
 const call=(op,profile)=>api({action:'ai-services',input:JSON.stringify({op,profile})},undefined,{silentProbe:true})
 function clearModels(){pick.replaceChildren();pick.hidden=true;model.value=''}
 base.onchange=clearModels
 pick.onchange=()=>{model.value=pick.value}
 function profile(){return {name:name.value.trim(),model:model.value.trim(),base:base.value}}
 async function request(fn){
  if(page.hasAttribute('aria-busy'))return
  page.setAttribute('aria-busy','true');$('#aiGrid').inert=true;status.textContent='요청 중…'
  try{status.textContent=await fn()}catch(e){status.textContent=e.message}
  finally{page.removeAttribute('aria-busy');$('#aiGrid').inert=false}
 }
 function draw(data){
  const list=$('#aiList');list.replaceChildren()
  const current=base.value
  base.replaceChildren(...data.bases.map(x=>new Option(x,x)))
  if(data.bases.includes(current))base.value=current
  for(const item of data.items||[]){
   const active=data.active===item.name
   const card=document.createElement('article'),title=document.createElement('strong'),detail=document.createElement('small'),actions=document.createElement('div')
   if(active)card.className='active'
   title.textContent=item.name+(active?' · 사용 중':'')
   detail.textContent=item.model+' · '+item.base
   actions.className='row'
   const select=button('선택',()=>request(async()=>{
    if(!confirm(item.base+' 로 질문과 허용된 자원 상태를 전송합니다. 이 연결을 사용하시겠습니까?'))return '선택을 취소했습니다.'
    draw(await call('select',item));return item.name+' 연결을 선택했습니다.'
   }))
   select.disabled=active||!data.bases.includes(item.base)
   const remove=button('삭제',()=>request(async()=>{
    if(!confirm(item.name+' 연결을 삭제하시겠습니까?'))return '삭제를 취소했습니다.'
    draw(await call('remove',item));return '연결을 삭제했습니다.'
   }))
   remove.disabled=active
   actions.append(select,button('불러오기',()=>{clearModels();base.value=item.base;name.value=item.name;model.value=item.model}),remove)
   card.append(title,detail,actions);list.append(card)
  }
  if(!list.children.length)list.textContent='등록한 연결이 없습니다.'
  $('#aiReset').disabled=!data.active
 }
 api({action:'ai-capability'},undefined,{silentProbe:true}).then(data=>{$('#aiOpen').hidden=!data.manage}).catch(()=>{})
 $('#aiOpen').onclick=()=>{
  exitNoticePage();collapse();closeDrawer();noticeMain.hidden=true;page.hidden=false;void refreshUsage();syncNavigation();$('#aiTitle').focus()
  request(async()=>{const data=await call('list');draw(data);return data.active?'현재 연결 · '+data.active:'서버 기본 설정을 사용합니다.'})
 }
 $('#aiClose').onclick=exitNoticePage
 $('#aiFetch').onclick=()=>request(async()=>{
  const {models}=await call('models',profile())
  pick.replaceChildren(...models.map(x=>new Option(x,x)));pick.hidden=!models.length
  if(models.length)model.value=pick.value
  return models.length+'개 모델을 확인했습니다.'
 })
 $('#aiTest').onclick=()=>request(async()=>model.value.trim()?(await call('test',profile())).answer:'모델을 입력하세요.')
 $('#aiReset').onclick=()=>request(async()=>{draw(await call('reset'));return '서버 기본 설정을 사용합니다.'})
 form.onsubmit=e=>{e.preventDefault();request(async()=>{
  const item=profile()
  if(!confirm(item.name+' 연결을 저장합니다. 같은 이름의 기존 연결은 덮어씁니다. 계속하시겠습니까?'))return '저장을 취소했습니다.'
  draw(await call('save',item));return '연결을 저장했습니다. 목록에서 사용할 연결을 선택하세요.'
 })}
}
setupAIServices()
