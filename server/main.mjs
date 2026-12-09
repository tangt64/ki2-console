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
http.createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'"+(demo?" 'unsafe-inline'":"")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  const reply=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
  try{
    if(req.method!=='GET')return reply(405,{error:'GET only'})
    const url=new URL(req.url,'http://localhost'),p=url.pathname
    if(p==='/healthz')return reply(200,{mode})
    if(Object.hasOwn(files,p)){
      const f=files[p],data=readFileSync(new URL('../'+f,import.meta.url))
      res.writeHead(200,{'Content-Type':(f.endsWith('js')?'text/javascript':f.endsWith('css')?'text/css':'text/html')+'; charset=utf-8'});return res.end(data)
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
}).listen(port,host,()=>console.log('KI² '+mode+' listening on '+host+':'+port))
