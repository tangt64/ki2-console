const {chromium}=require('playwright')
const net=require('node:net'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {spawn,execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const random=()=>require('node:crypto').randomBytes(20).toString('hex')
const password=random(),secondary=random(),newPass=random()
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const dir=fs.mkdtempSync(path.join(process.env.KI2_TEST_TEMP||os.tmpdir(),'ki2-mail-'))
const write=(file,data)=>{const p=path.join(dir,file);fs.writeFileSync(p,data,{mode:0o600});return p}
const inbox=[]
const smtp=net.createServer(socket=>{
 socket.write('220 localhost ready\r\n')
 let buffer='',message=null
 socket.on('data',chunk=>{
  buffer+=chunk
  while(buffer.includes('\r\n')){
   const i=buffer.indexOf('\r\n'),line=buffer.slice(0,i);buffer=buffer.slice(i+2)
   if(message!==null){
    if(line!=='.'){message.push(line);continue}
    const payload=message.slice(message.indexOf('')+1).join('')
    inbox.push(Buffer.from(payload,'base64').toString());message=null
   }else if(line==='DATA'){message=[];socket.write('354 send\r\n');continue}
   socket.write('250 ok\r\n')
  }
 })
})
const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve(s.address().port)))
async function main(){
 let app,browser
 try{
 const port=await listen(smtp)
 const sock=net.createServer(),httpPort=await listen(sock);sock.close()
 const origin='http://127.0.0.1:'+httpPort
 const args=['-c','import bcrypt,sys;sys.stdout.buffer.write(bcrypt.hashpw(sys.stdin.buffer.read(),bcrypt.gensalt()))']
 const hash=process.platform==='win32'?execFileSync('wsl.exe',['-d','Rocky-9','--','python3',...args],{input:password}):execFileSync('python3',args,{input:password})
 write('username','admin');write('passwordHash',hash)
 const config=write('profiles.json',JSON.stringify({fixture:{mode:'loopback',address:'127.0.0.1:'+port,from:'test@example.org'}}))
 const launch=state=>spawn(process.env.KI2_GO_BINARY_TEST,[],{env:{...process.env,PORT:String(httpPort),BIND:'127.0.0.1',KI2_API:'https://127.0.0.1:1',KI2_AUTH_DB_DIR:state,KI2_AUTH_SECRET_DIR:dir,KI2_AUTH_TOKEN_FILE:write('token',random()),KI2_AUTH_MAIL_FILE:config,KI2_AUTH_PUBLIC_ORIGIN:origin,KI2_AUTH_POSTGRES_FILE:'',KI2_AUTH_BOOTSTRAP_DIR:'',KI2_AUTH_PROVIDERS_FILE:'',KI2_CLUSTER_DIR:''},stdio:['ignore','ignore','inherit']})
 app=launch(dir)
 browser=await chromium.launch(process.env.CHANNEL?{channel:process.env.CHANNEL}:{})
 const p=await browser.newPage({viewport:{width:1270,height:900}})
 p.setDefaultTimeout(7000)
 p.on('pageerror',err=>console.error('page error',err.message))
 p.on('dialog',d=>d.accept())
 const login=async(page,user,pw)=>{
 await page.goto(origin+'/login')
 await page.fill('[name=username]',user);await page.fill('[name=password]',pw)
 await page.click('button[type=submit],form button')
 await page.waitForURL(origin+'/console/')
 }
 await login(p,'admin',password)
 const users=p.locator('#localUsersButton')
 await p.waitForFunction(()=>!document.getElementById('localUsersButton').hidden)
 if(!await users.isVisible())await p.getByText('클러스터 운영',{exact:true}).first().click()
 await users.click()
 await p.locator('#userMail summary').click()
 await p.selectOption('#userMail select[name=profile]','fixture')
 await p.click('#mailSave')
 await p.waitForFunction(()=>document.getElementById('mailHint').innerText.includes('저장했습니다'))
 const send=async action=>{
 await p.selectOption('#userMail select[name=operation]',action)
 if(action!=='test')await p.fill('#userMail [name=account]','demouser')
 await p.fill('#userMail [name=recipient]','demo@example.org')
 const res=p.waitForResponse(r=>r.url().endsWith('/account-mail')&&r.request().method()==='POST')
 await p.click('#userMail button[type=submit]')
 assert.equal((await res).status(),200)
 return inbox.shift()
 }
 assert.match(await send('test'),/연결 확인/)
 console.log('PASS admin browser SMTP test')
 const setup=async(body,pw)=>{
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.setDefaultTimeout(7000)
 const lines=body.split('\n')
 assert.equal(lines[1],origin+'/account-setup')
 await page.goto(lines[1])
 await page.fill('[name=token]',lines[3])
 await page.fill('[name=password]',pw);await page.fill('[name=confirm]',pw)
 await page.click('form button')
 await page.waitForURL(origin+'/login')
 await login(page,'demouser',pw)
 return page
 }
 const user=await setup(await send('invite'),secondary)
 console.log('PASS invite and mobile login')
 const resetMail=await send('reset')
 const snapshot=path.join(dir,'verified.db'),restore=path.join(dir,'restore')
 fs.mkdirSync(restore)
 const snap=(...args)=>execFileSync(process.env.PYTHON||'python',['tools/account_snapshot.py',...args])
 snap('backup',path.join(dir,'accounts.db'),snapshot)
 snap('restore',snapshot,path.join(restore,'accounts.db'))
 await setup(resetMail,newPass)
 assert.equal((await user.request.get(origin+'/console/targets',{maxRedirects:0})).status(),401)
 console.log('PASS reset, login, previous session denied')
 const stopped=new Promise(resolve=>app.once('exit',resolve))
 app.kill();await stopped
 app=launch(restore)
 for(let i=0;i<80;i++){
  if(await fetch(origin+'/login').then(r=>r.ok).catch(()=>false))break
  await sleep(100)
 }
 const other=await browser.newPage()
 await login(other,'demouser',secondary)
 const result=await other.request.post(origin+'/account-setup',{headers:{Origin:origin},form:{token:resetMail.split('\n')[3],password:newPass,confirm:newPass},maxRedirects:0})
 assert.equal(result.status(),409)
 console.log('PASS SQLite hot backup, offline restore, restored login, no token resurrection')
 }finally{
 await browser?.close()
 if(app&&app.exitCode===null){const exit=new Promise(resolve=>app.once('exit',resolve));app.kill();await exit}
 smtp.close()
 fs.rmSync(dir,{recursive:true,force:true})
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
