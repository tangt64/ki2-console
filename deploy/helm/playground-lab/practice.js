;(() => {
 const $p=id=>document.getElementById(id)
 const pods=menus.get('pods').item
 pods.dataset.mode='실제'
 document.body.insertAdjacentHTML('beforeend', `
 <style>
 #practiceDialog{width:min(820px,94vw);max-height:90dvh;border:0;border-radius:16px;padding:clamp(12px,3vw,24px)}
 #practiceDialog .tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}
 #practiceDialog pre,#practiceShell{background:#17191e;color:#b6e6ce;overflow:auto;padding:14px;border-radius:10px;max-height:52dvh}
 #practiceDialog pre{font:14px/1.6 monospace;white-space:pre-wrap;overflow-wrap:anywhere}
 #practiceDialog [role=status]{padding:8px 0}
 #practiceDialog button:disabled{opacity:.45}
 </style>
 <dialog id="practiceDialog" aria-labelledby="practiceTitle">
 <div class="tools"><b style="color:#168453">실제 실행</b><strong id="practiceTitle">전용 Pod · practice</strong><button class="push" id="practiceClose">닫기</button></div>
 <small>gVisor · 프로세스 32개 · CPU 150m · 메모리 96Mi · 외부 통신 차단 · 임시 파일은 삭제 시 사라집니다.</small>
 <div role="status" id="practiceState">상태 조회 중…</div>
 <div class="tools"><button class="primary" id="practiceStart">Pod 실행</button><button id="practiceLog">실시간 로그</button><button id="practiceConnect">터미널 연결</button><button id="practiceStop">연결 종료</button><button class="danger push" id="practiceDelete">Pod 삭제</button></div>
 <pre hidden id="practiceOutput"></pre><div id="practiceShell" hidden></div></dialog>`)
 const dialog=$p('practiceDialog'), shell=$p('practiceShell'), logs=$p('practiceOutput'), state=$p('practiceState')
 const launch=document.createElement('button')
 launch.textContent='Pod 실습'
 launch.id='practiceLaunch'
 $p('labbar').insertBefore(launch,$p('labrun'))
 let generation=0,terminal,mode='',queue='',phase=''
 async function request(op,input){
  const r=await consoleRequest('/practice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,input})})
  if(r.status===401){location.replace('/');throw Error('세션이 종료됐습니다.')}
  if(!r.ok)throw Error(r.status===429?'요청이 많습니다. 잠시 후 다시 시도하세요.':'Pod 상태와 연결을 다시 확인하세요.')
  return r.json()
 }
 function buttons(){
  $p('practiceStart').disabled=!!phase
  $p('practiceLog').disabled=!phase||phase==='Pending'
  $p('practiceConnect').disabled=phase!=='Running'
  $p('practiceDelete').disabled=!phase
  $p('practiceStop').disabled=!mode
 }
 async function stop(){
  ++generation
  const active=mode==='shell'
  mode='';queue=''
  terminal?.dispose();terminal=null
  logs.hidden=shell.hidden=true
  shell.replaceChildren()
  buttons()
  if(active&&!labRequests.signal.aborted)await request('disconnect')
 }
 async function act(fn){
  if(labRequests.signal.aborted)return
  try{await fn()}catch(e){
   if(labRequests.signal.aborted)return
   state.textContent=e.message
   await stop().catch(()=>{})
  }
 }
 async function update(){
  const id=generation
  const {items}=await request('status')
  if(id!==generation||!dialog.open)return
  phase=items[0]?.phase||''
  state.textContent=phase||'아직 실행 중인 실습 Pod가 없습니다.'
  buttons()
  if(phase==='Pending')setTimeout(()=>{if(id===generation)act(update)},1500)
 }
 async function open(){
  if(!dialog.open)dialog.showModal()
  await stop();await update()
 }
 launch.onclick=()=>act(open)
 $p('practiceClose').onclick=()=>dialog.close()
 dialog.onclose=()=>act(async()=>{await stop();if(kind.value==='pods')await refresh()})
 $p('practiceStart').onclick=()=>act(async()=>{
  $p('practiceStart').disabled=true
  state.textContent='Pod를 시작하고 있습니다…'
  await request('create');await update()
 })
 $p('practiceDelete').onclick=()=>act(async()=>{
  if(!confirm('실습 Pod와 임시 파일을 삭제할까요?'))return
  await stop();await request('delete');await update()
 })
 $p('practiceStop').onclick=()=>act(async()=>{await stop();await update()})
 $p('practiceLog').onclick=()=>act(async()=>{
  await stop()
  const id=generation
  mode='log';buttons();logs.hidden=false;logs.textContent=''
  async function read(){
   if(id!==generation)return
   const {text}=await request('logs')
   if(id!==generation)return
   const follow=logs.scrollTop+logs.clientHeight>=logs.scrollHeight-12
   logs.textContent=text
   if(follow)logs.scrollTop=logs.scrollHeight
   setTimeout(()=>act(read),2000)
  }
  await read()
 })
 $p('practiceConnect').onclick=()=>act(async()=>{
  await stop()
  mode='shell';buttons()
  const id=generation
  await request('connect')
  if(id!==generation)return
  shell.hidden=false
  terminal=new Terminal({cols:Math.max(28,Math.min(80,Math.floor((shell.clientWidth-36)/9))),rows:16,fontSize:14,cursorBlink:true,scrollback:400})
  terminal.open(shell);terminal.focus()
  terminal.onData(text=>{queue=(queue+text).slice(0,4096)})
  async function pump(){
   if(id!==generation)return
   const data=queue.slice(0,1000)
   queue=queue.slice(data.length)
   const {output,done}=await request('io',btoa(String.fromCharCode(...new TextEncoder().encode(data))))
   if(id!==generation)return
   terminal.write(Uint8Array.from(atob(output),c=>c.charCodeAt(0)))
   if(done){await stop();await update();return}
   setTimeout(()=>act(pump),200)
  }
  await pump()
 })
 document.addEventListener('click',e=>{
  const el=e.target.closest('button')
  if(!el||dialog.contains(el))return
  if((kind.value==='pods'&&(['new','resourceCreate'].includes(el.id)||el.closest('#items .actions')&&el.textContent!=='주소 복사'))||
     (el.id==='labrun'&&pods.getAttribute('aria-current')==='page')){
    e.stopImmediatePropagation()
    if(el.textContent==='삭제')act(async()=>{await open();$p('practiceDelete').click()})
    else act(open)
  }
 },true)
 const items=$p('items')
 new MutationObserver(()=>{
  for(const btn of items.querySelectorAll('li[data-resource="pods"] .actions button')){
   if(!['주소 복사','로그 · 터미널','삭제'].includes(btn.textContent))btn.hidden=true
  }
 }).observe(items,{childList:true,subtree:true})
 window.addEventListener('ki2-lab-stop',()=>{void stop()},{once:true})
 window.addEventListener('pagehide',()=>{
  if(mode==='shell')fetch('/practice',{method:'POST',keepalive:true,body:JSON.stringify({op:'disconnect'})}).catch(()=>{})
 })
 buttons()
})()
