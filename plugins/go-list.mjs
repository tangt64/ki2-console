import {execFile} from 'node:child_process'
import {isAbsolute} from 'node:path'

let active=0

// Only the trusted, already-authorized portal adapter can supply a connection.
export async function goList(binary,conn,userId,resource,namespace,groups=[]){
 if(!isAbsolute(binary)||!Number.isSafeInteger(userId)||userId<1)throw Error('Invalid Go adapter')
 if(namespace!==undefined&&typeof namespace!=='string')return Promise.resolve([400,{error:'namespace'}])
 const payload=JSON.stringify({server:conn.server.origin,ca:conn.ca.toString('base64'),
  cert:conn.cert.toString('base64'),key:conn.key.toString('base64'),userID:userId,groups,resource,namespace:namespace??''})
 if(Buffer.byteLength(payload)>1048576)throw Error('Connection too large')
 if(active>=8)throw Error("Go inventory busy")
 active++
 try{return await new Promise((resolve,reject)=>{
  const child=execFile(binary,['portal-list'],{timeout:26000,maxBuffer:2097152,env:Object.fromEntries(["PATH","KI2_CLUSTER_SETTINGS","KI2_CLUSTER_DOMAIN"].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]])),windowsHide:true},(err,out)=>{
   if(!err)try{
    const result=JSON.parse(out)
    if(Array.isArray(result)&&[200,400,401,403,404,502,503,504].includes(result[0])&&result[1]&&typeof result[1]==='object')return resolve(result)
   }catch{}
   reject(Error('Go inventory unavailable'))
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(payload)
 })}finally{active--}
}
