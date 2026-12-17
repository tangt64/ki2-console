import test from 'node:test'
import assert from 'node:assert/strict'
import {portalSampling} from '../plugins/portal-sampling.mjs'

test('SSO 이력 수집은 세션·멤버십·클러스터를 다시 확인하며 만료 후 재개하지 않는다',async t=>{
 for(const reason of ['logout','expired','revoked','project','cluster','midflight','session-end']){
  let now=1,session=true,allowed=true,active=true,uid='x',interrupt=false
  const row={state:'ready',clusterUuid:'c',uid:'x',userId:1,projectName:'test'}
  const record={...row,id:4,status:'create_complete'}
  const requests=[]
  const queue=portalSampling({now:()=>now,session:()=>session?{user:{id:2},until:100}:null,
   read:()=>row,find:()=>record,authorize:()=>allowed,inspect:()=>({uid,status:'create_complete'}),
   context:()=>{if(interrupt)active=false;return {}},
   member:()=>({active,key:'k',accessUntil:50,groups:['team']}),
   lease:()=>({uid:'x'}),run:(...args)=>{requests.push(args);return [200,{}]}})
  t.after(()=>queue.close())
  const task={id:4,user:2,uid:'x',sessionID:'sid',key:'k',body:{action:'scale-history',namespace:'demo',name:'web',resource:'deployments',input:'ignored'}}
  assert.equal(queue.add({...task,body:{action:'delete'}}),false)
  queue.add(task);queue.add(task)
  await queue.tick()
  assert.equal(requests.length,1)
  assert.deepEqual(requests[0].slice(4),[['team'],50,{uid:'x'}])
  assert.equal(requests[0][3].input,undefined)
  if(reason==='logout')session=false
  if(reason==='expired')now=50
  if(reason==='session-end')now=100
  if(reason==='project')allowed=false
  if(reason==='revoked')active=false
  if(reason==='cluster')uid='changed'
  if(reason==='midflight')interrupt=true
  await queue.tick()
  now=1;session=allowed=active=true;interrupt=false;uid='x'
  await queue.tick()
  assert.equal(requests.length,1,reason)
 }
})
