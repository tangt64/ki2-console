// Offline lifecycle regression. No credentials or Kubernetes connection required.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const read=name=>fs.readFileSync(path.resolve(__dirname,name),'utf8')
const root='https://playground.test/'
const html=read('../../../web/live.html')
 .replace('<body ', '<body data-playground="full" data-default-namespace="demo" ')
 .replace('</body>','<script src="/web/full.js"></script><script src="/web/practice.js"></script></body>')

async function check(browser,mode){
 const page=await browser.newPage()
 const events=[],errors=[]
 let returning=false,closed=false
 page.setDefaultTimeout(9000)
 page.on('pageerror',err=>errors.push(err.message))
 await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  const name=url.pathname
  assert.equal(url.origin+'/',root)
  if(name==='/'){
   const body=!returning?html:read('start.html').replace('<html ','<html data-lease="idle" ')
   returning=true
   return route.fulfill({contentType:'text/html',body})
  }
  if(name.startsWith('/web/')){
   const file=name.slice(5)
   const src=['start.js','practice.js','full.js'].includes(file)?file:'../../../web/'+file
   return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',
    body:file.startsWith('xterm')?'':read(src)})
  }
  if(name==='/close'||name==='/logout'){
   closed=true
   events.push(name)
   return route.fulfill({json:{}})
  }
  if(closed)errors.push('late '+name)
  if(name==='/status')return route.fulfill({json:{state:'ready',id:'test',left:mode==='expire'?4:90}})
  return route.fulfill({json:{items:[]}})
 })
 try{
  await page.goto(root)
  await page.waitForSelector('#practiceLaunch')
  await page.waitForFunction(()=>document.querySelector('#labtime').textContent.includes('test'))
  await page.exposeFunction('recordAbort',()=>events.push('aborted'))
  await page.evaluate(()=>{
   const original=window.fetch
   window.fetch=(url,opts)=>{
    if(url!=='./api/pending')return original(url,opts)
    return new Promise((resolve,reject)=>{
     opts.signal.addEventListener('abort',()=>{
      window.recordAbort()
      reject(opts.signal.reason)
     },{once:true})
    })
   }
   void consoleRequest('./api/pending',{}).catch(()=>{})
   window.addEventListener('ki2-lab-stop',()=>{
    void refresh()
    void api({action:'list'}).catch(()=>{})
   })
  })
  if(mode==='end')await page.click('#labend')
  if(mode==='logout')await page.locator('#labbar button').filter({hasText:'로그아웃'}).click()
  await page.waitForSelector('html[data-lease="idle"] button:enabled')
  assert.deepEqual(errors,[])
  assert.deepEqual(events,mode==='expire'?['aborted']:mode==='end'?['aborted','/close']:['aborted','/close','/logout'])
  console.log(mode,'PASS',events)
 }finally{await page.close()}
}

;(async()=>{
 const browser=await chromium.launch(process.env.CHANNEL?{channel:process.env.CHANNEL}:{})
 try{for(const mode of ['end','logout','expire'])await check(browser,mode)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
