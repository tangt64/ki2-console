import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import https from 'node:https'
import http from 'node:http'
import {WebSocket,WebSocketServer} from 'ws'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {setTimeout as pause} from 'node:timers/promises'
import {resources,listResources} from '../server/kube.mjs'
import {portal} from '../plugins/portal.mjs'
import {goList} from '../plugins/go-list.mjs'
const binary=process.env.KI2_GO_BINARY_TEST
test('Go 독립 서버와 터미널랩 경로가 기본 19종 자원 계약을 유지한다',{skip:!binary,timeout:60000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'ki2-test-'))
 const cleanup=[()=>rmSync(dir,{recursive:true,force:true})]
 t.after(async()=>{
  const failures=[]
  for(const close of cleanup.reverse()){
   try{await close()}catch(error){failures.push(error)}
  }
  if(failures.length)throw new AggregateError(failures,'Compatibility test cleanup failed')
 })
 const crt=join(dir,'crt'),keyFile=join(dir,'key')
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyFile,'-out',crt,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'})
 const cert=readFileSync(crt),key=readFileSync(keyFile)
 const item={metadata:{name:'one',namespace:'alpha'},data:{key:'private'},spec:{replicas:3,clusterIP:'None',policyTypes:['Ingress','Egress'],schedule:'0 * * * *'},status:{readyReplicas:2,phase:'Running',hard:{pods:3},numberReady:3,desiredNumberScheduled:5,conditions:[{type:'Complete',status:'True'},{type:'Ready',status:'True'}]},provisioner:'test'}
 await assert.rejects(goList(binary+'/unavailable',{server:new URL('https://localhost'),cert,key,ca:cert},42,'pods',''))
 assert.deepEqual(await goList(binary,{},42,'pods',['a','b']),[400,{error:'namespace'}])
 let commits=0,inventoryDown=false
 const paths=[]
 const index='apiVersion: v1\nentries:\n  settings:\n    - version: 1.2.3\n'
 const indexDigest='sha256:'+createHash('sha256').update(index).digest('hex')
 for(const [name,value] of [['KI2_FLUX_SOURCE_NAMESPACE','gitops'],['KI2_FLUX_SOURCE_SERVICE','charts-api']]){
  const old=process.env[name]
  cleanup.push(()=>{if(old===undefined)delete process.env[name];else process.env[name]=old})
  process.env[name]=value
 }
 const llmKey=join(dir,'llm-key')
 writeFileSync(llmKey,'compat-provider-key\n',{mode:0o600})
 const pendingLLM=[]
 const llm=http.createServer(async(req,res)=>{
  let raw=''
  for await(const part of req)raw+=part
  assert.equal(req.headers.authorization,'Bearer compat-provider-key')
  assert.equal(req.url,'/v1/chat/completions')
  assert.equal(JSON.parse(raw).model,'compat-model')
  pendingLLM.push(()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'compat answer'}}]}))})
 })
 llm.listen(0,'127.0.0.1');await once(llm,'listening')
 cleanup.push(()=>{llm.closeAllConnections();llm.close()})
 for(const [name,value] of [['KI2_DIAGNOSIS_LLM_URL','http://127.0.0.1:'+llm.address().port+'/v1/chat/completions'],['KI2_DIAGNOSIS_LLM_MODEL','compat-model'],['KI2_DIAGNOSIS_LLM_API_KEY_FILE',llmKey]]){
  const old=process.env[name]
  cleanup.push(()=>{if(old===undefined)delete process.env[name];else process.env[name]=old})
  process.env[name]=value
 }
 const feeds=new Map()
 const cluster=https.createServer({cert,key,ca:cert,requestCert:true,rejectUnauthorized:false},async(req,res)=>{
  const actor=req.headers['impersonate-user']
  if(actor){assert(req.socket.authorized);assert.equal(actor,'ki2:terminal-lab:42');assert(!req.headers.authorization)}
  else assert.equal(req.headers.authorization,'Bearer sample')
  res.setHeader('content-type','application/json')
  let raw='';for await(const part of req)raw+=part
  const url=new URL(req.url,'https://localhost')

  if(url.pathname==='/apis/authorization.k8s.io/v1/selfsubjectrulesreviews'){
   assert.deepEqual(JSON.parse(raw).spec,{namespace:'alpha'})
   res.writeHead(201)
   res.end(JSON.stringify({status:{resourceRules:[{apiGroups:[''],resources:['pods/log'],verbs:['get'],resourceNames:['one']}],incomplete:false}}))
   return
  }
  if(url.pathname==='/api/v1/namespaces/alpha/pods/one'){
   res.end(JSON.stringify({metadata:{name:'one',namespace:'alpha',uid:'pod-one',resourceVersion:'12'},spec:{containers:[{name:'main'}]}}))
   return
  }
  if(url.pathname==='/apis/batch/v1/namespaces/alpha/jobs/restore'){
   res.end(JSON.stringify({metadata:{name:'restore',namespace:'alpha',uid:'job-one',resourceVersion:'16'}}))
   return
  }
  if(inventoryDown&&url.pathname==='/apis/authorization.k8s.io/v1/selfsubjectaccessreviews'){res.writeHead(503);res.end();return}
  if(url.pathname==='/apis/authorization.k8s.io/v1/selfsubjectaccessreviews'&&!url.searchParams.has('timeout')&&JSON.parse(raw).spec?.resourceAttributes?.verb==='list'){
   assert.deepEqual(JSON.parse(raw).spec.resourceAttributes,{group:'',resource:'pods',verb:'list',namespace:'alpha'})
   res.writeHead(201)
   res.end(JSON.stringify({status:{allowed:true}}))
   return
  }
  if(url.pathname==='/api/v1/namespaces/alpha/pods'&&url.searchParams.get('labelSelector')==='batch.kubernetes.io/controller-uid=job-one'){
   const owner={apiVersion:'batch/v1',kind:'Job',name:'restore',uid:'job-one',controller:true}
   res.end(JSON.stringify({items:[{metadata:{name:'job-pod',namespace:'alpha',ownerReferences:[owner]},status:{phase:'Succeeded'}}]}))
   return
  }
  if(url.pathname==='/apis/snapshot.storage.k8s.io/v1'){
   res.end(JSON.stringify({groupVersion:'snapshot.storage.k8s.io/v1',resources:[{name:'volumesnapshots',kind:'VolumeSnapshot',namespaced:true,verbs:['get','list']}]}))
   return
  }
  if(url.pathname==='/apis/snapshot.storage.k8s.io/v1/namespaces/alpha/volumesnapshots/disk'){
   res.end(JSON.stringify({metadata:{name:'disk',namespace:'alpha',uid:'vs-one',resourceVersion:'17'},spec:{source:{persistentVolumeClaimName:'source'}},status:{readyToUse:true,restoreSize:'2Gi'}}))
   return
  }
  if(url.pathname==='/api/v1/namespaces/alpha/persistentvolumeclaims/source'){
   res.end(JSON.stringify({metadata:{name:'source',namespace:'alpha',uid:'pvc-one',resourceVersion:'9'},spec:{storageClassName:'csi-test',volumeMode:'Filesystem'}}))
   return
  }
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
  if(url.pathname==='/apis/source.toolkit.fluxcd.io/v1'){
   res.end(JSON.stringify({groupVersion:'source.toolkit.fluxcd.io/v1',resources:[{name:'helmrepositories',kind:'HelmRepository',namespaced:true,verbs:['list']}]}))
   return
  }
  if(url.pathname==='/apis/source.toolkit.fluxcd.io/v1/namespaces/alpha/helmrepositories/settings'){
   res.end(JSON.stringify({metadata:{name:'settings',namespace:'alpha',uid:'repo',resourceVersion:'7'},status:{artifact:{path:'helmrepository/alpha/settings/index.yaml',digest:indexDigest}}}))
   return
  }
  if(url.pathname==='/api/v1/namespaces/gitops/services/http:charts-api:http/proxy/helmrepository/alpha/settings/index.yaml'){
   assert.equal(actor,'ki2:terminal-lab:42')
   res.end(index)
   return
  }
  if(url.searchParams.get('limit')==='250'){
   assert.equal(req.method,'GET')
   if(url.searchParams.has('fieldSelector')){
    assert.equal(url.pathname,'/api/v1/namespaces/alpha/events')
    assert.equal(url.searchParams.get('fieldSelector'),'involvedObject.uid=pod-one')
   }
   assert(['/apis/metrics.k8s.io/v1beta1/namespaces/alpha/pods','/api/v1/namespaces/alpha/events','/api/v1/namespaces/alpha/pods'].includes(url.pathname))
   res.end(JSON.stringify({items:[{metadata:{name:'grafana-0',namespace:'alpha'},containers:[{usage:{cpu:'5m',memory:'1Mi'}}],message:'private'}]}))
   return
  }
  if(!url.pathname.endsWith('/configmaps')||req.method!=='POST')assert.equal(url.searchParams.get('timeout'),'12s',req.method+' '+url.pathname+url.search)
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
 cleanup.push(()=>{for(const client of terminals.clients)client.terminate();terminals.close()})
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
 cleanup.push(()=>{cluster.closeAllConnections();cluster.close()})
 const server=new URL('https://127.0.0.1:'+cluster.address().port)
 const ha=process.env.KI2_HA_TEST==='1'
 const port=ha?'18101':String(18000+process.pid%20000),base='http://127.0.0.1:'+port
 const startAPI=async port=>{
  const base='http://127.0.0.1:'+port
  const child=spawn(binary,[],{env:{...process.env,PATH:'/no-node-runtime',KI2_CA:crt,KI2_API:server.origin,BIND:'127.0.0.1',PORT:port,KI2_AUDIT_FILE:join(dir,'audit')},stdio:['ignore','ignore','inherit']})
  cleanup.push(async()=>{if(child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit}})
  for(let i=0;i<100;i++){if((await fetch(base+'/healthz').catch(()=>null))?.ok)break;await pause(60)}
  assert.deepEqual(await (await fetch(base+'/healthz')).json(),{mode:'live'})
  assert.equal((await fetch(base+'/api/v1/pods?namespace=default')).status,401)
  assert.equal(await (await fetch(base+'/')).text(),readFileSync('web/live.html','utf8'))
  for(const path of ['/web/console.js','/prototype/index.html','/.git/config'])assert.equal((await fetch(base+path)).status,404)
  for(const [route,file] of [['/web/live.js','web/live.js'],['/web/xterm.js','node_modules/@xterm/xterm/lib/xterm.js'],['/web/xterm.css','node_modules/@xterm/xterm/css/xterm.css'],['/web/yaml-editor.js','web/yaml-editor.js'],['/web/yaml-editor.css','web/yaml-editor.css'],['/web/vnc.js','web/vnc.js'],['/web/novnc/core/rfb.js','node_modules/@novnc/novnc/core/rfb.js']]){
   const res=await fetch(base+route)
   assert.equal(res.status,200)
   assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/)
   assert.equal(res.headers.get('x-content-type-options'),'nosniff')
   assert.equal(await res.text(),readFileSync(file,'utf8'))
  }
  for(const path of ['/server/main.mjs','/web/live.html','/web/xterm.js.map','/node_modules/@xterm/xterm/package.json'])assert.equal((await fetch(base+path)).status,404)
 }
 await startAPI(port)
 if(ha){
  await startAPI('18102')
  const prefix='/api/magnum/clusters/1/ki2/'
  const existing='existing-portal',go='go-console'
  const writes=[]
  const app=http.createServer(async(request,response)=>{
   let body=''
   for await(const chunk of request)body+=chunk
   if(body)writes.push(body)
   response.end(existing)
  })
  const wsServer=new WebSocketServer({server:app})
  wsServer.on('connection',socket=>socket.on('message',message=>socket.send('legacy:'+message.toString())))
  cleanup.push(()=>{for(const socket of wsServer.clients)socket.terminate();wsServer.close();app.closeAllConnections();app.close()})
  app.listen(18301,'127.0.0.1');await once(app,'listening')
  const legacySocket=new WebSocket('ws://127.0.0.1:18300'+prefix+'api/v1/pods')
  cleanup.push(()=>legacySocket.terminate())
  await once(legacySocket,'open')
  const echo=async value=>{
   const received=once(legacySocket,'message')
   legacySocket.send(value)
   assert.equal((await received)[0].toString(),'legacy:'+value)
  }
  await echo('before-routes')
  const cases=[
   [prefix,{},go],
   ...['live.js','xterm.js','xterm.css','yaml-editor.js','yaml-editor.css','vnc.js','novnc/core/rfb.js'].map(name=>[prefix+'web/'+name,{},go]),
   [prefix+'api/v1/pods?namespace=kube-system',{},go],
   [prefix+'api/operations',{method:'POST',headers:{'X-KI2-Client':'v0.2.0-beta.1'}},go],
   [prefix+'api/operations',{method:'POST',headers:{'X-KI2-Client':'v0.2.0-beta.1-monitor'}},'monitor-console'],
   [prefix+'api/operations',{method:'POST',headers:[['X-KI2-Client','v0.2.0-beta.1-monitor'],['X-KI2-Client','old']]},existing],
   [prefix+'api/operations',{method:'POST'},existing],
   [prefix+'api/operations',{method:'POST',headers:{'X-KI2-Client':'v0.2.0-alpha.5'}},existing],
   [prefix+'api/operations',{method:'POST',headers:[['X-KI2-Client','v0.2.0-beta.1'],['X-KI2-Client','old']]},existing],
   [prefix+'api/v1/pods',{method:'DELETE'},existing],
   [prefix+'api/v1/pods',{method:'PATCH'},existing],
   [prefix+'unrelated',{},existing],
   ['/api/magnum/clusters/10/ki2/',{},existing],
   ['/api/magnum/clusters/2/ki2/web/yaml-editor.js',{},existing],
  ]
  for(const [path,init,expected] of cases){
   const response=await fetch('http://127.0.0.1:18300'+path,init)
   assert.equal(await response.text(),expected,path+' '+(init.method||'GET'))
  }
  const write=await fetch('http://127.0.0.1:18300'+prefix+'api/operations',{method:'POST',body:'existing-write'})
  assert.equal(await write.text(),existing)
  assert.deepEqual(writes,['existing-write'])
  await echo('after-routes')
  console.log('PASS HAProxy scoped console, legacy write body and continuous WebSocket')
 }
 const headers={Authorization:'Bearer sample','Content-Type':'application/json','X-KI2-Action':'1'}
 for(const [kind,[,,global]] of Object.entries(resources)){
  for(const ns of global?['']:['','alpha']){
   const expected=[]
   const ref=await listResources(async(path,method,body)=>{
    expected.push([path,body?.spec.resourceAttributes??null])
    return {status:200,data:body?{status:{allowed:true}}:{items:[item]}}
   },kind,ns)
   // Go exposes network details in addition to the original listing contract.
   if(kind==='pods')Object.assign(ref[1].items[0],{addresses:[],hostname:'one'})
   if(kind==='services')Object.assign(ref[1].items[0],{addresses:[],dns:'one.alpha',serviceType:'Headless',ports:null})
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
 cleanup.push(()=>adapter.close())
 const editorRoutes=new Map()
 adapter.register({
  post(path,...args){if(path.endsWith('/operations'))ops=args.at(-1)},
  get(path,...args){
   if(path.endsWith('/:resource'))route=args.at(-1)
   if(path.includes('/web/yaml-editor.')||path.endsWith('/web/vnc.js')||path.endsWith('/web/novnc/core/rfb.js'))editorRoutes.set(path.split('/').at(-1),args.at(-1))
  },
 })
 for(const [name,type,source] of [['yaml-editor.js','js'],['yaml-editor.css','css'],['vnc.js','js'],['rfb.js','js','node_modules/@novnc/novnc/core/rfb.js']]){
  const serve=editorRoutes.get(name)
  assert.equal(typeof serve,'function')
  const get=id=>serve({params:{id:'7'},user:{id}},{
   set(){},sendStatus:status=>status,type:value=>({send:payload=>[value,payload]}),
  })
  assert.equal(await get(43),404)
  allow=false
  assert.equal(await get(42),403)
  allow=true
  const [mime,bytes]=await get(42)
  assert.equal(mime,type)
  assert.deepEqual(bytes,readFileSync(source||'web/'+name))
 }
 const run=id=>route({params:{id:'7',resource:'pods'},query:{namespace:'alpha'},user:{id}},
  {set(){},sendStatus:n=>n,status:n=>({json:body=>[n,body]})})
 const initial=contexts
 assert.equal(await run(43),404)
 allow=false;assert.equal(await run(42),403);allow=true
 uid='replaced';assert.equal(await run(42),409);uid='current'
 assert.equal(contexts,initial)
 assert.equal(paths.length,0)
 assert.deepEqual(await run(42),[200,{items:[{name:'one',phase:'Running',addresses:[],hostname:'one'}],truncated:false}])
 assert.equal(paths.length,2)
 inventoryDown=true
 assert.deepEqual(await run(42),[503,{error:'authorization review unavailable'}])
 inventoryDown=false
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

 for(const call of [shared,send]){
  const [rulesCode,rules]=await call({action:'namespacerules',namespace:'alpha'})
  assert.equal(rulesCode,200)
  assert.deepEqual(rules,{namespace:'alpha',items:[{groups:[''],resources:['pods/log'],verbs:['get'],names:['one']}],incomplete:false})
  const [podCode,pod]=await call({action:'read',resource:'pods',namespace:'alpha',name:'one',id:'stream-access'})
  assert.equal(podCode,200)
  assert.deepEqual(pod.containers,['main'])
  assert.deepEqual(pod.streamAccess,{log:200,exec:200})
  const [jobCode,job]=await call({action:'runpods',resource:'jobs',namespace:'alpha',name:'restore'})
  assert.equal(jobCode,200)
  assert.deepEqual(job.items,[{name:'job-pod',phase:'Succeeded'}])
  const [snapshotCode,volume]=await call({action:'read',resource:'snapshot.storage.k8s.io/v1/volumesnapshots',namespace:'alpha',name:'disk',id:'snapshot-restore'})
  assert.equal(snapshotCode,200)
  assert.deepEqual(volume.snapshot,{class:'csi-test',volumeMode:'Filesystem',size:'2Gi',ready:true})
 }
 assert.equal((await shared({action:'confirm',ticket:'old-node-ticket'}))[0],409)
 assert.equal((await shared({action:'poll',id:'old-node-id'}))[0],404)
 assert.equal((await shared({action:'not-an-operation'}))[0],400)
 const [flowsStatus,flows]=await shared({action:'topologyflows',namespace:'alpha'})
 assert.equal(flowsStatus,200)
 assert.deepEqual(flows,{connected:false,flows:[]})
 assert.equal((await send({action:'confirm',ticket:'old-node-ticket'}))[0],409)
 assert.equal((await send({action:'poll',id:'old-node-id'}))[0],404)
 const monitor={action:'monitor',namespace:'alpha'}
 assert.equal((await shared(monitor,''))[0],401)
 const snapshot=await shared(monitor)
 assert.equal(snapshot[0],200)
 assert.equal(snapshot[1].pods.items[0].cpu,5)
 assert.equal(snapshot[1].nodes,null)
 assert.equal(snapshot[1].diagnosisLLM,true)
 assert(!JSON.stringify(snapshot).includes('private'))
 assert.deepEqual(await send(monitor),snapshot)
 const llmRequest={action:'diagnose-pod',resource:'pods',namespace:'alpha',name:'one',input:'진단해 주세요'}
 const calls=[shared(llmRequest),shared(llmRequest)]
 try{
  for(let i=0;i<100&&pendingLLM.length!==2;i++)await pause(20)
  assert.equal(pendingLLM.length,2)
  assert.equal((await shared(llmRequest))[0],429)
  const promptList=await Promise.race([shared({action:'namespacerules',namespace:'alpha'}),pause(1500).then(()=>[504])])
  assert.equal(promptList[0],200,'LLM must not block the shared worker')
 }finally{for(const respond of pendingLLM.splice(0))respond()}
 for(const value of await Promise.all(calls))assert.deepEqual(value,[200,{answer:'compat answer'}])
 const [indexStatus,indexBody]=await shared({action:'repositorycharts',resource:'source.toolkit.fluxcd.io/v1/helmrepositories',namespace:'alpha',name:'settings',input:'settings'})
 assert.equal(indexStatus,200)
 assert.deepEqual(indexBody.items,[{name:'settings',versions:['1.2.3']}])
 const [detailStatus]=await shared({...monitor,eventuid:'pod-one'})
 assert.equal(detailStatus,200)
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
  cleanup.push(()=>peer.close())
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
   cleanup.push(()=>{host.closeAllConnections();host.close()})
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