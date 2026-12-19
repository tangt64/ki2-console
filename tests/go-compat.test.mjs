import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:https'
import { setTimeout as wait } from 'node:timers/promises'
import { resources, listResources } from '../server/kube.mjs'

const binary = process.env.KI2_GO_BINARY_TEST
test('독립 Go API와 공개 자원 계약, 접근 거부 및 정적 파일 경계', { skip: !binary, timeout: 90000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'ki2-contract-'))
  const cert = join(root, 'cert.pem'), key = join(root, 'key.pem')
  t.after(() => rmSync(root, {recursive:true, force:true}))
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=IP:127.0.0.1','-out',cert,'-keyout',key], {stdio:'ignore'})
  const calls = []
  const fixture = {metadata:{name:'sample',namespace:'team'},spec:{clusterIP:'None',replicas:1},status:{},data:{key:'never-return'}}
  let permit = true
  const cluster = createServer({cert:readFileSync(cert),key:readFileSync(key)}, async (req,res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const route = new URL(req.url,'https://localhost')
    route.searchParams.delete('timeout')
    calls.push([route.pathname+route.search,raw ? JSON.parse(raw).spec.resourceAttributes : null,req.headers.authorization])
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(raw ? {apiVersion:'authorization.k8s.io/v1',kind:'SelfSubjectAccessReview',status:{allowed:permit}} : {apiVersion:'v1',kind:'List',items:[fixture]}))
  })
  cluster.listen(0,'127.0.0.1')
  await once(cluster,'listening')
  t.after(()=>{cluster.closeAllConnections();cluster.close()})
  const port = String(22000+process.pid%18000)
  const origin = 'http://127.0.0.1:'+port
  const api = spawn(binary,[],{env:{PATH:'/no-external-runtime',BIND:'127.0.0.1',PORT:port,
    KI2_CA:cert,KI2_API:'https://127.0.0.1:'+cluster.address().port,KI2_AUDIT_FILE:join(root,'audit')},stdio:['ignore','ignore','inherit']})
  t.after(async()=>{if(api.exitCode===null && api.signalCode===null){const done=once(api,'exit');api.kill();await done}})
  for(let i=0;i<100;i++){
    if((await fetch(origin+'/healthz').catch(()=>null))?.ok)break
    await wait(60)
  }
  assert.deepEqual(await (await fetch(origin+'/healthz')).json(),{mode:'live'})
  for(const file of ['web/live.html','web/live.js','web/yaml-editor.css','web/yaml-editor.js','web/vnc.js','node_modules/@xterm/xterm/lib/xterm.js','node_modules/@xterm/xterm/css/xterm.css']){
    const path=file==='web/live.html'?'/':'/web/'+file.split('/').pop()
    const response=await fetch(origin+path)
    assert.equal(response.status,200,path)
    assert.equal(response.headers.get('x-content-type-options'),'nosniff')
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/)
    assert.equal(await response.text(),readFileSync(file,'utf8'))
  }
  for(const path of ['/server/main.mjs','/web/live.html','/web/xterm.js.map','/web/console.js','/prototype/index.html','/.git/config','/node_modules/@xterm/xterm/package.json'])
    assert.equal((await fetch(origin+path)).status,404,path)
  assert(Object.keys(resources).length>=19)
  for(const [kind,[,,global]] of Object.entries(resources)){
    const endpoint=origin+'/api/v1/'+kind
    assert.equal((await fetch(endpoint)).status,401,kind)
    const headers={Authorization:'Bearer contract-fixture'}
    for(const ns of global?['']:['','team']){
      const url=endpoint+'?namespace='+ns
      const expected=[]
      const ref=await listResources(async(path,method,body)=>{
        expected.push([path,body?.spec.resourceAttributes??null,headers.Authorization])
        return {status:200,data:body?{status:{allowed:true}}:{items:[fixture]}}
      },kind,ns)
      if(kind==='pods')Object.assign(ref[1].items[0],{addresses:[],hostname:'sample'})
      if(kind==='services')Object.assign(ref[1].items[0],{addresses:[],dns:'sample.team',serviceType:'Headless',ports:null})
      permit=false
      assert.equal((await fetch(url,{headers})).status,403,kind)
      assert.deepEqual(calls.splice(0),expected.slice(0,1),kind)
      permit=true
      const r=await fetch(url,{headers})
      const data=await r.json()
      assert(!JSON.stringify(data).includes('never-return'))
      assert.deepEqual([r.status,data],ref,kind)
      assert.deepEqual(calls.splice(0),expected,kind)
    }
  }
})
