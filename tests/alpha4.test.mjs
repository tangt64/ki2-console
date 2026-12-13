import test from 'node:test'
import assert from 'node:assert/strict'
import {syncBinding} from '../operator/access.mjs'
import {desired,reconcile} from '../operator/reconcile.mjs'
import {portal} from '../plugins/portal.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const config={namespace:'ki2-system',userId:'35',release:'ki2-console',accessNamespace:'team',image:'example/console:new',pullSecret:'pull'}
const cr={metadata:{uid:'one',name:'ki2-web',namespace:'ki2-system'},spec:{replicas:1}}
test('인증은 참조로만 연결하며 이전 세대 복제본은 준비 수에 넣지 않는다',async()=>{
 assert.deepEqual(desired(cr,config)[0].spec.template.spec.imagePullSecrets,[{name:'pull'}])
 assert.throws(()=>desired(cr,{...config,pullSecret:'bad/name'}))
 const call=async(p,m)=>m?{status:201,data:{metadata:{generation:2},status:{observedGeneration:2,availableReplicas:1,replicas:2,updatedReplicas:1}}}:{status:404}
 assert.equal(await reconcile(call,cr,config),0)
})
test('Helm 소유 바인딩만 수정하고 다른 범위로 확장하지 않는다',async()=>{
 const data={metadata:{uid:'u',resourceVersion:'8',labels:{'console.ki2.example/access':'ki2-console'},annotations:{'meta.helm.sh/release-name':'ki2-console','meta.helm.sh/release-namespace':'ki2-system'}},roleRef:{name:'ki2-portal-reader',kind:'Role'},subjects:[]}
 let writes=0
 const call=async(p,m,b)=>{
  assert.match(p,/namespaces\/team\/rolebindings\/ki2-portal-reader$/)
  if(m){writes++;assert.equal(b.metadata.resourceVersion,'8');assert.equal(b.subjects[0].name,'ki2:terminal-lab:35');data.subjects=b.subjects}
  return {status:200,data}
 }
 await syncBinding(call,config);await syncBinding(call,config)
 assert.equal(writes,1)
 data.metadata.annotations={}
 await assert.rejects(syncBinding(call,config),/unmanaged/)
})
test('기존 클러스터 허용 목록과 설치 직후 상태 동기화',async t=>{
 const root=mkdtempSync(join(tmpdir(),'ki2-qa-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const record={id:3,userId:35,projectName:'team',clusterUuid:'capo-x',status:'create_complete'}
 const user={id:35,cloudConsoleAccess:{projects:['team']}}
 let updated=0
 const adapter=portal({root,existingIds:[3],image:'reg.example/ki@sha256:'+'a'.repeat(64),
  lock:(_,fn)=>fn(),find:async()=>record,inspect:async()=>({uid:'uid',status:'create_complete'}),
  deploy:async()=>{},context:async()=>({available:async()=>true}),authorize:async()=>true,audit:async()=>{},
  onReady:async(r,uid)=>{assert.equal(uid,'uid');updated++;r.status='create_complete'}})
 assert.ok(adapter.decorate(user,[record])[0].ki2Installable)
 assert.ok(!adapter.decorate({...user,id:36},[record])[0].ki2Installable)
 let route
 adapter.register({get(){},post(p,...args){if(p.endsWith('/install'))route=args.at(-1)}})
 const request={params:{id:'3'},user,headers:{'x-ki2-action':'1','content-type':'application/json'}}
 const res={set(){},sendStatus:n=>n}
 assert.equal(await route({...request,user:{id:36}},res),403)
 assert.equal(await route(request,res),202)
 assert.equal(await route(request,res),409)
 record.status='provisioning'
 await adapter.tick()
 assert.equal(updated,1)
 assert.ok(adapter.decorate(user,[record])[0].ki2Console)
})

test('자동 설치는 설치 후 준비 확인만 재시도하고 재시작 뒤 중복 설치하지 않는다',async t=>{
 const root=mkdtempSync(join(tmpdir(),'ki2-install-retry-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const record={id:3,userId:35,projectName:'team',clusterUuid:'capo-x',status:'provisioning'}
 const user={id:35,cloudConsoleAccess:{projects:['team']}}
 let time=1000,remote='provisioning',available=false,deploys=0
 const options={root,goBinary:'',image:'registry.test/console@sha256:'+'1'.repeat(64),now:()=>time,
  lock:(_,fn)=>fn(),find:async()=>record,inspect:async()=>({uid:'uid',status:remote}),
  deploy:async()=>{deploys++},context:async()=>({available:async()=>available}),authorize:async()=>true,audit:async()=>{},
  onReady:async r=>{r.status='create_complete'}}
 const before=portal(options)
 before.enqueue(record)
 await before.tick()
 assert.equal(deploys,0)
 remote='create_complete'
 await before.tick()
 assert.equal(deploys,1)
 assert.equal(before.decorate(user,[record])[0].ki2State,'waiting')
 before.close()

 const after=portal(options)
 t.after(()=>after.close())
 available=true
 await after.tick()
 assert.equal(after.decorate(user,[record])[0].ki2State,'waiting')
 time+=900001
 await after.tick()
 await after.tick()
 assert.equal(deploys,1)
 assert.equal(after.decorate(user,[record])[0].ki2Console,true)
})

test('포털 목록은 서버가 확인한 제한된 Kubernetes 그룹만 전달한다',async t=>{
 const root=mkdtempSync(join(tmpdir(),'ki2-groups-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const record={id:7,userId:12,projectName:'team',clusterUuid:'cluster-qa',status:'create_complete'}
 let membership={ids:['qa','ops','qa'],revision:'1'},groups,lookups=0
 const adapter=portal({root,image:'registry.test/console@sha256:'+'1'.repeat(64),goBinary:'',
  find:async()=>record,inspect:async()=>({uid:'cluster-one',status:'create_complete'}),lock:(_,fn)=>fn(),
  authorize:async()=>true,audit:async()=>{},deploy:async()=>{},context:async()=>({available:async()=>true}),
  resolveGroups:async(user,cluster)=>{lookups++;assert.equal(user.id,12);assert.equal(cluster.id,7);return membership},
  client:(_connection,userId,value)=>{
   assert.equal(userId,12)
   groups=value
   return async()=>({status:200,data:{status:{allowed:true},items:[]}})
  },
 })
 t.after(()=>adapter.close())
 adapter.enqueue(record,'cluster-one')
 await adapter.tick()
 let route
 adapter.register({get(path,...args){if(path.endsWith('/:resource'))route=args.at(-1)},post(){}})
 const request=id=>route({params:{id:'7',resource:'pods'},query:{namespace:'team'},user:{id},
  headers:{'impersonate-group':'system:masters'}},
  {set(){},sendStatus:n=>n,status:n=>({json:()=>n})})
 assert.equal(await request(13),404)
 assert.equal(lookups,0)
 assert.equal(await request(12),200)
 assert.deepEqual(groups,['ki2:terminal-lab:group:ops','ki2:terminal-lab:group:qa'])
 membership={ids:[],revision:'2'}
 assert.equal(await request(12),200)
 assert.deepEqual(groups,[])
 membership={ids:['system:masters'],revision:'3'}
 assert.equal(await request(12),403)
 assert.equal(lookups,3)
})
