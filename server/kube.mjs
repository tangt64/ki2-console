import https from 'node:https'
import {readFileSync} from 'node:fs'
export function client(origin,caPath,token) {
  const url=new URL(origin)
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('HTTPS origin required')
  const ca=caPath?readFileSync(caPath):undefined
  return (path,method='GET',body,contentType='application/json')=>new Promise((resolve,reject)=>{
    const req=https.request({hostname:url.hostname,port:url.port||443,path,ca,method,headers:{authorization:'Bearer '+token(),'content-type':contentType,accept:'application/json'}},res=>{
      let size=0;const parts=[]
      res.on('error',reject)
      res.on('data',chunk=>{if((size+=chunk.length)>8388608)res.destroy(Error('response too large'));else parts.push(chunk)})
      res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(parts).toString()||'{}')})}catch{reject(Error('invalid API response'))}})
    })
    req.setTimeout(10000,()=>req.destroy(Error('timeout')))
    req.on('error',reject)
    req.end(body?JSON.stringify(body):undefined)
  })
}
export const nsOK=s=>typeof s==='string'&&/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(s)
export async function pods(call,namespace){
  if(!nsOK(namespace))return [400,{error:'namespace'}]
  const auth=await call('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews','POST',{apiVersion:'authorization.k8s.io/v1',kind:'SelfSubjectAccessReview',spec:{resourceAttributes:{namespace,verb:'list',resource:'pods',group:''}}})
  if(auth.status===401)return [401,{error:'authentication'}]
  if(auth.status!==201&&auth.status!==200||auth.data.status?.allowed!==true||auth.data.status?.denied||auth.data.status?.evaluationError)return [403,{error:'denied'}]
  const list=await call('/api/v1/namespaces/'+namespace+'/pods?limit=100')
  if(list.status!==200)return [[401,403,404].includes(list.status)?list.status:502,{error:'list failed'}]
  return [200,{items:list.data.items.map(p=>({name:p.metadata.name,phase:p.status?.phase||'Unknown'})),truncated:!!list.data.metadata?.continue}]
}
