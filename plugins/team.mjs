import {randomUUID} from 'node:crypto'

const prefix='ki2:terminal-lab:group:'
const key=()=> 'tl_'+randomUUID()
const apiGroup='rbac.authorization.k8s.io'
function expiry(now,period='day'){
 switch(period){
  case 'day':return now+86400000
  case 'week':return now+7*86400000
  case 'unlimited':return null
  case 'month':case 'year':{
   // Calendar periods in Korea, clamped to the last day of the target month.
   const offset=9*3600000
   const date=new Date(now+offset)
   const day=date.getUTCDate()
   date.setUTCMonth(date.getUTCMonth()+(period==='month'?2:13),0)
   date.setUTCDate(Math.min(day,date.getUTCDate()))
   return date.getTime()-offset
  }
 }
}
function expired(user,now){
 if(user.revoked)return true
 if(user.active&&!Object.hasOwn(user,'accessUntil'))return false // existing membership
 const end=user.active?user.accessUntil:user.until
 return end!==null&&(!Number.isFinite(end)||end<=now)
}

export function needsCleanup(row,now){
 const t=row?.team
 return row?.state==='ready'&&t?.uid===row.uid&&t?.users.some(u=>
   u.active&&expired(u,now)&&(!u.revoked||t.bindings.some(b=>b.target===u.key)))
}

export async function cleanupAccess(row,now,save,ownerClient){
 const t=row.team
 const users=t.users.filter(u=>u.active&&expired(u,now))
 const ids=new Set(users.map(u=>u.id))
 if(users.some(u=>!u.revoked)){
   for(const u of users)u.revoked=true
   for(const g of t.groups)g.members=g.members.filter(id=>!ids.has(id))
   t.revision=randomUUID()
   save(row)
 }
 for(const binding of t.bindings.filter(b=>users.some(u=>u.key===b.target))){
   const [status]=await teamOperation(row,row.userId,{op:'revoke',binding:binding.name,revision:t.revision},now,save,ownerClient)
   if(status!==200)console.warn('KI² 만료 권한 회수 재시도',row.id,status)
 }
}

export function membership(row,id,now){
 const team=row.team
 if(!team || team.uid!==row.uid)return null
 const member=team.users.find(u=>u.id===id)
 if(!member || expired(member,now))return null
 return {active:member.active,key:member.key,epochs:member.streamEpochs,accessUntil:member.accessUntil,revision:team.revision,groups:[member,...team.groups.filter(g=>g.members.includes(id))].map(g=>prefix+g.key)}
}

// All writes run inside the portal's per-cluster lock.
export async function teamOperation(row,id,b,now,save,ownerClient){
 const owner=row.userId===id
 const t=row.team??={uid:row.uid,revision:row.uid,users:[],groups:[],bindings:[]}
 const fail=(error,status=400)=>[status,{error}]
 if(t.uid!==row.uid)return fail('클러스터 식별자가 변경됐습니다.',409)
 const user=t.users.find(u=>u.id===b.user)
 const group=t.groups.find(g=>g.key===b.group)
 const invalidate=(u,ns)=>{
   if(!u)return
   u.streamEpochs={...u.streamEpochs,[ns]:randomUUID()}
 }
 const view=()=>[200,{...t,owner:true}]
 if(!owner){
   const me=t.users.find(u=>u.id===id)
   if(!me||expired(me,now))return fail('유효한 초대가 없습니다.',403)
   if(b.op==='read')return [200,{owner:false,active:me.active}]
   if(b.op!=='accept'||me.active)return fail('소유자만 관리할 수 있습니다.',403)
   me.accessUntil=expiry(now,me.accessPeriod??'unlimited')
   if(me.accessUntil===undefined)return fail('접근 기간을 확인하세요.')
   me.active=true
 }else{
   if(b.op==='read')return view()
   if(b.revision!==t.revision)return fail('목록이 변경됐습니다. 다시 열어 주세요.',409)
   switch(b.op){
    case 'invite':{
     if(!Number.isSafeInteger(b.user)||b.user<=0||b.user===id||user||t.users.length>=200)return fail('새 터미널랩 사용자 번호를 입력하세요.')
     const until=expiry(now,b.period)
     if(until===undefined)return fail('초대 만료 기간을 선택하세요.')
     const accessPeriod=b.accessPeriod===undefined?'day':b.accessPeriod
     if(expiry(now,accessPeriod)===undefined)return fail('접근 기간을 선택하세요.')
     t.users.push({id:b.user,key:key(),active:false,until,accessPeriod})
     break
    }
    case 'duration':
     if(!user||expired(user,now)||typeof b.accessPeriod!=='string'||expiry(now,b.accessPeriod)===undefined)return fail('유효한 사용자와 접근 기간을 선택하세요.')
     user.accessPeriod=b.accessPeriod
     if(user.active)user.accessUntil=expiry(now,b.accessPeriod)
     break
    case 'group':
     if(typeof b.name!=='string'||!/^[-_가-힣a-zA-Z0-9]{1,32}$/.test(b.name)||t.groups.some(g=>g.name===b.name)||t.groups.length>=23)return fail('그룹 이름 또는 개수를 확인하세요.')
     t.groups.push({key:key(),name:b.name,members:[]})
     break
    case 'join':case 'leave':
     if(!user?.active||expired(user,now)||!group)return fail('수락한 사용자와 그룹을 선택하세요.')
     if(b.op==='leave'&&group.members.includes(user.id)){
       for(const r of t.bindings)if(r.target===group.key)invalidate(user,r.namespace)
     }
     group.members=group.members.filter(n=>n!==user.id)
     if(b.op==='join')group.members.push(user.id)
     break
    case 'remove':
     if(!user&&!group)return fail('대상을 확인하세요.')
     if(user){
       for(const g of t.groups)g.members=g.members.filter(n=>n!==user.id)
       if(t.bindings.some(r=>r.target===user.key)){
         // Block the member before network I/O. Failed deletions are retried by tick.
         user.revoked=true
         t.revision=randomUUID()
         save(row)
         try{await cleanupAccess(row,now,save,ownerClient)}
         catch{console.warn('KI² 수동 회수 후 정리 재시도',row.id)}
         if(t.bindings.some(r=>r.target===user.key))return view()
       }
       t.users=t.users.filter(u=>u!==user)
     }else{
       if(t.bindings.some(r=>r.target===group.key))return fail('연결된 권한부터 회수하세요.')
       t.groups=t.groups.filter(g=>g!==group)
     }
     break
    case 'grant':case 'revoke':{
     const grant=b.op==='grant'
     const target=[...t.users.filter(u=>u.active&&!expired(u,now)),...t.groups].find(g=>g.key===b.target)
     const r=grant?{name:'ki2-team-'+randomUUID(),namespace:b.namespace,role:b.role,target:b.target}:t.bindings.find(v=>v.name===b.binding)
     if(!r||typeof r.namespace!=='string'||r.namespace.length>63||!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(r.namespace)||!['view','edit'].includes(r.role))return fail('네임스페이스와 역할을 확인하세요.')
     if(grant&&(!target||t.bindings.some(v=>v.namespace===r.namespace&&v.target===r.target)))return fail('대상을 확인하고 기존 권한을 먼저 회수하세요.')
     const call=await ownerClient()
     const path='/apis/'+apiGroup+'/v1/namespaces/'+r.namespace+'/rolebindings'
     const result=grant?await call(path,'POST',{apiVersion:apiGroup+'/v1',kind:'RoleBinding',metadata:{name:r.name,namespace:r.namespace},roleRef:{apiGroup,kind:'ClusterRole',name:r.role},subjects:[{apiGroup,kind:'Group',name:prefix+r.target}]}):
       await call(path+'/'+r.name,'DELETE',{apiVersion:'v1',kind:'DeleteOptions',preconditions:{uid:r.uid}})
     if(grant){
       if(result.status!==201||!result.data.metadata?.uid)return fail('RoleBinding 생성 실패 · '+result.status,403)
       t.bindings.push({...r,uid:result.data.metadata.uid})
     }else{
       if(![200,404].includes(result.status))return fail('권한 회수 실패 · '+result.status,409)
       const affected=t.groups.find(g=>g.key===r.target)?.members??[]
       for(const u of t.users)if(u.key===r.target||affected.includes(u.id))invalidate(u,r.namespace)
       t.bindings=t.bindings.filter(v=>v!==r)
     }
     break
    }
    default:return fail('지원하지 않는 요청입니다.')
   }
 }
 t.revision=randomUUID()
 save(row)
 return owner?view():[200,{active:true}]
}
