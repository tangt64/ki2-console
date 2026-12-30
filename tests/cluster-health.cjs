// Build deploy/helm/playground-lab/tour.html first. Exercise the real renderer with synthetic inputs.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
  const p=await browser.newPage()
  const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
  await p.goto('http://localhost/console/')
  await p.waitForFunction(()=>typeof clusterHealth==='function'&&typeof generation==='number')
  for(const en of [false,true]){
   const results=await p.evaluate(en=>{
    document.body.classList.toggle('englishNav',en)
    const ok=(...items)=>({status:200,items})
    const base={
     nodes:ok({ready:true,name:'n1'}),
     pods:ok({namespace:'kube-system',name:'dns',phase:'Running',ready:true,dns:true},{namespace:'test',name:'app',privileged:false}),
     persistentvolumes:ok(),persistentvolumeclaims:ok(),
     apiCertificate:{status:200,days:30,expires:'2027-01-20T00:00:00Z'},
     ingressTLS:{status:200,total:0,unknown:0,warning:0}
    }
    const cases=[
     d=>{},d=>d.nodes.items[0].readyKnown=false,d=>d.nodes.items[0].ready=false,
     d=>d.pods.items[0].readyKnown=false,d=>d.pods.items[1].privileged=true,
     d=>delete d.ingressTLS,d=>d.ingressTLS.warning=-1,d=>d.apiCertificate.days=29,
     d=>delete d.apiCertificate.expires,d=>d.pods={status:403},
     d=>{d.nodes.partial=true;d.nodes.items[0].ready=false},
     d=>d.ingressTLS={status:200,total:2,unknown:1,warning:0,certificateStatus:403},
     d=>d.persistentvolumeclaims=ok({phase:'Unknown'}),d=>d.ingressTLS={status:200,total:2,warning:1,unknown:0},
     d=>d.ingressTLS={status:200,total:1,warning:0,unknown:0}
    ]
    return cases.map(mutate=>{
     const data=structuredClone(base);mutate(data)
     renderLifecycle(data)
     return {...clusterHealth(data),text:document.querySelector('#lifeChecks section').textContent}
    })
   },en)
   assert.deepEqual(results.map(r=>r.score),[100,null,80,null,80,null,null,80,null,null,null,null,null,92,100])
   assert.equal(results[3].checks[5].ratio,1)
   assert(results[10].text.includes('n1'))
   assert(!results[14].checks[7].advice)
   for(const r of results){
    assert(!/NaN|undefined|0\/0/.test(r.text))
    assert.equal(/[가-힣]/.test(r.text),!en)
   }
   console.log('health checks',en?'en':'ko',results.length)
  }
 }finally{await browser.close()}
})()
