// Run the actual start-page script with a deterministic clock and no network.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const script=fs.readFileSync(require.resolve('./start.js'),'utf8')

async function exercise(replies) {
 const button={},message={},calls=[],delays=[]
 let now=0,next,ready=false
 vm.runInNewContext(script,{
  document:{documentElement:{dataset:{lease:'idle'}},querySelector:s=>s==='button'?button:message},
  Date:{now:()=>now},location:{reload:()=>{ready=true}},
  setTimeout(fn,ms){assert.ok(!next);next=fn;delays.push(ms);now+=ms},
  async fetch(path,{method}){
   calls.push([path,method])
   const result=replies.shift()
   assert.ok(result)
   return typeof result==='number'?{status:result,ok:false}:{ok:true,json:async()=>({state:result})}
  }
 })
 assert.equal(button.disabled,false)
 button.onclick()
 for(let i=0;i<40;i++){
  await new Promise(r=>setImmediate(r))
  if(!next)break
  assert.equal(button.disabled,true)
  const fn=next
  next=null
  fn()
 }
 return {button,message,calls,delays,ready,now}
}

;(async()=>{
 const retry=await exercise(['cleaning','starting','cleaning','starting','ready'])
 assert.equal(retry.ready,true)
 assert.deepEqual(retry.calls,[
  ['/open','POST'],['/open','POST'],['/status','GET'],['/open','POST'],['/status','GET']
 ])
 assert.deepEqual(retry.delays,[1000,2500,2000,2500])
 const busy=await exercise(Array(40).fill('cleaning'))
 assert.ok(busy.now<=60000 && busy.now>=55000)
 assert.equal(busy.button.disabled,false)
 assert.match(busy.message.textContent,/지연/)
 for(const status of [401,403,429,503]){
  const denied=await exercise([status])
  assert.equal(denied.calls.length,1)
  assert.equal(denied.button.disabled,false)
 }
 console.log('PASS delayed allocation, bounded retries, authentication and server errors')
})().catch(error=>{console.error(error);process.exitCode=1})
