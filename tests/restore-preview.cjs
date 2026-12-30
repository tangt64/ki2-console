const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
 const p=await b.newPage()
 p.setDefaultTimeout(5000)
 const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
 await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
 await p.goto('http://localhost/console/')
 await p.waitForFunction(()=>typeof veleroManifest==='function')
 const result=await p.evaluate(async()=>{
  const calls=[]
  api=async body=>{
   calls.push(body.action)
   if(body.action==='audit')return {items:[{name:'one',namespace:'demo',status:200},{name:'two',namespace:'demo',status:403},{name:'three',namespace:'other',status:403}]}
   if(body.action==='read')throw Object.assign(Error(),{status:404})
   if(body.action==='cluster-preflight')return {backups:{status:200,items:[{namespace:'velero',name:'stable',phase:'Completed'}]},pods:{status:200,items:[{namespace:'demo'}]},persistentvolumeclaims:{status:403}}
   throw Error('unexpected write')
  }
  const f=document.querySelector('#veleroPlan')
  document.querySelector('#lifePage').hidden=false
  for(const [k,v] of Object.entries({operation:'Restore',source:'demo',objectName:'review',backup:'stable',destination:'lab'}))f.elements.namedItem(k).value=v
  f.onchange()
  await document.querySelector('#restorePreview').onclick()
  const out=document.querySelector('#restoreResult'),text=out.textContent
  f.dispatchEvent(new Event('input'))
  return {text,cleared:!out.textContent,calls,hasAudit:!!document.querySelector('#auditStatus')}
 })
 assert.match(result.text,/Completed/);assert.match(result.text,/demo → lab/);assert.match(result.text,/PVC · 원본 미확인/)
 assert(result.cleared);assert.deepEqual(result.calls,['cluster-preflight','read'])
 if(result.hasAudit){
  await p.evaluate(()=>document.querySelector('#audit').click())
  await p.selectOption('#auditNamespace','=demo')
  await p.selectOption('#auditStatus','=403')
  assert.equal(await p.innerText('#auditCount'),'1 / 3')
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#auditJSON')])
  assert.deepEqual(JSON.parse(fs.readFileSync(await dl.path())).map(x=>x.name),['two'])
 }
 console.log('read-only restore preview passed, filtered export:',result.hasAudit)
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
