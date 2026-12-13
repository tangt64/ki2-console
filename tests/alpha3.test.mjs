import test from 'node:test'
import assert from 'node:assert/strict'
import {operate} from '../server/operations.mjs'
import {sameOrigin} from '../server/assets.mjs'
import {catalog} from '../server/catalog.mjs'

function setup(){
  const events=[], calls=[]
  const data={apiVersion:'v1',kind:'ConfigMap',metadata:{namespace:'team',name:'example',uid:'fixed',resourceVersion:'10'},data:{key:'first'}}
  const ctx={actor:'alice-1',audit:async e=>events.push(e),call:async(path,method,body)=>{
    calls.push({path,method,body})
    if(path.endsWith('/selfsubjectaccessreviews'))return {status:201,data:{status:{allowed:true}}}
    return {status:200,data:body||data}
  }}
  return {events,calls,ctx}
}
const base={namespace:'team',resource:'configmaps',name:'example'}
const yaml='apiVersion: v1\nkind: ConfigMap\nmetadata: {name: example, namespace: team}\ndata: {key: private-value}'
test('preview is scoped, single use and does not log manifests',async()=>{
  const {ctx,calls,events}=setup()
  const [status,{ticket,after}]=await operate(ctx,{...base,action:'create',yaml})
  assert.equal(status,200)
  assert.match(after,/private-value/)
  assert.equal(calls.length,1)
  assert.match(calls[0].path,/dryRun=All/)
  const confirm={action:'confirm',ticket,yaml:'untrusted'}
  assert.equal((await operate({...ctx,actor:'bob'},confirm))[0],409)
  assert.equal((await operate(ctx,confirm))[0],200)
  assert.equal((await operate(ctx,confirm))[0],409)
  assert.equal(calls.length,2)
  assert.equal(calls[1].body.data.key,'private-value')
  assert.doesNotMatch(JSON.stringify(events),/private-value/)
  assert.equal(events.at(-2).stage,'apply')
})
test('reject namespace changes, invalid YAML and unsupported resources before contacting API',async()=>{
  const {ctx,calls}=setup()
  for(const body of [{namespace:'other'},{resource:'secrets'},{resource:'constructor'},{yaml:'a: b\na: c'},{yaml:yaml.replace('example','../x')}]){
    assert.equal((await operate(ctx,{...base,action:'create',yaml,...body}))[0],400)
  }
  assert.equal(calls.length,0)
})
test('delete pins the reviewed UID and version and update refuses stale YAML',async()=>{
  const {ctx,calls}=setup()
  assert.equal((await operate(ctx,{...base,action:'update',yaml}))[0],409)
  const [,preview]=await operate(ctx,{...base,action:'delete'})
  assert.equal(preview.after,'')
  assert.equal(calls.filter(c=>c.method==='DELETE').length,0)
  assert.equal(calls.at(-1).body.spec.resourceAttributes.verb,'delete')
  await operate(ctx,{action:'confirm',ticket:preview.ticket})
  assert.equal(calls.filter(c=>c.method==='DELETE').length,1)
  assert.deepEqual(calls.at(-1).body.preconditions,{uid:'fixed',resourceVersion:'10'})
})
test('a denied dry run cannot produce an execution ticket',async()=>{
  const {ctx}=setup()
  ctx.call=async()=>({status:403})
  const [status,data]=await operate(ctx,{...base,action:'create',yaml})
  assert.equal(status,403)
  assert.equal(data.ticket,undefined)
})
test('cross-site forms cannot submit commands and bundled charts are discoverable',()=>{
  const headers={'x-ki2-action':'1','content-type':'application/json'}
  assert.ok(sameOrigin({headers}))
  assert.ok(!sameOrigin({headers:{...headers,'sec-fetch-site':'cross-site'}}))
  assert.ok(!sameOrigin({headers:{'content-type':'text/plain'}}))
  assert.deepEqual(catalog().map(x=>x.id).sort(),['ki2-alerts','settings','storage-class','web','zot'])
})
