// Dedicated kind lab only. Provide a single-use code on stdin.
const {chromium}=require('playwright')
;(async()=>{
const b=await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP 127.0.0.1:19895 127.0.0.1:19896']})
try{
 const c=await b.newContext({ignoreHTTPSErrors:true})
 const p=await c.newPage(),u='https://127.0.0.1:19895'
 p.setDefaultTimeout(8000)
 p.on('dialog',d=>d.accept())
 p.on('pageerror',e=>{console.error(e.message);process.exitCode=1})
 const code=require('node:fs').readFileSync(0,'utf8').trim()
 await p.goto(u);await p.fill('input[name=code]',code);await p.click('button');await p.waitForSelector('script[src="/web/start.js"]',{state:'attached',timeout:4000});await p.click('button');await p.waitForSelector('#laball',{timeout:200000})


await p.waitForTimeout(800)
const before=await p.getAttribute('#navSize','aria-expanded')
await p.click('#navSize')
if(before===await p.getAttribute('#navSize','aria-expanded'))throw Error('nav')
await p.click('#navSize')
await p.click('#finder');await p.waitForSelector('#closeFinder');await p.keyboard.type('Pods');await p.click('#closeFinder')
await p.evaluate(()=>{const e=document.querySelector('#manualOpen');for(let a=e.parentElement;a;a=a.parentElement)if(a.tagName==='DETAILS')a.open=true})
await p.click('#manualOpen');await p.fill('#guideSearch','Pod');await p.waitForSelector('#guideTitle')
console.log('PASS navigation, finder and guide')

const base=await p.locator('#sidebar button[data-mode]').allTextContents()
const seen=new Set(),fail=[],ok=[]
p.on('response',r=>{if(r.status()>=400&&r.status()!==404){console.log('HTTP',r.status(),new URL(r.url()).pathname);process.exitCode=1}})
for(let i=0;i<120;i++){
 try{
 await p.locator('#laball').click()
 const buttons=p.locator('#labcatalog div button')
 const labels=await buttons.allTextContents()
 const idx=labels.findIndex((v,k)=>!seen.has(v+'#'+labels.slice(0,k).filter(x=>x===v).length))
 if(idx<0){await p.keyboard.press('Escape');break}
 const label=labels[idx]
 seen.add(label+'#'+labels.slice(0,idx).filter(x=>x===label).length)
 await buttons.nth(idx).click()
 await p.waitForTimeout(200)
 if(label==='Pods · 실제'){
  await p.click('#practiceLaunch');await p.click('#practiceStart')
  await p.waitForFunction(()=>document.querySelector('#practiceState').textContent.includes('Running'),null,{timeout:45000})
  await p.click('#practiceLog');await p.waitForFunction(()=>document.querySelector('#practiceOutput').textContent.includes('ready: practice'))
  await p.click('#practiceStop');await p.click('#practiceDelete');await p.waitForFunction(()=>document.querySelector('#practiceState').textContent.includes('없습니다'));await p.click('#practiceClose')
 }else{
 if(!await p.locator('#labpanel').isVisible()){
  await p.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()))
  await p.click('#labrun')
 }
 const title=await p.textContent('#labpanel h2')
 if(!label.startsWith(title.trim()))throw Error('wrong title '+title)
 for(let j=0;j<(label.endsWith('실제')?4:1);j++){
 if(j===2&&!label.includes('Deployments'))await p.fill('#labpanel textarea',label.includes('Services')?'8080':'updated')
 await p.selectOption('#labpanel select',{index:j})
 await p.evaluate(()=>document.querySelector('#labpanel pre').textContent='')
 await p.click('#labpanel form button')
 await p.waitForFunction(()=>document.querySelector('#labpanel pre').textContent.length>0)
 const result=await p.textContent('#labpanel pre')
 if(!label.endsWith('실제')&&!result.includes('모의'))throw Error('simulation')
 if(/오류|실패|확인하세요|권한이|없습니다|error|failed/i.test(result))throw Error(result.slice(0,70))
 await p.waitForTimeout(700)
 if(label.endsWith('실제')){
 const r=label.split(' ')[0].toLowerCase()
 const check=await p.evaluate(async r=>{const call=async(action)=>{const resp=await fetch('/api/operations',{method:'POST',body:JSON.stringify({action,resource:r,name:'sample',namespace:'demo'})});return resp.json()};const present=(await call('list')).items.some(x=>x.name==='sample');return present?(await call('read')).yaml:''},r)
 if((j===3)!==(!check))throw Error('existence mismatch')
 if(j===2&&!check.includes(({configmaps:'updated',services:'8080',deployments:'replicas: 0'})[r]))throw Error('update mismatch')
 }
 }
 await p.click('#labpanel .plain')
 }
 ok.push(label);console.log('CHECK',label);if(i%10===0)console.log(i,label)
 }catch(e){const key=[...seen].pop();console.log('FAIL',key,e.message.slice(0,100));fail.push(key);await p.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));if(fail.length>10)break}
}
if(fail.length||base.length<79||base.some(v=>!ok.some(s=>s.startsWith(v.trim()))))process.exitCode=1
console.log('TOTAL',base.length,seen.size,ok.length,'FAIL',fail,'missing',base.filter(v=>!ok.some(s=>s.startsWith(v.trim()))))
await p.evaluate(async()=>{await fetch('/close',{method:'POST'});await fetch('/logout',{method:'POST'})})

}finally{await b.close()}
})()
