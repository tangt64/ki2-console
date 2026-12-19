// Isolated test account only. Pass its one-time code on stdin.
// KI2_TEST_ORIGIN must be the trusted HTTPS origin hosting /beta5/.
const assert=require('node:assert/strict')
const base=new URL(process.env.KI2_TEST_ORIGIN)
assert.equal(base.protocol,'https:')
assert.equal(base.href,base.origin+'/')

const {chromium}=require('playwright')
;(async()=>{
const b=await chromium.launch(process.env.CHANNEL?{channel:process.env.CHANNEL}:{})
try{
const p=await b.newPage({isMobile:true,viewport:{width:390,height:844}})
p.setDefaultTimeout(30000)
const jsErrors=[];p.on('pageerror',e=>{console.log('JS error',e.name,e.message.slice(0,100)); jsErrors.push(e.name)})
p.on('response',r=>{if(r.status()>=400||r.url().endsWith('/open'))console.log(r.status(),new URL(r.url()).pathname)})
await p.goto(base.origin+'/beta5/')
assert.equal(p.url(),base.origin+'/beta5/')
await p.fill('input[name=code]',require('fs').readFileSync(0,'utf8').trim())
await p.click('button')
await p.waitForSelector('script[src="/beta5/web/start.js"]',{state:'attached'})

const leases=new Set(),bad=[]
let closeAt=0,first=0,cleaning=0
p.on('request',r=>{
 if(r.url().endsWith('/beta5/close'))closeAt=Date.now()
 if(r.url().endsWith('/beta5/open')&&!first)first=Date.now()
})
p.on('response',async r=>{
 if(!r.url().includes('/beta5/'))return
 if(r.status()>=400)bad.push(r.status())
 if(r.status()===202 && (await r.json().catch(()=>({}))).state==='cleaning')cleaning++
})
try{
for(const delay of [0,0,3000,7700]){
 first=0;cleaning=0
 if(delay)await p.waitForTimeout(delay)
 await Promise.all([p.waitForRequest(r=>r.url().endsWith('/beta5/open')),p.click('button')])
 if(closeAt){
  console.log('restart millisecond',first-closeAt)
  assert.ok(first>closeAt&&first-closeAt<10000)
 }
 await p.waitForSelector('#labbar',{timeout:255000})
 const s=await p.evaluate(async()=>await(await fetch('/beta5/status')).json())
 console.log('lease',s.id,'state',s.state,'ms',Date.now()-first,'cleaning',cleaning)
 assert.equal(s.state,'ready')
 assert.ok(!leases.has(s.id));leases.add(s.id)
 await p.click('#practiceLaunch')
 await p.waitForFunction(()=>document.querySelector('#practiceState').textContent.includes('없습니다'))
 await p.click('#practiceStart')
 await p.waitForFunction(()=>document.querySelector('#practiceState').textContent==='Running',null,{timeout:70000})
 await p.click('#practiceLog')
 await p.waitForFunction(()=>document.querySelector('#practiceOutput').textContent.includes('ready: practice'))
 await p.click('#practiceClose')
 console.log('pod running, log OK',s.id)
 if(leases.size===4)break
 await p.click('#labend')
 await p.waitForSelector('script[src="/beta5/web/start.js"]',{state:'attached'})
}
}finally{
 await p.locator('#labbar button').filter({hasText:'로그아웃'}).click()
 await p.waitForSelector('input[name=code]')
 await p.waitForTimeout(1500)
}
console.log('HTTP errors',bad,'JS errors',jsErrors)
assert.deepEqual(bad,[])
assert.deepEqual(jsErrors,[])
console.log('PASS')
}finally{await b.close()}
})()
