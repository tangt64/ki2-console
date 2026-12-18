// Local kind only. Forward opaque TLS over one persistent WSL process.
// No shell arguments from clients, host bindings or certificate termination.
const net=require('node:net'),{spawn}=require('node:child_process')
const code=`
import asyncio,sys,struct
streams={}
async def pump(i):
    q=streams[i]
    w=None
    try:
        r,w=await asyncio.wait_for(asyncio.open_connection('127.0.0.1',19895),4)
        async def send():
            while True:
                data=await q.get()
                if not data:break
                w.write(data)
                await w.drain()
        async def recv():
            while True:
                buf=await r.read(32768)
                if not buf:break
                frame(i,buf)
        tasks=[asyncio.create_task(fn()) for fn in (send,recv)]
        await asyncio.wait(tasks,return_when=asyncio.FIRST_COMPLETED)
        for task in tasks:task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
    except OSError:pass
    finally:
        if w:w.close()
        streams.pop(i,None)
        frame(i,b'')
def frame(i,b):
    sys.stdout.buffer.write(struct.pack('!II',i,len(b))+b)
    sys.stdout.buffer.flush()
async def run():
    reader=asyncio.StreamReader()
    await asyncio.get_running_loop().connect_read_pipe(lambda:asyncio.StreamReaderProtocol(reader),sys.stdin.buffer)
    while True:
        i,n=struct.unpack('!II',await reader.readexactly(8))
        if n==0xffffffff:
            streams[i]=asyncio.Queue(32)
            asyncio.create_task(pump(i))
        else:
            b=await reader.readexactly(n)
            if i in streams:streams[i].put_nowait(b)
try:asyncio.run(run())
except asyncio.IncompleteReadError:pass
`
const child=spawn('wsl.exe',['-d','Rocky-9','-u','tang','--','python3','-c',code],{stdio:['pipe','pipe','inherit'],windowsHide:true})
const conns=new Map()
let id=0,buf=Buffer.alloc(0)
function frame(i,b){
 const h=Buffer.alloc(8);h.writeUInt32BE(i);h.writeUInt32BE(b?b.length:0xffffffff,4)
 return child.stdin.write(b?Buffer.concat([h,b]):h)
}
const server=net.createServer(s=>{
 if(conns.size>=48)return s.destroy()
 const i=++id
 conns.set(i,s);frame(i)
 s.setTimeout(35000,()=>s.destroy())
 s.on('data',b=>{if(!frame(i,b))s.pause()})
 s.on('error',()=>s.destroy())
 s.on('close',()=>{if(conns.delete(i)&&child.stdin.writable)frame(i,Buffer.alloc(0))})
})
child.stdin.on('drain',()=>{for(const s of conns.values())s.resume()})
child.stdout.on('data',b=>{
 buf=Buffer.concat([buf,b])
 while(buf.length>=8){
  const i=buf.readUInt32BE(),n=buf.readUInt32BE(4)
  if(buf.length<n+8)break
  const s=conns.get(i)
  if(s&&!s.destroyed){
   if(!n){conns.delete(i);s.end()}
   else if(s.writableLength<1048576)s.write(buf.subarray(8,8+n))
   else s.destroy()
  }
  buf=buf.subarray(8+n)
 }
})
child.on('exit',()=>{server.close();for(const s of conns.values())s.destroy()})
server.listen(19896,'127.0.0.1')
