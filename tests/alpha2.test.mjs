import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { listResources, resources } from '../server/kube.mjs'
import { install } from '../plugins/helm.mjs'
import { resolve } from 'node:path'

test('18 scoped list paths, authorization and projection',async()=>{
  assert.equal(Object.keys(resources).length,18)
  for(const [kind,[group,,global]] of Object.entries(resources)){
    const ns=global?undefined:'team'
    const [code,data]=await listResources(async(path,method,body)=>{
      if(method==='POST'){
        assert.deepEqual(body.spec.resourceAttributes,{resource:kind,verb:'list',group,...(global?{}:{namespace:ns})})
        return {status:201,data:{status:{allowed:true}}}
      }
      assert.equal(path,(group?'/apis/'+group+'/v1':'/api/v1')+(global?'':'/namespaces/team')+'/'+kind+'?limit=100')
      return {status:200,data:{items:[{metadata:{name:'demo'},data:{value:'private'},spec:{secret:'private'}}]}}
    },kind,ns)
    assert.equal(code,200)
    assert.doesNotMatch(JSON.stringify(data),/private/)
    assert.equal((await listResources(()=>{throw Error()},kind,global?'team':'../team'))[0],400)
  }
  for(const kind of ['secrets','constructor','../nodes']) assert.equal((await listResources(null,kind,'x'))[0],404)
})

test('Helm receives only reconstructed credentials and removes them even on failure',async()=>{
  let file
  const connection={server:new URL('https://api.example'),ca:Buffer.from('ca'),cert:Buffer.from('cert'),key:Buffer.from('key'),exec:'plugin'}
  await assert.rejects(install({connection,userId:42,image:'registry.example/console@sha256:'+'a'.repeat(64),chart:resolve('deploy/helm/ki2-console'),
    execute:async(cmd,args)=>{
      assert.equal(cmd,'helm')
      assert.ok(args.includes('--rollback-on-failure') && args.includes('terminalLab.userId=42'))
      file=args[args.indexOf('--kubeconfig')+1]
      assert.doesNotMatch(readFileSync(file,'utf8'),/plugin/)
      throw Error('offline')
    }}),/offline/)
  assert.ok(file && !existsSync(file))
})
