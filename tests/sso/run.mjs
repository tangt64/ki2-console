import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {firstPods,httpFailure} from './first-pods.mjs'
const env=process.env
if(!env.KI2_SSO_STATE||!env.KI2_KUBE_CONTEXT)throw Error('KI2_SSO_STATE와 KI2_KUBE_CONTEXT가 필요합니다.')
const origin=new URL(env.KI2_PORTAL_ORIGIN||'https://www.terminal-lab.kr').origin
const browser=await chromium.launch({channel:env.BROWSER_CHANNEL||'chrome'})
try{
  const ctx=await browser.newContext({storageState:env.KI2_SSO_STATE})
  const report=async()=>{
    const session=await ctx.request.get(origin+'/api/auth/session',{maxRedirects:0})
    const user=await session.json().catch(()=>({}))
    if(!session.ok())return {result:httpFailure(session.status())||'unexpected_session',status:session.status()}
    if(!user.authenticated)return {result:'session_expired'}
    if(user.user?.username!=='test1'||Number(user.user?.id)!==135)return {result:'unexpected_user'}
    const pods=JSON.parse(execFileSync('kubectl',['--context',env.KI2_KUBE_CONTEXT,'--as=ki2:terminal-lab:135','--request-timeout=20s','get','pods','-A','-o','json'],{encoding:'utf8',maxBuffer:16*1024*1024}))
    const expected=pods.items.map(x=>x.metadata.namespace+'/'+x.metadata.name)
    const portal=await ctx.newPage()
    await portal.goto(origin+'/?view=magnum',{waitUntil:'domcontentloaded'})
    const button=portal.getByRole('button',{name:'KI² Console',exact:true})
    await button.first().waitFor()
    if(await button.count()!==1)throw Error('테스트 클러스터의 콘솔 버튼을 하나로 식별할 수 없습니다.')
    return firstPods(ctx,portal,button,{base:new URL('/api/magnum/clusters/1/ki2/',origin),expected,expectedClient:env.KI2_EXPECT_CLIENT,version:env.KI2_EXPECT_VERSION||'v0.2.0-beta.4'})
  }
  const result=await report()
  console.log(JSON.stringify(result))
  if(result.result!=='ok'||result.slow)process.exitCode=1
}finally{await browser.close()}
