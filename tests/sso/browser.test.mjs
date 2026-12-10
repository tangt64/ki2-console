import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {chromium} from 'playwright'
import {firstPods,comparePods} from './first-pods.mjs'
const root=new URL('https://ki2.test/api/magnum/clusters/1/ki2/')
const version='v0.2.0-beta.1'
const items=[{name:'same',namespace:'one',phase:'Running'},{name:'same',namespace:'two',phase:'Running'}]
const expected=items.map(p=>p.namespace+'/'+p.name)
test('첫 조회와 네임스페이스 입력 폼',async t=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 t.after(()=>browser.close())
 for(const scenario of ['ok','forbidden','expired','slow','timeout','deadline','mismatch','namespace']){
  await t.test(scenario,async()=>{
   const ctx=await browser.newContext()
   try{
    let preview,confirmed=false
    const source={apiVersion:'v1',kind:'Namespace',metadata:{name:'one',resourceVersion:'12',labels:{team:'old'},annotations:{owner:'original'}},spec:{finalizers:['kubernetes']}}
    const namespaces=new Map([[source.metadata.name,source]])
    await ctx.route('https://ki2.test/**',async route=>{
     const req=route.request(),path=new URL(req.url()).pathname
     const reply=(json,status=200)=>route.fulfill({json,status})
     if(path==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<form method="post" target="_blank" rel="noopener" action="/api/magnum/clusters/1/console-launch"><button>KI² Console</button></form>'})
     if(path.endsWith('/console-launch'))return route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(root.href)+')</script>'})
     if(path===root.pathname||path.endsWith('/live.js')){
      const html=path===root.pathname
      return route.fulfill({contentType:html?'text/html; charset=utf-8':'application/javascript',body:await readFile(new URL('../../web/live.'+(html?'html':'js'),import.meta.url))})
     }
     if(path==='/api/magnum/clusters')return reply({clusters:[{id:1,name:'lab-one',ki2Console:true},{id:2,name:'lab-two',ki2Console:true},{id:3,name:'hidden',ki2Console:false}]})
     if(path.endsWith('/pods')){
      if(scenario==='forbidden')return reply({},403)
      if(scenario==='expired')return reply({},401)
      if(scenario==='timeout')return reply({},504)
      if(scenario==='deadline')return
      if(scenario==='slow')await new Promise(r=>setTimeout(r,400))
      return reply({items})
     }
     if(path.endsWith('/namespaces'))return reply({items:Array.from(namespaces.keys(),name=>({name,phase:'Active'}))})
     if(path.endsWith('/operations')){
      const b=req.postDataJSON()
      if(b.action==='read')return reply({namespaceObject:namespaces.get(b.name)})
      if(['create','update','delete'].includes(b.action)){preview=b;return reply({ticket:'fixture',before:'',after:b.yaml||''})}
      if(b.action==='confirm'){
        assert.equal(b.ticket,'fixture')
        if(preview.action==='delete') namespaces.delete(preview.name)
        else namespaces.set(preview.name,JSON.parse(preview.yaml))
        confirmed=true
        return reply({})
      }
     }
     return route.fulfill({status:404})
    })
    const portal=await ctx.newPage()
    await portal.goto(root.origin)
    const result=await firstPods(ctx,portal,portal.getByRole('button',{name:'KI² Console'}),{base:root,version,expected:scenario==='mismatch'?['one/wrong']:expected,slowMs:scenario==='slow'?300:10000,timeoutMs:scenario==='deadline'?1800:12000})
    assert.equal(result.result,({forbidden:'permission_denied',expired:'session_expired',timeout:'response_timeout',deadline:'response_timeout',mismatch:'inventory_mismatch'})[scenario]||'ok')
    if(scenario==='slow')assert.equal(result.slow,true)
    if(scenario!=='namespace')return
    const page=ctx.pages().find(p=>p!==portal)
    const selector=page.getByRole('combobox',{name:'클러스터 선택'})
    assert.deepEqual(await selector.locator('option').allTextContents(),['lab-one','lab-two'])
    assert.equal(await selector.inputValue(),'1')
    await page.getByText('클러스터 관리',{exact:true}).click()
    await page.getByRole('button',{name:'Namespaces',exact:true}).click()
    const ui=page.locator('#namespaceDialog')
    await page.locator('#new').click()
    await ui.getByLabel('이름',{exact:true}).fill('sample-team')
    await ui.getByRole('button',{name:'레이블 추가'}).click()
    await ui.getByLabel('레이블 키').fill('team')
    await ui.getByLabel('레이블 값').fill('infra')
    await ui.getByRole('button',{name:'변경 사항 확인'}).click()
    await page.locator('#diff').waitFor()
    assert.equal(confirmed,false)
    assert.deepEqual(JSON.parse(preview.yaml).metadata,{name:'sample-team',labels:{team:'infra'}})
    await page.locator('#apply').click()
    const created=page.getByRole('listitem').filter({hasText:'sample-team'})
    await created.waitFor()
    await page.getByRole('listitem').filter({hasText:'one'}).getByRole('button',{name:'네임스페이스 관리'}).click()
    await ui.waitFor()
    assert.equal(await ui.getByLabel('이름',{exact:true}).evaluate(el=>el.readOnly),true)
    await ui.getByLabel('레이블 값').fill('new')
    await ui.getByRole('button',{name:'변경 사항 확인'}).click()
    await page.locator('#diff').waitFor()
    assert.equal(confirmed,true)
    assert.equal(preview.action,'update')
    const obj=JSON.parse(preview.yaml)
    assert.equal(obj.metadata.resourceVersion,'12')
    assert.deepEqual(obj.metadata.annotations,source.metadata.annotations)
    assert.deepEqual(obj.spec,source.spec)
    assert.equal(obj.metadata.labels.team,'new')
    assert.equal(namespaces.get('one').metadata.labels.team,'old')
    await page.locator('#apply').click()
    await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
    assert.equal(namespaces.get('one').metadata.labels.team,'new')
    await created.getByRole('button',{name:'삭제'}).click()
    await page.locator('#diff').waitFor()
    assert.equal(preview.action,'delete')
    assert.equal(namespaces.has('sample-team'),true)
    await page.getByRole('button',{name:'삭제 확인'}).click()
    await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
    assert.equal(namespaces.has('sample-team'),false)
    assert.equal(await created.count(),0)
   }finally{await ctx.close()}
  })
 }
 assert.equal(comparePods(expected,[expected[0],expected[0]]).match,false)
})
