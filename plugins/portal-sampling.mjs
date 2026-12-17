// Keep only session references and resource coordinates, never a kubeconfig.
export function portalSampling({now=Date.now,session,read,find,authorize,inspect,context,member,run,lease}){
 const tasks=new Map()
 let running=false,closed=false
 function add({id,uid,user,sessionID,key,body}){
  if(closed||!session||!['cluster-info','scale-history'].includes(body.action))return false
  const {action,resource,namespace,name}=body
  const target=action==='cluster-info'?{action}:{action,resource,namespace,name}
  const identity=JSON.stringify([id,uid,user,target])
  if(!tasks.has(identity)&&tasks.size>=128)return false
  tasks.set(identity,{id,uid,user,sessionID,key,target,end:now()+86400000})
  return true
 }
 async function sample(t){
  const {id,uid,user,sessionID,key,target}=t
  const valid=async()=>{
   if(closed||now()>=t.end)return
   const req=await session(sessionID,user)
   if(!req||Number(req.user?.id)!==user||!(req.until>now()))return
   const row=read(id),record=await find(id)
   if(row?.uid!==uid||row.state!=='ready'||!record||Number(record.id)!==id||
    row.clusterUuid!==record.clusterUuid||row.projectName!==record.projectName||
    row.userId!==Number(record.userId)||record.status!=='create_complete'||record.clusterTemplateId==='external-capo'||
    !await authorize(req,record))return
   const access=key?member(row,user,now()):null
   if(key?(!access?.active||access.key!==key):user!==row.userId)return
   const until=Math.min(req.until,t.end,access?.accessUntil??Infinity)
   if(until>now())return {record,access,until}
  }
  const check=await valid()
  if(!check)return false
  const live=await inspect(check.record)
  if(live.uid!==uid||live.status!=='create_complete')return false
  const conn=await context(check.record,uid)
  const current=await valid()
  if(!current||closed)return false
  const {access,until}=current
  const [code]=await run(conn,user,JSON.stringify([id,uid,user,sessionID]),target,access?.groups||[],until,
   access?lease(id,uid,access,target.namespace):undefined)
  return code===200||code>=500
 }
 async function tick(){
  if(running||closed)return
  running=true
  try{
   for(const [id,task] of [...tasks]){
    if(closed)break
    try{if(!await sample(task)&&tasks.get(id)===task)tasks.delete(id)}
    catch{if(now()>=task.end&&tasks.get(id)===task)tasks.delete(id)}
   }
  }finally{running=false}
 }
 const timer=session?setInterval(tick,30000):null
 timer?.unref()
 return {add,tick,close(){closed=true;clearInterval(timer);tasks.clear()}}
}
