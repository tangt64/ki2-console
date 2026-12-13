import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import https from 'node:https'

const run = promisify(execFile)
export const imageOK = image => /^[a-z0-9][a-z0-9.:-]*\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/.test(image || '')
export function portalClient(connection, userId, groups = []) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw Error('Invalid identity')
  const { server, ca, cert, key } = connection
  return (path, method = 'GET', body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
    const req = https.request({ hostname: server.hostname.replace(/^\[|\]$/g,''), port: server.port || 443,
      ca, cert, key, path, method, signal: AbortSignal.timeout(12000),
      headers: { ...(payload ? { 'Content-Length': payload.length } : {}), 'Impersonate-User': 'ki2:terminal-lab:' + userId, ...(groups.length ? {'Impersonate-Group':groups} : {}), 'Content-Type': 'application/json', Accept: 'application/json' }
    }, res => {
      const parts = []
      let bytes = 0
      res.on('error', reject)
      res.on('data', chunk => {
        bytes += chunk.length
        if (bytes > 8388608) res.destroy(Error('Response too large'))
        else parts.push(chunk)
      })
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(parts).toString() || '{}') }) }
        catch { if ([403,404].includes(res.statusCode)) resolve({status:res.statusCode,data:{}}); else reject(Error('Invalid response')) }
      })
    })
    req.on('error', reject)
    req.end(payload)
  })
}

// Rebuild a minimal kubeconfig. Never pass source plugins, paths or proxy settings to Helm.
export async function install({ goBinary, connection, userId, image, chart, execute = run, pullSecret = "", allNamespaces = false, reconcileBinding = false }) {
  if (!imageOK(image) || !Number.isSafeInteger(userId) || userId < 1 || !isAbsolute(chart)) throw Error('Invalid release')
  if(pullSecret&&!/^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(pullSecret))throw Error('Invalid pull secret')
  if(typeof allNamespaces!=='boolean'||typeof reconcileBinding!=='boolean')throw Error('Invalid access policy')
  const { server, ca, cert, key } = connection
  const data = b => b.toString('base64')
  if(goBinary){
    if(!isAbsolute(goBinary))throw Error('Invalid Go binary')
    const body={server:server.origin,ca:data(ca),cert:data(cert),key:data(key),chart,image,userID:userId,pullSecret,allNamespaces,reconcileBinding,alerts:process.env.KI2_AUTO_ALERTS==='true'}
    return new Promise((resolve,reject)=>{
      const child=execFile(goBinary,['bootstrap'],{timeout:240000,windowsHide:true,env:{PATH:process.env.PATH}},err=>err?reject(Error('Helm SDK installation failed')):resolve())
      child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(body))
    })
  }
  const config = { apiVersion:'v1', kind:'Config', 'current-context':'ki2',
    clusters:[{name:'workload',cluster:{server:server.origin,'certificate-authority-data':data(ca)}}],
    users:[{name:'installer',user:{'client-certificate-data':data(cert),'client-key-data':data(key)}}],
    contexts:[{name:'ki2',context:{cluster:'workload',user:'installer'}}] }
  const dir = await mkdtemp(join(tmpdir(),'ki2-'))
  try {
    const file = join(dir,'config')
    await writeFile(file, JSON.stringify(config), {mode:0o600,flag:'wx'})
    await execute('helm', ['upgrade','--install','ki2-console',chart,'--namespace','ki2-system','--create-namespace',
      '--kubeconfig',file,'--set-string','image='+image,'--set-string','terminalLab.userId='+userId,
      '--set-string','registry.pullSecret='+pullSecret,'--set','terminalLab.allNamespaces='+allNamespaces,
      '--set','terminalLab.reconcileBinding='+reconcileBinding,
      '--rollback-on-failure','--wait','--timeout','3m','--history-max','3'], {
      timeout:240000, windowsHide:true, env:{ PATH:process.env.PATH, HOME:dir, HELM_PLUGINS:join(dir,'plugins'),
        ...(process.platform === 'win32' ? { SystemRoot:process.env.SystemRoot, TEMP:dir, USERPROFILE:dir } : {}) }
    })
  } finally { await rm(dir,{recursive:true,force:true}) }
}
