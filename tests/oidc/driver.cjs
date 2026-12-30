const {chromium}=require("playwright")
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 try{
 const p=await b.newPage({ignoreHTTPSErrors:true})
 p.setDefaultTimeout(7000)
 let result
 await p.route('**/*',r=>{
 const u=new URL(r.request().url())
 if(u.origin==='https://console.invalid'){result=u.href;return r.fulfill({body:'test'})}
 return u.origin==='https://127.0.0.1:18898'?r.continue():r.abort()
 })
 await p.goto(require('fs').readFileSync(0,'utf8'))
 await p.fill('[name=login]','fixture-user')
 await p.fill('[name=password]','fixture-password')
 await p.locator('form button').first().click()
 await p.waitForLoadState('domcontentloaded')
 if(!result)await p.locator('form button[type=submit],form button:not([type])').last().click()
 await p.waitForURL('https://console.invalid/oidc/callback**')
 process.stdout.write(result)
 }finally{await b.close()}
})().catch(e=>{console.error(e.name);process.exitCode=1})
