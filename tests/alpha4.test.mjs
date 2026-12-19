import test from 'node:test'
import assert from 'node:assert/strict'
import {desired,reconcile} from '../operator/reconcile.mjs'
const config={namespace:'ki2-system',userId:'35',release:'ki2-console',accessNamespace:'team',image:'example/console:new',pullSecret:'pull'}
const cr={metadata:{uid:'one',name:'ki2-web',namespace:'ki2-system'},spec:{replicas:1}}
test('인증은 참조로만 연결하며 이전 세대 복제본은 준비 수에 넣지 않는다',async()=>{
 assert.deepEqual(desired(cr,config)[0].spec.template.spec.imagePullSecrets,[{name:'pull'}])
 assert.throws(()=>desired(cr,{...config,pullSecret:'bad/name'}))
 const call=async(p,m)=>m?{status:201,data:{metadata:{generation:2},status:{observedGeneration:2,availableReplicas:1,replicas:2,updatedReplicas:1}}}:{status:404}
 assert.equal(await reconcile(call,cr,config),0)
})
