import https from 'node:https'
import {readFileSync} from 'node:fs'
export function client(origin,caPath,token) {
  const url=new URL(origin)
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('HTTPS origin required')
  const ca=caPath?readFileSync(caPath):undefined
  return (path,method='GET',body,contentType='application/json')=>new Promise((resolve,reject)=>{
    const payload=body===undefined?undefined:Buffer.from(JSON.stringify(body))
    const req=https.request({hostname:url.hostname,port:url.port||443,path,ca,method,headers:{...(payload?{'content-length':payload.length}:{}),authorization:'Bearer '+token(),'content-type':contentType,accept:'application/json'}},res=>{
      let size=0;const parts=[]
      res.on('error',reject)
      res.on('data',chunk=>{if((size+=chunk.length)>8388608)res.destroy(Error('response too large'));else parts.push(chunk)})
      res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(parts).toString()||'{}')})}catch{if([403,404].includes(res.statusCode))resolve({status:res.statusCode,data:{}});else reject(Error('invalid API response'))}})
    })
    req.setTimeout(10000,()=>req.destroy(Error('timeout')))
    req.on('error',reject)
    req.end(payload)
  })
}
export const nsOK=s=>typeof s==='string'&&/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(s)
const phase = p => p.status?.phase || 'Unknown'
const counts = (ready, total) => (ready ?? 0) + '/' + (total ?? 0)
const replicas = p => counts(p.status?.readyReplicas, p.spec?.replicas ?? 1)
const endpoints = p => p.status?.loadBalancer?.ingress?.map(x=>x.hostname || x.ip).filter(Boolean).join(', ') || 'Pending'
export const resources = {
  pods: ['', phase],
  services: ['', p => p.spec?.type === 'LoadBalancer' ? endpoints(p) : p.spec?.clusterIP || p.spec?.externalName || 'Pending'],
  persistentvolumeclaims: ['', phase],
  deployments: ['apps', replicas],
  statefulsets: ['apps', replicas],
  daemonsets: ['apps', p => counts(p.status?.numberReady, p.status?.desiredNumberScheduled)],
  replicasets: ['apps', replicas],
  jobs: ['batch', p => p.status?.conditions?.find(c => c.status === 'True' && ['Complete','Failed'].includes(c.type))?.type || (p.status?.active ? 'Active' : 'Pending')],
  cronjobs: ['batch', p => p.spec?.suspend ? 'Suspended' : p.spec?.schedule || 'Unknown'],
  ingresses: ['networking.k8s.io', endpoints],
  networkpolicies: ['networking.k8s.io', p => p.spec?.policyTypes?.join(', ') || 'Ingress'],
  configmaps: ['', p => Object.keys(p.data || {}).length + Object.keys(p.binaryData || {}).length + ' keys'],
  serviceaccounts: ['', p => p.automountServiceAccountToken === false ? 'Automount off' : 'Configured'],
  resourcequotas: ['', p => Object.keys(p.status?.hard || {}).length + ' limits'],
  namespaces: ['', phase, true],
  nodes: ['', p => p.status?.conditions?.find(c=>c.type==='Ready')?.status === 'True' ? 'Ready' : 'NotReady', true],
  persistentvolumes: ['', phase, true],
  storageclasses: ['storage.k8s.io', p => p.provisioner || 'Unknown', true],
  limitranges: ['', p => (p.spec?.limits?.length || 0) + ' limits'],
}

export async function listResources(call, resource, namespace) {
  if (!Object.hasOwn(resources, resource)) return [404, {error:'resource'}]
  const [group, describe, global] = resources[resource]
  if (typeof namespace === 'string') namespace = namespace.trim()
  const scoped = namespace != null && namespace !== ''
  if (scoped && (global || !nsOK(namespace))) return [400, {error:'namespace'}]
  const resourceAttributes = {group, resource, verb:'list', ...(scoped ? {namespace} : {})}
  const auth = await call('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', 'POST', {
    apiVersion:'authorization.k8s.io/v1', kind:'SelfSubjectAccessReview', spec:{resourceAttributes}
  })
  if (auth.status === 401) return [401,{error:'authentication'}]
  const check = auth.data?.status
  if (![200,201].includes(auth.status) || check?.allowed !== true || check.denied || check.evaluationError)
    return [403,{error:'denied'}]
  const base = group ? '/apis/'+group+'/v1' : '/api/v1'
  const scope = !scoped ? '' : '/namespaces/'+namespace
  const list = await call(base+scope+'/'+resource+'?limit=100')
  if (list.status !== 200) return [[401,403,404].includes(list.status)?list.status:502,{error:'list failed'}]
  const items = list.data.items.slice(0,100).map(p => {
    const row = {name:p.metadata.name,...(!global && !scoped ? {namespace:p.metadata.namespace} : {}),phase:String(describe(p))}
    if (resource === 'nodes') {
      const labels = p.metadata.labels || {}
      row.role = ['node-role.kubernetes.io/control-plane','node-role.kubernetes.io/master'].some(key => Object.hasOwn(labels,key)) ? 'control-plane' : 'worker'
      const internal = p.status?.addresses?.find(address => address.type === 'InternalIP')?.address
      if (typeof internal === 'string') row.internalIP = internal
    }
    return row
  })
  return [200,{items,truncated:!!list.data.metadata?.continue || list.data.items.length > 100}]
}

export const pods = (call, ns) => listResources(call, 'pods', ns)
