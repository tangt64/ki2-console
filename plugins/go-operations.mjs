import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'

const goActions=new Set(['create','read','update','apply','delete','list','discover','template','audit','restart','scale','rollback','revisions'])
export function usesGo(body){
 return goActions.has(body?.action)||(body?.action==='confirm'&&String(body.ticket).startsWith('go-'))
}

// One private worker per shared adapter. The pipe carries no browser-supplied connection settings.
export function operationsWorker(binary){
 if(!isAbsolute(binary))throw Error('Invalid Go binary')
 let child,queue=[]
 const stop=worker=>{
  if(child!==worker)return
  child=null
  worker.kill()
  for(const pending of queue.splice(0)){clearTimeout(pending.timer);pending.reject(Error('Go worker unavailable'))}
 }
 function start(){
  const worker=child=spawn(binary,['portal-ops'],{stdio:['pipe','pipe','inherit'],env:{PATH:process.env.PATH},windowsHide:true})
  for(const stream of [worker,worker.stdin,worker.stdout])stream.on('error',()=>stop(worker))
  worker.on('exit',()=>stop(worker))
  createInterface({input:worker.stdout}).on('line',line=>{
   if(child!==worker)return
   try{
    const data=JSON.parse(line)
    if(!queue.length||!Array.isArray(data)||!Number.isInteger(data[0]))throw Error()
    const pending=queue.shift();clearTimeout(pending.timer);pending.resolve(data)
   }catch{stop(worker)}
  })
  return worker
 }
 function run(conn,userID,actor,body){
  if(!Number.isSafeInteger(userID)||userID<1||!actor||!usesGo(body)||Object.keys(body).some(k=>k!==k.toLowerCase()))throw Error('Invalid operation')
  const payload=JSON.stringify({server:conn.server.origin,ca:conn.ca.toString('base64'),cert:conn.cert.toString('base64'),key:conn.key.toString('base64'),
   userID,actor:createHash('sha256').update(actor).digest('hex'),body})
  if(Buffer.byteLength(payload)>=2**21||queue.length>=16)throw Error('Go worker busy')
  const worker=child||start()
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>stop(worker),35000)
   queue.push({resolve,reject,timer})
   worker.stdin.write(payload+'\n')
  })
 }
 return {run,close(){if(child)stop(child)}}
}
