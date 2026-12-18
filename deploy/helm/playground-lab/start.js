const start=document.querySelector('button'), msg=document.querySelector('p[role]')
async function check(open=false){
 start.disabled=true
 try{
  const r=await fetch(open?'/open':'/status',{method:open?'POST':'GET'})
  if(r.status===401){start.disabled=false;return}
  if(!r.ok)throw Error(r.status===429?'두 실습 공간이 모두 사용 중입니다.':'실습을 시작할 수 없습니다.')
  const {state}=await r.json()
  if(state==='ready')return location.reload()
  if(state==='failed')throw Error('준비에 실패했습니다. 자동 정리 후 다시 시도하세요.')
  msg.textContent='전용 vCluster를 준비하고 있습니다…'
  setTimeout(()=>check(),2500)
 }catch(e){msg.textContent=e.message;start.disabled=false}
}
start.onclick=()=>check(true)
check()
