const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net')
const random=()=>require('node:crypto').randomBytes(24).toString('hex')
const root=fs.mkdtempSync(path.join(process.env.KI2_TEST_TEMP||os.tmpdir(),'ki2-layout-'))
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function run(){
 let browser,app
 try{
 const server=net.createServer()
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const port=server.address().port
 server.close()
 const origin='http://127.0.0.1:'+port
 const secret=path.join(root,'token')
 fs.writeFileSync(secret,random(),{mode:0o600})
 app=spawn(process.env.KI2_GO_BINARY_TEST,[],{env:{...process.env,PORT:String(port),BIND:'127.0.0.1',KI2_API:'https://127.0.0.1:1',KI2_AUTH_BOOTSTRAP_DIR:root,KI2_AUTH_TOKEN_FILE:secret,KI2_AUTH_PUBLIC_ORIGIN:origin,KI2_AUTH_POSTGRES_FILE:'',KI2_AUTH_MAIL_FILE:'',KI2_AUTH_PROVIDERS_FILE:'',KI2_CLUSTER_DIR:''},stdio:['ignore','ignore','inherit']})
 browser=await chromium.launch(process.env.CHANNEL?{channel:process.env.CHANNEL}:{})
 const p=await browser.newPage({viewport:{width:1440,height:900}})
 p.setDefaultTimeout(4000)
 const issues=[],seen=[]
 p.on('pageerror',e=>issues.push(['exception',e.message]))
 p.on('dialog',d=>d.dismiss())
 const state=path.join(root,'admin-setup.json')
 for(let j=0;j<100&&!fs.existsSync(state);j++)await wait(100)
 const {token}=JSON.parse(fs.readFileSync(state))
 const password=random()
 const post=async(url,form)=>{
 const res=await p.request.post(origin+url,{form,headers:{Origin:origin},maxRedirects:0})
 if(res.status()!==303)throw Error(url+' '+res.status())
 }
 await post('/setup',{token,password,confirm:password})
 await post('/login',{username:'admin',password})
 if(process.env.KI2_LAYOUT_EN==='1')await p.addInitScript(()=>localStorage.setItem('ki2.live.layout','["englishNav"]'))
 await p.goto(origin+'/console/')
 await p.waitForFunction(()=>!document.querySelector('#localUsersButton').hidden)
 await p.waitForTimeout(500)
 const menu=p.locator('#nav .nav-area button:not([hidden])')
 const names=await menu.evaluateAll(list=>list.map((el,i)=>{el.dataset.checkIndex=i;return [el.id,el.textContent.trim().slice(0,34)]}))
 console.log('menu count',names.length)
 if(names.length<10)throw Error('Missing navigation')
 if(process.env.KI2_LAYOUT_EN==='1'){
  for(const [id,label] of names)if(/[가-힣]/.test(label))issues.push(['untranslated',id,label])
 }
 for(let i=0;i<names.length;i++){
 const [id,label]=names[i]
 const item=p.locator('[data-check-index="'+i+'"]')
 let attempts=0
 const intercept=async route=>{
  const req=route.request()
  const b=req.method()==='POST'?req.postDataJSON():{resource:'pods',action:'list'}
  if(!/(^|\/)pods$/i.test(b.resource||''))return route.continue()
  if(b.action==='watch'){
   attempts++
   if(attempts===1)return route.fulfill({status:502,json:{error:'fixture outage'}})
   return route.fulfill({json:{refresh:attempts===2,cursor:'2'}})
  }
  if(b.action==='list')return route.fulfill({json:{cursor:'1',items:[{name:attempts>=2?'after-recovery':'before-outage',namespace:'default',phase:'Running'}]}})
  return route.continue()
 }
 if(label==='Pods')await p.route(/\/api\/(operations|v1\/pods)(\?.*)?$/,intercept)

 if(id==='examples')continue
 await p.setViewportSize({width:1440,height:900})
 await item.evaluate(el=>{for(let x=el.parentElement;x;x=x.parentElement)if(x.tagName==='DETAILS')x.open=true})
 await p.waitForTimeout(50)
 if(!await item.isVisible()||!await item.isEnabled()){issues.push(['unavailable',id,label,await item.evaluate(e=>e.outerHTML.slice(0,110))]);continue}
 try{await item.click({timeout:1500})}catch{issues.push(['click',id,label]);await p.keyboard.press('Escape');continue}
 await wait(110)
 if(label==='Pods'){
  await p.locator('#watchState').filter({hasText:'연결 재시도 중'}).waitFor()
  await p.getByText('after-recovery',{exact:true}).first().waitFor({timeout:11000})
  if(attempts<2||await p.getByText('before-outage',{exact:true}).count())throw Error('Pod watch recovery failed')
  console.log('watch 502 recovered',attempts)
  await p.unroute(/\/api\/(operations|v1\/pods)(\?.*)?$/,intercept)
 }
 seen.push(label||id)
 for(const width of [1440,768,390,320]){
 for(const dark of [false,true]){
 await p.evaluate(dark=>document.body.classList.toggle('dark',dark),dark)
 await p.setViewportSize({width,height:840})
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
 const overflow=await p.evaluate(()=>{
 const s=document.documentElement,modal=document.querySelector('dialog[open]')
 const errors=[]
 if(s.scrollWidth>innerWidth+2)errors.push('body+'+(s.scrollWidth-innerWidth))
 if(modal&&modal.scrollWidth>modal.clientWidth+3)errors.push(modal.id+'+'+(modal.scrollWidth-modal.clientWidth))
 return errors
 })
 if(overflow.length)issues.push([width,dark?'dark':'light',label||id,...overflow])
 }
 }
 for(let j=0;j<3&&await p.locator('dialog[open]').count();j++)await p.keyboard.press('Escape')
 }
 console.log(JSON.stringify({seen,issues}))
 if(issues.length)process.exitCode=1
 }finally{
 await browser?.close()
 if(app&&app.exitCode===null){const stopped=new Promise(r=>app.once('exit',r));app.kill();await stopped}
 fs.rmSync(root,{recursive:true,force:true})
 }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})