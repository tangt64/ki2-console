import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import https from 'node:https'
import http from 'node:http'
import {WebSocketServer} from 'ws'
import {once} from 'node:events'
import {setTimeout as pause} from 'node:timers/promises'
import {resources,listResources} from '../server/kube.mjs'
import {portal} from '../plugins/portal.mjs'
import {goList} from '../plugins/go-list.mjs'
const binary=process.env.KI2_GO_BINARY_TEST
test('Go 독립 서버와 터미널랩 경로가 기존 18종 자원 계약을 유지한다',{skip:!binary,timeout:60000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'ki2-test-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const crt=join(dir,'crt'),keyFile=join(dir,'key')
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyFile,'-out',crt,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'})
 const cert=readFileSync(crt),key=readFileSync(keyFile)
 const item={metadata:{name:'one',namespace:'alpha'},data:{key:'private'},spec:{replicas:3,clusterIP:'None',policyTypes:['Ingress','Egress'],schedule:'0 * * * *'},status:{readyReplicas:2,phase:'Running',hard:{pods:3},numberReady:3,desiredNumberScheduled:5,conditions:[{type:'Complete',status:'True'},{type:'Ready',status:'True'}]},provisioner:'test'}
 await assert.rejects(goList(binary+'/unavailable',{server:new URL('https://localhost'),cert,key,ca:cert},42,'pods',''))
 assert.deepEqual(await goList(binary,{},42,'pods',['a','b']),[400,{error:'namespace'}])
 let commits=0
 const paths=[]
 const feeds=new Map()
 const cluster=https.createServer({cert,key,ca:cert,requestCert:true,rejectUnauthorized:false},async(req,res)=>{
  const actor=req.headers['impersonate-user']
  if(actor){assert(req.socket.authorized);assert.equal(actor,'ki2:terminal-lab:42');assert(!req.headers.authorization)}
  else assert.equal(req.headers.authorization,'Bearer sample')
  res.setHeader('content-type','application/json')
  let raw='';for await(const part of req)raw+=part
  const url=new URL(req.url,'https://localhost')
  if(raw&&JSON.parse(raw)?.spec?.resourceAttributes?.subresource==='exec'){
   assert.equal(url.pathname,'/apis/authorization.k8s.io/v1/selfsubjectaccessreviews')
   assert.deepEqual(JSON.parse(raw).spec.resourceAttributes,{namespace:'alpha',name:'one',verb:'create',group:'',resource:'pods',subresource:'exec'})
   res.writeHead(201);res.end('{"status":{"allowed":true}}');return
  }
  if(raw&&JSON.parse(raw)?.spec?.resourceAttributes?.subresource==='log'){
   assert.equal(url.pathname,'/apis/authorization.k8s.io/v1/selfsubjectaccessreviews')
   assert.deepEqual(JSON.parse(raw).spec.resourceAttributes,{namespace:'alpha',name:'one',verb:'get',group:'',resource:'pods',subresource:'log'})
   res.writeHead(201);res.end('{"status":{"allowed":true}}');return
  }
  if(url.pathname.endsWith('/log')){
   assert.equal(url.pathname,'/api/v1/namespaces/alpha/pods/one/log')
   assert.deepEqual(Object.fromEntries(url.searchParams),{container:'main',follow:'true',timestamps:'true',tailLines:'200'})
   res.setHeader('content-type','text/plain')
   const key=actor||'standalone'
   feeds.set(key,res)
   res.on('close',()=>feeds.delete(key))
   res.write('로그-비공개');return
  }
  if(url.searchParams.get('limit')==='250'){
   assert.equal(req.method,'GET')
   assert(['/apis/metrics.k8s.io/v1beta1/namespaces/alpha/pods','/api/v1/namespaces/alpha/events','/api/v1/namespaces/alpha/pods'].includes(url.pathname))
   res.end(JSON.stringify({items:[{metadata:{name:'grafana-0',namespace:'alpha'},containers:[{usage:{cpu:'5m',memory:'1Mi'}}],message:'private'}]}))
   return
  }
  if(!url.pathname.endsWith('/configmaps')||req.method!=='POST')assert.equal(url.searchParams.get('timeout'),'12s')
  url.searchParams.delete('timeout')
  if(req.method==='POST'&&url.pathname==='/api/v1/namespaces/alpha/configmaps'){
   assert.equal(req.method,'POST')
   assert.equal(url.searchParams.get('fieldValidation'),'Strict')
   if(url.searchParams.get('dryRun')!=='All')commits++
   res.end(raw);return
  }
  paths.push([url.pathname+url.search,raw?JSON.parse(raw).spec.resourceAttributes:null])
  res.end(JSON.stringify(raw?{kind:'SelfSubjectAccessReview',apiVersion:'authorization.k8s.io/v1',status:{allowed:true}}:{kind:'List',apiVersion:'v1',items:[item]}))
 })
 const terminals=new WebSocketServer({server:cluster})
 t.after(()=>{for(const client of terminals.clients)client.terminate();terminals.close()})
 terminals.on('connection',(socket,req)=>{
  const url=new URL(req.url,'https://localhost')
  assert.equal(url.pathname,'/api/v1/namespaces/alpha/pods/one/exec')
  assert.deepEqual([...url.searchParams.getAll('command')],['/bin/sh'])
  assert.deepEqual(Object.fromEntries(url.searchParams),{container:'main',command:'/bin/sh',stdin:'true',stdout:'true',tty:'true'})
  const user=req.headers['impersonate-user']
  if(user){assert.equal(user,'ki2:terminal-lab:42');assert(req.socket.authorized);assert(!req.headers.authorization)}
  else assert.equal(req.headers.authorization,'Bearer sample')
  assert.equal(socket.protocol,'v4.channel.k8s.io')
  let ready=false
  socket.on('message',(msg,binary)=>{
   assert(binary)
   if(!ready){
    assert.equal(msg[0],4);assert.deepEqual(JSON.parse(msg.subarray(1)),{Width:80,Height:24})
    ready=true;return
   }
   assert.equal(msg[0],0)
   assert.equal(msg.subarray(1).toString(),'private-입력')
   socket.send(Buffer.from([1,65]));socket.send(Buffer.from([2,66]))
   if(user)socket.send(Buffer.from([3,67]))
  })
 })
 cluster.listen(0,'127.0.0.1');await once(cluster,'listening')
 t.after(()=>{cluster.closeAllConnections();cluster.close()})
 const server=new URL('https://127.0.0.1:'+cluster.address().port)
 const ha=process.env.KI2_HA_TEST==='1'
 const port=ha?'18101':String(18000+process.pid%20000),base='http://127.0.0.1:'+port
 const startAPI=async port=>{
  const base='http://127.0.0.1:'+port
  const child=spawn(binary,[],{env:{...process.env,PATH:'/no-node-runtime',KI2_CA:crt,KI2_API:server.origin,BIND:'127.0.0.1',PORT:port,KI2_AUDIT_FILE:join(dir,'audit')},stdio:['ignore','ignore','inherit']})
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit}})
  for(let i=0;i<100;i++){if((await fetch(base+'/healthz').catch(()=>null))?.ok)break;await pause(60)}
  assert.equal(await (await fetch(base+'/')).text(),readFileSync('web/live.html','utf8'))
  for(const [route,file] of [['/web/live.js','web/live.js'],['/web/xterm.js','node_modules/@xterm/xterm/lib/xterm.js'],['/web/xterm.css','node_modules/@xterm/xterm/css/xterm.css']]){
   const res=await fetch(base+route)
   assert.equal(res.status,200)
   assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/)
   assert.equal(res.headers.get('x-content-type-options'),'nosniff')
   assert.equal(await res.text(),readFileSync(file,'utf8'))
  }
  for(const path of ['/server/main.mjs','/web/live.html','/web/xterm.js.map','/node_modules/@xterm/xterm/package.json'])assert.equal((await fetch(base+path)).status,404)
 }
 await startAPI(port)
 if(ha)await startAPI('18102')
 const headers={Authorization:'Bearer sample','Content-Type':'application/json','X-KI2-Action':'1'}
 for(const [kind,[,,global]] of Object.entries(resources)){
  for(const ns of global?['']:['','alpha']){
   const expected=[]
   const ref=await listResources(async(path,method,body)=>{
    expected.push([path,body?.spec.resourceAttributes??null])
    return {status:200,data:body?{status:{allowed:true}}:{items:[item]}}
   },kind,ns)
   const response=await fetch(base+'/api/v1/'+kind+'?namespace='+ns,{headers})
   assert.deepEqual([response.status,await response.json()],ref,kind)
   assert.deepEqual(paths.splice(0),expected,kind)
   assert.deepEqual(await goList(binary,{server,cert,key,ca:cert},42,kind,ns),ref,kind)
   assert.deepEqual(paths.splice(0),expected,kind)
  }
 }
 // Exercise the shared SSO adapter, including checks before the credential hand-off.
 const record={id:7,userId:42,projectName:'team',clusterUuid:'capo-test',status:'create_complete'}
 let uid='current',allow=true,route,ops,contexts=0
 const makeAdapter=()=>portal({root:dir,goBinary:binary,image:'example.test/ki2@sha256:'+'1'.repeat(64),
  find:async()=>record,inspect:async()=>({uid,status:'create_complete'}),lock:(_,fn)=>fn(),
  authorize:async()=>allow,audit:async()=>{},deploy:async()=>{},
  context:async()=>{contexts++;return {server,ca:cert,cert,key,available:async()=>true}}})
 const adapter=makeAdapter()
 adapter.enqueue(record,uid)
 await adapter.tick()
 t.after(()=>adapter.close())
 adapter.register({post(path,...args){if(path.endsWith('/operations'))ops=args.at(-1)},get(path,...args){if(path.endsWith('/:resource'))route=args.at(-1)}})
 const run=id=>route({params:{id:'7',resource:'pods'},query:{namespace:'alpha'},user:{id}},
  {set(){},sendStatus:n=>n,status:n=>({json:body=>[n,body]})})
 const initial=contexts
 assert.equal(await run(43),404)
 allow=false;assert.equal(await run(42),403);allow=true
 uid='replaced';assert.equal(await run(42),409);uid='current'
 assert.equal(contexts,initial)
 assert.equal(paths.length,0)
 assert.deepEqual(await run(42),[200,{items:[{name:'one',phase:'Running'}],truncated:false}])
 assert.equal(paths.length,2)
 const studio={action:'template',resource:'deployments',namespace:'alpha'}
 const shared=async(body,sessionID='session')=>ops({sessionID,params:{id:'7'},headers:{'x-ki2-action':'1','content-type':'application/json'},user:{id:42},body},
  {set(){},sendStatus:n=>[n],status:n=>({json:data=>[n,data]})})
 assert.equal((await shared(studio,''))[0],401)
 const [status,template]=await shared(studio)
 assert.equal(status,200);assert.match(template.yaml,/kind: Deployment/)
 assert.equal((await shared({action:'audit'}))[1].items[0].action,'template')
 assert.equal((await shared({action:'audit'},'other'))[1].items.length,0)
 const go=await fetch(base+'/api/operations',{method:'POST',headers,body:JSON.stringify(studio)})
 assert.deepEqual(await go.json(),template)
 const change={action:'create',namespace:'alpha',resource:'configmaps',yaml:'apiVersion: v1\nkind: ConfigMap\nmetadata: {name: check, namespace: alpha}\ndata: {key: private-payload}'}
 const send=async(body,token='sample')=>{
  const response=await fetch(base+'/api/operations',{method:'POST',headers:{...headers,Authorization:'Bearer '+token},body:JSON.stringify(body)})
  return [response.status,await response.json()]
 }
 assert.equal((await send({action:'confirm',ticket:'old-node-ticket'}))[0],409)
 assert.equal((await send({action:'poll',id:'old-node-id'}))[0],404)
 const monitor={action:'monitor',namespace:'alpha'}
 assert.equal((await shared(monitor,''))[0],401)
 const snapshot=await shared(monitor)
 assert.equal(snapshot[0],200)
 assert.equal(snapshot[1].pods.items[0].cpu,5)
 assert.equal(snapshot[1].nodes,null)
 assert(!JSON.stringify(snapshot).includes('private'))
 assert.deepEqual(await send(monitor),snapshot)
 assert.equal((await send({...monitor,namespace:null}))[0],400)
 for(const call of [shared,send]){
  const [code,{id}]=await call({action:'log',resource:'pods',namespace:'alpha',name:'one',container:'main'})
  assert.equal(code,200);assert.match(id,/^go-log-/)
  const poll={action:'poll',id,input:''},close={action:'close',id}
  assert.equal((await call(poll,'other'))[0],404)
  assert.equal((await call(close,'other'))[0],404)
  const read=async expected=>{
   let text=''
   for(let i=0;i<60&&text!==expected;i++){
    const [status,row]=await call(poll)
    assert.equal(status,200);assert.equal(row.done,false)
    text+=Buffer.from(row.output,'base64').toString()
    if(text!==expected)await pause(15)
   }
   assert.equal(text,expected)
  }
  await read('로그-비공개')
  const key=call===shared?'ki2:terminal-lab:42':'standalone'
  feeds.get(key).write('next')
  await read('next')
  assert.equal((await call(close))[0],200)
  assert.equal((await call(poll))[0],404)
  for(let i=0;i<60&&feeds.has(key);i++)await pause(15)
  assert(!feeds.has(key))
  assert(!JSON.stringify(await call({action:'audit'})).includes('로그-비공개'))
 }
 for(const call of [shared,send]){
  const [status,{id}]=await call({action:'exec',resource:'pods',namespace:'alpha',name:'one',container:'main'})
  assert.equal(status,200);assert.match(id,/^go-exec-/)
  const poll={action:'poll',id},close={action:'close',id}
  assert.equal((await call({...poll,input:'foreign'},'other'))[0],404)
  assert.equal((await call(close,'other'))[0],404)
  let output='',done=false
  for(let i=0;i<60&&!done;i++){
   const [code,row]=await call({...poll,input:i===0?'private-입력':''})
   assert.equal(code,200);output+=Buffer.from(row.output,'base64').toString();done=row.done
   if(call===send&&output==='AB')break
   await pause(15)
  }
  assert.equal(output,'AB');assert.equal(done,call===shared)
  if(!done)assert.equal((await call(close))[0],200)
  assert.equal((await call(poll))[0],404)
  for(let i=0;i<60&&terminals.clients.size;i++)await pause(15)
  assert.equal(terminals.clients.size,0)
  assert(!JSON.stringify(await call({action:'audit'})).includes('private-입력'))
 }
 if(ha){
  const peer=makeAdapter()
  t.after(()=>peer.close())
  let second
  peer.register({get(){},post(path,...args){if(path.endsWith('/operations'))second=args.at(-1)}})
  for(const [i,handler] of [ops,second].entries()){
   // Authenticated host shim: both adapters see exactly the same test session.
   const host=http.createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk
    await handler({sessionID:'ha-session',params:{id:'7'},user:{id:42},headers:req.headers,body:JSON.parse(raw)},{
     set:(k,v)=>res.setHeader(k,v),sendStatus:n=>{res.writeHead(n);res.end('{}')},
     status:n=>({json:data=>{res.writeHead(n);res.end(JSON.stringify(data))}})
    })
   })
   host.listen(18201+i,'127.0.0.1');await once(host,'listening')
   t.after(()=>{host.closeAllConnections();host.close()})
  }
  for(const port of [18100,18200]){
   const call=async(body,cookie='')=>{
    const res=await fetch('http://127.0.0.1:'+port+'/api/operations',{method:'POST',headers:{...headers,cookie},body:JSON.stringify(body)})
    return [res.status,await res.json(),res.headers.get('set-cookie')?.split(';')[0]]
   }
   for(const action of ['log','exec']){
    const routes=new Set()
    for(let trial=0;trial<2;trial++){
     const [code,{id},cookie]=await call({action,namespace:'alpha',resource:'pods',name:'one',container:'main'})
     assert.equal(code,200);assert.match(cookie,/^KI2_ROUTE=[ab]$/);routes.add(cookie)
     const wrong=cookie.endsWith('a')?'KI2_ROUTE=b':'KI2_ROUTE=a'
     assert.equal((await call({action:'poll',id},wrong))[0],404)
     assert.equal((await call({action:'close',id},wrong))[0],404)
     let output='',done=false
     for(let i=0;i<50&&!done;i++){
      const [n,result]=await call({action:'poll',id,input:action==='exec'&&!i?'private-입력':''},cookie)
      assert.equal(n,200);done=result.done
      output+=Buffer.from(result.output,'base64').toString()
      if((action==='log'&&output)||(action==='exec'&&output==='AB'&&port===18100))break
      await pause(20)
     }
     assert.equal(output,action==='log'?'로그-비공개':'AB')
     if(!done)assert.equal((await call({action:'close',id},cookie))[0],200)
     assert.equal((await call({action:'poll',id},cookie))[0],404)
    }
    assert.equal(routes.size,2)
    console.log('PASS HAProxy',port,action,'both backends and wrong-route isolation')
   }
  }
 }
 const [a,preview]=await shared(change)
 assert.equal(a,200);assert.match(preview.ticket,/^go-/);assert.equal(commits,0)
 const ticket={action:'confirm',ticket:preview.ticket}
 assert.equal((await shared(ticket,'other'))[0],409)
 assert.equal((await shared(ticket))[0],200);assert.equal(commits,1)
 assert.equal((await shared(ticket))[0],409)
 const [ok,standalone]=await send(change)
 assert.equal(ok,200);assert.equal(commits,1)
 const confirm={action:'confirm',ticket:standalone.ticket}
 assert.equal((await send(confirm,'other'))[0],409)
 assert.equal((await send(confirm))[0],200)
 assert.equal(commits,2)
 assert.equal((await send(confirm))[0],409)
 assert(!readFileSync(join(dir,'audit'),'utf8').includes('private-payload'))
 const op=extra=>fetch(base+'/api/operations',{method:'POST',headers:{...headers,...extra},body:JSON.stringify({action:'catalog'})})
 assert.equal((await op({'X-KI2-Action':'0'})).status,403)
 assert.equal((await op({Authorization:''})).status,401)
 assert.equal((await op({})).status,200)
 const history=await (await fetch(base+'/api/operations',{method:'POST',headers,body:JSON.stringify({action:'audit'})})).json()
 assert(history.items.some(x=>x.action==='template'))
 assert(history.items.some(x=>x.action==='catalog'))
 assert(!readFileSync(join(dir,'audit'),'utf8').includes('sample'))
})