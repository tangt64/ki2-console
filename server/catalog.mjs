import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {parse} from 'yaml'
import {nsOK} from './kube.mjs'

const run=promisify(execFile)
const root=process.env.KI2_CATALOG_DIR || fileURLToPath(new URL('./catalog/',import.meta.url))
function fail(code,message){throw Object.assign(Error(message),{code})}
export function catalog() {
  return readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory() && nsOK(d.name) && d.name!=='vm-schedule').map(d=>{
    const dir=join(root,d.name)
    const info=parse(readFileSync(join(dir,'Chart.yaml'),'utf8'))
    return {id:d.name,name:info.name,version:info.version,description:info.description,values:readFileSync(join(dir,'values.yaml'),'utf8')}
  })
}

async function helm(ctx,ns,args,values) {
  const dir=await mkdtemp(join(tmpdir(),'ki2-release-'))
  try {
    const {server,ca,cert,key,headers}=ctx.transport
    const user=cert?{'client-certificate-data':cert.toString('base64'),'client-key-data':key.toString('base64'),as:headers['Impersonate-User']}:{token:headers.authorization.slice(7)}
    if (cert && !/^ki2:terminal-lab:[1-9]\d*$/.test(user.as)) fail(403,'포털 사용자 확인 실패')
    const config={apiVersion:'v1',kind:'Config','current-context':'ki2',
      clusters:[{name:'c',cluster:{server:server.origin,'certificate-authority-data':ca?.toString('base64')}}],
      contexts:[{name:'ki2',context:{cluster:'c',user:'u',namespace:ns}}],users:[{name:'u',user}]}
    const file=join(dir,'config')
    await writeFile(file,JSON.stringify(config),{mode:0o600})
    if (values!==undefined) {
      await writeFile(join(dir,'values.yaml'),values,{mode:0o600})
      args.push('-f',join(dir,'values.yaml'))
    }
    const result=await run('helm',[...args,'--namespace',ns,'--kubeconfig',file],{
      timeout:200000,maxBuffer:4194304,windowsHide:true,env:{HELM_DRIVER:process.env.KI2_HELM_DRIVER==='configmap'?'configmap':'secret',PATH:process.env.PATH,HOME:dir,HELM_PLUGINS:join(dir,'plugins'),
        ...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot,TEMP:dir,USERPROFILE:dir}:{})}})
    return result.stdout
  } catch(e) {
    if (/forbidden|unauthorized/i.test(e.stderr||'')) fail(403,'Helm 작업 권한이 없습니다.')
    fail(422,'Helm 실행에 실패했습니다. 차트 값, 릴리스 및 클러스터 상태를 확인하세요.')
  } finally {await rm(dir,{recursive:true,force:true})}
}

export async function helmPlan(ctx,b) {
  const {namespace:ns,name,action}=b
  const releases=async c=>JSON.parse(await helm(c,ns,['list','-o','json','--max','1000']))
  if(action==='releases')return {items:(await releases(ctx)).map(({name,revision,status,chart})=>({name,revision,status,chart}))}
  const history=async c=>JSON.parse(await helm(c,ns,['history',name,'-o','json']))
  if(action==='history')return {items:(await history(ctx)).map(({revision,chart,status})=>({revision,chart,status}))}
  const fresh=action==='install'
  const revision=async c=>String((await history(c)).at(-1).revision)
  const original=fresh?null:await revision(ctx)
  const before=fresh?'':await helm(ctx,ns,['get','manifest',name])
  let args,values,after=''
  if(action==='uninstall') args=['uninstall',name]
  else if(action==='helmRollback') {
    if(!/^[1-9]\d*$/.test(String(b.revision)) || String(b.revision)===original)fail(400,'이전 리비전을 선택하세요.')
    after=await helm(ctx,ns,['get','manifest',name,'--revision',String(b.revision)])
    args=['rollback',name,String(b.revision)]
  } else {
    const chart=catalog().find(item=>item.id===b.chart)
    if(!chart || typeof b.values!=='string')fail(400,'카탈로그 차트와 값을 선택하세요.')
    values=b.values
    const dir=join(root,chart.id)
    after=await helm(ctx,ns,['template',name,dir,...(fresh?[]:['--is-upgrade'])],values)
    args=[action,name,dir,...(fresh?[]:['--reset-values'])]
  }
  return {before,after,execute:async current=>{
    if(!fresh && await revision(current)!==original)fail(409,'릴리스가 변경되었습니다. 다시 비교하세요.')
    await helm(current,ns,[...args,'--timeout','3m',...(action==='uninstall'?[]:['--wait'])],values)
  }}
}
