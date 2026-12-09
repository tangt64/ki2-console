import test from 'node:test'
import assert from 'node:assert/strict'
import {listResources} from '../server/kube.mjs'

test('빈 범위는 네임스페이스 없는 권한 검사와 목록 경로를 사용한다',async()=>{
 for(const ns of [undefined,null,'','   ']){
  for(const [kind,base] of [['pods','/api/v1'],['replicasets','/apis/apps/v1']]){
   const [code,data]=await listResources(async(path,method,body)=>{
    if(method==='POST'){
     assert.equal(Object.hasOwn(body.spec.resourceAttributes,'namespace'),false)
     return {status:201,data:{status:{allowed:true}}}
    }
    assert.equal(path,base+'/'+kind+'?limit=100')
    return {status:200,data:{items:['blue','green'].map(namespace=>({metadata:{name:'same',namespace}}))}}
   },kind,ns)
   assert.equal(code,200)
   assert.deepEqual(data.items.map(x=>x.namespace),['blue','green'])
  }
 }
})
test('전체 권한 거부와 잘못된 범위는 조회하지 않는다',async()=>{
 let calls=0
 const deny=async()=>{calls++;return {status:201,data:{status:{allowed:false}}}}
 assert.equal((await listResources(deny,'pods',''))[0],403)
 for(const bad of [['team'],{},'../team','*'])assert.equal((await listResources(deny,'pods',bad))[0],400)
 assert.equal(calls,1)
})