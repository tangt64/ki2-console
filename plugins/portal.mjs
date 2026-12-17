import {membership,teamOperation,needsCleanup,cleanupAccess} from './team.mjs'
import {portalSampling} from './portal-sampling.mjs'
import {operationsWorker,usesGo} from './go-operations.mjs'
import {goList} from './go-list.mjs'
import {sameOrigin,xterm,noVNCAssets} from '../server/assets.mjs'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { install, imageOK, portalClient } from './helm.mjs'
import { listResources, resources } from '../server/kube.mjs'

const base = '/api/magnum/clusters/:id/ki2'
const matches = (row, record) => row && record && row.id === Number(record.id)
  && row.userId === Number(record.userId) && row.clusterUuid === record.clusterUuid
  && row.projectName === record.projectName && record.clusterTemplateId !== 'external-capo'
const ready = r => r?.status === 'create_complete'
const invalid = r => !r || /delet|fail|error|reject/i.test(r.status)

export function portal({ root, chart, image, find, inspect, context, authorize, audit, lock,
  deploy = install, client = portalClient, goBinary = process.env.KI2_GO_BINARY, now = Date.now, onReady, existingIds = [],
  pullSecret = '', allNamespaces = false, reconcileBinding = false, resolveGroups, scaleSession }) {
  if (!imageOK(image)) throw Error('KI2_CONSOLE_IMAGE requires a registry digest')
  const apiClient=readFileSync(new URL('../web/live.html',import.meta.url),'utf8').match(/data-api-client="([a-zA-Z0-9.-]+)"/)?.[1]??'v0.2.0-beta.1'
  const go=goBinary?operationsWorker(goBinary):null
  const sampling=portalSampling({now,session:go&&scaleSession,read:id=>read(id),find,authorize,inspect,context,
    member:membership,run:(...args)=>go.run(...args),
    lease:(id,uid,m,ns)=>({path:resolve(file(id)),uid,key:m.key,epoch:m.epochs?.[ns]||''})})
  mkdirSync(root,{recursive:true,mode:0o700})
  const file = id => join(root,String(id)+'.json')
  const read = id => {
    if (!Number.isSafeInteger(id) || id < 1) return null
    try { return JSON.parse(readFileSync(file(id),'utf8')) } catch { return null }
  }
  function save(row) {
    const tmp = join(root,randomUUID()+'.tmp')
    writeFileSync(tmp, JSON.stringify(row),{mode:0o600,flag:'wx'})
    renameSync(tmp,file(row.id))
  }
  const eligible = (record,user) => record && existingIds.includes(Number(record.id)) &&
    Number(record.userId)===Number(user?.id) && !!record.clusterUuid && ready(record) &&
    record.clusterTemplateId!=='external-capo'
  function enqueue(record,uid) {
    const id = Number(record.id), userId = Number(record.userId)
    if (!Number.isSafeInteger(id) || id<1 || !Number.isSafeInteger(userId) || userId<1 ||
      !record.projectName || !record.clusterUuid || record.clusterTemplateId === 'external-capo' || read(id)) return
    save({id,userId,projectName:record.projectName,clusterUuid:record.clusterUuid,state:'pending',attempt:0,...(uid?{uid}:{})})
  }
  async function reconcile(id) {
    const row = read(id)
    if (!row || row.id !== id || ['ready','stopped'].includes(row.state) || row.next > now()) return
    try {
      const record = await find(id)
      if (!matches(row,record) || invalid(record)) return save({...row,state:'stopped'})
      const live = await inspect(record)
      if (!live.uid || (row.uid && row.uid !== live.uid) || invalid(live)) return save({...row,state:'stopped'})
      row.uid = live.uid
      save(row)
      if (!ready(live)) return
      const conn = await context(record,row.uid)
      if (row.state !== 'waiting') {
        await deploy({goBinary,connection:conn,userId:row.userId,chart,image,pullSecret,allNamespaces,reconcileBinding})
        row.state = 'waiting'
        save(row)
      }
      if (!await conn.available()) throw Error('Gateway not ready')
      const latest=await find(id)
      if(!matches(row,latest)||invalid(latest))return save({...row,state:'stopped'})
      const checked=await inspect(latest)
      if(row.uid!==checked.uid)return save({...row,state:'stopped'})
      if(!ready(checked))throw Error('Cluster not ready')
      if(!ready(latest)&&onReady)await onReady(latest,row.uid)
      save({...row,state:'ready',next:0})
    } catch {
      row.attempt++
      row.next = now() + Math.min(900000,15000 * 2 ** Math.min(6,row.attempt))
      save(row)
      console.warn('KI2 retry scheduled', {id,attempt:row.attempt,state:row.state})
    }
  }
  let running = false
  async function tick() {
    if (running) return
    running = true
    try {
      for (const name of readdirSync(root)) {
        if (!/^[1-9]\d*\.json$/.test(name)) continue
        const id = Number(name.split('.')[0]), row = read(id)
        if(needsCleanup(row,now())){
          try{
            await lock('capo-cluster:'+id,async()=>{
              const latest=read(id)
              if(!needsCleanup(latest,now()))return
              let call
              await cleanupAccess(latest,now(),save,async()=>{
                if(call)return call
                const record=await find(id)
                if(!matches(latest,record)||!ready(record))throw Error('Cluster changed')
                const live=await inspect(record)
                if(!ready(live)||live.uid!==latest.uid)throw Error('Cluster changed')
                call=client(await context(record,latest.uid),latest.userId)
                return call
              })
            })
          }catch{console.warn('KI² 만료 권한 정리 재시도',id)}
        }
        if (row && !['ready','stopped'].includes(row.state) && !(row.next > now()))
          await lock('capo-cluster:'+id, () => reconcile(id))
      }
    } finally { running = false }
  }

  function decorate(user, records) {
    return records.map(record => {
      const row = read(Number(record.id))
      if(!row&&eligible(record,user)&&user?.cloudConsoleAccess?.projects?.includes(record.projectName))return {...record,ki2Installable:true}
      if (!matches(row,record) || row.userId !== Number(user?.id) ||
        !user.cloudConsoleAccess?.projects?.includes(record.projectName)) return record
      return {...record, ki2State:row.state, ki2Console:row.state === 'ready' && ready(record)}
    })
  }
  const handle = (action,assetFile) => async (req,res) => {
    res.set('Cache-Control','private, no-store')
    res.set('Referrer-Policy','no-referrer')
    res.set('X-Content-Type-Options','nosniff')
    res.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    try {
      const id = Number(req.params.id), row = read(id)
      const actorId=Number(req.user.id)
      if (!row || row.state !== 'ready' || !Number.isSafeInteger(actorId)||actorId<1) return res.sendStatus(404)
      const owner=actorId===row.userId
      const member=owner?null:membership(row,actorId,now())
      if(!owner&&!member)return res.sendStatus(404)
      const stream=member&&action==='ops'&&['exec','log','poll','close','vmconsole','vmvnc'].includes(req.body?.action)
      const currentMember=()=>membership(read(id)??{},actorId,now())
      const stillAllowed=()=>{
        if(owner)return true
        const current=currentMember()
        return stream?current?.key===member.key:current?.revision===member.revision
      }
      const record = await find(id)
      if (!matches(row,record) || !ready(record) || !await authorize(req,record)) return res.sendStatus(403)
      const live = await inspect(record)
      if (!row.uid || row.uid !== live.uid || !ready(live)) return res.sendStatus(409)
      if(!stillAllowed())return res.sendStatus(403)
      if (action === 'launch') {
        await audit(req,record,'launch',303)
        return res.redirect(303,base.replace(':id',String(id))+'/')
      }
      if(action==='ops'&&!sameOrigin(req))return res.sendStatus(403)
      if(action==='ops'&&req.body?.action==='team'){
        if(!req.sessionID)return res.sendStatus(401)
        const [status,data]=await lock('capo-cluster:'+id,async()=>{
          const latest=read(id)
          if(!matches(latest,record)||latest.uid!==live.uid||latest.state!=='ready')return [409,{error:'클러스터가 변경됐습니다.'}]
          return teamOperation(latest,actorId,req.body,now(),save,async()=>client(await context(record,row.uid),actorId))
        })
        await audit(req,record,'team.'+String(req.body.op).replace(/[^a-z]/g,'').slice(0,12),status,req.body.namespace)
        return res.status(status).json(data)
      }
      if(member&&!member.active){
        if(action==='html')return res.type('html').send('<!doctype html><html lang="ko"><meta charset="utf-8"><title>KI² 초대</title><main style="margin:10vh auto;max-width:440px"><h1>KI² Console · 클러스터 '+id+'</h1><p>터미널랩 계정 #'+actorId+'에 대한 초대입니다. 수락 후 소유자가 지정한 권한으로 접속합니다.</p><button>초대 수락</button></main><script src="./web/live.js"></script></html>')
        if(action==='js')return res.type('js').send(`document.querySelector('button').onclick=async function(){this.disabled=true;try{const r=await fetch('./api/operations',{method:'POST',headers:{'Content-Type':'application/json','X-KI2-Action':'1','X-KI2-Client':${JSON.stringify(apiClient)}},body:JSON.stringify({action:'team',op:'accept'})});if(r.ok)return location.reload()}catch{}this.textContent='초대를 확인할 수 없습니다. 다시 열어 주세요.'}`)
        return res.sendStatus(403)
      }
      let groups=member?.groups||[],membershipRevision=member?.revision
      if((action==='ops'||action==='list')&&owner&&resolveGroups){
        const membership=await resolveGroups(req.user,record)
        const ids=membership?.ids
        membershipRevision=membership?.revision
        if(typeof membershipRevision!=='string'||!membershipRevision||membershipRevision.length>128||
          !Array.isArray(ids)||ids.length>24||ids.some(id=>typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id)))return res.sendStatus(403)
        groups=[...new Set(ids)].sort().map(id=>'ki2:terminal-lab:group:'+id)
      }
      if (action === 'ops') {
        const sessionScope=[id,row.uid,actorId,req.sessionID]
        // A duration edit or another member's changes must not rotate a live stream's identity.
        if(stream)sessionScope.push(member.key)
        else if(membershipRevision!==undefined)sessionScope.push(membershipRevision,...groups)
        const ns=req.body?.namespace
        const lease=stream&&['log','exec','vmconsole','vmvnc'].includes(req.body.action)
          ?{path:resolve(file(id)),uid:row.uid,key:member.key,epoch:Object.hasOwn(member.epochs??{},ns)?member.epochs[ns]:''}:undefined
        const refreshLease=lease?()=>{
          const current=currentMember()
          if(!current||current.key!==lease.key||!current.active)return false
          const epoch=Object.hasOwn(current.epochs??{},ns)?current.epochs[ns]:''
          return epoch===lease.epoch?(current.accessUntil??Infinity):false
        }:undefined
        const actor=JSON.stringify(sessionScope)
        if(go){
          if(!req.sessionID)return res.sendStatus(401)
          if(!usesGo(req.body)){
            const action=req.body?.action
            if(action==='confirm')return res.status(409).json({error:'변경 비교를 다시 실행하세요.'})
            if(action==='poll'||action==='close')return res.status(404).json({error:'세션을 다시 연결하세요.'})
            return res.status(400).json({error:'지원하지 않는 작업입니다.'})
          }
          const conn=await context(record,row.uid)
          if(!stillAllowed())return res.sendStatus(403)
          const stream=req.body.action==='confirm'&&req.body.helmstream===true
          const frame=(status,data)=>{
            if(res.destroyed||res.writableEnded)return
            if(!res.headersSent)res.set({'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Accel-Buffering':'no'})
            res.write(JSON.stringify([status,data])+'\n')
            res.flush?.()
          }
          const onLog=stream?log=>{if(stillAllowed())frame(102,{log})}:undefined
          const [status,data]=await go.run(conn,actorId,actor,req.body,groups,member?.accessUntil,lease,onLog)
          if(req.body.action!=='poll'||status!==200)await audit(req,record,req.body.action,status,req.body.namespace)
          if(stream){
            if(stillAllowed())frame(status,data)
            else frame(403,{error:'접근 권한이 만료되었습니다.'})
            return res.end()
          }
          if(!stillAllowed())return res.sendStatus(403)
          if(status===200&&['cluster-info','scale-history'].includes(req.body.action)&&data&&(!owner||!resolveGroups)){
            data.portalBackground=sampling.add({id,uid:row.uid,user:actorId,sessionID:req.sessionID,key:member?.key,body:req.body})
          }
          return res.status(status).json(data)
        }
        const local=['poll','close','audit','catalog'].includes(req.body?.action)
        const conn=local?null:await context(record,row.uid)
        if(!stillAllowed())return res.sendStatus(403)
        const transport={...conn,headers:{'Impersonate-User':'ki2:terminal-lab:'+actorId,...(groups.length?{'Impersonate-Group':groups}:{})}}
        const {operate}=await import('../server/operations.mjs')
        const [status,data]=await operate({actor,transport,accessUntil:member?.accessUntil,refreshLease,call:local?null:client(conn,actorId,groups),
          audit:e=>audit(req,record,e.action,e.status,e.namespace,e)},req.body)
        if(!stillAllowed())return res.sendStatus(403)
        return res.status(status).json(data)
      }
      if(action==='css'||action==='xterm')return res.type(action==='css'?'css':'js').send(xterm(action==='css'))
      if (action === 'list') {
        const kind = req.params.resource
        if (!Object.hasOwn(resources,kind)) return res.sendStatus(404)
        const conn = await context(record,row.uid)
        if(!stillAllowed())return res.sendStatus(403)
        const [status,data] = goBinary
          ? await goList(goBinary,conn,actorId,kind,req.query.namespace,groups)
          : await listResources(client(conn,actorId,groups),kind,req.query.namespace)
        await audit(req,record,'list.'+kind,status,status === 400 ? null : req.query.namespace)
        if(!stillAllowed())return res.sendStatus(403)
        return res.status(status).json(data)
      }
      if(action==='vnc-asset')return res.type('js').send(readFileSync(assetFile))
      const asset = ({'yaml-js':'yaml-editor.js','yaml-css':'yaml-editor.css',html:'live.html'})[action] ?? 'live.js'
      if(go&&owner&&action==='html'){
        const html=readFileSync(new URL('../web/live.html',import.meta.url),'utf8')
        return res.type('html').send(html.replace('<body ','<body data-cluster-provider="terminal-lab" '))
      }
      if(!go&&action==='html')return res.type('html').send(readFileSync(new URL('../web/live.html',import.meta.url),'utf8').replace(' data-backend="go"',''))
      return res.type(asset.split('.')[1]).send(readFileSync(new URL('../web/'+asset,import.meta.url)))
    } catch { if(res.headersSent)return res.end();return res.sendStatus(503) }
  }
  function register(app,auth,legacy) {
    app.post(base+'/install',auth,async(req,res)=>{
      res.set('Cache-Control','no-store')
      if(!sameOrigin(req))return res.sendStatus(403)
      const id=Number(req.params.id)
      if(!Number.isSafeInteger(id)||id<1||!existingIds.includes(id))return res.sendStatus(404)
      try{
        const code=await lock('capo-cluster:'+id,async()=>{
          const record=await find(id)
          if(!record||Number(record.userId)!==Number(req.user.id)||!await authorize(req,record))return 403
          if(!eligible(record,req.user)||read(id))return 409
          const live=await inspect(record)
          if(!ready(live)||!live.uid)return 409
          await audit(req,record,'install',202)
          enqueue(record,live.uid)
          return 202
        })
        return res.sendStatus(code)
      }catch{return res.sendStatus(503)}
    })
    const launch = handle('launch')
    app.post('/api/magnum/clusters/:id/console-launch',auth,(req,res) =>
      read(Number(req.params.id)) ? launch(req,res) : legacy(req,res))
    app.post(base+'/api/operations',auth,handle('ops'))
    app.get(base+'/web/xterm.js',auth,handle('xterm'))
    app.get(base+'/web/xterm.css',auth,handle('css'))
    app.get(base+'/',auth,handle('html'))
    app.get(base+'/web/yaml-editor.js',auth,handle('yaml-js'))
    app.get(base+'/web/yaml-editor.css',auth,handle('yaml-css'))
    app.get(base+'/web/live.js',auth,handle('js'))
    if(go){
      app.get(base+'/web/vnc.js',auth,handle('vnc-asset',new URL('../web/vnc.js',import.meta.url)))
      for(const [path,file] of noVNCAssets())app.get(base+path,auth,handle('vnc-asset',file))
    }
    app.get(base+'/api/v1/:resource',auth,handle('list'))
  }
  return {enqueue,tick,decorate,register,close:()=>{sampling.close();go?.close()}}
}
