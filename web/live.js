const list=document.querySelector('ul'),statusText=document.querySelector('[role=status]')
document.querySelector('form').onsubmit=async e=>{
  e.preventDefault(); list.replaceChildren();statusText.textContent='조회 중'
  try{
    const r=await fetch('/api/v1/pods?namespace='+encodeURIComponent(document.querySelector('input').value))
    if(!r.ok)throw Error(({401:'인증 프록시 로그인이 필요합니다.',403:'접근 권한이 없습니다.'})[r.status]||'조회 실패')
    const data=await r.json()
    for(const p of data.items){const li=document.createElement('li');li.textContent=p.name+' · '+p.phase;list.append(li)}
    statusText.textContent=data.items.length+'개'+(data.truncated?' · 일부 표시':'')
  }catch(e){statusText.textContent=e.message}
}
