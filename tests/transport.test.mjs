import test from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import {EventEmitter} from 'node:events'
import {client} from '../server/kube.mjs'
import {portalClient} from '../plugins/helm.mjs'

test('standalone and portal send byte-counted DELETE preconditions',async t=>{
  const sent=[]
  t.mock.method(https,'request',(options,cb)=>{
    const req=new EventEmitter()
    req.setTimeout=()=>{}
    req.end=payload=>{
      sent.push([options,payload])
      const res=new EventEmitter()
      res.statusCode=200
      cb(res)
      res.emit('end')
    }
    return req
  })
  const body={kind:'DeleteOptions',preconditions:{uid:'test-uid',resourceVersion:'42'}}
  const server=new URL('https://kube.example')
  for(const call of [client(server,undefined,()=> 'fake'),portalClient({server},42)]){
    await call('/api/v1/namespaces/team/configmaps/demo','DELETE',body)
  }
  assert.equal(sent.length,2)
  for(const [opts,bytes] of sent){
    assert.equal(opts.method,'DELETE')
    assert.equal(opts.headers['content-length']??opts.headers['Content-Length'],Buffer.byteLength(JSON.stringify(body)))
    assert.deepEqual(JSON.parse(bytes.toString()),body)
  }
})
