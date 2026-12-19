// Only included by the loopback Playground server.
;(()=>{
 document.body.dataset.playground='full'
 const q=s=>document.querySelector(s)
 const css=document.createElement('style')
 css.textContent=`
 #labcatalog{width:min(760px,94vw);max-height:80dvh;box-sizing:border-box;padding:20px;border:0;border-radius:16px}
 #labcatalog::backdrop{background:#12141688}
 #labcatalog div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:8px}
 #labcatalog input{margin:14px 0;width:100%;box-sizing:border-box}
 #labcatalog div button{white-space:normal;overflow-wrap:anywhere;text-align:left;height:auto;min-height:42px}
 #labcatalog button:hover,#labcatalog button:focus-visible{background:#ffdb43;color:#20211e}
 #labbar{position:fixed;bottom:14px;right:14px;max-width:calc(100vw - 28px);display:flex;flex-wrap:wrap;align-items:center;gap:9px;background:#242521;color:white;padding:9px 12px;border-radius:14px;box-shadow:0 6px 20px #0003;z-index:90;font-size:13px}
 #labbar button,#labpanel button{background:#ffdb43;color:#242521;border:0;border-radius:8px;padding:8px 12px;font-weight:700}
 #labbar #labend,#labpanel .plain{background:#eee;color:#272727}
 #labpanel{width:min(480px,92vw);max-height:85dvh;border:0;border-radius:16px;padding:24px}
 #labpanel label{display:grid;gap:6px;margin:12px 0}#labpanel pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:14px;border-radius:10px;background:#242521;color:white}
 #sidebar button[data-mode]::after{content:attr(data-mode);font-size:10px;margin-left:auto;color:inherit;opacity:.85;white-space:nowrap}
 #sidebar button[data-mode]{display:flex;gap:5px;align-items:center;flex-wrap:wrap}
 main{padding-bottom:110px!important}#labpanel input,#labpanel textarea{width:100%;box-sizing:border-box}
 `
 document.head.append(css)
 document.body.insertAdjacentHTML('beforeend',`<section id="labbar"><button id="laball">전체 메뉴</button><span id="labtime"></span><button id="labrun">실습 열기</button><button id="labend">종료</button></section>
 <dialog id="labcatalog" aria-label="전체 메뉴"><button style="float:right">닫기</button><h2>전체 메뉴</h2><input type="search" aria-label="메뉴 검색" placeholder="메뉴 이름 또는 실제·혼합·모의 검색"><div></div></dialog>
 <dialog id="labpanel"><button class="plain" style="float:right">닫기</button><b id="labmode"></b><h2></h2><p></p>
 <form><label>작업<select></select></label><label>자원 이름<input required pattern="[a-z][a-z0-9\\-]{0,60}" value="sample"></label>
 <label id="labfield">설정 값<textarea rows="3" maxlength="1024"></textarea></label><button>실행</button></form><pre aria-live="polite">작업을 선택하세요.</pre></dialog>`)
 const panel=q('#labpanel'),form=panel.querySelector('form'),select=form.querySelector('select'),name=form.querySelector('input'),value=form.querySelector('textarea'),output=panel.querySelector('pre')
 const direct=new Map(['configmaps','deployments','services'].map(r=>[menus.get(r).item,r]))
 const opsForScale=el=>Array.from(el.options).some(o=>o.value==='축소')
 const scenarios=[
 [/Helm|마켓|배포 도구|저장소|차트/,['설치','업그레이드','롤백','제거']],
 [/노드|Nodes|라이프사이클/,['Cordon','Drain','Uncordon']],
 [/가상머신|VirtualMachine/,['시작','스냅샷','종료']],
 [/보안|장애|분석|모니터링|로그|알림/,['진단','조치','재검사']],
 [/Tekton|Flux|Pipeline|Task|파이프라인|Git|Zot/,['빌드','검사','배포']],
 [/사용자|그룹|권한|Roles/,['초대','조회 권한 부여','회수']],
 [/Pods|Replica|Stateful|스케일/,['생성','확장','축소','삭제']]
 ]
 const history=new Map()
 const transitions={
  '설치':'배포됨 · v1','업그레이드':'배포됨 · v2','롤백':'배포됨 · v1','제거':'미설치',
  'Cordon':'신규 배치 중지','Drain':'Pod 이동 · 잔여 0개','Uncordon':'배치 허용',
  '시작':'Running','스냅샷':'Ready · snapshot-01','종료':'Stopped',
  '진단':'예시 · 이미지 태그 누락','조치':'예시 · 태그 수정 후 재시작','재검사':'예시 · 정상',
  '빌드':'이미지 생성','검사':'Critical 0 · High 0','배포':'동기화 완료',
  '초대':'수락 대기','조회 권한 부여':'demo · viewer','회수':'접근 불가'
 }
 accountButton.textContent='실습 종료'
 accountButton.onclick=()=>q('#labend').click()
 for(const id of ['new','resourceCreate']){
  document.getElementById(id)?.addEventListener('click',e=>{
   if(menus.has(kind.value)){
    e.preventDefault();e.stopImmediatePropagation()
    selected=menus.get(kind.value).item
    show(selected)
   }
  },true)
 }
 let selected=menus.get('pods').item, pending=false
 const mark=el=>{
  if(!el||['finder','navSize','manualOpen'].includes(el.id))return
  el.dataset.mode=direct.has(el)||(el===menus.get('pods').item&&q('#practiceLaunch'))?'실제':el.id==='studio'||el.id==='home'||el.id==='resources'?'혼합':'모의'
 }
 for(const id of ['teamButton','localUsersButton','connectionsButton','aiOpen','localAccessButton']){
  const el=document.getElementById(id)
  if(el){el.hidden=false;if(!el.closest('#sidebar'))q('#sidebar').append(el)}
 }
 const expose=()=>{
  q('#sidebar').querySelectorAll('button').forEach(el=>{
   if(el.hidden)el.hidden=false
   mark(el)
  })
 }
 expose()
 const catalog=q('#labcatalog'),filter=catalog.querySelector('input')
 catalog.querySelector('button').onclick=()=>catalog.close()
 filter.oninput=()=>{
  const list=catalog.querySelector('div')
  list.replaceChildren()
  for(const el of q('#sidebar').querySelectorAll('button[data-mode]')){
   const label=el.textContent.trim()||el.title||el.getAttribute('aria-label')||el.id
   const entry=document.createElement('button')
   entry.textContent=label+' · '+el.dataset.mode
   if(!entry.textContent.toLowerCase().includes(filter.value.trim().toLowerCase()))continue
   entry.onclick=()=>{
    catalog.close()
    for(let ancestor=el.parentElement;ancestor;ancestor=ancestor.parentElement){
     if(ancestor.tagName==='DETAILS')ancestor.open=true
    }
    el.click()
   }
   list.append(entry)
  }
  if(!list.childElementCount)list.textContent='일치하는 메뉴가 없습니다.'
 }
 q('#laball').onclick=()=>{expose();filter.value='';filter.oninput();catalog.showModal();filter.focus()}
 new MutationObserver(records=>{
  if(records.some(r=>r.type==='childList'||r.target.hidden))expose()
 }).observe(q('#sidebar'),{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true})
 if(location.protocol==='https:'){
  const logout=document.createElement('button')
  logout.textContent='로그아웃'
  logout.onclick=()=>finish('logout')
  q('#labbar').append(logout)
 }
 function show(el){
  if(pending||panel.open)return
  const r=direct.get(el),title=el.textContent.trim()
  panel.querySelector('h2').textContent=title
  q('#labmode').textContent=r?'실제 · demo / vCluster':'시뮬레이션 · 브라우저 내부'
  panel.querySelector('p').textContent=r?({configmaps:'message 키에 문자열을 저장합니다.',services:'Headless Service의 포트 번호를 입력하세요.',deployments:'Pod를 실행하지 않는 0 복제본 실습입니다.'})[r]:'실제 인프라나 외부 서비스에 요청하지 않습니다. 아래 단계로 예시 상태를 변경합니다.'
  const ops=r?['생성','조회','수정','삭제']:scenarios.find(([re])=>re.test(title))?.[1]||['생성','수정','삭제']
  select.replaceChildren(...ops.map(o=>new Option(o,o)))
  value.value=r==='services'?'80':r==='deployments'?'0':'Hello KI²'
  name.value='sample'
  output.textContent='작업을 선택하세요.'
  panel.showModal()
 }
 panel.querySelector('.plain').onclick=()=>panel.close()
 q('#sidebar').addEventListener('click',e=>{
  const el=e.target.closest('button')
  if(!el||!el.dataset.mode)return
  selected=el
  q('#labrun').textContent=el.dataset.mode+' 실습'
  if(el.dataset.mode==='모의'&&!Array.from(menus.values()).some(m=>m.item===el)&&!['alerts','tasks','topologyOpen'].includes(el.id)){
   e.stopImmediatePropagation();show(el)
  }
 },true)
 q('#labrun').onclick=()=>show(selected)
 form.onsubmit=async e=>{
  e.preventDefault()
  if(pending)return
  const r=direct.get(selected),op=select.value,n=name.value,key=selected.textContent+'/'+n
  if(!r){
   const prev=history.get(key)||'대기'
   let next=transitions[op]||op+' 완료'
   if(opsForScale(select)){
    const count=parseInt(prev)||0
    next=(op==='생성'?1:op==='삭제'?0:Math.max(0,count+(op==='확장'?1:-1)))+' Pods'
   }
   history.set(key,next)
   output.textContent='모의 · '+n+'\n'+prev+' → '+next+'\n'+value.value
   return
  }
  pending=true
  try{
   const payload=r==='configmaps'?{data:{message:value.value}}:r==='services'?{spec:{ports:[{port:Number(value.value)}]}}:{spec:{replicas:Number(value.value)}}
   const action=['create','read','update','delete'][select.selectedIndex]
   const result=await api({action,resource:r,namespace:'demo',name:n,yaml:JSON.stringify(payload)})
   if(result.ticket)await api({action:'confirm',ticket:result.ticket})
   output.textContent=result.yaml||result.after||'삭제 완료'
   if(result.ticket)await refresh()
  }catch(err){output.textContent=err.message}finally{pending=false}
 }
 q('#labend').onclick=async()=>finish('close')
 let statusTimer,deadlineTimer,ending=false
 const homeURL=new URL('./',location.href)
 function freeze(){
  clearTimeout(statusTimer)
  clearTimeout(deadlineTimer)
  stopLabRefresh()
  for(const b of q('#labbar').querySelectorAll('button'))b.disabled=true
  accountButton.disabled=true
 }
 async function finish(mode){
  if(ending)return
  ending=true
  freeze()
  const label=q('#labtime')
  label.textContent=mode==='expired'?'실습 시간이 만료되었습니다.':'실습 종료 중…'
  try{
   if(mode!=='expired'){
    const response=await fetch('/close',{method:'POST'})
    if(!response.ok&&response.status!==401)throw Error()
   }
   if(mode==='logout'){
    const response=await fetch('/logout',{method:'POST'})
    if(!response.ok)throw Error()
   }
   location.replace(homeURL)
  }catch{
   label.textContent='종료를 확인하지 못했습니다.'
   const retry=document.createElement('button')
   retry.textContent='다시 시도'
   retry.onclick=()=>{retry.remove();ending=false;void finish(mode)}
   label.append(retry)
  }
 }
 async function status(){
  if(ending||labRequests.signal.aborted)return
  const start=Date.now()
  const res=await consoleRequest('/status',{}).catch(()=>null)
  if(ending||labRequests.signal.aborted)return
  if(!res||res.status>=500){q('#labtime').textContent='재연결 중';statusTimer=setTimeout(status,3000);return}
  if(!res.ok)return finish('expired')
  const s=await res.json().catch(()=>null)
  if(ending||labRequests.signal.aborted)return
  if(!s||s.state==='idle'||s.left<=0)return finish('expired')
  q('#labtime').textContent=s.id+' · '+Math.floor(s.left/60)+':'+String(s.left%60).padStart(2,'0')
  clusterSelect.replaceChildren(new Option('vCluster · '+s.id,s.id))
  // Stop polling before expiry, then wait for the server lease to lapse.
  clearTimeout(deadlineTimer)
  const remaining=s.left*1000
  deadlineTimer=setTimeout(()=>{
   freeze()
   q('#labtime').textContent='실습 종료 중…'
   deadlineTimer=setTimeout(()=>finish('expired'),Math.max(0,remaining-(Date.now()-start)+1500))
  },Math.max(0,remaining-(Date.now()-start)-2000))
  statusTimer=setTimeout(status,3000)
 }
 status()
})()
