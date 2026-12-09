import test from 'node:test'
import assert from 'node:assert/strict'
import {pods,client,nsOK} from '../server/kube.mjs'
import {desired,reconcile} from '../operator/reconcile.mjs'
import {launch} from '../plugins/terminal-lab.mjs'
const config={namespace:'ki2-system',image:'example.invalid/console:test'}
const cr={apiVersion:'console.ki2.example/v1alpha1',kind:'KI2Console',metadata:{name:'ki2-web',namespace:'ki2-system',uid:'u1'},spec:{replicas:2}}
test('reject paths and untrusted HTTP',()=>{
 for(const n of ['a/b','..','A','-xx','bad-','x'.repeat(64)])assert(!nsOK(n))
 assert.throws(()=>client('http://example.test'))
})
test('fail closed on denied or ambiguous reviews',async()=>{
 for(const status of [{allowed:false},{allowed:true,denied:true},{allowed:true,evaluationError:'partial'},{}]){
  let calls=0
  const [code]=await pods(async()=>{calls++;return {status:201,data:{status}}},'team-a')
  assert.equal(code,403);assert.equal(calls,1)
 }
})
test('requester scope and projection',async()=>{
 const result=await pods(async(path,method,b)=>{
  if(method==='POST'){
   assert.equal(b.spec.resourceAttributes.namespace,'team-a')
   assert.equal(b.spec.resourceAttributes.verb,'list')
   return {status:201,data:{status:{allowed:true}}}
  }
  assert.equal(path,'/api/v1/namespaces/team-a/pods?limit=100')
  return {status:200,data:{items:[{metadata:{name:'web'},spec:{env:'private'},status:{phase:'Running'}}]}}
 },'team-a')
 assert.deepEqual(result,[200,{items:[{name:'web',phase:'Running'}],truncated:false}])
})
test('operator restricts identity, replicas and workload credential scope',()=>{
 const [d,s]=desired(cr,config)
 assert.equal(d.spec.replicas,2);assert.equal(s.spec.type,'ClusterIP')
 assert.equal(d.spec.template.spec.automountServiceAccountToken,false)
 assert.equal(d.metadata.ownerReferences[0].uid,'u1')
 assert.throws(()=>desired({...cr,spec:{replicas:9}},config))
 assert.throws(()=>desired(cr,{...config,namespace:'other'}))
})
test('create, update, reject collision, ignore deletion',async()=>{
 const store=new Map(),verbs=[]
 const api=async(path,method='GET',body)=>{
  if(method==='GET')return store.has(path)?{status:200,data:store.get(path)}:{status:404}
  verbs.push(method)
  store.set(path.split('?')[0]+(method==='POST'?'/ki2-web':''),structuredClone(body))
  return {status:200,data:body}
 }
 await reconcile(api,cr,config);await reconcile(api,cr,config)
 assert.deepEqual(verbs,['POST','POST','PATCH','PATCH'])
 await assert.rejects(reconcile(api,{...cr,metadata:{...cr.metadata,uid:'other'}},config))
 await reconcile(api,{...cr,metadata:{...cr.metadata,deletionTimestamp:'now'}},config)
 assert.equal(verbs.length,4)
})
test('upgrade legacy Deployment without force or leaking its version to the new Service',async()=>{
 const [existing]=desired(cr,{...config,image:'example.invalid/console:old'})
 existing.metadata.resourceVersion='128'
 const writes=[]
 await reconcile(async(path,method='GET',body,type)=>{
   if(method==='GET')return path.includes('/deployments/')?{status:200,data:existing}:{status:404}
   writes.push({path,method,body,type})
   return {status:200,data:body}
 },cr,config)
 assert.equal(writes[0].type,'application/strategic-merge-patch+json')
 assert.equal(writes[0].body.metadata.resourceVersion,'128')
 assert.equal(writes[0].body.spec.template.spec.containers[0].image,config.image)
 assert.ok(!writes[0].path.includes('force='))
 assert.equal(writes[1].method,'POST')
 assert.equal(writes[1].body.metadata.resourceVersion,undefined)
})
test('Terminal Lab launch checks user, readiness and trusted origin',()=>{
 const ctx={user:{id:7},record:{userId:7,clusterUuid:'a'},remote:{clusterUuid:'a',status:'create_complete'},origins:new Map([['a','https://ki2.example.test']])}
 assert.equal(launch(ctx),'https://ki2.example.test/')
 assert.equal(launch({...ctx,user:{id:8}}),null)
 assert.equal(launch({...ctx,remote:{clusterUuid:'b',status:'create_complete'}}),null)
 assert.equal(launch({...ctx,origins:new Map([['a','https://ki2.example.test/?token=x']])}),null)
})
