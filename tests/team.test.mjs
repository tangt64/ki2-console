import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {portal} from '../plugins/portal.mjs'

test('터미널랩 초대 수락, 그룹, 권한 부여·회수 및 프로젝트 격리',async t=>{
 const root=mkdtempSync(join(tmpdir(),'ki2-team-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 let clock=Date.now(),allowed=true,failDelete=false
 const calls=[],routes={}
 const row={id:7,userId:12,projectName:'team',clusterUuid:'cluster-qa',status:'create_complete'}
 const p=portal({root,now:()=>clock,image:'registry.test/console@sha256:'+'1'.repeat(64),goBinary:'',
  find:async()=>row,inspect:async()=>({uid:'cluster-one',status:'create_complete'}),lock:(_,fn)=>fn(),
  authorize:async()=>allowed,audit:async()=>{},deploy:async()=>{},context:async()=>({available:async()=>true}),
  client:(_,id,groups)=>async(path,method,body)=>{
    calls.push({id,groups,path,method,body})
    if(method==='DELETE'&&failDelete)return {status:503}
    return {status:method==='POST'&&body.kind==='RoleBinding'?201:200,data:{status:{allowed:true},metadata:{uid:'uid-1'},items:[]}}
  }})
 t.after(()=>p.close())
 p.enqueue(row,'cluster-one')
 await p.tick()
 const route=(path,...args)=>{routes[path.split('/').pop()]=args.at(-1)}
 p.register({get:route,post:route})
 let revision
 async function run(id,op,fields={}){
   const result=await routes[op?'operations':':resource']({sessionID:'s',params:{id:'7',resource:'pods'},query:{namespace:'team'},user:{id},
     headers:{'x-ki2-action':'1','content-type':'application/json'},body:{action:'team',op,revision,...fields}},
     {set(){},sendStatus:status=>({status}),status:status=>({json:data=>({status,...data})})})
   if(result.revision)revision=result.revision
   return result
 }
 assert.equal((await run(13)).status,404)
 await run(12,'read')
 assert.equal((await run(12,'invite',{user:13})).status,200)
 assert.equal((await run(13)).status,403)
 const pendingJS=await routes['live.js']({params:{id:'7'},user:{id:13},headers:{}},
   {set(){},type:()=>({send:s=>s})})
 assert.match(pendingJS,/'X-KI2-Client':"v0\.2\.0-beta\.1[^"]*"/)
 assert.match(pendingJS,/op:'accept'/)
 allowed=false
 assert.equal((await run(13,'accept')).status,403)
 allowed=true
 assert.equal((await run(13,'accept')).active,true)
 // Use the same signed-in membership fixture to verify the HTML capability marker.
 const live=portal({root,now:()=>clock,image:'registry.test/console@sha256:'+'1'.repeat(64),goBinary:process.execPath,
  find:async()=>row,inspect:async()=>({uid:'cluster-one',status:'create_complete'}),authorize:async()=>allowed})
 t.after(()=>live.close())
 let show
 live.register({get:(path,...handlers)=>{if(path.endsWith('/ki2/'))show=handlers.at(-1)},post(){}})
 const htmlFor=id=>show({params:{id:'7'},user:{id},headers:{}},{set(){},type:()=>({send:s=>String(s)}),sendStatus:s=>s})
 assert.match(await htmlFor(12),/data-cluster-provider="terminal-lab"/)
 assert.doesNotMatch(await htmlFor(13),/data-cluster-provider="terminal-lab"/)
 assert.equal(await htmlFor(14),404)
 assert.equal((await run(13,'invite',{user:14})).status,403)
 await run(12,'read')
 const invalidStream=await routes.operations({sessionID:'s',params:{id:'7'},user:{id:13},headers:{'x-ki2-action':'1','content-type':'application/json'},body:{action:'exec',resource:'pods',namespace:'team',name:'bad/name',container:'probe'}},{set(){},sendStatus:n=>n,status:n=>({json:()=>n})})
 assert.equal(invalidStream,400)
 const group=(await run(12,'group',{name:'qa'})).groups[0].key
 await run(12,'join',{user:13,group})
 const grant={role:'view',namespace:'team',target:group}
 assert.equal((await run(12,'grant',{...grant,role:'cluster-admin'})).status,400)
 assert.equal((await run(12,'grant',{...grant,namespace:'../'})).status,400)
 const binding=(await run(12,'grant',grant)).bindings[0].name
 assert.equal(calls.at(-1).id,12)
 assert.match(calls.at(-1).path,/namespaces\/team\/rolebindings$/)
 const subject=calls.at(-1).body.subjects[0].name
 assert.equal((await run(13)).status,200)
 assert.equal(calls.at(-1).id,13)
 assert.ok(calls.at(-1).groups.includes(subject))
 const left=await run(12,'leave',{user:13,group})
 assert.ok(left.users.find(u=>u.id===13).streamEpochs.team)
 await run(13)
 assert.ok(!calls.at(-1).groups.includes(subject))
 await run(12,'revoke',{binding})
 assert.equal(calls.at(-1).body.preconditions.uid,'uid-1')
 await run(12,'remove',{user:13})
 assert.equal((await run(13)).status,404)
 await run(12,'invite',{user:14})
 clock+=86400001
 assert.equal((await run(14,'accept')).status,404)
 await run(12,'invite',{user:15,period:'week',accessPeriod:'day'})
 clock+=2*86400000
 assert.equal((await run(15,'accept')).active,true)
 const target=(await run(12,'read')).users.find(u=>u.id===15).key
 await run(12,'join',{user:15,group})
 await run(12,'grant',grant)
 await run(12,'grant',{...grant,target})
 clock+=86400000-1
 assert.equal((await run(15)).status,200)
 assert.equal(calls.at(-1).groups.length,2)
 clock++
 assert.equal((await run(15)).status,404)
 assert.equal((await run(12,'duration',{user:15,accessPeriod:'unlimited'})).status,400)
 failDelete=true
 await p.tick()
 const pending=await run(12,'read')
 assert.equal(pending.groups[0].members.includes(15),false)
 assert.equal(pending.bindings.length,2)
 assert.equal((await run(15)).status,404)
 failDelete=false
 await p.tick()
 assert.equal(calls.at(-1).method,'DELETE')
 assert.equal(calls.at(-1).body.preconditions.uid,'uid-1')
 assert.deepEqual((await run(12,'read')).bindings.map(r=>r.target),[group])
 const count=calls.length
 await p.tick()
 assert.equal(calls.length,count)
 await run(12,'invite',{user:16})
 await run(16,'accept')
 const key=(await run(12,'read')).users.find(u=>u.id===16).key
 await run(12,'grant',{...grant,target:key})
 await run(12,'join',{user:16,group})
 const revoked=await run(12,'revoke',{binding:(await run(12,'read')).bindings.find(b=>b.target===group).name})
 const epoch=revoked.users.find(u=>u.id===16).streamEpochs.team
 assert.ok(epoch)
 const changed=await run(12,'duration',{user:16,accessPeriod:'unlimited'})
 assert.equal(changed.users.find(u=>u.id===16).streamEpochs.team,epoch)
 failDelete=true
 const removed=await run(12,'remove',{user:16})
 assert.equal(removed.users.find(u=>u.id===16).revoked,true)
 assert.equal((await run(16)).status,404)
 failDelete=false
 await p.tick()
 assert.equal((await run(12,'read')).bindings.length,0)
})

test('초대 만료 기간, 한국시간 월말·윤년, 무제한과 수락 후 유지',async()=>{
 const {membership,teamOperation}=await import('../plugins/team.mjs')
 const start=Date.parse('2024-01-31T01:00:00+09:00')
 for(const [period,days] of [[undefined,1],['day',1],['week',7],['month',29],['year',365],['unlimited',null],['bad',0]]){
   const now=period==='year'?Date.parse('2024-02-29T01:00:00+09:00'):start
   const row={uid:'cluster',userId:1}
   const run=(id,op,time)=>teamOperation(row,id,{op,user:2,period,revision:row.uid},time,()=>{})
   const [status]=await run(1,'invite',now)
   if(!days&&days!==null){assert.equal(status,400);continue}
   assert.equal(status,200)
   const end=now+(days??3650)*86400000
   assert.equal(row.team.users[0].until,days===null?null:end)
   assert.ok(membership(row,2,end-1))
   if(days!==null){
     assert.equal(membership(row,2,end),null)
     assert.equal((await run(2,'accept',end))[0],403)
   }
   assert.equal((await run(2,'accept',end-1))[0],200)
   assert.equal(membership(row,2,end+1).active,true)
 }
})

test('접근 기간은 수락부터 계산하며 무제한, 기간 변경과 기존 사용자 호환을 지원한다',async()=>{
 const {membership,teamOperation}=await import('../plugins/team.mjs')
 const start=Date.parse('2024-01-31T01:00:00+09:00')
 for(const [accessPeriod,days] of [['day',1],['week',7],['month',29],['year',366],['unlimited',null],['invalid',0]]){
   const row={uid:'cluster',userId:1}
   const call=(id,op,time,value=accessPeriod)=>teamOperation(row,id,{op,user:2,period:'unlimited',accessPeriod:value,revision:row.team?.revision??row.uid},time,()=>{})
   const [code]=await call(1,'invite',start-86400000)
   if(days===0){assert.equal(code,400);continue}
   assert.equal((await call(2,'accept',start))[0],200)
   const end=start+(days??36500)*86400000
   assert.ok(membership(row,2,end-1))
   assert.equal(Boolean(membership(row,2,end)),days===null)
   if(days===null){
     assert.equal((await call(1,'duration',end,'day'))[0],200)
     assert.equal(membership(row,2,end+86400000),null)
     delete row.team.users[0].accessUntil
     delete row.team.users[0].accessPeriod
     assert.ok(membership(row,2,end+86400000))
   }
 }
})
