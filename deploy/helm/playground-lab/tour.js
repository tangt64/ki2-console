(()=>{
const names={virtualmachines:['cirros-demo'],pods:['storefront-7dc8b6d5-p92sz','orders-api-76d69db8-xq7s2','redis-0','worker-684dc99f8-w9c74'],services:['storefront','orders-api','redis'],deployments:['storefront','orders-api','worker'],statefulsets:['redis'],ingresses:['shop'],configmaps:['shop-settings'],nodes:['control-01','worker-01','worker-02'],namespaces:['demo','monitoring'],persistentvolumeclaims:['redis-data'],secrets:['registry-pull'],daemonsets:['node-agent'],cronjobs:['nightly-backup'],jobs:['catalog-import'],replicasets:['storefront-7dc8b6d5'],storageclasses:['standard'],networkpolicies:['storefront-ingress'],serviceaccounts:['shop-reader']}
const rows=r=>(names[r]||[]).map((name,i)=>({name,namespace:['namespaces','nodes','storageclasses'].includes(r)?'':'demo',phase:r==='nodes'?'Ready':r==='namespaces'?'Active':r==='persistentvolumeclaims'?'Bound':r==='pods'?'Running':'Ready',ready:'1/1',ip:'10.42.0.'+(i+11),clusterIP:'10.96.0.'+(i+41),info:'미리보기',kind:r,replicas:1}))
window.fetch=async(url,opts={})=>{
 const u=new URL(url,location.href),body=opts.body?JSON.parse(opts.body):{},r=body.resource||u.pathname.split('/').pop()
 let data={items:rows(r),total:rows(r).length}
 if(body.action==='read')data={yaml:'kind: '+r+'\nmetadata:\n  name: '+body.name+'\n  namespace: demo'}
 if(body.action==='discover')data={versions:['v1','apps/v1','kubevirt.io/v1'],items:body.version==='kubevirt.io/v1'?[{id:'virtualmachines',kind:'VirtualMachine',namespaced:true,version:body.version}]:['services','configmaps','deployments'].map(id=>({id,kind:id,namespaced:true,version:'v1'}))}
 if(body.action==='monitor'){
  const metrics=r=>({status:200,items:rows(r).map((x,i)=>({...x,cpu:45+i*28,memory:128+i*74}))})
  data={pods:metrics('pods'),nodes:metrics('nodes'),events:{status:200,items:[{name:'orders-api',namespace:'demo',type:'Normal',reason:'Started',time:new Date().toISOString()}]}}
 }
 if(body.action==='overview')data=Object.fromEntries(Object.keys(names).map(k=>[k,{items:rows(k)}]))
 if(body.action==='topology')data={nodes:['Ingress','Service','Pod'].map((kind,i)=>({id:kind,kind,name:['shop','storefront','storefront-7dc8b6d5-p92sz'][i],namespace:'demo'})),edges:[{from:'Ingress',to:'Service',kind:'route',state:'ready'},{from:'Service',to:'Pod',kind:'endpoint',state:'ready'}]}
 if(body.action&&!['monitor','overview','read','discover','list','notifications','helmtasks','topology'].includes(body.action))return new Response(JSON.stringify({error:'미리보기입니다. 실제 작업은 직접 실습하기를 이용하세요.'}),{status:422})
 return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}})
}
})()
