const start=document.querySelector('button'), msg=document.querySelector('p[role]')
let retryUntil=0,delay=1000,wasFull=false,handoffUntil=0
async function canRetryHandoff(){
 if(!handoffUntil||Date.now()>=handoffUntil)return false
 const page=await fetch('/',{cache:'no-store',redirect:'error'})
 if(!page.ok)return false
 const html=await page.text()
 return html.includes('/web/start.js') && !html.includes('name="code"')
}
async function check(open=false){
 start.disabled=true
 try{
  const r=await fetch(open?'/open':'/status',{method:open?'POST':'GET'})
  if(open&&r.status===429)wasFull=true
  if(open&&r.status===202&&wasFull){
   wasFull=false
   handoffUntil=Date.now()+60000
  }
  if(r.status===401){
   if(!open&&await canRetryHandoff()){
    msg.textContent='이전 실습 공간을 정리하고 있습니다. 잠시 후 자동으로 다시 시도합니다.'
    setTimeout(()=>check(true),Math.min(delay,5000))
    delay*=2
    return
   }
   msg.textContent=open?'로그인 세션을 확인하세요.':'실습 공간을 준비하지 못했습니다. 이전 실습 정리가 끝난 후 다시 시작하세요.'
   start.disabled=false
   return
  }
  if(!r.ok)throw Error(r.status===429?'현재 실습 정원 10명이 모두 이용 중입니다. 다른 사용자가 종료한 후 다시 시도해 주세요.':'실습을 시작할 수 없습니다.')
  const {state}=await r.json()
  if(state==='cleaning'){
   if(!retryUntil)retryUntil=Date.now()+60000
   if(Date.now()+delay>retryUntil)throw Error('실습 공간 정리가 지연되고 있습니다. 잠시 후 다시 시도하세요.')
   msg.textContent='이전 실습 공간을 정리하고 있습니다. 정리가 끝나면 자동으로 다시 시작합니다.'
   setTimeout(()=>check(true),delay)
   delay=Math.min(delay*2,5000)
   return
  }
  if(state==='ready')return location.reload()
  if(state==='failed')throw Error('준비에 실패했습니다. 자동 정리 후 다시 시도하세요.')
  msg.textContent='전용 vCluster를 준비하고 있습니다…'
  setTimeout(()=>check(),2500)
 }catch(e){msg.textContent=e.message;start.disabled=false}
}
start.onclick=()=>{retryUntil=0;delay=1000;handoffUntil=0;void check(true)}
if(document.documentElement.dataset.lease==='idle')start.disabled=false
else check()
