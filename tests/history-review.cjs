// Build deploy/helm/playground-lab/tour.html with build_tour.py first.
const {chromium}=require('playwright'), fs=require('node:fs'), assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
  for(const phase of ['history','validation']){
   const p=await browser.newPage({viewport:{width:phase==='history'?1440:375,height:812}})
   p.setDefaultTimeout(5000)
   await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
   await p.goto('http://localhost/console/')
   await p.waitForFunction(()=>typeof openJournal==='function'&&typeof generation==='number')
   await p.evaluate(phase=>{
    const orig=window.fetch
    window.fetch=async (url,o={})=>{
    const d=JSON.parse(o.body||'{}')
    if(d.action==='delete')return Response.json({ticket:'preview',before:'kind: Service',after:'',scaleRisk:'조회 권한 없음 · Pod',scaleRiskEn:'Access denied: Pod'})
     if(d.action==='audit')return Response.json({items:[{subject:'tester',name:'alpha',time:Date.now()}]})
    if(d.id==='spec-history'){
    if(d.name==='denied'&&d.input)return Response.json({},{status:403});if(!d.input)return Response.json({items:[{id:'rev1',subject:'tester',at:Date.now()}]})
    if(phase==='history'&&d.name==='slow')await new Promise(r=>window.resolveSlow=r)
    return Response.json({yaml:'metadata: {}'})
    }
    if(phase==='validation'&&d.name==='slow'&&d.action==='update')await new Promise(r=>window.resolveSlow=r)
    if(d.action==='update')return Response.json({name:d.name,before:'replicas: 1',after:'replicas: 2',ticket:'review'})
    return orig(url,o)
    }
    window.openTest=(name)=>openJournal({name,namespace:'qa',resource:'deployments'},generation)
   },phase)
   for(const en of [true,false]){
    await p.evaluate(en=>document.body.classList.toggle('englishNav',en),en)
    await p.evaluate(()=>openTest('denied'))
    await p.click('#journalRows button')
    await p.waitForFunction(()=>document.querySelector('#journalRows [role=status]').textContent.includes('qa'))
    assert.match(await p.innerText('#journalRows [role=status]'),en?/Permission denied.*qa/:/권한.*qa/)
    assert(!(await p.locator('#diff').isVisible()))
    await p.click('#journalClose')
    await p.evaluate(()=>openTest('slow'))
    await p.click('#journalRows button')
    await p.waitForFunction(()=>window.resolveSlow)
    await p.click('#journalClose')
    await p.evaluate(()=>openTest('current'))
    await p.evaluate(()=>{window.resolveSlow();delete window.resolveSlow})
    await p.waitForTimeout(150)
    assert(await p.locator('#specJournal').isVisible())
    assert((await p.innerText('#journalName')).includes('current'))
    await p.click('#journalRows button')
    await p.waitForSelector('#diff[open]')
    assert(await p.evaluate(()=>document.querySelector('#diff').scrollWidth<=document.querySelector('#diff').clientWidth+1))
    assert((await p.innerText('#target')).includes('current'))
    assert.equal(await p.innerText('#apply'),en?'Apply changes':'확인 후 적용')
    await p.click('#back')
    await p.evaluate(()=>document.querySelector('#audit').click())
    await p.waitForSelector('#trail[open]')
    await p.fill('#auditFilter','no-match')

    assert.equal(await p.innerText('#entries'),en?'No matching activity.':'일치하는 작업 기록이 없습니다.')
    await p.click('#hideAudit')
    await p.evaluate(()=>compare({action:'delete',resource:'services',namespace:'qa',name:'sample'}))
    assert.equal(await p.innerText('#riskWarning'),en?'Access denied: Pod':'조회 권한 없음 · Pod')
    assert.equal(await p.innerText('#apply'),en?'Confirm deletion':'삭제 확인')
    await p.click('#back')
   }
   await p.close()
   console.log('PASS',phase)
  }
 }finally{await browser.close()}
})()
