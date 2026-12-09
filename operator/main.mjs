import {readFileSync} from 'node:fs'
import {setTimeout as pause} from 'node:timers/promises'
import {client,nsOK} from '../server/kube.mjs'
import {syncBinding} from './access.mjs'
import {reconcile} from './reconcile.mjs'
const sa='/var/run/secrets/kubernetes.io/serviceaccount/'
const config={namespace:readFileSync(sa+'namespace','utf8').trim(),image:process.env.CONSOLE_IMAGE,
  pullSecret:process.env.KI2_PULL_SECRET,release:process.env.KI2_RELEASE,userId:process.env.KI2_BIND_USER,
  accessNamespace:process.env.KI2_ACCESS_NAMESPACE,allNamespaces:process.env.KI2_ALL_NAMESPACES==='true'}
if(!nsOK(config.namespace)||!config.image)throw Error('missing configuration')
const call=client('https://kubernetes.default.svc',sa+'ca.crt',()=>readFileSync(sa+'token','utf8').trim())
const path='/apis/console.ki2.example/v1alpha1/namespaces/'+config.namespace+'/ki2consoles'
while(true){
  try{
    try{await syncBinding(call,config)}catch(e){console.error('access',e.message)}
    const res=await call(path)
    if(res.status!==200)throw Error('list HTTP '+res.status)
    for(const cr of res.data.items){
      if(cr.metadata.deletionTimestamp)continue
      let available=0,phase='Pending'
      try{available=await reconcile(call,cr,config);if(available>=(cr.spec.replicas??1))phase='Ready'}
      catch(err){phase='Error';console.error(cr.metadata.name,err.message)}
      const status={phase,available,observedGeneration:cr.metadata.generation}
      if(Object.keys(status).some(k=>status[k]!==cr.status?.[k])){
        const written=await call(path+'/'+cr.metadata.name+'/status','PATCH',{metadata:{resourceVersion:cr.metadata.resourceVersion},status},'application/merge-patch+json')
        if(written.status!==200)console.error('status HTTP '+written.status)
      }
    }
  }catch(err){console.error('operator',err.message)}
  await pause(20000)
}
