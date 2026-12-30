// Run after deploy/helm/playground-lab/build_tour.py, in an isolated browser context.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const p=await browser.newPage()
  p.setDefaultTimeout(5000)
  const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
  await p.goto('http://localhost/console/')
  await p.waitForFunction(()=>typeof loadPersonal==='function'&&typeof generation==='number')
  for(const width of [1440,375]){
   await p.setViewportSize({width,height:810})
   const result=await p.evaluate(async en=>{
    document.body.classList.toggle('englishNav',en);applyNavigation()
    const ref={resource:'pods',namespace:'qa',name:'test-'+'a'.repeat(150),yaml:'SHOULD_NOT_PERSIST'}
    localStorage.clear()
    loadPersonal('alice','one')
    rememberRecent(ref)
    rememberRecent({...ref,resource:'secret-metadata'})
    rememberRecent({...ref,resource:'secrets'})
    starControl(ref).click()
    await new Promise(r=>setTimeout(r,30))
    preferences.menus.push('pods');preferences.hidden.push('노드');savePersonal();applyPersonal()
    const own=localStorage.getItem(prefKey)
    drawPersonal();$('#personal').showModal()
    const clean=()=>!preferences.pins.length&&!preferences.recent.length&&!preferences.hidden.length&&!preferences.menus.length&&!menus.get('pods').item.classList.contains('pref-hidden')&&!$('#personal').open&&!$('#personalBody').textContent
    loadPersonal('bob','one');const user=clean()
    loadPersonal('alice','one')
    loadPersonal('alice','two');const cluster=clean()
    localStorage.setItem(prefKey,'{')
    loadPersonal('alice','one')
    loadPersonal('alice','two');const broken=clean()
    loadPersonal('alice','one')
    const recovered=preferences.pins.length===1&&preferences.recent.length===1&&preferences.hidden.includes('노드')&&menus.get('pods').item.classList.contains('pref-hidden')
    loadPersonal('','');const empty=clean()
    loadPersonal('alice','one')
    drawPersonal();$('#personal').showModal()
    return {user,cluster,broken,recovered,empty,minimal:!own.includes('SHOULD_NOT_PERSIST')&&!own.includes('secret')}
   },width===375)
   console.log(width,result)
   assert(Object.values(result).every(Boolean))
   assert(await p.evaluate(()=>document.querySelector('#personal').scrollWidth<=document.querySelector('#personal').clientWidth+1))
   await p.reload()
   await p.waitForFunction(()=>typeof loadPersonal==='function'&&typeof generation==='number')
   await p.evaluate(en=>{
    document.body.classList.toggle('englishNav',en);applyNavigation()
    loadPersonal('alice','one')
    drawPersonal();$('#personal').showModal()
   },width===375)
   assert.equal(await p.innerText('#personal h2'),width===375?'My workspace':'내 작업 공간')
   assert(await p.evaluate(()=>preferences.pins.length===1&&preferences.recent.length===1))
   await p.click('#personalBody > button')
   assert(await p.evaluate(()=>!preferences.pins.length&&!preferences.recent.length))
   await p.click('#personalClose')
  }
  console.log('PASS workspace')
 }finally{await browser.close()}
})()
