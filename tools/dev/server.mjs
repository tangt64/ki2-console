import {withDemo,demoPage} from './demo.mjs'
import {resources as builtins,devResources} from './resources.mjs'
import http from 'node:http'
import {devHelm} from './helm.mjs'
import {parse as parseYaml,stringify as stringifyYaml} from 'yaml'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'

const port = Number(process.env.KI2_DEV_PORT || 18742)
const clusters = [
  {id:1, name:'dev-seoul', pods:{payments:['checkout-api','payment-worker'], platform:['console-web']}},
  {id:2, name:'dev-busan', pods:{analytics:['report-worker'], platform:['metrics-agent']}},
]
for(const cluster of clusters)cluster.state=devResources(cluster)
const assets = new Map([
  ['prototype/index.html',['../../prototype/index.html','text/html; charset=utf-8']],
  ['web/theme.css',['../../web/theme.css','text/css']],
  ...['console','shell','examples','demo-frame'].map(name=>['web/'+name+'.js',[(name==='console'||name==='shell'?'../../web/':'./')+name+'.js','text/javascript']]),
  ['', ['../../web/live.html','text/html; charset=utf-8']],
  ['web/yaml-editor.css', ['../../web/yaml-editor.css','text/css']],
  ['web/yaml-editor.js', ['../../web/yaml-editor.js','text/javascript']],
  ['web/live.js', ['../../web/live.js','text/javascript; charset=utf-8']],
  ['web/xterm.js', ['../../node_modules/@xterm/xterm/lib/xterm.js','text/javascript']],
  ['web/xterm.css', ['../../node_modules/@xterm/xterm/css/xterm.css','text/css']],
])
const sampleVM={
 apiVersion:'kubevirt.io/v1',kind:'VirtualMachine',metadata:{namespace:'platform',name:'lab-vm',resourceVersion:'1'},
 spec:{runStrategy:'Halted',template:{spec:{domain:{cpu:{cores:2},resources:{requests:{memory:'4Gi'}},devices:{disks:[{name:'root',disk:{bus:'virtio'}}]}},volumes:[{name:'root',persistentVolumeClaim:{claimName:'platform-data'}}]}}}
}
let devRevision=1
const devVMs=new Map([['kubevirt.io/v1/virtualmachines/platform/lab-vm',sampleVM]]),devReviews=new Map()
const server = http.createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost')
  res.setHeader('Cache-Control','no-store')
  const json = (status,data) => {
    res.writeHead(status,{'Content-Type':'application/json'})
    res.end(JSON.stringify(data))
  }
  if(req.method !== 'GET' && req.method !== 'POST') return json(405,{})
  if(url.pathname === '/') {
    res.writeHead(302,{Location:'/api/infrastructure/clusters/1/ki2/'})
    return res.end()
  }
  if(url.pathname === '/api/infrastructure/clusters') return json(200,{clusters:clusters.map(({id,name})=>({id,name,ki2Console:true}))})
  const match = url.pathname.match(/^\/api\/infrastructure\/clusters\/(\d+)\/ki2\/(.*)$/)
  const cluster = clusters.find(c => c.id === Number(match?.[1]))
  if(!cluster) return json(404,{})
  const path = match[2]
  const scope=url.searchParams.get('namespace')
  const pods=cluster.state.list('pods')
  if(req.method==='POST'){
    if(path!=='api/operations')return json(405,{})
    if(req.headers['x-ki2-action']!=='1'||req.headers.origin&&req.headers.origin!=='http://127.0.0.1:'+server.address().port)return json(403,{})
    let body=''
    for await(const chunk of req){body+=chunk;if(body.length>8192)return json(413,{})}
    let request
    try{request=JSON.parse(body)}catch{return json(400,{})}
    if(devHelm(cluster.id,request,json)!==false)return
    if(cluster.state.operations(request,json)!==false)return
    const page=items=>({status:200,items})
    if(request.action==='monitor')return json(200,{
      nodes:page([]),pods:page(pods.filter(x=>!request.namespace||x.namespace===request.namespace).map(x=>({...x,cpu:25,memory:64}))),
      addons:page([]),events:page([])
    })
    const versions=[...new Set(builtins.map(r=>r.version))]
    const vm='kubevirt.io/v1'
    const snapshot='snapshot.kubevirt.io/v1beta1'
    const backup='backup.kubevirt.io/v1beta1'
    const tekton='tekton.dev/v1'
    const example='example.org/v1',defs='apiextensions.k8s.io/v1'
    const resources=[[example,'Widget'],[defs,'CustomResourceDefinition'],[tekton,'Pipeline'],[tekton,'PipelineRun'],[vm,'VirtualMachine'],[vm,'VirtualMachineInstanceMigration'],[snapshot,'VirtualMachineSnapshot'],[snapshot,'VirtualMachineRestore'],[backup,'VirtualMachineBackup']]
      .map(([version,kind])=>({version,kind,namespaced:version!==defs,id:version+'/'+kind.toLowerCase()+'s'}))
    const resource=resources.find(x=>x.id===request.resource)
    if(cluster.id===1&&[vm,snapshot,backup,tekton,example,defs].includes(request.version)&&request.action==='discover')return json(200,{items:resources.filter(x=>x.version===request.version)})
    if(cluster.id===1&&resource){
      const scope=request.namespace
      if(request.action==='template'){
        const metadata={name:'example'}
        if(resource.namespaced)metadata.namespace=scope
        const manifest={apiVersion:resource.version,kind:resource.kind,metadata,spec:{}}
        const result={manifest,kind:resource.kind}
        if(resource.kind==='Widget')result.specSchema={type:'object',properties:{message:{type:'string'},replicas:{type:'integer',default:1,minimum:1,maximum:10},enabled:{type:'boolean',default:true},mode:{type:'string',enum:['normal','safe']}},required:['message']}
        if(resource.version===defs)manifest.spec={group:'example.org',scope:'Namespaced',names:{kind:'Widget',plural:'widgets'},versions:[{name:'v1',served:true,storage:true,schema:{openAPIV3Schema:{type:'object'}}}]}
        return json(200,{...result,yaml:stringifyYaml(manifest)})
      }
      if(request.action==='create'&&!request.name){
        try{request.name=parseYaml(request.yaml)?.metadata?.name}catch{return json(400,{error:'YAML 구문을 확인하세요.'})}
      }
      const key=resource.id+'/'+scope+'/'+request.name
      if(request.action==='list')return json(200,{items:[...devVMs.values()].filter(x=>x.kind===resource.kind&&(!scope||x.metadata.namespace===scope)).map(x=>({name:x.metadata.name,namespace:x.metadata.namespace,phase:'DEV 예시'}))})
      const existing=devVMs.get(key)
      if(request.action==='read'){
        if(!existing)return json(404,{})
        const reply={yaml:JSON.stringify(existing,null,2)}
        if(existing.kind==='VirtualMachine'){
          reply.vmObject=existing
          reply.backupTracking='Enabled'
        }
        if(existing.kind==='Pipeline')reply.pipelineObject=existing
        if(existing.kind==='VirtualMachineInstanceMigration'&&request.id==='migration-details')reply.migration={vmi:existing.spec.vmiName,phase:'DEV 예시',conditions:[]}
        if(existing.kind==='VirtualMachineBackup'){
          reply.backup={source:existing.spec.source.name,mode:existing.spec.mode,pvc:existing.spec.pvcName,
            checkpoint:'dev-'+existing.metadata.name,phase:'DEV 예시',
            volumes:[{name:'root',type:'Full'}],conditions:[{type:'Complete',status:'True',reason:'예시 완료'}]}
        }
        return json(200,reply)
      }
      if(['create','update','delete'].includes(request.action)){
        if(request.action==='create'&&existing)return json(409,{error:'같은 이름의 자원이 이미 있습니다.'})
        if(request.action!=='create'&&!existing)return json(404,{})
        let next=null
        if(request.action!=='delete'){
          try{next=parseYaml(request.yaml)}catch{return json(400,{error:'DEV 명세의 YAML 구문을 확인하세요.'})}
          if(next?.kind!==resource.kind||next.apiVersion!==resource.version||!next?.metadata?.name||next.metadata.name!==request.name||(resource.namespaced&&!scope)||next.metadata.namespace!==scope)return json(400,{error:'명세와 요청 대상이 일치하지 않습니다.'})
        }
        if(request.action==='update'&&resource.kind==='VirtualMachine'&&next.metadata.resourceVersion!==existing.metadata.resourceVersion)return json(409,{error:'VM이 변경되었습니다. 최신 명세를 다시 조회하세요.'})
        const now=Date.now()
        for(const [id,pending] of devReviews)if(pending.until<now)devReviews.delete(id)
        const ticket=randomUUID()
        devReviews.set(ticket,{key,existing,next,until:now+120000})
        return json(200,{ticket,before:existing?JSON.stringify(existing,null,2):'',after:next?JSON.stringify(next,null,2):''})
      }
    }
    if(cluster.id===1&&request.action==='confirm'){
      const review=devReviews.get(request.ticket)
      devReviews.delete(request.ticket)
      if(!review||review.until<Date.now()||devVMs.get(review.key)!==review.existing)return json(409,{error:'변경 사항을 다시 확인하세요.'})
      if(review.next?.kind==='VirtualMachine')review.next.metadata.resourceVersion=String(++devRevision)
      if(review.next)devVMs.set(review.key,review.next)
      else devVMs.delete(review.key)
      return json(200,{})
    }
    if(request.action==='discover'){
      if(!request.version)return json(200,{versions:cluster.id===1?[...versions,vm,snapshot,backup,tekton,example,defs]:versions})
      return json(200,{items:builtins.filter(r=>r.version===request.version)})
    }
    return json(403,{error:'로컬 DEV에서 지원하지 않는 작업입니다.'})
  }
  if(path.startsWith('api/v1/')&&builtins.some(r=>r.id===path.slice(7))){
    return json(200,{items:cluster.state.list(path.slice(7),scope)})
  }
  if(assets.has(path)){
    const [file,type] = assets.get(path)
    try{
      const body = await readFile(new URL(file,import.meta.url))
      if(path==='prototype/index.html'){
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'")
        res.writeHead(200,{'Content-Type':type})
        return res.end(demoPage(body.toString()))
      }
      res.writeHead(200,{'Content-Type':type})
      if(path==='')return res.end(withDemo(body.toString()).replace('> Console</div>','> Console · DEV</div>').replace('>터미널 연결</button>','>모의 터미널 연결</button>').replace('>실시간 로그</button>','>예시 로그</button>'))
      return res.end(body)
    }catch{return json(500,{error:'DEV 파일을 읽을 수 없습니다.'})}
  }
  json(404,{})
})
server.listen(port,'127.0.0.1',()=>console.log('KI² DEV http://127.0.0.1:'+server.address().port))
