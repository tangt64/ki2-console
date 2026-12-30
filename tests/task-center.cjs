// Build deploy/helm/playground-lab/tour.html with build_tour.py first.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const p=await browser.newPage()
  p.setDefaultTimeout(5000)
  const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
  await p.goto('http://localhost/console/')
  await p.waitForFunction(()=>typeof openTasks==='function'&&typeof generation==='number')
  await p.evaluate(()=>{
   const orig=window.fetch
   window.job={ID:'test',State:'running',Started:Date.now(),Done:0,StopRequested:false,Releases:['update · deployments · qa/web']}
   window.fetch=async(u,o={})=>{
    const body=JSON.parse(o.body||'{}')
    if(body.action!=='helmtasks')return orig(u,o)
    const {op}=JSON.parse(body.input)
    if(op==='stop'){job.StopRequested=true;return Response.json({ok:true})}
    return Response.json(op==='list'?{items:[job]}:{lines:[]})
   }
  })
  for(const en of [false,true]){
   await p.setViewportSize({width:en?375:1440,height:850})
   await p.evaluate(en=>{
    document.body.classList.toggle('englishNav',en)
    Object.assign(job,{State:'running',Done:0,StopRequested:false,Releases:['update · deployments · qa/web']})
    openTasks(true)
   },en)
   await p.click('#taskStop')
   await p.waitForFunction(()=>document.querySelector('#taskStop').disabled&&document.querySelector('#taskOutcome').textContent)
   await p.evaluate(()=>pollTasks())
   assert(await p.isDisabled('#taskStop'))
   for(const state of ['stopped','failed','interrupted','partial']){
    await p.evaluate(async state=>{
     job.State=state
     if(state==='partial')Object.assign(job,{Done:1,Releases:['CVE · qa · demo']})
     await pollTasks()
    },state)
    const msg=await p.innerText('#taskOutcome')
    console.log(state,msg)
    assert(msg.length>0)
    assert.equal(/[가-힣]/.test(msg),!en)
    assert(await p.isHidden('#taskStop'))
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
   }
   assert.match(await p.innerText('#taskStages'),en?/Attempted/:/조회 시도/)
   await p.evaluate(async()=>{
    Object.assign(job,{State:'running',Done:1,StopRequested:false,Releases:['qa/one','qa/two','qa/three']})
    await pollTasks()
   })
   await p.click('#taskStop')
   await p.waitForFunction(()=>document.querySelector('#taskStop').disabled&&document.querySelector('#taskOutcome').textContent)
   assert.match(await p.innerText('#taskOutcome'),en?/current one/:/현재 항목/)
   await p.evaluate(async()=>{
    Object.assign(job,{State:'stopped',Done:2})
    await pollTasks()
   })
   assert.match(await p.innerText('#taskOutcome'),en?/Completed steps are retained/:/완료한 항목은 유지/)
   assert.match(await p.innerText('#taskStages'),en?/Completed · qa\/two/:/완료 · qa\/two/)
   await p.click('#taskClose')
  }
  await p.evaluate(()=>{
   const orig=window.fetch
   window.fetch=async(u,o={})=>{
    const body=JSON.parse(o.body||'{}')
    if(body.action==='audit')return Response.json({items:[{subject:'previous-user',time:Date.now()}]})
    if(body.action==='helmtasks'&&JSON.parse(body.input).op==='logs'){
     await new Promise(resolve=>window.finishLog=resolve)
     return Response.json({lines:['old log']})
    }
    if(body.action==='expire')return Response.json({},{status:401})
    return orig(u,o)
   }
   openTasks(true)
  })
  await p.waitForFunction(()=>!!window.finishLog)
  await p.evaluate(()=>document.querySelector('#audit').click())
  await p.waitForSelector('#trail[open]')
  assert.match(await p.innerText('#entries'),/previous-user/)
  await p.evaluate(async()=>{
   try{await api({action:'expire'},undefined,{silentProbe:true})}catch(e){if(e.status!==401)throw e}
   window.finishLog()
  })
  await p.waitForSelector('#sessionResume')
  await p.waitForTimeout(100)
  assert(await p.evaluate(()=>!$('#trail').open&&!$('#auditCSV').onclick&&!$('#auditJSON').onclick&&
   !$('#entries').textContent&&!$('#taskLog').textContent&&!$('#taskRows').textContent&&!taskAvailable))
  console.log('PASS task center and expired session')
 }finally{await browser.close()}
})()
