const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
 for(const width of [375,1440]){
  const p=await b.newPage({viewport:{width,height:800}})
  p.setDefaultTimeout(4000)
  await p.route('**/*',r=>r.request().method()==='POST'?r.fulfill({json:{rows:[],activity:{active:2,pending:1,hour:500,hours:[[500,'sent',2],[450,'sent',3]]}}}):r.fulfill({contentType:'text/html',body:fs.readFileSync('deploy/helm/playground-lab/admin.html')}))
  await p.goto('http://localhost/admin')
  await p.waitForSelector('#usage b')
  assert.equal(await p.locator('#usage b').nth(3).innerText(),'2')
  await p.selectOption('#windowHours','168')
  assert.equal(await p.locator('#usage b').nth(3).innerText(),'5')
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await p.evaluate(()=>exit())
  assert.equal(await p.locator('#usage').innerText(),'')
  console.log('admin stats, logout, width',width,'passed')
  await p.close()
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
