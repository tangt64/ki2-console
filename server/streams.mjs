import https from 'node:https'
import {randomUUID} from 'node:crypto'
import WebSocket from 'ws'

const sessions=new Map()
const fail=(code,message)=>{throw Object.assign(Error(message),{code})}
function end(s) {
  clearTimeout(s.expiry)
  s.done=true
  s.socket?.terminate()
  s.req?.destroy()
}
setInterval(()=>{
  for(const [id,s] of sessions)if(Date.now()-s.last>15000 || Date.now()-s.start>900000) {
    sessions.delete(id)
    end(s)
  }
},3000).unref()

export async function stream(ctx,b) {
  const {actor,transport}=ctx
  if (['poll','close'].includes(b.action)) {
    const s=sessions.get(b.id)
    if(!s || s.actor!==actor)fail(404,'세션이 만료되었습니다.')
    if(s.refreshLease){
      const until=s.refreshLease()
      s.end=until===false?0:Math.min(s.start+900000,until)
    }
    if(Date.now()>=s.end){sessions.delete(b.id);end(s);fail(404,'세션이 만료되었습니다.')}
    if(b.action==='close'){sessions.delete(b.id);end(s);return {}}
    s.last=Date.now()
    if(!s.done && s.socket && b.input) {
      if(typeof b.input!=='string' || b.input.length>16384)fail(400,'입력이 너무 깁니다.')
      s.socket.send(Buffer.concat([Buffer.from([0]),Buffer.from(b.input)]))
    }
    const output=Buffer.concat(s.queue).toString('base64')
    s.queue=[];s.size=0
    if(s.done)sessions.delete(b.id)
    return {output,done:s.done}
  }
  if(sessions.size>=64 || [...sessions.values()].filter(s=>s.actor===actor).length>=4)fail(429,'먼저 사용 중인 세션을 종료하세요.')
  const exec=b.action==='exec'
  const attr={namespace:b.namespace,resource:'pods',subresource:exec?'exec':'log',verb:exec?'create':'get',name:b.name,group:''}
  const decision=await ctx.call('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews','POST',{apiVersion:'authorization.k8s.io/v1',kind:'SelfSubjectAccessReview',spec:{resourceAttributes:attr}})
  const allowed=decision.data?.status
  if(![200,201].includes(decision.status)||!allowed?.allowed||allowed.denied||allowed.evaluationError)fail(403,'Pod 하위 자원 권한이 없습니다.')
  const {server,ca,cert,key,headers}=transport
  const opts={ca,cert,key,headers}
  const url=new URL('/api/v1/namespaces/'+b.namespace+'/pods/'+b.name+'/'+attr.subresource,server)
  url.search=new URLSearchParams({container:b.container,...(exec?{command:'/bin/sh',stdin:true,stdout:true,tty:true}:{follow:true,tailLines:200,timestamps:true})})
  const id=randomUUID()
  const s={actor,refreshLease:ctx.refreshLease,last:Date.now(),start:Date.now(),size:0,queue:[],done:false}
  const push=chunk=>{if((s.size+=chunk.length)>1048576)end(s);else s.queue.push(chunk)}
  s.end=Math.min(s.start+900000,ctx.accessUntil??Infinity)
  if(Date.now()>=s.end)fail(403,'접근 기간이 만료되었습니다.')
  sessions.set(id,s)
  function check(){
    if(!sessions.has(id))return
    if(ctx.refreshLease){
      const until=ctx.refreshLease()
      s.end=until===false?0:Math.min(s.start+900000,until)
    }
    const left=s.end-Date.now()
    if(left<=0){sessions.delete(id);end(s);return}
    s.expiry=setTimeout(check,ctx.refreshLease?Math.min(200,left):left).unref()
  }
  check()
  if(!sessions.has(id))fail(403,'접근 권한이 회수되었습니다.')
  try {
    await new Promise((resolve,reject)=>{
      const abort=()=>{s.done=true;reject(Error('disconnected'))}
      if(exec) {
        url.protocol='wss:'
        const ws=s.socket=new WebSocket(url,['v4.channel.k8s.io'],{...opts,handshakeTimeout:10000,maxPayload:1048576})
        ws.on('open',()=>{ws.send(Buffer.concat([Buffer.from([4]),Buffer.from('{"Width":80,"Height":24}')]))
          resolve()})
        ws.on('message',data=>{if([1,2].includes(data[0]))push(data.subarray(1))
          if(data[0]===3)end(s)})
        ws.on('error',abort);ws.on('close',abort)
      } else {
        const req=s.req=https.get(url,opts,res=>{
          if(res.statusCode!==200){res.resume();return abort()}
          req.setTimeout(0)
          res.on('data',push);res.on('error',abort);res.on('end',abort)
          resolve()
        })
        req.setTimeout(12000,()=>req.destroy())
        req.on('error',abort)
      }
    })
    return {id}
  } catch {
    sessions.delete(id);end(s);fail(422,'컨테이너 상태와 접속 권한을 확인하세요.')
  }
}
