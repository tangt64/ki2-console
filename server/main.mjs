import http from 'node:http'
import {readFileSync} from 'node:fs'

if(!process.argv.includes('--demo'))throw Error('Use npm start to run the Go API or npm run demo to view example data.')

const port=Number(process.env.PORT||8080)
const host=process.env.BIND||'127.0.0.1'
const files={
 '/':['prototype/index.html','text/html'],
 '/web/console.js':['web/console.js','text/javascript'],
 '/web/shell.js':['web/shell.js','text/javascript'],
 '/web/theme.css':['web/theme.css','text/css'],
}
const server=http.createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Referrer-Policy','no-referrer')
 const reply=(status,obj)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(obj))
 }
 if(req.method!=='GET')return reply(405,{error:'method'})
 try{
  const path=new URL(req.url,'http://localhost').pathname
  if(path==='/healthz')return reply(200,{mode:'demo'})
  if(!Object.hasOwn(files,path))return reply(404,{error:'not found'})
  const [file,contentType]=files[path]
  const data=readFileSync(new URL('../'+file,import.meta.url))
  res.writeHead(200,{'Content-Type':contentType+'; charset=utf-8'})
  res.end(data)
 }catch{
  reply(500,{error:'demo asset unavailable'})
 }
})
server.listen(port,host,()=>console.log('KI² demo listening on '+host+':'+port))
