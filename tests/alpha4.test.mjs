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
