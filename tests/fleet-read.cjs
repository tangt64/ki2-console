const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
 const p=await b.newPage({viewport:{width:375,height:810}})
 const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
 await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
 await p.goto('http://localhost/console/')
 const x=await p.evaluate(async()=>{
   let active=0,peak=0,urls=[]
   consoleRequest=async(url,opts)=>{
    urls.push(url);peak=Math.max(peak,++active)
    await new Promise(resolve=>setTimeout(resolve,20));active--
    if(url.includes('/denied/'))return {status:403,ok:false}
    return {status:200,ok:true,json:async()=>({nodes:{status:200,items:[{ready:true}]},pods:{status:403}})}
   }
   configureFleet(['primary','prod','denied','dev','../escape','dev'])
   await document.querySelector('#fleetRefresh').onclick()
   const texts=Array.from(document.querySelectorAll('#fleetRows p'),e=>e.textContent)
   clearSessionHistory()
   return {urls,peak,texts,empty:!document.querySelector('#fleetRows').children.length}
 })
 assert.equal(x.peak,3);assert.equal(x.urls.length,4);assert.match(x.texts[0],/Nodes 1 · Pods 권한 없음/);assert.equal(x.texts[2],'조회 권한 없음');assert(x.empty)
 console.log('PASS fleet')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
