import {operate} from './operations.mjs'
import {sameOrigin,xterm} from './assets.mjs'
import {createHash} from 'node:crypto'
import http from 'node:http'
import {readFileSync,appendFileSync} from 'node:fs'
import {client,listResources,resources} from './kube.mjs'
const demo=process.argv.includes('--demo')
const mode=demo?'demo':'live'
const port=Number(process.env.PORT||8080)
const host=process.env.BIND||'127.0.0.1'
const api=process.env.KI2_API
if(!demo&&!api)throw Error('Set KI2_API to a trusted Kubernetes HTTPS origin, or use npm run demo')
if(!demo)client(api,process.env.KI2_CA,()=>null)
const files=demo?{'/':'prototype/index.html','/web/console.js':'web/console.js','/web/shell.js':'web/shell.js','/web/theme.css':'web/theme.css'}:{'/':'web/live.html','/web/live.js':'web/live.js'}
const audit=process.env.KI2_AUDIT_FILE
const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'"+(demo?" 'unsafe-inline'":"")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  const reply=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
  try{
    const url=new URL(req.url,'http://localhost'),p=url.pathname
    if(!demo && req.method==='POST' && p==='/api/operations'){
      if(!sameOrigin(req))return reply(403,{error:'origin'})
      const authorization=req.headers.authorization||''
      if(!/^Bearer [a-zA-Z0-9._~+/=-]+$/.test(authorization))return reply(401,{error:'사용자 인증이 필요합니다.'})
      let size=0,parts=[]
      for await(const chunk of req){if((size+=chunk.length)>1048576)return reply(413,{error:'size'});parts.push(chunk)}
      let body
      try{body=JSON.parse(Buffer.concat(parts).toString())}catch{return reply(400,{error:'JSON'})}
      const actor=createHash('sha256').update(authorization).digest('hex')
      const transport={server:new URL(api),ca:process.env.KI2_CA?readFileSync(process.env.KI2_CA):undefined,headers:{authorization}}
      const report=event=>{
        const line=JSON.stringify({time:new Date().toISOString(),subject:actor.slice(0,16),...event})+'\n'
        if(audit)appendFileSync(audit,line,{mode:0o600});else process.stdout.write(line)
      }
      return reply(...await operate({actor,transport,call:client(api,process.env.KI2_CA,()=>authorization.slice(7)),audit:report},body))
    }
    if(req.method!=='GET')return reply(405,{error:'method'})
    if(!demo && ['/web/xterm.css','/web/xterm.js'].includes(p)){
      const css=p.endsWith('.css')
      res.setHeader('Content-Type',css?'text/css':'text/javascript')
      return res.end(xterm(css))
    }
    if(p==='/healthz')return reply(200,{mode})
    if(Object.hasOwn(files,p)){
      const f=files[p],data=readFileSync(new URL('../'+f,import.meta.url))
      res.writeHead(200,{'Content-Type':(f.endsWith('js')?'text/javascript':f.endsWith('css')?'text/css':'text/html')+'; charset=utf-8'});return res.end(!demo&&p==='/'&&!process.env.KI2_INTERNAL_SOCKET?data.toString().replace(' data-backend="go"',''):data)
    }
    const resource=p.slice('/api/v1/'.length)
    if(!demo&&p.startsWith('/api/v1/')&&Object.hasOwn(resources,resource)){
      const ns=url.searchParams.get('namespace'),auth=req.headers.authorization||''
      if(!/^Bearer [a-zA-Z0-9._~+/=-]+$/.test(auth))return reply(401,{error:'OIDC bearer required'})
      const [status,result]=await listResources(client(api,process.env.KI2_CA,()=>auth.slice(7)),resource,ns)
      const entry=JSON.stringify({time:new Date().toISOString(),status,namespace:status===400?null:ns,action:'list '+resource})+'\n'
      if(audit)appendFileSync(audit,entry,{mode:0o600})
      else process.stdout.write(entry)
      return reply(status,result)
    }
    reply(404,{error:'not found'})
  }catch{reply(502,{error:'upstream or storage unavailable'})}
})
if(!demo&&process.env.KI2_INTERNAL_SOCKET)server.listen(process.env.KI2_INTERNAL_SOCKET)
else server.listen(port,host,()=>console.log('KI² '+mode+' listening on '+host+':'+port))
