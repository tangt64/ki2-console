const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
 const market=JSON.parse(fs.readFileSync('cmd/api/market.json'))
 for(const width of [1440,768,390,320]){
 const p=await browser.newPage({viewport:{width,height:800}})
 p.setDefaultTimeout(4000)
 const errors=[],actions=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname
  if(path==='/')return route.fulfill({path:'web/live.html',contentType:'text/html'})
  if(/^\/web\/[\w.-]+$/.test(path)&&fs.existsSync('.'+path))return route.fulfill({path:'.'+path})
  if(req.resourceType()==="script")return route.fulfill({contentType:"text/javascript",body:""})
  const b=req.postDataJSON?.()||{}
  let json={items:[]}
  if(b.action==='catalog')json={charts:[],market}
  if(b.action==='list'&&b.resource==='deployments')json={items:[{namespace:'flux-system',name:'source-controller'}]}
  if(b.action==='install'){actions.push(b.chart);json={ticket:b.chart,after:'ok',before:''}}
  if(b.action==='confirm'){
   if(b.ticket==='single')return route.fulfill({status:409,json:{error:'single conflict'}})
   actions.push('confirm')
   if(width===390&&actions.filter(x=>x==='confirm').length===2)return route.fulfill({status:409,json:{error:'test fail'}})
  }
  return route.fulfill({json})
 })
 await p.goto('http://console.test/')
 await p.evaluate(()=>document.querySelector('#marketOpen').click())
 const click=id=>p.locator('#'+id).click()
 try{
 await click('kitOpen')
 await p.fill('#kitForm [name=gitea]','git-auth')
 await p.fill('#kitForm [name=zot]','registry-auth')
 const layout=async id=>p.locator(id).evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,fields:[...el.querySelectorAll('input:not([disabled]),select,button')].filter(x=>x.offsetWidth).map(x=>x.offsetHeight)}))
 const kit=await layout('#kitForm')
 console.log(width,kit,await layout('.marketTools'))
 assert(kit.overflow<2)
 assert((await layout('#componentsDialog')).overflow<2)
 await p.click('#kitForm [type=submit]')
 await p.waitForFunction(()=>!document.querySelector('#marketApply').disabled)
 assert.deepEqual(actions.map(x=>x.replace(/-[a-f0-9]{12}$/, '')),['market-metrics-server','market-tekton','market-gitea','market-zot'])
 await click('marketApply')
 await p.waitForFunction(()=>/적용 완료|적용 중단/.test(document.querySelector('#marketStep').textContent))
 assert.equal(actions.length,width===390?6:8)
 if(width===390)assert.match(await p.innerText('#marketProgress'),/test fail/)
 else assert.match(await p.innerText('#marketStep'),/4 \/ 4/)
 if(width!==390){
  const scroll=await p.locator('#marketProgress').evaluate(el=>[el.scrollHeight-el.clientHeight,el.scrollTop])
  assert(scroll[0]>0&&Math.abs(scroll[1]-scroll[0])<2)
 }
 await click('componentsClose')
 await p.evaluate(()=>document.querySelector('#chartDialog').showModal())
 assert.equal((await layout('#chartForm')).overflow,0)
 const pos=await p.locator('#chartForm').evaluate(f=>[...f.querySelectorAll('input,button')].map(n=>Math.round(n.getBoundingClientRect().bottom)))
 if(width>=768)assert.equal(new Set(pos).size,1)
 await click('chartCancel')
 await p.evaluate(()=>compare({action:'install',name:'demo',chart:'single',namespace:'demo'}))
 await click('apply')
 await p.locator('#helmLog').filter({hasText:'single conflict'}).waitFor()
 await click('back')
 await p.evaluate(()=>{
   const original=window.fetch
   window.fetch=async (...args)=>{
    const b=JSON.parse(args[1]?.body||'{}')
    if(!b.helmstream)return original(...args)
    const bytes=new TextEncoder().encode(JSON.stringify([102,{log:'Helm SDK · creating resource(s)'}])+'\n')
    return new Response(new ReadableStream({start(c){
     c.enqueue(bytes.slice(0,17));c.enqueue(bytes.slice(17))
     window.finishHelmTest=()=>{c.enqueue(new TextEncoder().encode('[409,{"error":"stream conflict"}]\n'));c.close();window.fetch=original}
    }}),{headers:{'content-type':'application/x-ndjson'}})
   }
 })
 await p.evaluate(()=>compare({action:'install',name:'demo',chart:'stream',namespace:'demo'}))
 await click('apply')
 await p.locator('#helmLog').filter({hasText:'creating resource(s)'}).waitFor()
 assert(await p.locator('#apply').isDisabled())
 await p.evaluate(()=>window.finishHelmTest())
 await p.locator('#helmLog').filter({hasText:'stream conflict'}).waitFor()
 await click('back')
 assert.deepEqual(errors,[])
 }catch(e){console.log(errors,actions,await p.locator('#marketStatus,#marketProgress,#kitError').allTextContents());throw e}
 await p.close()
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
