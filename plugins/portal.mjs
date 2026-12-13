import {operationsWorker,usesGo} from './go-operations.mjs'
import {goList} from './go-list.mjs'
import {sameOrigin,xterm,noVNCAssets} from '../server/assets.mjs'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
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
  pullSecret = '', allNamespaces = false, reconcileBinding = false, resolveGroups }) {
  if (!imageOK(image)) throw Error('KI2_CONSOLE_IMAGE requires a registry digest')
  const go=goBinary?operationsWorker(goBinary):null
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
  const handle = (action,file) => async (req,res) => {
    res.set('Cache-Control','private, no-store')
    res.set('Referrer-Policy','no-referrer')
    res.set('X-Content-Type-Options','nosniff')
    res.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    try {
      const id = Number(req.params.id), row = read(id)
      if (!row || row.state !== 'ready' || row.userId !== Number(req.user.id)) return res.sendStatus(404)
      const record = await find(id)
      if (!matches(row,record) || !ready(record) || !await authorize(req,record)) return res.sendStatus(403)
      const live = await inspect(record)
      if (!row.uid || row.uid !== live.uid || !ready(live)) return res.sendStatus(409)
      if (action === 'launch') {
        await audit(req,record,'launch',303)
        return res.redirect(303,base.replace(':id',String(id))+'/')
      }
      if(action==='ops'&&!sameOrigin(req))return res.sendStatus(403)
      let groups=[],membershipRevision
      if((action==='ops'||action==='list')&&resolveGroups){
        const membership=await resolveGroups(req.user,record)
        const ids=membership?.ids
        membershipRevision=membership?.revision
        if(typeof membershipRevision!=='string'||!membershipRevision||membershipRevision.length>128||
          !Array.isArray(ids)||ids.length>24||ids.some(id=>typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id)))return res.sendStatus(403)
        groups=[...new Set(ids)].sort().map(id=>'ki2:terminal-lab:group:'+id)
      }
      if (action === 'ops') {
        const sessionScope=[id,row.uid,row.userId,req.sessionID]
        if(membershipRevision!==undefined)sessionScope.push(membershipRevision,...groups)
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
          const [status,data]=await go.run(conn,row.userId,actor,req.body,groups)
          if(req.body.action!=='poll'||status!==200)await audit(req,record,req.body.action,status,req.body.namespace)
          return res.status(status).json(data)
        }
        const local=['poll','close','audit','catalog'].includes(req.body?.action)
        const conn=local?null:await context(record,row.uid)
        const transport={...conn,headers:{'Impersonate-User':'ki2:terminal-lab:'+row.userId,...(groups.length?{'Impersonate-Group':groups}:{})}}
        const {operate}=await import('../server/operations.mjs')
        const [status,data]=await operate({actor,transport,call:local?null:client(conn,row.userId,groups),
          audit:e=>audit(req,record,e.action,e.status,e.namespace,e)},req.body)
        return res.status(status).json(data)
      }
      if(action==='css'||action==='xterm')return res.type(action==='css'?'css':'js').send(xterm(action==='css'))
      if (action === 'list') {
        const kind = req.params.resource
        if (!Object.hasOwn(resources,kind)) return res.sendStatus(404)
        const conn = await context(record,row.uid)
        const [status,data] = goBinary
          ? await goList(goBinary,conn,row.userId,kind,req.query.namespace,groups)
          : await listResources(client(conn,row.userId,groups),kind,req.query.namespace)
        await audit(req,record,'list.'+kind,status,status === 400 ? null : req.query.namespace)
        return res.status(status).json(data)
      }
      if(action==='vnc-asset')return res.type('js').send(readFileSync(file))
      const asset = ({'yaml-js':'yaml-editor.js','yaml-css':'yaml-editor.css',html:'live.html'})[action] ?? 'live.js'
      if(!go&&action==='html')return res.type('html').send(readFileSync(new URL('../web/live.html',import.meta.url),'utf8').replace(' data-backend="go"',''))
      return res.type(asset.split('.')[1]).send(readFileSync(new URL('../web/'+asset,import.meta.url)))
    } catch { return res.sendStatus(503) }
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
  return {enqueue,tick,decorate,register,close:()=>go?.close()}
}
