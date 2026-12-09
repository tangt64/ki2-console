const $=s=>document.querySelector(s)
const kind=$('#kind'), ns=$('#ns'), list=$('#items'), editor=$('#editor'), yaml=$('textarea'), notice=$('#notice'), dlg=$('#diff')
const names='Pods Deployments StatefulSets DaemonSets ReplicaSets Jobs CronJobs Services Ingresses NetworkPolicies PersistentVolumeClaims ConfigMaps ServiceAccounts ResourceQuotas Namespaces Nodes PersistentVolumes StorageClasses'.split(' ')
for(const name of names)kind.add(new Option(name,name.toLowerCase()))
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
  span.textContent=label;li.append(span,...buttons);list.append(li)
}
async function api(body) {
  const response=await fetch('./api/operations',{method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1'},body:JSON.stringify(body),cache:'no-store'})
  const data=await response.json().catch(()=>({}))
  if(!response.ok)throw Error(data.error||data.message||'요청 실패 · '+response.status)
  return data
}
function scope(name){return {resource:kind.value,namespace:ns.disabled?undefined:ns.value,name}}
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
  const {items}=await api({action:'audit'})
  const target=$('#entries')
  target.replaceChildren()
  for(const item of items){
    const li=document.createElement('li')
    li.textContent=[new Date(item.time).toLocaleString('ko-KR'),item.stage==='preview'?'비교':item.stage==='apply'?'적용':'',item.action,item.namespace,item.resource,item.name,item.status===102?'시작':item.status].filter(Boolean).join(' · ')
    target.append(li)
  }
  if(!items.length)target.textContent='이 세션에 기록된 작업이 없습니다.'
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
  $('#target').textContent=[b.namespace||'클러스터',b.chart||b.resource,b.name,b.action].filter(Boolean).join(' / ')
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
  draft=b;$('#title').textContent=title;yaml.value=text;editor.hidden=false
  editor.scrollIntoView({block:'nearest'});yaml.focus()
}
bind('cancel',()=>{editor.hidden=true;draft=null})
bind('preview',()=>compare({...draft,[draft.chart?'values':'yaml']:yaml.value}))
yaml.onkeydown=e=>{
  if(e.key==='Tab'){e.preventDefault();yaml.setRangeText('  ',yaml.selectionStart,yaml.selectionEnd,'end')}
}
function create(){
  const name=kind.selectedOptions[0].text.slice(0,-1).replace('Policie','Policy').replace('Ingresse','Ingress').replace('StorageClasse','StorageClass')
  const version=({Deployment:'apps/v1',ReplicaSet:'apps/v1',StatefulSet:'apps/v1',DaemonSet:'apps/v1',Job:'batch/v1',CronJob:'batch/v1',Ingress:'networking.k8s.io/v1',NetworkPolicy:'networking.k8s.io/v1',StorageClass:'storage.k8s.io/v1'})[name]||'v1'
  const template='apiVersion: '+version+'\nkind: '+name+'\nmetadata:\n  name: example\n'+(ns.disabled?'':'  namespace: '+ns.value+'\n')
  const next=({ConfigMap:'data:\n  message: hello',Pod:'spec:\n  containers:\n    - name: web\n      image: nginx:stable-alpine',Deployment:'spec:\n  replicas: 1\n  selector:\n    matchLabels: {app: example}\n  template:\n    metadata:\n      labels: {app: example}\n    spec:\n      containers:\n        - name: web\n          image: nginx:stable-alpine',Service:'spec:\n  selector: {app: example}\n  ports:\n    - port: 80',Namespace:'',ServiceAccount:''})[name]??'spec: {}'
  edit({...scope(),action:'create'},'YAML Studio · '+name+' 생성',template+next+'\n')
}
bind('new',create)
bind('studio',()=>{if(helm)mode(false);create()})
function mode(on){
  helm=on;$('#charts').hidden=!on;$('#kindLabel').hidden=on;$('#new').hidden=on
  $('#helm').classList.toggle('active',on);$('#resources').classList.toggle('active',!on)
  reset()
}
bind('resources',()=>{mode(false);return refresh()})
bind('helm',()=>{mode(true);return refresh()})
async function chooseRevision(b,isHelm){
  const r=await api({...b,action:isHelm?'history':'revisions'})
  const options=isHelm?r.items.slice(0,-1).map(x=>x.revision):r.revisions
  if(!options.length)throw Error('이전 리비전이 없습니다.')
  const revision=prompt('복원할 리비전 · '+options.join(', '),options.at(-1))
  if(revision)await compare({...b,action:isHelm?'helmRollback':'rollback',revision})
}
function chartEdit(chart,name){
  const release=name||prompt('릴리스 이름',chart.id)
  if(release)edit({namespace:ns.value,action:name?'upgrade':'install',chart:chart.id,name:release},'Helm · '+release+(name?' 업그레이드 · 기존 값을 교체합니다':' 설치'),chart.values)
}
async function refresh(){
  reset()
  const g=generation
  message('조회 중…')
  if(helm){
    const c=await api({action:'catalog'})
    if(g!==generation)return
    charts=c.charts
    $('#catalog').replaceChildren(...charts.map(x=>button(x.id+' · '+x.version+' · '+x.description,()=>chartEdit(x))))
    const r=await api({action:'releases',namespace:ns.value})
    if(g!==generation)return
    for(const x of r.items){
      const b={name:x.name,namespace:ns.value}
      const chart=charts.find(c=>x.chart.startsWith(c.name+'-'))
      const actions=[button('이력',async()=>{const d=await api({...b,action:'history'});alert(d.items.map(i=>[i.revision,i.chart,i.status].join(' · ')).join('\n'))})]
      if(chart)actions.push(button('업그레이드',()=>chartEdit(chart,x.name)))
      row(x.name+' · '+x.chart+' · '+x.status+' · #'+x.revision,...actions,button('롤백',()=>chooseRevision(b,true)),button('삭제',()=>compare({...b,action:'uninstall'}),'danger'))
    }
    return message('릴리스 '+r.items.length+'개')
  }
  const r=await fetch('./api/v1/'+kind.value+(ns.disabled?'':'?namespace='+encodeURIComponent(ns.value)),{cache:'no-store'})
  if(!r.ok)throw Error(({400:'네임스페이스를 확인하세요.',401:'다시 로그인하세요.',403:'접근 권한이 없습니다.'})[r.status]||'조회 실패')
  const data=await r.json()
  if(g!==generation)return
  for(const x of data.items){
    const b=scope(x.name)
    const actions=[button('YAML 수정',async()=>{const d=await api({...b,action:'read'});if(g===generation)edit({...b,action:'update'},'YAML Studio · '+x.name,d.yaml)})]
    if(b.resource==='deployments')actions.push(button('재시작',()=>compare({...b,action:'restart'})),button('스케일',()=>{
      const n=prompt('목표 복제본 수',x.phase.split('/')[1]);if(n!==null&&/^\d+$/.test(n))return compare({...b,action:'scale',replicas:Number(n)})
    }),button('롤백',()=>chooseRevision(b,false)))
    if(b.resource==='pods')actions.push(button('로그 · 터미널',async()=>{
      const info=await api({...b,action:'read'})
      if(g!==generation)return
      disconnect();activePod=b;$('#streams').hidden=false;$('#pod').textContent=x.name
      $('#container').replaceChildren(...info.containers.map(n=>new Option(n,n)))
      $('#streams').scrollIntoView({block:'nearest'})
    }))
    row(x.name+' · '+x.phase,...actions,button('삭제',()=>compare({...b,action:'delete'}),'danger'))
  }
  message(data.items.length+'개'+(data.truncated?' · 최대 100개 표시':''))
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
  generation++;list.replaceChildren();message('');editor.hidden=true;$('#streams').hidden=true;disconnect()
  ns.disabled=!helm&&['namespaces','nodes','persistentvolumes','storageclasses'].includes(kind.value)
  $('#nsLabel').hidden=ns.disabled
}
kind.onchange=ns.oninput=reset
$('form').onsubmit=e=>{e.preventDefault();run(refresh)()}
