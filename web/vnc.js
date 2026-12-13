import RFB from './novnc/core/rfb.js'

const maxInput = 48 * 1024

function encode(bytes) {
 let text=''
 for(let offset=0;offset<bytes.length;offset+=8192)text+=String.fromCharCode(...bytes.subarray(offset,offset+8192))
 return btoa(text)
}

export function openViewer(target, api, id, status) {
 const abort=new AbortController()
 const queue=[]
 let pending=0
 function takeInput(){
  const length=Math.min(pending,maxInput)
  const bytes=new Uint8Array(length)
  let offset=0
  while(offset<length){
   const part=queue[0],size=Math.min(part.length,length-offset)
   bytes.set(part.subarray(0,size),offset)
   if(size===part.length)queue.shift()
   else queue[0]=part.subarray(size)
   offset+=size
  }
  pending-=length
  return encode(bytes)
 }
 function close(clean=true,reason=''){
  if(channel.readyState===3)return
  channel.readyState=3
  abort.abort()
  queue.length=0;pending=0
  api({action:'close',id}).catch(()=>{})
  queueMicrotask(()=>channel.onclose?.({code:clean?1000:1006,reason,wasClean:clean}))
 }
 const channel={
  binaryType:'arraybuffer',protocol:'binary',readyState:1,
  onopen:null,onclose:null,onerror:null,onmessage:null,
  send(bytes){
   if(channel.readyState!==1)return
   if(pending+bytes.length>256*1024){close(false,'그래픽 콘솔의 입력 대기열이 가득 찼습니다.');return}
   queue.push(new Uint8Array(bytes));pending+=bytes.length
  },
  close:()=>close(),
 }
 const client=new RFB(target,channel,{shared:true})
 client.scaleViewport=true
 client.addEventListener('connect',()=>status('그래픽 콘솔 연결됨'))
 client.addEventListener('disconnect',event=>{
  if(channel.readyState!==3)close(event.detail.clean)
  if(!event.detail.clean)status('그래픽 콘솔 연결이 끊겼습니다.')
 })
 async function poll(){
  try{
   while(!abort.signal.aborted){
    const result=await api({action:'poll',id,input:takeInput()},abort.signal)
    if(abort.signal.aborted)return
    if(result.output){
     const bytes=Uint8Array.from(atob(result.output),c=>c.charCodeAt(0))
     channel.onmessage?.({data:bytes.buffer})
    }
    if(result.done){status('그래픽 콘솔 연결이 종료되었습니다.');close();return}
    if(!pending&&!result.output)await new Promise(resolve=>setTimeout(resolve,100))
   }
  }catch(error){
   if(abort.signal.aborted)return
   close(false)
   status(error.message)
  }
 }
 void poll()
 return ()=>{client.disconnect();close()}
}
