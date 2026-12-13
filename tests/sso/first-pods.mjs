export function httpFailure(status,stage){
  if(status===401)return 'session_expired'
  if(status===403)return 'permission_denied'
  if(status===502)return stage==='pods'?'cluster_unreachable':'gateway_unavailable'
  if(status===503)return 'gateway_unavailable'
  if(status===504)return 'response_timeout'
  if(status>=400)return 'http_error'
  return null
}

export function comparePods(expected,visible){
  const wanted=new Set(expected),actual=new Set(visible)
  const missing=[...wanted].filter(x=>!actual.has(x)).sort()
  const extra=[...actual].filter(x=>!wanted.has(x)).sort()
  return {match:!missing.length&&!extra.length&&actual.size===visible.length,missing,extra,duplicates:visible.length-actual.size}
}

// Observe both the SSO launch and the first GET. Never refresh, retry, or change the selected namespace.
export async function firstPods(context,portal,button,{base,version,expected,expectedClient,slowMs=10000,timeoutMs=60000}){
  const started=performance.now()
  let stop,stage='sso'
  const failure=new Promise(resolve=>{stop=resolve})
  const timer=setTimeout(()=>stop({result:'response_timeout',stage}),timeoutMs)
  const existing=new Set(context.pages())
  let onResponse
  const response=new Promise(resolve=>{
    onResponse=r=>{
      const u=new URL(r.url())
      if(u.origin!==base.origin)return
      const launch=u.pathname===base.pathname.replace(/ki2\/$/,'console-launch')
      const document=u.pathname===base.pathname
      const pods=u.pathname===base.pathname+'api/v1/pods'
      if(!(launch||document||pods))return
      if(pods&&r.request().method()!=='GET')return
      if((document||pods)&&existing.has(r.frame().page()))return
      const requestStage=pods?'pods':'sso'
      const reason=httpFailure(r.status(),requestStage)
      if(reason){stop({result:reason,stage:requestStage,status:r.status()});return}
      if(document)stage='pods'
      if(pods)resolve(r)
    }
    context.on('response',onResponse)
  })
  try{
    const read=async()=>{
      await button.click({timeout:timeoutMs})
      const r=await response
      const page=r.frame().page()
      if(existing.has(page))return {result:'unexpected_tab'}
      if(new URL(r.url()).searchParams.has('namespace'))return {result:'unexpected_scope'}
      const body=await r.json()
      if(body.truncated||body.partial)return {result:'partial_list'}
      await page.getByRole('heading',{name:'Pods',exact:true}).waitFor({timeout:timeoutMs})
      await page.getByText(version,{exact:true}).waitFor({timeout:timeoutMs})
      if(expectedClient){
        const actual=await page.locator('body').getAttribute('data-api-client')
        if(actual!==expectedClient)return {result:'gateway_mismatch',expectedClient,actualClient:actual}
      }
      await page.waitForFunction(()=>/^\d+개(?:$|\s)/.test(document.querySelector('#notice')?.textContent?.trim()||''),null,{timeout:timeoutMs})
      const visible=await page.locator('#items li').evaluateAll(rows=>rows.map(row=>row.querySelector('.space').textContent+'/'+row.querySelector('strong').textContent))
      const ns=await page.getByRole('combobox',{name:'네임스페이스'}).inputValue()
      if(ns)return {result:'unexpected_scope'}
      const diff=comparePods(expected,visible)
      const network=comparePods(expected,body.items.map(x=>x.namespace+'/'+x.name))
      return {result:diff.match&&network.match?'ok':'inventory_mismatch',count:visible.length,diff,network}
    }
    const result=await Promise.race([failure,read()])
    const elapsedMs=Math.round(performance.now()-started)
    return {...result,elapsedMs,slow:elapsedMs>=slowMs}
  }finally{clearTimeout(timer);context.off('response',onResponse)}
}
