import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {isAbsolute} from 'node:path'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'

const goActions=new Set(['exec','log','vmconsole','vmvnc','searchlogs','runpods','snapshotschedules','topology','scale-risk','node-cordon','node-uncordon','node-drain','cluster-preflight','cluster-info','scale-history','topologyflows','servicebackends','pvcpods','pvcbrowse','secretmetadata','secretcreate','secretrotate','secretdelete','permissions','namespacerules','registry','registrytags','registrydetail','imagesecurity','pipelineplan','repositorycharts','monitor','guide','diagnose-pod','watch','catalog','releases','history','install','upgrade','helmRollback','uninstall','create','read','update','apply','delete','list','discover','template','audit','notifications','restart','scale','rollback','revisions'])
export function usesGo(body){
 if(body?.action==='poll'||body?.action==='close')return typeof body.id==='string'&&(body.id.startsWith('go-log-')||body.id.startsWith('go-exec-')||body.id.startsWith('go-vmconsole-')||body.id.startsWith('go-vmvnc-'))
 return goActions.has(body?.action)||(body?.action==='confirm'&&String(body.ticket).startsWith('go-'))
}

const workerSettings=[
 'PATH','KI2_MARKET_MIRROR','KI2_STATE_FILE','KI2_REPORT_DIR','KI2_REPORT_HOST','KI2_REPORT_PROJECT','KI2_OCI_HOST','KI2_OCI_URL','KI2_OCI_PROJECT','KI2_OCI_AUTH_FILE','KI2_HARBOR_HOST','KI2_HARBOR_PROJECT','KI2_HARBOR_AUTH_FILE','KI2_HELM_DRIVER','KI2_CLUSTER_SETTINGS','KI2_CLUSTER_DOMAIN','KI2_PVC_INSPECTOR_IMAGE',
 'KI2_PROMETHEUS_NAMESPACE','KI2_PROMETHEUS_SERVICE','KI2_PROMETHEUS_PORT_NAME','KI2_GRAFANA_DASHBOARD_URL',
 'KI2_LOKI_NAMESPACE','KI2_LOKI_SERVICE','KI2_ZOT_NAMESPACE','KI2_ZOT_SERVICE','KI2_ZOT_PORT',
 'KI2_HELM_OCI_CATALOG','KI2_HELM_OCI_AUTH_FILE','KI2_HELM_METALLB_ENABLED',
 'KI2_FLUX_SOURCE_NAMESPACE','KI2_FLUX_SOURCE_SERVICE',
 'KI2_DIAGNOSIS_LLM_DISABLE_THINKING','KI2_DIAGNOSIS_LLM_URL','KI2_DIAGNOSIS_LLM_MODEL','KI2_DIAGNOSIS_LLM_API_KEY_FILE',
]

// One private worker per shared adapter. The pipe carries no browser-supplied connection settings.
let watchers=0,diagnoses=0
export function operationsWorker(binary,watch=false,isolatedDiagnosis=false){
 if(!isAbsolute(binary))throw Error('Invalid Go binary')
 let child,queue=[]
 const stop=worker=>{
  if(child!==worker)return
  child=null
  worker.kill()
  for(const pending of queue.splice(0)){clearTimeout(pending.timer);pending.reject(Error('Go worker unavailable'))}
 }
 function start(){
  const worker=child=spawn(binary,[watch?'portal-watch':'portal-ops'],{stdio:['pipe','pipe','inherit'],env:{
   ...Object.fromEntries(workerSettings.filter(name=>process.env[name]!==undefined).map(name=>[name,process.env[name]])),
   KI2_CATALOG_DIR:process.env.KI2_CATALOG_DIR||fileURLToPath(new URL('../server/catalog/',import.meta.url)),
  },windowsHide:true})
  for(const stream of [worker,worker.stdin,worker.stdout])stream.on('error',()=>stop(worker))
  worker.on('exit',()=>stop(worker))
  createInterface({input:worker.stdout}).on('line',line=>{
   if(child!==worker)return
   try{
    const data=JSON.parse(line)
    if(!queue.length||!Array.isArray(data)||!Number.isInteger(data[0]))throw Error()
    if(data[0]===102){queue[0].onLog?.(data[1].log);return}
    const pending=queue.shift();clearTimeout(pending.timer);pending.resolve(data)
   }catch{stop(worker)}
  })
  return worker
 }
 function run(conn,userID,actor,body,groups=[],accessUntil,lease,onLog){
  if(!Number.isSafeInteger(userID)||userID<1||!actor||!usesGo(body)||Object.keys(body).some(k=>k!==k.toLowerCase()))throw Error('Invalid operation')
  if(!isolatedDiagnosis&&['diagnose-pod','guide'].includes(body.action)){
   if(diagnoses>=2)return Promise.resolve([429,{error:'다른 LLM 질의가 진행 중입니다. 잠시 후 다시 시도하세요.'}])
   const one=operationsWorker(binary,false,true);diagnoses++
   return Promise.resolve().then(()=>one.run(conn,userID,actor,body,groups,accessUntil)).finally(()=>{diagnoses--;one.close()})
  }
  if(!watch&&body.action==='watch'){
   if(watchers>=12)throw Error('Watch busy')
   const one=operationsWorker(binary,true);watchers++
   return one.run(conn,userID,actor,body,groups,accessUntil).finally(()=>{watchers--;one.close()})
  }
  const payload=JSON.stringify({server:conn.server.origin,ca:conn.ca.toString('base64'),cert:conn.cert.toString('base64'),key:conn.key.toString('base64'),
   userID,groups,accessUntil,lease,actor:createHash('sha256').update(actor).digest('hex'),body})
  if(Buffer.byteLength(payload)>=2**21||queue.length>=16)throw Error('Go worker busy')
  const worker=child||start()
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>stop(worker),230000)
   queue.push({resolve,reject,timer,onLog})
   worker.stdin.write(payload+'\n')
  })
 }
 return {run,close(){if(child)stop(child)}}
}
