import test from 'node:test'
import assert from 'node:assert/strict'
import {operate} from '../server/operations.mjs'
const run=(namespace,call)=>operate({actor:'review',call,audit:async()=>{}},{action:'monitor',namespace})
test('지정한 네임스페이스만 조회하고 여러 컨테이너의 단위를 합산한다',async()=>{
 const paths=[]
 const [status,data]=await run('team',async(path,method)=>{
  paths.push([path,method])
  return {status:200,data:{items:[{metadata:{name:'grafana-0',namespace:'team'},containers:[{usage:{cpu:'5000000n',memory:'1Gi'}},{usage:{cpu:'9000u',memory:'2048Ki'}}],message:'private',spec:{secret:'private'}}]}}
 })
 assert.equal(status,200)
 assert.equal(paths.length,3)
 assert(paths.every(([p,m])=>p.includes('/namespaces/team/')&&m==='GET'))
 assert.equal(data.nodes,null)
 assert.equal(data.pods.items[0].cpu,14)
 assert.equal(data.pods.items[0].memory,1026)
 assert.equal(data.addons.items.length,1)
 assert(!JSON.stringify(data).includes('private'))
})
test('전체 범위에서 API 미설치, 접근 거부, 부분 결과를 구분한다',async()=>{
 const [code,data]=await run('',async path=>path.includes('metrics.k8s.io')?{status:path.includes('nodes')?403:404}:{status:200,data:{metadata:{continue:'opaque'},items:[]}})
 assert.equal(code,200)
 assert.equal(data.nodes.status,403)
 assert.equal(data.pods.status,404)
 assert.equal(data.events.partial,true)
})
test('잘못된 범위로는 API를 호출하지 않는다',async()=>{
 let hits=0
 for(const ns of ['../default','A',null,{}])assert.equal((await run(ns,()=>hits++))[0],400)
 assert.equal(hits,0)
})
