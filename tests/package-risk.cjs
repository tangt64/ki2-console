const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
 const p=await b.newPage({viewport:{width:375,height:810}})
 const html=fs.readFileSync('deploy/helm/playground-lab/tour.html')
 await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}))
 await p.goto('http://localhost/console/')
 const result=await p.evaluate(()=>{
  const el=document.createElement('details')
  const packages=Array.from({length:110},(_,i)=>({name:'lib',versionInfo:String(i),licenseDeclared:'MIT'}))
  packages.push(null,{name:'<img>',versionInfo:'7',licenseDeclared:'GPL-3.0-only',licenseConcluded:'NOASSERTION'})
  const item={package:'lib',version:'109',id:'CVE-TEST'}
  renderPackageRisk(el,packages,[item,item])
  const first=el.querySelector('p').textContent
  while(el.querySelector('button'))el.querySelector('button').click()
  const missing=document.createElement('details')
  renderPackageRisk(missing,[],undefined)
  return [first,el.querySelectorAll('p').length,el.querySelectorAll('img').length,el.querySelector('summary').textContent,missing.textContent]
 })
 assert.deepEqual(result.slice(0,3),['lib · 109 · MIT · CVE-TEST',112,0])
 assert.match(result[3],/미확인 1 · 정책 검토 1 · 취약점 이름·버전 일치 1/)
 assert.match(result[4],/보고서 없음/)
 console.log('PASS SPDX/CVE',result)
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
