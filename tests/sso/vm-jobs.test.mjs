import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {test} from 'node:test'
import {chromium} from 'playwright'

async function localPage(t){
 const server=spawn(process.execPath,['tools/dev/server.mjs'],{env:{...process.env,KI2_DEV_PORT:'0'},stdio:['ignore','pipe','inherit']})
 t.after(()=>server.kill())
 const lines=createInterface({input:server.stdout})
 const [ready]=await once(lines,'line')
 lines.close()
 const origin=ready.match(/http:\/\/127\.0\.0\.1:\d+/)[0]
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 t.after(()=>browser.close())
 const context=await browser.newContext()
 const page=await context.newPage()
 page.setDefaultTimeout(5000)
 await page.goto(origin)
 return page
}
test('KI² Guide의 자원 설명, 검색, 학습 모드와 모바일 매뉴얼',async t=>{
 const page=await localPage(t)
 await page.locator('#guideOpen').click()
 await page.locator('#guidePanel').getByText('파드',{exact:true}).waitFor()
 await page.locator('#guideBody').getByRole('button',{name:'매뉴얼',exact:true}).click()
 await page.locator('#guideSearch').fill('PVC')
 await page.locator('#guideIndex').getByText('PersistentVolumeClaims',{exact:true}).click()
 await page.locator('#guideBody').getByText(/회수 정책/).waitFor()
 await page.keyboard.press('Escape')
 await page.setViewportSize({width:375,height:812})
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.locator('#guideSearch').fill('no-such-guide')
 await page.locator('#guideCount').getByText(/일치하는 항목/).waitFor()
 await page.setViewportSize({width:1440,height:900})
 await page.locator('#guideReturn').click()
 await page.locator('#layoutButton').click()
 await page.getByLabel('학습 모드').check()
 await page.locator('#layoutDone').click()
 await page.locator('#guideHint').waitFor()
 await page.reload()
 await page.locator('#guideHint').waitFor()
})
test('클러스터 라이프사이클은 공급자와 권한을 구분하고 검토한 요청만 전송한다',async t=>{
 const page=await localPage(t),origin=new URL(page.url()).origin
 const {readFile}=await import('node:fs/promises')
 const html=await readFile('web/live.html','utf8')
 let owner=false,requests=[],profiles=0
 const base='/api/magnum/clusters/1/ki2/'
 const cluster={id:1,name:'lab',ki2Console:true,clusterUuid:'uuid',status:'failed',errorMessage:'용량 부족'}
 await page.route('**/api/magnum/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname
  if(path===base)return route.fulfill({contentType:'text/html; charset=utf-8',body:owner?html.replace('<body ','<body data-cluster-provider="terminal-lab" '):html})
  if(path.startsWith(base+'web/'))return route.continue()
  if(path===base+'api/operations'){
   if(request.postDataJSON().action==='cluster-info')return route.fulfill({json:{version:'v1.37.0',control:1,background:true,metricStatus:200,usageHistory:[{at:Date.now(),values:{'노드 CPU (m)':400,'노드 메모리 (MiB)':48}}],values:{Ready:1,'전체 워커':1},history:[{at:Date.now(),values:{Ready:1,'전체 워커':1}}]}})
   if(request.postDataJSON().action==='cluster-preflight')return route.fulfill({json:{nodes:{status:403},pods:{status:403},poddisruptionbudgets:{status:200,items:[{name:'api',namespace:'demo',allowed:0}]},backups:{status:404}}})
   return route.fulfill({json:{items:[]}})
  }
  if(path.startsWith(base))return route.continue()
  if(request.method()==='GET'&&path==='/api/magnum/clusters')return route.fulfill({json:{clusters:[cluster]}})
  if(path==='/api/magnum/templates'){
   profiles++
   return route.fulfill({json:{available:true,templates:[{id:'tiny',name:'테스트',allowedWorkerFlavors:['w1'],allowedControlPlaneFlavors:['c1'],kubernetesVersions:[{minor:'1.30',version:'v1.30.5'}]}]}})
  }
  if(path.endsWith('/workers')&&request.postDataJSON().action==='status')return route.fulfill({json:{phase:'변경 실패',reason:'예약 복구',attempts:[{started:new Date().toISOString(),before:3,target:2,reason:'예약 복구'}],ready:2,target:2,desired:2,stable:true}})
  requests.push([path,request.method(),request.postDataJSON()])
  if(path.endsWith('/workers')&&request.postDataJSON().action==='preview')return route.fulfill({json:request.postDataJSON().target===3?{current:2,target:3,revision:'x',quota:{instances:1,cores:2,ram:2048,volumes:1,volumeStorage:30,ports:2,available:{instances:2,cores:4,ram:4096,volumes:1,volumeStorage:56,ports:null}}}:{current:2,target:1,revision:'r',impact:{cases:2,worst:[500,104857600,6],capacity:[2000,209715200,110],pods:[],budgets:[{id:'test/api',needed:1,allowed:1}],reasons:[]}}})
  return route.fulfill({json:{message:'요청 접수'}})
 })
 const open=async()=>{
  await page.goto(origin+base)
  await openArea(page,'클러스터 운영')
  await page.click('#lifeOpen')
  await page.getByText('노드 · 전체 조회 권한 없음 · 확인 필요').waitFor()
  await page.getByText('demo / api · 허용 중단 0').waitFor()
 }
 await open()
 assert.equal(await page.isVisible('#lifeNew'),false)
 assert.equal(profiles,0)
 owner=true
 await open()
 await page.getByText('용량 부족',{exact:true}).waitFor()
 assert.equal(requests.length,0)
 await page.click('#lifeNew')
 await page.fill('#lifeForm [name=clusterName]','new-lab')
 await page.click('#lifeForm [type=submit]')
 await page.fill('#lifeForm [name=workers]','2')
 assert.equal(await page.isVisible('#lifeSubmit'),false)
 await page.click('#lifeForm [type=submit]')
 assert.equal(requests.length,0)
 await page.click('#lifeSubmit')
 await page.locator('#lifeMessage').filter({hasText:'요청 접수'}).waitFor()
 assert.deepEqual(requests,[['/api/magnum/clusters','POST',{name:'new-lab',clusterTemplateId:'tiny',clusterTemplateName:'테스트',kubernetesVersion:'1.30',masterCount:1,nodeCount:2,controlPlaneFlavor:'c1',workerFlavor:'w1'}]])
 await page.getByRole('button',{name:'CAPO 상태 갱신'}).click()
 await page.locator('#lifeMessage').filter({hasText:'요청 접수'}).waitFor()
 assert.deepEqual(requests[1],['/api/magnum/clusters/1/refresh','POST',{}])
 Object.assign(cluster,{status:'create_complete',nodeCount:2,errorMessage:''})
 await page.click('#lifeList')
 const field=page.getByLabel('목표 워커 수',{exact:false})
 await field.fill('1')
 const preview=page.getByRole('button',{name:'워커 사전 점검'})
 const apply=page.getByRole('button',{name:'워커 수 변경'})
 await preview.click()
 await apply.waitFor()
 await page.getByText(/Ready 2대.*예약 복구/).waitFor()
 await page.locator('#lifeClusterInfo').filter({hasText:'v1.37.0'}).waitFor()
 await page.locator('#workerTimeline svg').first().waitFor()
 assert.equal(await page.locator('#workerTimeline svg').count(),3)
 await page.locator('#workerTimeline').getByText(/백그라운드 30초/).waitFor()
 await page.locator('#lifePortal .scaleTimeline').filter({hasText:'3 → 2 · 예약 복구'}).waitFor()
 await page.getByText(/최소 여유.*500m/).waitFor()
 assert.equal(await page.locator('#lifePortal fieldset [role=status] .scaleTrack').count(),5)
 await page.getByText(/test\/api · 최대 중단/).waitFor()
 assert.equal(await apply.isDisabled(),true)
 await field.fill('3')
 assert.equal(await apply.isVisible(),false)
 await preview.click()
 await page.locator('#lifePortal table').filter({hasText:'무제한'}).waitFor()
 assert.equal(await page.locator('#lifePortal table tbody tr').count(),6)
 await field.fill('1')
 await preview.click()
 await page.getByLabel(/적용하려면 클러스터 이름/).fill('lab')
 await apply.click()
 await page.locator('#lifePortal fieldset [role=status]').filter({hasText:'요청 접수'}).waitFor()
 assert.deepEqual(requests.at(-1),['/api/magnum/clusters/1/workers','POST',{action:'apply',target:1,revision:'r',confirm:'lab'}])
 await page.click('#lifeBack')
 assert.equal(await page.isVisible('#lifePage'),false)
})
async function openArea(page,label){
 const header=page.locator('#nav>.nav-area>summary').getByText(label,{exact:true})
 const area=header.locator('..')
 if(await area.getAttribute('open')===null)await header.click()
}

test('VM 스냅샷·복원·마이그레이션은 선택한 대상의 명세 확인 후 요청된다', {timeout:45000}, async t=>{
 const page=await localPage(t)
 await openArea(page,'가상머신 관리')
 await page.getByText('가상머신',{exact:true}).click()
 const menu=name=>page.getByRole('button',{name,exact:true})
 const row=name=>page.getByRole('listitem').filter({hasText:name})
 await menu('VirtualMachine').click()
 async function review(source,action,job,target){
  await row(source).getByRole('button',{name:action,exact:true}).click()
  const form=page.locator('#vmActionForm')
  await form.getByLabel('작업 이름').fill(job)
  if(target)await form.getByLabel('복원 대상 VM 이름').fill(target)
  await form.getByRole('button',{name:'변경 사항 확인'}).click()
  await page.locator('#diff').waitFor()
  const manifest=JSON.parse(await page.locator('#after').textContent())
  assert.deepEqual(manifest.metadata,{name:job,namespace:'platform'})
  await page.locator('#apply').click()
  await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
  return manifest
 }
 const snapshot=await review('lab-vm','스냅샷 생성','review-snap')
 assert.equal(snapshot.kind,'VirtualMachineSnapshot')
 assert.equal(snapshot.spec.source.name,'lab-vm')
 const migration=await review('lab-vm','라이브 마이그레이션','review-move')
 assert.equal(migration.kind,'VirtualMachineInstanceMigration')
 assert.equal(migration.spec.vmiName,'lab-vm')
 await menu('VirtualMachineInstanceMigration').click()
 await row('review-move').getByRole('button',{name:'이동 상세'}).click()
 const details=page.locator('#migrationDetails')
 await details.getByText('lab-vm',{exact:true}).waitFor()
 await page.route('**/api/operations',r=>{
  if(r.request().postDataJSON().id!=='migration-details')return r.continue()
  return r.fulfill({json:{migration:{vmi:'lab-vm',phase:'Failed',sourceNode:'worker-1',targetNode:'worker-2',failureReason:'Migration timed out',conditions:[]}}})
 })
 await details.getByRole('button',{name:'상태 새로고침'}).click()
 await details.getByText('Migration timed out',{exact:true}).waitFor()
 assert.equal(await details.getByText('worker-1',{exact:true}).count(),1)
 assert.equal(await details.getByText('worker-2',{exact:true}).count(),1)
 await details.getByRole('button',{name:'닫기'}).click()

 await openArea(page,'가상머신 관리')
 await page.getByText('VM 스냅샷·복원',{exact:true}).click()
 await menu('VirtualMachineSnapshot').click()
 const restore=await review('review-snap','스냅샷 복원','review-restore','lab-vm')
 assert.equal(restore.kind,'VirtualMachineRestore')
 assert.equal(restore.spec.target.name,'lab-vm')
 assert.equal(restore.spec.virtualMachineSnapshotName,'review-snap')
 await menu('VirtualMachineRestore').click()
 await row('review-restore').waitFor()
 await openArea(page,'운영')
 await page.locator('#alerts').click()
 const applied=page.locator('#alertList article.success').filter({hasText:'review-snap'})
 assert.equal(await applied.count(),1)
 assert.match(await applied.innerText(),/변경을 적용했습니다/);
})
test('단계 입력·순서 변경·파이프라인 실행 요청',{timeout:45000},async t=>{
 const page=await localPage(t)
 const menu=name=>page.getByRole('button',{name,exact:true})
 await openArea(page,'배포')
 await page.getByText('CI 파이프라인',{exact:true}).click()
 await menu('Pipeline').click()
 await page.getByRole('heading',{name:/Pipeline · tekton/}).waitFor()
 await page.locator('#new').click()
 const form=page.locator('#pipelineForm')
 await form.getByLabel('파이프라인 이름').fill('release')
 await form.getByLabel('네임스페이스').fill('platform')
 await form.getByRole('button',{name:'단계 추가'}).click()
 const rows=form.locator('#pipelineSteps fieldset')
 async function fillStep(index,name,image,script){
  const row=rows.nth(index)
  await row.getByLabel('단계 이름').fill(name)
  await row.getByLabel('컨테이너 이미지').fill(image)
  await row.getByLabel('실행 명령어').fill(script)
 }
 await fillStep(0,'check','alpine:3','echo checked')
 await fillStep(1,'check','golang:1.26','go version\ngo test ./...')
 await menu('명세 검토').click()
 await page.getByText('단계 이름은 서로 달라야 합니다.').waitFor()
 await rows.nth(1).getByLabel('단계 이름').fill('build')
 await rows.nth(1).getByRole('button',{name:'위로'}).click()
 await menu('명세 검토').click()
 const editor=page.locator('#editor textarea')
 const spec=JSON.parse(await editor.inputValue())
 assert.deepEqual(spec.spec.tasks[0].taskSpec.steps,[
  {name:'build',image:'golang:1.26',script:'go version\ngo test ./...'},
  {name:'check',image:'alpine:3',script:'echo checked'},
 ])
 async function apply(){
  await page.locator('#preview').click()
  await page.locator('#diff').waitFor()
  await page.locator('#apply').click()
  await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
 }
 await apply()
 await menu('단계 편집').click()
 await form.waitFor()
 assert.equal(await rows.nth(0).getByLabel('단계 이름').inputValue(),'build')
 await rows.nth(1).getByLabel('실행 명령어').fill('echo updated')
 await menu('명세 검토').click()
 await apply()
 await menu('파이프라인 실행').click()
 await page.locator('#title').filter({hasText:'파이프라인 실행 · release'}).waitFor()
 const run=JSON.parse(await editor.inputValue())
 assert.equal(run.kind,'PipelineRun')
 assert.equal(run.metadata.namespace,'platform')
 assert.equal(run.spec.pipelineRef.name,'release')
 await apply()
 await menu('PipelineRun').click()
 await page.getByText(run.metadata.name,{exact:true}).waitFor()
})

test('통합 검색에서 같은 이름의 Pod를 네임스페이스별로 열고 권한 거부를 구분한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.route('**/api/v1/pods*',route=>{
  const ns=new URL(route.request().url()).searchParams.get('namespace')
  const items=['platform','payments'].filter(x=>!ns||x===ns).map(namespace=>({name:'shared-worker',namespace,phase:'Running'}))
  return route.fulfill({json:{items}})
 })
 await page.route('**/api/v1/configmaps*',route=>route.fulfill({status:403,json:{}}))
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'통합 검색'})
 const query=dialog.getByRole('searchbox')
 await query.fill('shared-worker')
 await query.press('Enter')
 await dialog.getByRole('status').filter({hasText:'권한 없음 1종'}).waitFor()
 assert.equal(await dialog.getByRole('button',{name:/pods \/ .* \/ shared-worker/}).count(),2)
 await dialog.getByRole('button',{name:'pods / payments / shared-worker',exact:true}).click()
 const selected=page.locator('#items li:focus')
 await selected.waitFor()
 assert.equal(await selected.getAttribute('data-namespace'),'payments')
 assert.equal(await page.locator('#ns').inputValue(),'payments')
 await page.keyboard.press('Control+k')
 await query.fill('네트워크 / Services')
 await query.press('ArrowDown')
 assert.match(await page.locator(':focus').innerText(),/메뉴.*Services/)
 await page.keyboard.press('Enter')
 await page.getByRole('heading',{name:'Services',exact:true}).waitFor()
})

test('YAML Studio의 CR 필드와 직접 편집한 명세가 검토·확인 후 반영된다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await openArea(page,'리소스')
 await page.getByRole('button',{name:/YAML Studio/}).click()
 const studio=page.getByRole('dialog',{name:'YAML Studio'})
 await studio.getByLabel('API 그룹·버전').selectOption('example.org/v1')
 await studio.getByLabel('자원 이름').fill('release-widget')
 await studio.getByLabel('네임스페이스').fill('platform')
 await studio.getByLabel('spec.message').fill('배포: 준비')
 await studio.getByLabel('spec.replicas').fill('2.5')
 await studio.getByText('replicas 필드의 integer 형식을 확인하세요.').waitFor()
 assert.equal(await studio.getByRole('button',{name:'편집기로 열기'}).isEnabled(),false)
 await studio.getByLabel('spec.replicas').fill('11')
 await studio.getByText('replicas 필드의 숫자 범위를 확인하세요.').waitFor()
 await studio.getByLabel('spec.enabled').selectOption('false')
 await studio.getByLabel('spec.mode').selectOption(JSON.stringify('safe'))
 await studio.getByLabel('spec.replicas').fill('3')
 const output=await studio.getByLabel('생성된 YAML').inputValue()
 assert.match(output,/replicas: 3/)
 assert.match(output,/enabled: false/)
 assert.match(output,/mode: "safe"/)
 await studio.getByRole('button',{name:'편집기로 열기'}).click()
 const source=page.locator('#editor textarea')
 await source.fill('spec:\n  replicas: 3')
 await source.press('End')
 await source.press('Enter')
 assert.equal(await source.inputValue(),'spec:\n  replicas: 3\n  ')
 assert.match(await page.locator('#yamlPosition').innerText(),/3행 3열/)
 assert.match(await page.locator('#yamlLines').innerText(),/1\s+2\s+3/)
 await page.locator('#syntaxEditor').click()
 await page.locator('.CodeMirror').waitFor()
 await page.locator('.CodeMirror').evaluate((node,text)=>node.CodeMirror.setValue(text),output.replace('replicas: 3','replicas: 4'))
 assert.ok(await page.locator('.CodeMirror .cm-atom').count())
 await page.locator('#preview').click()
 await page.locator('#diff').waitFor()
 assert.equal(JSON.parse(await page.locator('#after').textContent()).spec.replicas,4)
 await page.locator('#apply').click()
 await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
 const response=await page.request.post(new URL('./api/operations',page.url()).href,{headers:{'X-KI2-Action':'1'},data:{resource:'example.org/v1/widgets',action:'read',namespace:'platform',name:'release-widget'}})
 assert.equal(JSON.parse((await response.json()).yaml).spec.message,'배포: 준비')
 await openArea(page,'리소스')
 await page.getByRole('button',{name:/YAML Studio/}).click()
 await studio.getByLabel('API 그룹·버전').selectOption('apiextensions.k8s.io/v1')
 await studio.getByLabel('spec.group').waitFor()
 assert.equal(await studio.getByLabel('네임스페이스').isVisible(),false)
})

test('YAML Studio의 직접 편집, 탭 임시 저장과 확인된 적용 이력',async t=>{
 const page=await localPage(t)
 await openArea(page,'리소스')
 await page.locator('#studio').click()
 const studio=page.locator('#studioDialog')
 await studio.locator('#studioTemplates').click()
 await studio.getByRole('button',{name:'Deployment',exact:true}).click()
 await studio.getByLabel('web 이미지',{exact:true}).fill('registry.example.test/team/app:1')
 assert.match(await studio.locator('#studioOutput').inputValue(),/image: "registry.example.test\/team\/app:1"/)
 await studio.getByLabel('API 그룹·버전').selectOption('v1')
 await studio.getByLabel('자원 종류').selectOption('configmaps')
 await studio.getByLabel('자원 이름').fill('studio-draft')
 await studio.getByLabel('네임스페이스').fill('platform')
 await studio.getByLabel('생성된 YAML').waitFor()
 await page.waitForFunction(()=>document.querySelector('#studioOutput').value.includes('kind: "ConfigMap"'))
 await studio.locator('#studioOutput').fill('apiVersion: v1\nkind: ConfigMap\nmetadata: {name: studio-draft, namespace: platform}')
 await studio.getByLabel('자원 이름').fill('field-ignored')
 assert.match(await studio.locator('#studioOutput').inputValue(),/name: studio-draft/)
 await studio.getByLabel('자원 이름').fill('studio-draft')
 await studio.getByRole('button',{name:'YAML 직접 편집'}).click()
 const cm=studio.locator('.CodeMirror')
 const document='apiVersion: v1\nkind: ConfigMap\nmetadata: {name: studio-draft, namespace: platform}\ndata: {message: direct-edit}'
 await cm.evaluate((element,text)=>element.CodeMirror.setValue(text),document)
 await studio.getByLabel('자원 이름').fill('field-ignored')
 assert.equal(await cm.evaluate(element=>element.CodeMirror.getValue()),document)
 await studio.getByLabel('자원 이름').fill('studio-draft')
 await studio.getByText('템플릿 · 임시 저장',{exact:true}).click()
 await studio.getByRole('button',{name:'이 탭에 임시 저장'}).click()
 await studio.getByRole('button',{name:'필드에서 다시 생성'}).click()
 await studio.getByRole('button',{name:'studio-draft · v1'}).click()
 await cm.waitFor()
 assert.equal(await cm.evaluate(element=>element.CodeMirror.getValue()),document)
 await studio.getByRole('button',{name:'변경 비교',exact:true}).click()
 await page.locator('#diff').waitFor()
 await page.locator('#apply').click()
 await page.locator('#diff').waitFor({state:'hidden'})
 await studio.getByText('자원 적용 이력',{exact:true}).click()
 await studio.locator('#studioHistoryItems').getByText(/configmaps · studio-draft · create/).waitFor()
 await studio.getByText('기존 자원 열기',{exact:true}).click()
 await studio.getByRole('button',{name:'선택한 범위 조회'}).click()
 await studio.getByLabel('기존 자원',{exact:true}).selectOption('studio-draft')
 await studio.getByRole('button',{name:'불러오기',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('#studioName').readOnly)
 await cm.evaluate(element=>element.CodeMirror.setValue(element.CodeMirror.getValue().replace('direct-edit','updated-existing')))
 await studio.getByRole('button',{name:'변경 비교',exact:true}).click()
 await page.locator('#diff').waitFor()
 assert.match(await page.locator('#target').innerText(),/update/)
 await page.locator('#apply').click()
 await page.locator('#diff').waitFor({state:'hidden'})
 await studio.getByText('자원 적용 이력',{exact:true}).click()
 await studio.getByText('자원 적용 이력',{exact:true}).click()
 await studio.locator('#studioHistoryItems').getByText(/configmaps · studio-draft · update/).waitFor()
 await page.setViewportSize({width:390,height:760})
 assert.equal(await studio.locator('.studio-layout').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1)
 assert.ok(await studio.evaluate(el=>el.scrollWidth<=el.clientWidth+1))


})

test('Helm 검색과 설치·업그레이드·이력·롤백·삭제를 예시 클러스터에서 검증한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 const applied=()=>page.locator('#notice').filter({hasText:'적용했습니다'}).waitFor()
 async function confirm(){
  await page.locator('#diff').waitFor()
  await page.locator('#apply').click()
  await applied()
  await page.locator('#diff').getByRole('button',{name:'닫기',exact:true}).click()
 }
 await openArea(page,'배포')
 await page.locator('#helm').click()
 await page.getByRole('searchbox',{name:'차트 검색'}).fill('grafana')
 await page.locator('#catalog button').filter({hasText:'grafana'}).click()
 const chart=page.locator('#chartForm')
 await chart.getByLabel('네임스페이스').fill('platform')
 await click('Values 편집')
 await page.locator('#preview').click()
 assert.equal(await page.locator('#items li').count(),0)
 await confirm()
 await page.locator('#items li').filter({hasText:'#1'}).waitFor()
 await page.locator('#catalog button').filter({hasText:'설치됨'}).waitFor()
 await page.locator('#all').click()
 await page.locator('#catalog button').filter({hasText:'설치됨'}).waitFor()
 assert.match(await page.locator('#items li').innerText(),/platform/)
 await click('업그레이드')
 await click('Values 편집')
 await page.locator('#editor textarea').fill('replicaCount: 3')
 await page.locator('#preview').click()
 await confirm()
 await page.locator('#items li').filter({hasText:'#2'}).waitFor()
 await click('이력 · 롤백')
 await click('이 리비전으로 롤백')
 await page.locator('#diff').waitFor()
 assert.match(await page.locator('#after').textContent(),/replicaCount: 1/)
 await confirm()
 await page.locator('#items li').filter({hasText:'#3'}).waitFor()
 await click('삭제')
 await confirm()
 assert.equal(await page.locator('#items li').count(),0)
})

test('기본 19종 조회, 네임스페이스 생성·수정·클러스터 격리·삭제와 감사 이력',{timeout:45000},async t=>{
 const page=await localPage(t)
 const api=new URL('./api/v1/',page.url())
 const kinds=await page.locator('#kind option').evaluateAll(options=>options.map(o=>o.value).filter(v=>v!=='all'))
 assert.equal(kinds.length,19)
 for(const kind of kinds){
  const response=await page.request.get(new URL(kind,api).href)
  assert.equal(response.status(),200,kind)
  assert.ok((await response.json()).items.length,kind)
 }
 async function namespaces(){
  await openArea(page,'클러스터 운영')
  await page.getByText('클러스터 관리',{exact:true}).click()
  await page.getByRole('button',{name:'Namespaces',exact:true}).click()
  await page.locator('#items li').filter({hasText:'platform'}).waitFor()
 }
 const dialog=page.locator('#namespaceDialog')
 const selected=page.locator('#items li').filter({hasText:'review-team'})
 async function apply(){
  await page.locator('#diff').waitFor()
  await page.locator('#apply').click()
  await page.locator('#notice').filter({hasText:'적용했습니다'}).waitFor()
 }
 await namespaces()
 await page.locator('#new').click()
 await dialog.getByLabel('이름',{exact:true}).fill('review-team')
 await dialog.getByRole('button',{name:'레이블 추가'}).click()
 await dialog.getByLabel('레이블 키').fill('owner')
 await dialog.getByLabel('레이블 값').fill('alpha')
 await dialog.getByRole('button',{name:'변경 사항 확인'}).click()
 await apply()
 await selected.getByRole('button',{name:'네임스페이스 관리'}).click()
 await dialog.getByLabel('레이블 값').fill('beta')
 await dialog.getByRole('button',{name:'변경 사항 확인'}).click()
 await apply()
 await page.locator('#clusterSelect').selectOption('2')
 await page.waitForURL('**/clusters/2/ki2/')
 await namespaces()
 assert.equal(await selected.count(),0)
 await page.locator('#clusterSelect').selectOption('1')
 await page.waitForURL('**/clusters/1/ki2/')
 await namespaces()
 await selected.getByRole('button',{name:'네임스페이스 관리'}).click()
 await dialog.waitFor()
 assert.equal(await dialog.getByLabel('레이블 값').inputValue(),'beta')
 await dialog.getByRole('button',{name:'취소'}).click()
 await selected.getByRole('button',{name:'삭제'}).click()
 await apply()
 assert.equal(await selected.count(),0)
 await page.locator('#audit').click()
 await page.locator('#trail').waitFor()
 assert.equal(await page.locator('#entries li').filter({hasText:'적용'}).filter({hasText:'review-team'}).count(),3)
})

test('Helm 카탈로그에서 등록한 저장소의 차트와 버전을 고른다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const source='source.toolkit.fluxcd.io/v1'
 const release='helm.toolkit.fluxcd.io/v2'
 function item(version,resource,kind){return {id:version+'/'+resource,version,kind,namespaced:true}}
 const repo=item(source,'helmrepositories','HelmRepository'),hr=item(release,'helmreleases','HelmRelease')
 await page.route('**/api/operations',route=>{
  const b=route.request().postDataJSON()
  const json=data=>route.fulfill({json:data})
  if(b.action==='discover'&&!b.version)return json({versions:[source,release]})
  if(b.action==='discover'&&b.version===source)return json({items:[repo]})
  if(b.action==='discover'&&b.version===release)return json({items:[hr]})
  if(b.action==='list'&&b.resource===repo.id){
   assert.equal(b.namespace,'platform')
   return json({items:[{name:'team-charts',phase:'Ready'}]})
  }
  if(b.action==='template'&&b.resource===hr.id){
   assert.equal(b.namespace,'platform')
   return json({access:200,manifest:{apiVersion:release,kind:hr.kind,metadata:{name:'sample',namespace:b.namespace},spec:{interval:'10m',chart:{spec:{chart:'',version:'',sourceRef:{kind:repo.kind,name:''}}}}}})
  }
  if(b.action==='repositorycharts'){
   assert.deepEqual([b.name,b.namespace,b.input],['team-charts','platform','settings'])
   return json({items:[{name:'ki2-settings',versions:['0.2.0','0.1.0']}]})
  }
  if(b.action==='create'&&b.resource===hr.id)return json({ticket:'fixture',before:'',after:b.yaml})
  return route.continue()
 })
 await openArea(page,'배포')
 await page.locator('#helm').click()
 await page.locator('#ns').fill('platform')
 await page.locator('#ns').press('Enter')
 await page.waitForFunction(()=>!document.querySelector('#notice')?.textContent.includes('조회 중'))
 await page.getByRole('button',{name:'등록한 저장소에서 차트 찾기'}).click()
 const catalog=page.getByRole('dialog',{name:'등록한 Helm 저장소'})
 await catalog.getByText('platform / team-charts · Ready',{exact:true}).waitFor()
 await catalog.getByRole('button',{name:'이 저장소에서 차트 선택'}).click()
 const form=page.locator('#resourceForm')
 await form.getByLabel('저장소 차트 검색').fill('settings')
 await form.getByRole('button',{name:'검색',exact:true}).click()
 await form.getByLabel('찾은 차트').selectOption('ki2-settings')
 await form.getByRole('button',{name:'변경 비교',exact:true}).click()
 await page.locator('#diff').waitFor()
 const chart=JSON.parse(await page.locator('#after').textContent()).spec.chart.spec
 assert.deepEqual(chart,{chart:'ki2-settings',version:'0.2.0',sourceRef:{kind:'HelmRepository',name:'team-charts'}})
})


test('새 운영 탭의 작업 식별자가 기존 탭으로 전파되지 않는다',{timeout:45000},async t=>{
 const oldPage=await localPage(t)
 const newPage=await oldPage.context().newPage()
 const origin=oldPage.url()
 await newPage.route(origin,async route=>{
  const response=await route.fetch()
  const html=await response.text()
  assert.match(html,/<body data-backend="go"/)
  await route.fulfill({response,body:html.replace('<body data-backend="go"','<body data-backend="go" data-api-client="v0.2.0-beta.1-monitor"')})
 })
 await newPage.goto(origin)
 async function monitorClient(page){
  const pending=page.waitForRequest(request=>request.url().endsWith('/api/operations')&&request.postDataJSON()?.id==='alert-history')
  await page.getByRole('button',{name:/모니터링/}).click()
  return (await pending).headers()['x-ki2-client']
 }
 assert.equal(await monitorClient(newPage),'v0.2.0-beta.1-monitor')
 assert.equal(await monitorClient(oldPage),'v0.2.0-beta.1')
})

test('Pod 자동 갱신과 로그 권한 오류의 범위를 표시한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.route('**/api/v1/nodes',route=>route.fulfill({status:403,json:{error:'권한이 없습니다.'}}))
 await page.route('**/api/v1/pods',async route=>{
  const response=await route.fetch()
  await route.fulfill({response,json:{...await response.json(),cursor:'test-cursor'}})
 })
 await page.route('**/api/operations',route=>{
  const action=route.request().postDataJSON().action
  if(['watch','discover','log'].includes(action))return route.fulfill({status:403,json:{error:'권한이 없습니다.'}})
  return route.continue()
 })
 await page.reload()
 const row=page.locator('#items li').filter({hasText:'checkout-api'})
 await row.waitFor()
 await page.getByText('자동 갱신 권한 없음 · 목록은 수동 갱신 가능',{exact:true}).waitFor()
 await page.locator('#homeInventory').getByRole('button',{name:/노드.*권한 없음/}).waitFor()
 await page.locator('#homeInventory').getByRole('button',{name:/가상머신.*조회 권한 없음/}).waitFor()
 assert.equal(await page.locator('#alertCount').isVisible(),false)
 await row.getByRole('button',{name:'로그 · 터미널'}).click()
 await page.locator('#streamState').getByText(/실시간 로그 또는 터미널 연결/).waitFor()
 assert.equal(await page.locator('#logs').isVisible(),false)
 await page.locator('#follow').click()
 await page.getByText('실시간 로그 권한이 없습니다.',{exact:true}).waitFor()
 assert.equal(await page.locator('#alertCount').isVisible(),false)
 assert.equal(await page.locator('#logs').isVisible(),false)
 assert.match(await page.locator('#notice').textContent(),/^\d+개$/)
 assert.equal(await row.isVisible(),true)
})

test('로컬 Pod 로그와 터미널은 선택한 컨테이너에 연결되고 종료된다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const row=page.locator('#items li').filter({hasText:'checkout-api'})
 await row.getByRole('button',{name:'로그 · 터미널'}).click()
 await page.locator('#follow').click()
 await page.locator('#logs').filter({hasText:'DEV payments checkout-api web'}).waitFor()
 await page.locator('#shell').click()
 await page.locator('#tty .xterm').waitFor()
 await page.keyboard.type('hostname')
 const response=page.waitForResponse(async res=>{
  if(!res.url().endsWith('/api/operations')||res.request().postDataJSON().action!=='poll')return false
  const result=await res.json()
  return Buffer.from(result.output,'base64').toString().includes('checkout-api')
 },{timeout:5000})
 await page.keyboard.press('Enter')
 await response
 await page.locator('#disconnect').click()
 assert.equal(await page.locator('#streams').isVisible(),false)
 await page.clock.install()
 let monitorCalls=0
 await page.route('**/api/operations',async route=>{
  if(route.request().postDataJSON().action==='monitor')monitorCalls++
  await route.continue()
 })
 await openArea(page,'운영')
 await page.locator('#monitor').click()
 await page.getByRole('navigation',{name:'모니터링 범주'}).getByRole('button',{name:'Pod 사용량'}).click()
 const reading=page.locator('#metrics .reading').filter({hasText:'payments / checkout-api'})
 await reading.getByRole('button',{name:'로그 · 터미널'}).click()
 await page.locator('#follow').click()
 await page.locator('#logs').filter({hasText:'DEV payments checkout-api web'}).waitFor()
 const callsWhileOpening=monitorCalls
 await page.clock.fastForward(31000)
 assert.equal(await page.locator('#streams').isVisible(),true)
 assert.equal(monitorCalls,callsWhileOpening)
 await page.locator('#disconnect').click()
 assert.equal(await page.locator('#streams').isVisible(),false)
 const resumed=page.waitForRequest(req=>req.url().endsWith('/api/operations')&&req.postDataJSON().action==='monitor')
 await page.clock.fastForward(31000)
 await resumed
})

test('Alertmanager 전달 기록은 채널 상태를 표시하고 컨테이너 변경 시 초기화한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const held=Promise.withResolvers()
 let searches=0
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='read'&&body.id==='stream-access'){
   await route.fulfill({json:{loki:true,containers:['alertmanager','receiver'],streamAccess:{log:200,exec:200}}})
  }else if(body.action==='searchlogs'){
   if(++searches===2){await held.promise;await route.abort().catch(()=>{});return}
   const delivery={time:'1796887273000000000',receiver:'lab',integration:'webhook[0]'}
   await route.fulfill({json:{items:[],deliveries:[
    {...delivery,state:'delivered',attempts:1},
    {...delivery,state:'retrying',attempts:2},
    {...delivery,state:'failed'}
   ]}})
  }else await route.continue()
 })
 await page.locator('#items li').filter({hasText:'checkout-api'}).getByRole('button',{name:'로그 · 터미널'}).click()
 await page.locator('#logSearch button').click()
 const history=page.locator('#alertDelivery')
 await history.locator('summary').click()
 await history.getByText(/전달 성공 · 1회 시도/).waitFor()
 await history.getByText(/재시도 예정 · 2회 시도/).waitFor()
 await history.getByText(/webhook\[0\] · 전달 실패$/).waitFor()
 await page.locator('#container').selectOption('receiver')
 assert.equal(await history.isVisible(),false)
 assert.equal(await history.locator('li').count(),0)
 await page.locator('#container').selectOption('alertmanager')
 const started=page.waitForRequest(request=>request.postDataJSON()?.action==='searchlogs')
 await page.locator('#logSearch button').click()
 const request=await started
 const cancelled=page.waitForEvent('requestfailed',candidate=>candidate===request)
 try{
  await page.locator('#container').selectOption('receiver')
  await page.locator('#container').selectOption('alertmanager')
  await cancelled
  assert.equal(await history.isVisible(),false)
  assert.equal(await page.locator('#logSearch button').isEnabled(),true)
 }finally{held.resolve()}

})

test('운영 개요에서 VM·Pod 사용량과 네임스페이스 범위, 지표 미수집을 구분한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const cards=page.locator('#homeInventory')
 await cards.getByText('75 m',{exact:true}).waitFor()
 await cards.getByText('192 MiB',{exact:true}).waitFor()
 await cards.getByRole('button',{name:/가상머신.*1개/}).waitFor()
 await page.locator('#ns').fill('payments')
 await page.locator('#ns').press('Enter')
 await cards.getByText('50 m',{exact:true}).waitFor()
 await cards.getByRole('button',{name:/가상머신.*0개/}).waitFor()
 await page.locator('#ns').fill('empty-space')
 await page.locator('#ns').press('Enter')
 await cards.getByText('지표 미수집',{exact:true}).first().waitFor()
 assert.equal(await cards.getByText('0 m',{exact:true}).count(),0)
 await page.locator('#all').click()
 await cards.getByText('75 m',{exact:true}).waitFor()
 await cards.getByRole('button',{name:/Pod CPU/}).click()
 await page.getByRole('heading',{name:'모니터링',exact:true}).waitFor()
})

test('화면 설정 저장과 복원, 모바일 메뉴와 범위 선택기 배치',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.locator('#layoutButton').click()
 for(const label of ['간격 좁게','요약 카드 숨김','최근 이벤트 숨김'])await page.getByLabel(label).check()
 await page.getByLabel('English · 탐색 메뉴').check()
 await page.locator('#layoutDone').click()
 await page.reload()
 await page.getByRole('button',{name:'Overview',exact:true}).waitFor()
 await page.locator('#items li').first().waitFor()
 assert.equal(await page.locator('#homeInventory').isVisible(),false)
 assert.equal(await page.locator('.home-events').isVisible(),false)
 await page.locator('#layoutButton').click()
 await page.locator('#layoutReset').click()
 await page.locator('#layoutDone').click()
 assert.ok(await page.locator('#homeInventory').isVisible())
 assert.ok(await page.locator('.home-events').isVisible())
 for(const width of [320,390,768,810,1024,1440]){
  await page.setViewportSize({width,height:840})
  await page.waitForFunction(small=>!!document.querySelector('#sidebar #audit')===small,width<=520)
  const cluster=await page.locator('#clusterSelect').boundingBox()
  const ns=await page.locator('#ns').boundingBox()
  assert.ok(width<=640
   ? cluster.y+cluster.height<=ns.y&&Math.abs(cluster.x-ns.x)<3
   : Math.abs(cluster.y-ns.y)<3&&cluster.x+cluster.width<ns.x,'선택기 배치 '+width)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'가로 넘침 '+width)
  if(width===390){
   await page.locator('#toggle').click()
   await page.locator('#sidebar #audit').click()
   await page.locator('#trail').waitFor()
   await page.locator('#hideAudit').click()
   await page.locator('#toggle').click()
  }
 }
})

test('장애 분석은 동명 Pod와 경고를 범위별로 구분하고 질문을 외부에 보내지 않는다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const pods=['platform','payments'].map(namespace=>({name:'worker',namespace,phase:'Running'}))
 await page.route('**/api/v1/pods*',route=>{
  const ns=new URL(route.request().url()).searchParams.get('namespace')
  return route.fulfill({json:{items:pods.filter(x=>!ns||ns===x.namespace)}})
 })
 await page.route('**/api/operations',route=>{
  const body=route.request().postDataJSON()
  if(body.action!=='monitor')return route.continue()
  return route.fulfill({json:{
   events:{status:200,items:[{namespace:'payments',name:'worker',kind:'Pod',type:'Warning',reason:'FailedScheduling',count:2}]},
   pods:{status:200,items:pods.map((p,i)=>({...p,cpu:10+i,memory:40+i}))}
  }})
 })
 await page.locator('#homeDiagnosis').click()
 const dialog=page.locator('section#diagnosisPage')
 assert.equal(await page.locator('#sidebar button.active').getAttribute('id'),'diagnose')
 assert.ok(await page.locator('main').isHidden())
 await dialog.getByText('CPU 11 m · 메모리 41 MiB',{exact:true}).waitFor()
 let sent=false
 page.on('request',req=>{if(req.postData()?.includes('검증질문'))sent=true})
 await page.locator('#ask').fill('검증질문 어디부터 확인할까요?')
 await page.locator('#ask').press('Enter')
 await page.locator('#answers').getByText(/배치 조건/).waitFor()
 assert.equal(sent,false)
 await page.locator('#incident').selectOption({index:1})
 assert.equal(await page.locator('#answers').innerText(),'')
 await page.locator('#incident').selectOption({index:0})
 await page.locator('#clearThread').click()
 assert.equal(await page.locator('#answers').innerText(),'')
 await page.getByRole('button',{name:'사용량 확인',exact:true}).click()
 assert.match(await page.locator('#promptPreview').textContent(),/CPU와 메모리/)
 await page.locator('#ask').fill('token=example')
 await page.locator('#ask').press('Enter')
 await page.locator('#askError').filter({hasText:'인증 정보'}).waitFor()
 await page.locator('#incidentTarget').click()
 await page.locator('#items li:focus').waitFor()
 assert.equal(await page.locator('#ns').inputValue(),'payments')
 await page.route('**/api/v1/pods*',route=>route.fulfill({status:403,json:{}}))
 await openArea(page,'운영')
 await page.locator('#diagnose').click()
 await page.locator('#diagnosisStatus').filter({hasText:'Pod 조회 권한 없음'}).waitFor()
 assert.equal(await page.locator('#incidentTarget').isVisible(),false)
})

test('VM 전원 및 사양 변경은 디스크를 보존하고 오래된 편집을 거부한다', {timeout:45000}, async t=>{
 const page=await localPage(t)
 const stale=await page.context().newPage()
 stale.setDefaultTimeout(5000)
 await stale.goto(page.url())
 const open=p=>p.getByRole('button',{name:'전원 · 사양',exact:true}).click()
 for(const p of [page,stale]){
  await openArea(p,'가상머신 관리')
  await p.getByText('가상머신',{exact:true}).click()
  await p.getByRole('button',{name:'VirtualMachine',exact:true}).click()
  await open(p)
 }
 async function apply(policy,cores,memory){
  await page.locator('#diff').waitFor()
  const {spec}=JSON.parse(await page.locator('#after').textContent())
  assert.equal(spec.runStrategy,policy)
  assert.equal(spec.template.spec.domain.cpu.cores,cores)
  assert.equal(spec.template.spec.domain.resources.requests.memory,memory)
  assert.equal(spec.template.spec.volumes[0].persistentVolumeClaim.claimName,'platform-data')
  await page.locator('#apply').click()
  await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
 }
 await page.locator('#vmStart').click()
 await apply('Always',2,'4Gi')
 await stale.locator('#vmStart').click()
 await stale.locator('#vmSettingsError').filter({hasText:'VM이 변경'}).waitFor()
 await open(page)
 await page.locator('#resizeVM [name=cores]').fill('4')
 await page.locator('#resizeVM [name=memory]').fill('8')
 await page.locator('#resizeVM button').click()
 await apply('Always',4,'8Gi')
 await open(page)
 await page.locator('#vmStop').click()
 await apply('Halted',4,'8Gi')
})

test('원본 JS 데모는 DEV API와 분리되고 화면 전환 후 기존 목록으로 돌아온다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.locator('#items li').first().waitFor()
 const before=await page.locator('#items').innerText()
 const requests=[]
 page.on('request',r=>{if(r.frame()!==page.mainFrame()&&['xhr','fetch'].includes(r.resourceType()))requests.push(r.url())})
 await openArea(page,'클러스터 운영')
 await page.locator('#examples summary').click()
 const frame=page.frameLocator('#examplesWindow iframe')
 for(const view of ['zot','ci','studio','platform','vms','security','home','login']){
  await page.locator('[data-preview="'+view+'"]').click()
  const selector=view==='login'?'#kk-gate':(['zot','ci','studio','platform'].includes(view)?'nav [data-suite="'+view+'"][aria-current=page]':'[data-panel="'+view+'"]')
  await frame.locator(selector).waitFor()
  await page.locator('#leaveExamples').click()
 }
 assert.deepEqual(requests,[])
 assert.equal(await page.locator('#items').innerText(),before)
})

test('기본 자원 폼에서 키와 레이블 추가, 중복 검사, 컨테이너 및 포트 변경을 검증한다',async t=>{
 const page=await localPage(t)
 await page.locator('#items li').first().waitFor()
 const find=s=>page.locator(s)
 const form=find('#resourceInputs')
 const add=name=>form.getByRole('button',{name:'＋ '+name+' 추가'}).click()
 const open=async kind=>{
  await find('#ns').fill('platform')
  await find('#ns').press('Enter')
  await find('#kind').selectOption(kind,{force:true})
  await find('#resourceCreate').click()
  await form.waitFor()
 }
 const review=async()=>{
  await form.locator('.primary').click()
  await find('#diff').waitFor()
  const doc=(await import('yaml')).parse(await find('#after').textContent())
  await find('#back').click()
  return doc
 }
 await open('configmaps')
 const keys=form.getByLabel('설정 데이터 키')
 const key=await keys.first().inputValue()
 await add('설정 데이터')
 await keys.last().fill(key)
 await form.locator('.primary').click()
 await find('#resourceError').filter({hasText:'중복'}).waitFor()
 await keys.last().fill('config.ini')
 await form.getByLabel('설정 데이터 값').last().fill('hello\nworld')
 await add('레이블')
 await form.getByLabel('레이블 키').last().fill('team')
 await form.getByLabel('레이블 값').last().fill('ops')
 const config=await review()
 assert.equal(config.data['config.ini'],'hello\nworld')
 assert.equal(config.metadata.labels.team,'ops')
 await open('pods')
 await add('컨테이너')
 const affinity={nodeAffinity:{requiredDuringSchedulingIgnoredDuringExecution:{nodeSelectorTerms:[{matchExpressions:[{key:'kubernetes.io/os',operator:'In',values:['linux']}]}]}}}
 await form.getByLabel('Affinity · JSON',{exact:true}).fill(JSON.stringify(affinity))
 await form.getByLabel('Tolerations · JSON',{exact:true}).fill(JSON.stringify([{key:'test',operator:'Exists',effect:'NoSchedule'}]))
 await add('노드 선택 레이블')
 await form.getByLabel('노드 선택 레이블 키').fill('kubernetes.io/os')
 await form.getByLabel('노드 선택 레이블 값').fill('linux')
 const row=form.locator('fieldset').filter({has:page.locator('legend').filter({hasText:/^컨테이너$/})}).locator('.pairRow').last()
 await row.getByLabel('name').fill('sidecar')
 await row.getByLabel('image').fill('busybox:1.36')
 await form.getByLabel('Affinity · JSON',{exact:true}).fill('[]')
 await form.locator('.primary').click()
 await find('#resourceError').filter({hasText:'JSON 객체'}).waitFor()
 await form.getByLabel('Affinity · JSON',{exact:true}).fill(JSON.stringify(affinity))
 const pod=await review()
 assert.equal(pod.spec.containers[1].name,'sidecar')
 assert.equal(pod.spec.nodeSelector['kubernetes.io/os'],'linux')
 assert.deepEqual(pod.spec.affinity,affinity)
 assert.equal(pod.spec.tolerations[0].operator,'Exists')
 await open('services')
 await add('서비스 포트')
 const ports=form.locator('fieldset').filter({has:page.locator('legend').filter({hasText:/^서비스 포트$/})}).locator('.pairRow')
 await ports.first().getByLabel('name').fill('http')
 await ports.last().getByLabel('name').fill('metrics')
 await ports.last().getByLabel('port',{exact:true}).fill('9090')
 await ports.last().getByLabel('targetPort').fill('metrics')
 const svc=await review()
 assert.equal(svc.spec.ports[1].port,9090)
 assert.equal(svc.spec.ports[1].targetPort,'metrics')
})

test('자원 상세 이벤트는 같은 이름의 다른 종류와 네임스페이스를 제외한다',async t=>{
 const page=await localPage(t)
 const name='console-web'
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action!=='monitor')return route.continue()
  const event={name,kind:'Pod',namespace:'platform',type:'Normal',count:1}
  const empty={status:200,items:[]}
  await route.fulfill({json:{nodes:empty,pods:{status:200,items:[{name,namespace:"payments",cpu:99,memory:999},{name,namespace:"platform",cpu:12,memory:64}]},addons:empty,events:{status:200,items:[
   {...event,reason:'SelectedEvent'},
   {...event,namespace:'payments',reason:'OtherNamespace'},
   {...event,kind:'Deployment',reason:'OtherKind'}
  ]}}})
 })
 const row=page.locator('#items li').filter({hasText:name})
 await row.getByRole('button',{name:'상세 · 편집'}).click()
 await page.locator('#resourceEvents summary').click()
 const events=page.locator('#resourceEventList li')
 await events.first().waitFor()
 assert.equal(await events.count(),1)
 assert.equal(await page.locator('#resourceUsage').innerText(),'CPU 12 m · 메모리 64 MiB')
 assert.match(await events.first().innerText(),/SelectedEvent/)
})

test('알림 규칙 폼은 PromQL 변경을 비교하고 반영한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.getByText('알림 관리',{exact:true}).click()
 await page.getByRole('button',{name:'PrometheusRule',exact:true}).click()
 await page.locator('#resourceCreate').click()
 const target=page.locator('#targetNamespaceDialog').getByLabel('대상 네임스페이스')
 await target.fill('platform')
 await target.press('Enter')
 const form=page.locator('#resourceForm')
 await form.getByLabel('metadata.name',{exact:true}).fill('dev-alert')
 await form.getByLabel('spec.groups.0.rules.0.expr',{exact:true}).fill('vector(1) > 0')
 await form.getByRole('button',{name:'변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.match(await page.locator('#after').textContent(),/vector\(1\) > 0/)
 const allowApply=Promise.withResolvers(),allowRefresh=Promise.withResolvers()
 let applied=false
 t.after(()=>{allowApply.resolve();allowRefresh.resolve()})
 await page.route('**/api/operations',async route=>{
  const action=route.request().postDataJSON().action
  if(action==='confirm'){
   await allowApply.promise
   const response=await route.fetch()
   applied=response.ok()
   return route.fulfill({response})
  }
  if(applied&&action==='list')await allowRefresh.promise
  return route.continue()
 })
 await page.locator('#apply').click()
 const diff=page.locator('#diff')
 await diff.getByRole('button',{name:'적용 중…'}).waitFor()
 assert.equal(await page.locator('#back').isDisabled(),true)
 await page.keyboard.press('Escape')
 assert.equal(await diff.isVisible(),true)
 allowApply.resolve()
 await diff.getByRole('button',{name:'목록 갱신 중…'}).waitFor()
 assert.equal(await page.locator('#apply').isDisabled(),true)
 allowRefresh.resolve()
 await diff.waitFor({state:'hidden'})
 const rule=page.getByRole('listitem').filter({hasText:'dev-alert'})
 await rule.getByRole('button',{name:'상세 · 편집'}).click()
 assert.equal(await form.getByLabel('spec.groups.0.rules.0.expr',{exact:true}).inputValue(),'vector(1) > 0')
})

test('Alertmanager 수신 유형과 Secret 참조가 비교에 반영된다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.getByText('알림 관리',{exact:true}).click()
 await page.getByRole('button',{name:'AlertmanagerConfig',exact:true}).click()
 for(const [label,type,field,secret] of [['Slack','slack','apiURL','alert-slack'],['이메일','email','authPassword','alert-email'],['Webhook','webhook','urlSecret','alert-webhook']]){
  await page.locator('#resourceCreate').click()
  const target=page.locator('#targetNamespaceDialog').getByLabel('대상 네임스페이스')
  await target.fill('platform')
  await target.press('Enter')
  await page.locator('#alertChannel').getByRole('button',{name:label,exact:true}).click()
  const form=page.locator('#resourceForm')
  const path='spec.receivers.0.'+type+'Configs.0.'+field+'.name'
  assert.equal(await form.getByLabel(path,{exact:true}).inputValue(),secret)
  await form.getByLabel('metadata.name',{exact:true}).fill('test-'+type)
  if(type==='email'){
   await form.getByLabel('SMTP CA Secret 이름 (선택)').fill('private-ca')
   await form.getByRole('button',{name:'변경 비교'}).click()
   await form.getByText('SMTP CA Secret의 이름과 키를 함께 확인하세요.').waitFor()
   await form.getByLabel('SMTP CA Secret 키 (선택)').fill('ca.crt')
  }
  await form.getByRole('button',{name:'변경 비교'}).click()
  await page.locator('#diff').waitFor()
  assert.match(await page.locator('#after').textContent(),new RegExp(secret))
  if(type==='email'){
   const spec=(await import('yaml')).parse(await page.locator('#after').textContent()).spec
   assert.deepEqual(spec.receivers[0].emailConfigs[0].tlsConfig,{ca:{secret:{name:'private-ca',key:'ca.crt'}}})
   assert.equal(spec.receivers[0].emailConfigs[0].requireTLS,true)
  }
  await page.locator('#back').click()
 }
})

test('모니터링 발화 이력은 선택 범위와 빈 결과를 표시한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const requests=[]
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.id!=='alert-history')return route.continue()
  requests.push(body.namespace)
  const original=await route.fetch()
  const data=await original.json()
  const firing={name:'SampleFiring',namespace:'platform',severity:'warning',first:1796892046,last:1796892106}
  const items=body.namespace==='payments'?[]:[firing,{...firing,name:'SampleCleared'}]
  await route.fulfill({response:original,json:{...data,nodes:{status:200,source:"Prometheus",partial:true,items:[{name:"worker-one",cpu:125,memory:256},{name:"worker-two",cpu:75,memory:128}]},prometheus:{rx:{status:200,value:120},storage:{status:200,value:2097152},alerts:{status:200,items:body.namespace?[]:[{...firing,state:'firing'}]},alertHistory:{status:200,items}}}})
 })
 await openArea(page,'운영')
 await page.locator('#monitor').click()
 const cpu=page.locator('.measure').filter({hasText:'노드 CPU (클러스터 전체) 조회분 합계'})
 await cpu.getByText('200 m',{exact:true}).waitFor()
 await cpu.getByText('Prometheus · 2개 · 일부 결과',{exact:true}).waitFor()
 assert.equal(await cpu.locator('canvas').getAttribute('aria-label'),'노드 CPU (클러스터 전체) 최근 1회')
 const mem=page.locator('.measure').filter({hasText:'노드 메모리 (클러스터 전체) 조회분 합계'})
 await mem.getByText('384 MiB',{exact:true}).waitFor()
 const history=page.locator('#alertHistory')
 await history.locator('summary').click()
 await history.getByText('Prometheus 관측 기록입니다. 이메일, Slack, Webhook의 전달 결과는 이 화면에서 조회할 수 없습니다.').waitFor()
 await history.locator('.reading').filter({hasText:'SampleFiring'}).getByText(/발화 중/).waitFor()
 await history.locator('.reading').filter({hasText:'SampleCleared'}).getByText(/현재 발화 없음/).waitFor()
 await page.locator('#ns').fill('payments')
 await page.locator('#ns').press('Enter')
 await history.locator('summary').filter({hasText:'0개'}).waitFor()
 await history.locator('summary').click()
 await history.getByText('조회 범위에 기록된 발화가 없습니다.').waitFor()
 assert.deepEqual(requests,['','payments'])
 assert.equal(await history.getByText(/SampleFiring/).count(),0)
 const submenu=page.getByRole('navigation',{name:'모니터링 범주'})
 const nodes=submenu.getByRole('button',{name:'노드 사용량'})
 await nodes.click()
 await page.locator('#page').getByText('모니터링 / 노드 사용량',{exact:true}).waitFor()
 await cpu.getByText('200 m',{exact:true}).waitFor()
 assert.equal(await nodes.getAttribute('aria-current'),'page')
 assert.equal(await history.count(),0)
 assert.equal(await page.locator('#metrics').getByText('Pod CPU 합계',{exact:true}).count(),0)
 await submenu.getByRole('button',{name:'네트워크 사용량'}).click()
 await page.locator('.measure').filter({hasText:'네트워크 수신 합계'}).getByText('120 B/s',{exact:true}).waitFor()
 await submenu.getByRole('button',{name:'스토리지 사용량'}).click()
 await page.locator('.measure').filter({hasText:'PVC 사용량 (CSI 보고) 합계'}).getByText('2 MiB',{exact:true}).waitFor()
 await submenu.getByRole('button',{name:'알림 및 이벤트'}).click()
 await history.locator('summary').waitFor()
 assert.equal(await cpu.count(),0)
 await openArea(page,'리소스')
 await page.locator('#resources').click()
 assert.equal(await submenu.isHidden(),true)
})

test('VM 백업 폼은 원본 PVC를 제외하고 요청 옵션을 비교한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await openArea(page,'가상머신 관리')
 await page.getByText('가상머신',{exact:true}).click()
 await page.getByRole('button',{name:'VirtualMachine',exact:true}).click()
 const row=page.getByRole('listitem').filter({hasText:'lab-vm'})
 await row.getByRole('button',{name:'VM 백업',exact:true}).click()
 const form=page.locator('#vmActionForm')
 await form.getByText(/변경 블록 추적 · Enabled/).waitFor()
 assert.deepEqual(await form.locator('#vmBackupClaims option').evaluateAll(items=>items.map(item=>item.value)),['backup-data'])
 await form.getByLabel('작업 이름').fill('lab-backup')
 const target=form.getByLabel('백업 저장 PVC 이름')
 await target.fill('platform-data')
 const submit=form.getByRole('button',{name:'변경 사항 확인'})
 await submit.click()
 await form.getByRole('alert').getByText('원본 디스크와 다른 PVC를 선택하세요.').waitFor()
 await target.fill('backup-data')
 const skip=form.getByRole('checkbox',{name:'게스트 파일시스템 정지 처리 생략'})
 assert.equal(await skip.isChecked(),false)
 await skip.check()
 await submit.click()
 await page.locator('#diff').waitFor()
 const spec=JSON.parse(await page.locator('#after').textContent()).spec
 assert.deepEqual(spec,{
  source:{apiGroup:'kubevirt.io',kind:'VirtualMachine',name:'lab-vm'},
  mode:'Push',pvcName:'backup-data',forceFullBackup:true,skipQuiesce:true,
 })
 await page.locator('#apply').click()
 await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
 await openArea(page,'가상머신 관리')
 await page.locator('summary').getByText('VM 백업',{exact:true}).click()
 await page.getByRole('button',{name:'VirtualMachineBackup',exact:true}).click()
 await page.getByRole('listitem').filter({hasText:'lab-backup'}).getByRole('button',{name:'백업 상세'}).click()
 const history=page.getByRole('dialog',{name:'VM 백업 상세'})
 for(const value of ['backup-data','dev-lab-backup','root · Full','True · 예시 완료'])await history.getByText(value,{exact:true}).waitFor()
 await history.getByRole('button',{name:'디스크 복원',exact:true}).click()
 const restore=page.getByRole('dialog',{name:'백업 디스크 복원'})
 await restore.getByLabel('빈 대상 PVC 이름').fill('backup-data')
 await restore.getByRole('button',{name:'변경 비교',exact:true}).click()
 await restore.getByRole('alert').getByText(/서로 다른 대상/).waitFor()
 await restore.getByLabel('빈 대상 PVC 이름').fill('restored-data')
 await restore.getByRole('button',{name:'변경 비교',exact:true}).click()
 await page.locator('#diff').waitFor()
 const diff=await page.locator('#after').textContent()
 assert.match(diff,/restored-data/)
 assert.match(diff,/qemu-img compare/)
 assert.match(diff,/Restore requires an empty destination volume/)
 assert.match(diff,/terminationMessagePolicy: FallbackToLogsOnError/)
 assert.match(diff,/automountServiceAccountToken: false/)
})


test('백업 상세는 증분 체인과 보존 기간이 지난 파일의 복원 제한을 표시한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 let filesPruned=false,trackedFull=false,verified=false
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='list'&&body.resource?.endsWith('/virtualmachinebackups'))return route.fulfill({json:{items:[{name:'lab-backup',namespace:'platform',phase:'Complete'}]}})
  if(body.action==='runpods'){
   assert.deepEqual(body,{resource:'jobs',namespace:'platform',name:'lab-restore',action:'runpods'})
   return route.fulfill({json:{items:[{name:'owned-job-pod',phase:'Failed'}]}})
  }
  if(body.action==='read'&&body.resource==='pods'&&body.name==='owned-job-pod'){
   assert.equal(body.namespace,'platform')
   return route.fulfill({json:{containers:['restore']}})
  }
  if(body.id!=='backup-details')return route.continue()
  const backup={phase:'Complete',source:trackedFull?'lab-tracker':'lab-vm',sourceKind:trackedFull||verified?'VirtualMachineBackupTracker':'VirtualMachine',mode:'Push',pvc:'backup-data',checkpoint:'checkpoint',filesPruned,restoreChains:verified?{root:['lab-vm/parent/full-root.qcow2','lab-vm/checkpoint/lab-backup-root.qcow2']}:undefined,volumes:[{name:'root',type:trackedFull?'Full':'Incremental'}],conditions:[{type:'Complete',status:'True'}]}
  return route.fulfill({json:{backup,restoreJobs:{status:200,items:[{name:'lab-restore',phase:'Failed'}]}}})
 })
 await openArea(page,'가상머신 관리')
 await page.locator('summary').getByText('VM 백업',{exact:true}).click()
 await page.getByRole('button',{name:'VirtualMachineBackup',exact:true}).click()
 const button=page.getByRole('listitem').filter({hasText:'lab-backup'}).getByRole('button',{name:'백업 상세'})
 const dialog=page.getByRole('dialog',{name:'VM 백업 상세'})
 const restore=dialog.getByRole('button',{name:'디스크 복원',exact:true})
 await button.click()
 await dialog.getByText(/원본 전체 백업과 증분 체인/).waitFor()
 assert.equal(await restore.isVisible(),false)
 await dialog.getByRole('button',{name:'닫기',exact:true}).click()
 verified=true
 await button.click()
 await restore.click()
 await page.locator('#backupRestore').waitFor()
 assert.deepEqual(await page.locator('#backupRestoreForm select[name="volume"] option').allTextContents(),['root'])
 await page.locator('#backupRestore').press('Escape')
 verified=false
 trackedFull=true
 await button.click()
 await dialog.getByText(/원본 VM 경로가 확인되어야/).waitFor()
 await dialog.getByText('lab-tracker',{exact:true}).waitFor()
 assert.equal(await restore.isVisible(),false)
 await dialog.getByRole('button',{name:'닫기',exact:true}).click()
 filesPruned=true
 await button.click()
 await dialog.getByText(/보존 정책에 따라 삭제된 백업 파일/).waitFor()
 assert.equal(await restore.isVisible(),false)
 await dialog.getByRole('button',{name:'작업 로그'}).click()
 const jobPods=page.locator('#runPodsDialog')
 await jobPods.getByText('owned-job-pod · Failed',{exact:true}).waitFor()
 await jobPods.getByRole('button',{name:'로그 열기'}).click()
 await page.locator('#pod').getByText('platform / owned-job-pod',{exact:true}).waitFor()
 assert.deepEqual(await page.locator('#container option').allTextContents(),['restore'])

})

test('VM 스냅샷 일정은 최근 성공과 편집을 표시하고 Job 실행 설정을 보존한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const jobPod={serviceAccountName:'nightly',containers:[{
  name:'snapshot',image:'registry.example/console:0.2.0-beta.1',
  command:['/usr/local/bin/ki2-api','snapshot-job'],
  env:[{name:'KI2_SNAPSHOT_KEEP',value:'3'},{name:'KI2_SNAPSHOT_KEEP_DAYS',value:'7'},{name:'KI2_SNAPSHOT_VM',value:'lab-vm'}],
 }]}
 const cronJob={apiVersion:'batch/v1',kind:'CronJob',
  metadata:{name:'nightly',namespace:'platform',resourceVersion:'7',annotations:{'ki2console.io/source-vm':'lab-vm'}},
  spec:{schedule:'0 3 * * *',timeZone:'Etc/UTC',suspend:false,jobTemplate:{spec:{template:{spec:jobPod}}}},
 }
 let updated
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='snapshotschedules'){
   assert.equal(body.namespace,'platform')
   assert.equal(body.name,'lab-vm')
   return route.fulfill({json:{items:[{name:'nightly',lastSuccessfulTime:'2026-12-10T03:00:00Z'}]}})
  }
  if(body.resource==='cronjobs'&&body.action==='read')return route.fulfill({json:{manifest:cronJob,access:200}})
  if(body.resource==='cronjobs'&&body.action==='update'){
   updated=JSON.parse(body.yaml)
   return route.fulfill({json:{ticket:'snapshot-schedule-test',before:JSON.stringify(cronJob,null,2),after:JSON.stringify(updated,null,2)}})
  }
  return route.continue()
 })
 await openArea(page,'가상머신 관리')
 await page.getByText('가상머신',{exact:true}).click()
 await page.getByRole('button',{name:'VirtualMachine',exact:true}).click()
 await page.getByRole('listitem').filter({hasText:'lab-vm'}).getByRole('button',{name:'스냅샷 일정',exact:true}).click()
 const form=page.locator('#snapshotScheduleForm')
 await page.locator('#snapshotScheduleInfo').getByText(/최근 성공/).waitFor()
 await form.getByLabel('Cron 표현식').fill('0 4 * * *')
 await form.getByLabel('시간대').fill('Asia/Seoul')
 await form.getByLabel('보존 개수').fill('5')
 await form.getByLabel(/보존 기간/).fill('14')
 await form.getByLabel('일정 중지').check()
 await form.getByRole('button',{name:'변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.equal(updated.spec.schedule,'0 4 * * *')
 assert.equal(updated.spec.timeZone,'Asia/Seoul')
 assert.equal(updated.spec.suspend,true)
 const pod=updated.spec.jobTemplate.spec.template.spec
 assert.deepEqual(pod,{...jobPod,containers:[{...jobPod.containers[0],env:[{name:'KI2_SNAPSHOT_KEEP',value:'5'},{name:'KI2_SNAPSHOT_KEEP_DAYS',value:'14'},{name:'KI2_SNAPSHOT_VM',value:'lab-vm'}]}]})
})


test('PVC 폼은 스토리지 확장과 파일시스템 대기 상태를 구분한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.route('**/api/operations',route=>{
  const body=route.request().postDataJSON()
  if(body.action!=='read'||body.id!=='resize')return route.continue()
  return route.fulfill({json:{access:200,capacity:{phase:'Bound',requested:'64Mi',actual:'32Mi',class:'csi',expand:true,conditions:['Resizing','FileSystemResizePending']}}})
 })
 await openArea(page,'리소스')
 await page.locator('#nav').getByText('스토리지',{exact:true}).click()
 await page.getByRole('button',{name:'PersistentVolumeClaims',exact:true}).click()
 await page.locator('#items li').filter({hasText:'platform-data'}).getByRole('button',{name:'용량 확장',exact:true}).click()
 const status=page.locator('#pvcResizeStatus')
 await status.getByText(/요청 64Mi.*실제 용량 32Mi.*스토리지 용량 확장 중.*파일시스템 확장 대기 중/).waitFor()
})

test('네이티브 백업 일정은 백업 PVC를 표시하고 스냅샷 보존 입력을 숨긴다',{timeout:45000},async t=>{
 const page=await localPage(t)
 let updated
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='snapshotschedules'){
   assert.equal(body.id,'backup')
   return route.fulfill({json:{items:[{name:'nightly-backup'}]}})
  }
  if(body.resource==='cronjobs'&&body.action==='read'){
   const manifest={metadata:{name:'nightly-backup',annotations:{'ki2console.io/source-vm':'lab-vm'}},
    spec:{schedule:'0 3 * * *',jobTemplate:{spec:{template:{spec:{containers:[{
     command:['/usr/local/bin/ki2-api','snapshot-job'],
     env:[{name:'KI2_SNAPSHOT_KEEP',value:'0'},{name:'KI2_BACKUP_PVC',value:'backup-data'}],
    }]}}}}}}
   return route.fulfill({json:{manifest,access:200}})
  }
  if(body.resource==='cronjobs'&&body.action==='update'){
   updated=JSON.parse(body.yaml)
   return route.fulfill({json:{ticket:'native-schedule-test',before:'',after:body.yaml}})
  }
  return route.continue()
 })
 await openArea(page,'가상머신 관리')
 await page.getByText('가상머신',{exact:true}).click()
 await page.getByRole('button',{name:'VirtualMachine',exact:true}).click()
 await page.getByRole('listitem').filter({hasText:'lab-vm'}).getByRole('button',{name:'백업 일정',exact:true}).click()
 await page.getByRole('heading',{name:'VM 백업 일정',exact:true}).waitFor()
 await page.locator('#snapshotScheduleInfo').getByText(/대상 PVC backup-data/).waitFor()
 const form=page.locator('#snapshotScheduleForm')
 assert.equal(await form.getByLabel('보존 개수').isVisible(),false)
 await form.getByLabel('일정 중지').check()
 await form.getByRole('button',{name:'변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.equal(updated.spec.suspend,true)
 assert.equal(updated.spec.jobTemplate.spec.template.spec.containers[0].env[1].value,'backup-data')
})

test('VM 백업 일정 신규 등록이 선택한 VM과 PVC의 Helm 설치를 검토한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 let request
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='snapshotschedules'&&body.id==='backuptrackers'){
   assert.equal(body.name,'lab-vm')
   assert.equal(body.namespace,'platform')
   return route.fulfill({json:{items:[{name:'lab-tracker'}]}})
  }
  if(body.action==='snapshotschedules')return route.fulfill({json:{items:[]}})
  if(body.action==='install'&&body.chart==='vm-schedule'){
   request=body
   return route.fulfill({json:{ticket:'new-schedule-test',before:'',after:'kind: CronJob'}})
  }
  return route.continue()
 })
 await openArea(page,'가상머신 관리')
 await page.getByText('가상머신',{exact:true}).click()
 await page.getByRole('button',{name:'VirtualMachine',exact:true}).click()
 await page.getByRole('listitem').filter({hasText:'lab-vm'}).getByRole('button',{name:'백업 일정',exact:true}).click()
 await page.getByRole('button',{name:'새 일정',exact:true}).click()
 const form=page.getByRole('dialog',{name:'백업 일정 등록'})
 await form.getByLabel('작업용 KI² Console 이미지').fill('registry.example/ki2/console:fixture')
 await form.getByLabel('백업 대상 PVC').fill('backup-data')
 await form.getByRole('button',{name:'Helm 변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.equal(request.namespace,'platform')
 assert.equal(request.name,'lab-vm-backup')
 const values=JSON.parse(request.values)
 assert.deepEqual(values.snapshotSchedules,[])
 assert.deepEqual(values.backupSchedules,[{name:'lab-vm-backup',vm:'lab-vm',schedule:'0 3 * * *',timeZone:'Etc/UTC',suspend:true,pvc:'backup-data'}])
 await page.locator('#back').click()
 await page.getByRole('listitem').filter({hasText:'lab-vm'}).getByRole('button',{name:'백업 일정',exact:true}).click()
 await page.getByRole('button',{name:'새 일정',exact:true}).click()
 await form.getByLabel('작업용 KI² Console 이미지').fill('registry.example/ki2/console:fixture')
 await form.getByLabel('백업 대상 PVC').fill('backup-data')
 await form.getByLabel('증분 백업').check()
 await form.getByLabel('VM 백업 추적기').selectOption('lab-tracker')
 await form.getByLabel('보존 개수').fill('2')
 await form.getByRole('button',{name:'Helm 변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.deepEqual(JSON.parse(request.values).backupSchedules,[{...values.backupSchedules[0],tracker:'lab-tracker',fullEvery:16,keep:2}])

})

test('CronJob의 일정과 수동 실행은 별도로 적용된다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await openArea(page,'리소스')
 const workloads=page.locator('#nav>.nav-area>details').filter({has:page.locator('summary').getByText('실행 자원 (Workloads)',{exact:true})})
 if(!await workloads.evaluate(el=>el.open))await workloads.locator('summary').click()
 await page.getByRole('button',{name:'CronJobs',exact:true}).click()
 const row=page.getByRole('listitem').filter({hasText:'nightly-cleanup'})
 await row.getByRole('button',{name:'일정 중지',exact:true}).click()
 await page.locator('#diff').waitFor()
 assert.match(await page.locator('#after').textContent(),/suspend: true/)
 await page.locator('#apply').click()
 await row.getByRole('button',{name:'일정 재개',exact:true}).waitFor()
 await row.getByRole('button',{name:'지금 실행',exact:true}).click()
 const form=page.getByRole('dialog',{name:'CronJob 수동 실행'})
 await form.getByLabel('Job 이름').fill('manual-cleanup')
 await form.getByRole('button',{name:'변경 비교',exact:true}).click()
 await page.locator('#diff').waitFor()
 const diff=await page.locator('#after').textContent()
 assert.match(diff,/kind: Job/)
 assert.match(diff,/source-cronjob: nightly-cleanup/)
 assert.match(diff,/busybox:1.36/)
 await page.locator('#apply').click()
 await page.getByRole('status').filter({hasText:'적용했습니다'}).waitFor()
 await row.getByRole('button',{name:'일정 재개',exact:true}).click()
 await page.locator('#diff').waitFor()
 assert.match(await page.locator('#after').textContent(),/suspend: false/)
})

test('CI EventListener 폼은 Git 브랜치와 저장소를 설정하고 Secret 참조를 보존한다',async t=>{
 const page=await localPage(t)
 const version='triggers.tekton.dev/v1beta1',resource=version+'/eventlisteners'
 const filter="body.ref == 'refs/heads/main' && (!has(body.deleted) || body.deleted == false) && has(body.after) && body.after.matches('^[0-9a-f]{40}([0-9a-f]{24})?$') && !body.after.matches('^0+$')"
 const manifest={apiVersion:version,kind:'EventListener',metadata:{name:'example',namespace:'platform'},spec:{serviceAccountName:'tekton-listener',triggers:[{name:'github-push',bindings:[{ref:'github-binding'}],template:{ref:'github-template'},interceptors:[{ref:{name:'github'},params:[{name:'secretRef',value:{secretName:'github-webhook',secretKey:'token'}},{name:'eventTypes',value:['push']}]},{ref:{name:'cel'},params:[{name:'filter',value:filter}]}]}]}}
 let preview,custom=false
 await page.route('**/api/operations',async route=>{
  const b=route.request().postDataJSON()
  const reply=json=>route.fulfill({json})
  if(b.action==='discover'&&!b.version)return reply({versions:[version]})
  if(b.action==='discover'&&b.version===version)return reply({items:[{id:resource,kind:'EventListener',version,namespaced:true}]})
  if(b.resource!==resource)return route.continue()
  if(b.action==='list')return reply({items:[{name:'example',namespace:'platform',phase:'Ready'}]})
  if(b.action==='template'||b.action==='read'){
   const doc=structuredClone(manifest)
   if(custom)doc.spec.triggers[0].interceptors[1].params[0].value="body.ref.startsWith('refs/heads/')"
   return reply({manifest:doc,access:200})
  }
  if(b.action==='create'){preview=JSON.parse(b.yaml);return reply({ticket:'test',before:'',after:b.yaml})}
  return route.continue()
 })
 await openArea(page,'배포')
 await page.getByText('CI 이벤트',{exact:true}).click()
 await page.getByRole('button',{name:'EventListener',exact:true}).click()
 await page.locator('#items li').filter({hasText:'example'}).waitFor()
 const scoped=page.waitForResponse(response=>{
  if(!response.url().endsWith('/api/operations'))return false
  const body=response.request().postDataJSON()
  return body.action==='list'&&body.resource===resource&&body.namespace==='platform'
 })
 await page.locator('#ns').fill('platform')
 await page.locator('#ns').press('Enter')
 await scoped
 await page.locator('#resourceCreate').click()
 const editor=page.locator('#resourceForm')
 await editor.getByLabel('브랜치',{exact:true}).fill('release/stable')
 await editor.getByLabel('저장소 소유자/이름 (선택)',{exact:true}).fill('team/console')
 await editor.getByLabel('웹훅 Secret 이름',{exact:true}).fill('ci-webhook')
 await editor.getByLabel('웹훅 Secret 키',{exact:true}).fill('signature')
 await editor.getByRole('button',{name:'변경 비교'}).click()
 await page.locator('#diff').waitFor()
 const [github,cel]=preview.spec.triggers[0].interceptors
 assert.deepEqual(github.params,[{name:'secretRef',value:{secretName:'ci-webhook',secretKey:'signature'}},{name:'eventTypes',value:['push']}])
 assert.equal(cel.params[0].value,'body.repository.full_name == "team/console" && '+filter.replace("'refs/heads/main'",'"refs/heads/release/stable"'))
 await page.locator('#back').click()
 custom=true
 await page.locator('#items li').filter({hasText:'example'}).getByRole('button',{name:'상세 · 편집'}).click()
 await editor.getByLabel('spec.triggers.0.interceptors.1.params.0.value',{exact:true}).waitFor()
 assert.equal(await editor.getByLabel('브랜치',{exact:true}).count(),0)
})

test('Application Builder는 두 자원을 검증하고 승인 시 순차 결과를 표시한다',async t=>{
 const page=await localPage(t)
 let deny=true,failService=false
 const previews=[],confirmed=[]
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='create'&&body.name==='bundle-demo'){
   const manifest=JSON.parse(body.yaml)
   previews.push(manifest)
   if(deny&&body.resource==='services')return route.fulfill({status:403,json:{error:'Service 생성 권한이 없습니다.'}})
   return route.fulfill({json:{ticket:body.resource,after:body.yaml}})
  }
  if(body.action==='confirm'&&['deployments','services','ingresses'].includes(body.ticket)){
   confirmed.push(body.ticket)
   if(failService&&body.ticket==='services')return route.fulfill({status:409,json:{error:'Service가 이미 있습니다.'}})
   return route.fulfill({json:{}})
  }
  return route.continue()
 })
 await openArea(page,'리소스')
 await page.locator('#studio').click()
 await page.getByRole('button',{name:'Application Builder'}).click()
 const dialog=page.locator('#appBuilder')
 await dialog.getByLabel('이름',{exact:true}).fill('bundle-demo')
 await dialog.getByLabel('네임스페이스',{exact:true}).fill('platform')
 await dialog.getByLabel('컨테이너 이미지').fill('nginx:stable')
 await dialog.getByRole('button',{name:'자원 검토'}).click()
 await dialog.getByText('모든 자원이 검증을 통과해야 생성할 수 있습니다.').waitFor()
 const apply=dialog.getByRole('button',{name:'확인 후 순차 생성'})
 assert.equal(await apply.isHidden(),true)
 assert.deepEqual(confirmed,[])
 deny=false
 await dialog.getByRole('button',{name:'자원 검토'}).click()
 await apply.waitFor()
 const deployment=previews.find(item=>item.kind==='Deployment')
 const service=previews.find(item=>item.kind==='Service')
 assert.deepEqual(deployment.spec.selector.matchLabels,service.spec.selector)
 assert.equal(service.spec.ports[0].targetPort,deployment.spec.template.spec.containers[0].ports[0].name)
 assert.equal(service.spec.type,'ClusterIP')
 assert.deepEqual(confirmed,[])
 failService=true
 await apply.click()
 await dialog.getByText('생성 완료',{exact:true}).waitFor()
 await dialog.getByText(/생성 응답 확인 필요.*Service가 이미 있습니다/).waitFor()
 assert.deepEqual(confirmed,['deployments','services'])
 assert.equal(await apply.isHidden(),true)
 confirmed.length=0
 failService=false
 await dialog.getByRole('checkbox',{name:'Ingress 추가'}).check()
 await dialog.getByLabel('호스트 이름',{exact:true}).fill('web.example.test')
 await dialog.getByLabel('경로',{exact:true}).fill('/app')
 await dialog.getByLabel('IngressClass 이름 (선택)',{exact:true}).fill('internal')
 await dialog.getByLabel('TLS Secret 이름 (선택)',{exact:true}).fill('web-tls')
 await dialog.getByRole('button',{name:'자원 검토'}).click()
 await apply.waitFor()
 const ingress=previews.find(item=>item.kind==='Ingress')
 assert.deepEqual(ingress.spec,{
  rules:[{host:'web.example.test',http:{paths:[{path:'/app',pathType:'Prefix',backend:{service:{name:'bundle-demo',port:{name:'app'}}}}]}}],
  ingressClassName:'internal',tls:[{hosts:['web.example.test'],secretName:'web-tls'}],
 })
 assert.deepEqual(confirmed,[])
 await apply.click()
 await dialog.getByText('선택한 자원을 모두 생성했습니다.',{exact:true}).waitFor()
 assert.deepEqual(confirmed,['deployments','services','ingresses'])

})

test('PVC 스냅샷의 생성과 준비 상태에서 새 PVC 복원을 검토한다',async t=>{
 const page=await localPage(t)
 const version='snapshot.storage.k8s.io/v1',resource=version+'/volumesnapshots'
 const snapshot={apiVersion:version,kind:'VolumeSnapshot',metadata:{name:'example',namespace:'platform'},spec:{source:{persistentVolumeClaimName:''},volumeSnapshotClassName:''}}
 let ready=false,preview
 await page.route('**/api/operations',async route=>{
  const b=route.request().postDataJSON()
  const send=json=>route.fulfill({json})
  if(b.action==='discover'&&!b.version)return send({versions:[version]})
  if(b.action==='discover'&&b.version===version)return send({items:[{id:resource,kind:'VolumeSnapshot',version,namespaced:true}]})
  if(b.action==='list'&&b.resource===resource)return send({items:[{name:'disk-copy',namespace:'platform',phase:ready?'Ready':'스냅샷 준비 중'}]})
  if(b.resource===resource&&b.action==='template')return send({manifest:snapshot,access:200})
  if(b.resource===resource&&b.id==='snapshot-restore')return send({snapshot:{ready,size:'2Gi',class:'csi-test',volumeMode:'Filesystem'}})
  if(b.resource==='persistentvolumeclaims'&&b.action==='template')return send({access:200,manifest:{apiVersion:'v1',kind:'PersistentVolumeClaim',metadata:{name:'example',namespace:'platform'},spec:{accessModes:['ReadWriteOnce'],resources:{requests:{storage:'1Gi'}}}}})
  if(b.action==='create'&&[resource,'persistentvolumeclaims'].includes(b.resource)){
   preview=JSON.parse(b.yaml)
   return send({ticket:'fixture',before:'',after:b.yaml})
  }
  return route.continue()
 })
 await openArea(page,'리소스')
 await page.locator('#nav').getByText('스토리지',{exact:true}).click()
 await page.getByRole('button',{name:'PersistentVolumeClaims',exact:true}).click()
 const pvc=page.locator('#items li').filter({hasText:'platform-data'})
 await pvc.getByRole('button',{name:'스냅샷 생성'}).click()
 const form=page.locator('#resourceForm')
 assert.equal(await form.getByLabel('spec.source.persistentVolumeClaimName',{exact:true}).inputValue(),'platform-data')
 await form.getByRole('button',{name:'변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.equal(preview.spec.source.persistentVolumeClaimName,'platform-data')
 assert.equal(preview.spec.volumeSnapshotClassName,undefined)
 await page.locator('#back').click()
 await page.getByText('CSI 스냅샷',{exact:true}).click()
 await page.getByRole('button',{name:'VolumeSnapshot',exact:true}).click()
 const row=page.locator('#items li').filter({hasText:'disk-copy'})
 await row.getByText('스냅샷 준비 중',{exact:true}).waitFor()
 const restore=row.getByRole('button',{name:'새 PVC로 복원'})
 assert.equal(await restore.count(),0)
 ready=true
 await page.getByRole('button',{name:/새로고침/}).click()
 await restore.click()
 assert.equal(await form.getByLabel('spec.storageClassName',{exact:true}).inputValue(),'csi-test')
 assert.equal(await form.getByLabel('spec.resources.requests.storage',{exact:true}).inputValue(),'2Gi')
 await form.getByRole('button',{name:'변경 비교'}).click()
 await page.locator('#diff').waitFor()
 assert.deepEqual(preview.spec.dataSource,{apiGroup:'snapshot.storage.k8s.io',kind:'VolumeSnapshot',name:'disk-copy'})
 assert.equal(preview.metadata.namespace,'platform')
})

test('내 권한은 선택한 네임스페이스의 이름 제한과 일부 규칙을 표시한다',async t=>{
 const page=await localPage(t)
 const scopes=[]
 await page.route('**/api/operations',route=>{
  const body=route.request().postDataJSON()
  if(body.action!=='namespacerules')return route.continue()
  assert.deepEqual(Object.keys(body).sort(),['action','namespace'])
  scopes.push(body.namespace)
  if(body.namespace==='denied')return route.fulfill({status:403,json:{error:'권한이 없습니다.'}})
  return route.fulfill({json:{namespace:body.namespace,incomplete:true,items:[{groups:[''],resources:['pods/log'],verbs:['get'],names:['worker']}]}})
 })
 await openArea(page,'클러스터 운영')
 await page.getByText('사용자 및 권한',{exact:true}).click()
 await page.getByRole('button',{name:'내 권한',exact:true}).click()
 const dialog=page.locator('#permissionsDialog')
 const input=dialog.getByLabel('규칙을 조회할 네임스페이스')
 const submit=dialog.getByRole('button',{name:'네임스페이스 자원 규칙 보기'})
 await input.fill('team')
 await submit.click()
 await dialog.getByText('team · 규칙 1개 · 일부 규칙만 표시',{exact:true}).waitFor()
 await dialog.getByText('core · pods/log · get · 자원 이름 worker',{exact:true}).waitFor()
 await input.fill('denied')
 await submit.click()
 await dialog.getByText('네임스페이스 자원 규칙 조회 권한이 없습니다.',{exact:true}).waitFor()
 assert.equal(await dialog.getByText(/worker/).count(),0)
 assert.deepEqual(scopes,['team','denied'])
})

test('선택한 네임스페이스에서 생성 권한에 맞춰 버튼을 표시한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='permissions'&&body.id==='create'&&body.resource==='pods'){
   return route.fulfill({json:{items:[{verb:'create',status:body.namespace==='readonly'?403:200}]}})
  }
  return route.continue()
 })
 const scope=page.getByRole('combobox',{name:'네임스페이스',exact:true})
 const create=page.locator('#new')
 await scope.fill('readonly')
 await scope.press('Enter')
 await page.waitForFunction(()=>document.querySelector('#new').disabled&&document.querySelector('#new').title.includes('권한이 없습니다'))
 await scope.fill('platform')
 await scope.press('Enter')
 await page.waitForFunction(()=>!document.querySelector('#new').disabled)
 assert.equal(await create.getAttribute('title'),'')
 await page.getByRole('button',{name:'전체 보기',exact:true}).click()
 assert.equal(await create.isEnabled(),true)
})

test('네임스페이스 토폴로지는 백엔드 상태와 부분 권한을 표시한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='topologyflows')return route.fulfill({json:{connected:false,flows:[]}})
  if(body.action!=='topology')return route.continue()
  assert.equal(body.namespace,'platform')
  return route.fulfill({json:{nodes:[
   {id:'Service/web',kind:'Service',resource:'services',name:'web'},
   {id:'Pod/backend',kind:'Pod',resource:'pods',name:'backend',status:'Running'}
  ],edges:[{from:'Service/web',to:'Pod/backend',kind:'endpoint',state:'ready'}],
   issues:[{kind:'NetworkPolicy',status:403}]}})
 })
 await page.getByRole('button',{name:'자원 토폴로지',exact:true}).click()
 const dialog=page.getByRole('region',{name:'자원 토폴로지'})
 assert.equal(await page.locator('#sidebar button.active').getAttribute('id'),'topologyOpen')
 await dialog.getByRole('status').getByText('네임스페이스를 지정하세요.').waitFor()
 await dialog.getByLabel('네임스페이스').fill('platform')
 await dialog.getByRole('button',{name:'조회 · 새로고침'}).click()
 await dialog.getByText('자원 2개 · 연결 1개',{exact:true}).waitFor()
 await dialog.getByText('조회 제한 · 1개 유형',{exact:true}).click()
 await dialog.getByText('NetworkPolicy 권한 없음',{exact:true}).waitFor()
 await dialog.getByRole('button',{name:'web Service'}).click()
 await dialog.getByText('Service/web → Pod/backend · 서비스 백엔드 · 준비',{exact:true}).waitFor()
 await dialog.getByText('실시간 트래픽 관측 미연결',{exact:true}).waitFor()
})

test('토폴로지는 Hubble 전달·차단 결과를 새로고침 없이 표시한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 let polls=0
 await page.route('**/api/operations',async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='topology')return route.fulfill({json:{nodes:[{id:'Pod/backend',kind:'Pod',resource:'pods',name:'backend'}],edges:[],issues:[]}})
  if(body.action==='topologyflows'){
   assert.equal(body.namespace,'platform')
   const flows=++polls===1?[]:[{pod:'backend',verdict:'FORWARDED'},{pod:'backend',verdict:'DROPPED'}]
   return route.fulfill({json:{connected:true,flows}})
  }
  return route.continue()
 })
 await page.getByRole('button',{name:'자원 토폴로지',exact:true}).click()
 const dialog=page.getByRole('region',{name:'자원 토폴로지'})
 assert.equal(await page.locator('#sidebar button.active').getAttribute('id'),'topologyOpen')
 await dialog.getByLabel('네임스페이스').fill('platform')
 await dialog.getByRole('button',{name:'조회 · 새로고침'}).click()
 await dialog.getByText(/관측된 흐름 없음/).waitFor()
 await dialog.getByText('네임스페이스 외부 → Pod/backend · 전달 / 차단',{exact:true}).waitFor()
 assert.equal(await dialog.locator('.topology-node.flow-forwarded.flow-dropped').count(),1)
})


test('네임스페이스 확정, 대메뉴 접기, 검색 범위와 운영 개요 자원 지도',{timeout:45000},async t=>{
 const page=await localPage(t)
 const draft=page.locator('#ns'),rows=page.locator('#items li:not([hidden])')
 await page.getByText('checkout-api',{exact:true}).waitFor()
 assert.equal(await rows.count(),3)
 await draft.fill('pay')
 await draft.press('Tab')
 assert.match(await page.locator('#crumb').innerText(),/전체 네임스페이스/)
 assert.equal(await rows.count(),3)
 await draft.press('Escape')
 assert.equal(await draft.inputValue(),'')
 await draft.fill('payments')
 await page.locator('#nsApply').click()
 await page.locator('#homeMapPaths').getByRole('button',{name:'checkout-api-svc'}).waitFor()
 assert.equal(await rows.count(),2)
 await openArea(page,'배포')
 assert.equal(await page.locator('#nav>.nav-area[open]').count(),1)
 assert.equal(await page.locator('#home').isVisible(),false)
 await page.locator('#homeMapPaths').getByRole('button',{name:'checkout-api',exact:true}).click()
 await page.locator('#items li:focus').waitFor()
 const search=page.locator('#search')
 await search.fill('checkout')
 await search.press('Enter')
 assert.equal(await rows.count(),1)
 assert.match(await page.locator('#searchScope').innerText(),/현재 Pods 목록/)
 await page.locator('#finder').click()
 await page.locator('#finderInput').fill('checkout')
 assert.match(await page.locator('#finderScope').innerText(),/payments/)
 assert.match(await page.locator('#finderStatus').innerText(),/메뉴 및 현재 목록/)
})

test('전체 범위 자원 생성과 필수 구성요소 설치는 콘솔 안에서 검토한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const nativeDialogs=[]
 page.on('dialog',dialog=>{nativeDialogs.push(dialog.type());void dialog.dismiss()})
 await page.locator('#all').click()
 await page.locator('#new').click()
 const scope=page.locator('#targetNamespaceDialog')
 await scope.waitFor()
 const field=scope.getByLabel('대상 네임스페이스')
 await field.fill('Invalid_Name')
 await scope.getByRole('button',{name:'계속'}).click()
 await scope.getByRole('alert').filter({hasText:'네임스페이스 이름을 입력하세요'}).waitFor()
 await page.keyboard.press('Escape')
 await scope.waitFor({state:'hidden'})
 assert.equal(await page.locator('#editor').isVisible(),false)
 await page.locator('#new').click()
 await field.fill('platform')
 await field.press('Enter')
 await page.locator('#editor').waitFor()
 assert.match(await page.locator('#editor textarea').inputValue(),/namespace: platform/)
 assert.equal(await page.locator('#nsApplied').inputValue(),'')
 await page.locator('#cancel').click()
 await page.locator('#resourceCreate').click()
 await field.fill('platform')
 await field.press('Enter')
 await page.locator('#resourceForm').waitFor()
 await page.locator('#resourceClose').click()
 assert.deepEqual(nativeDialogs,[])

 await openArea(page,'배포')
 await page.locator('#helm').click()
 await page.locator('#componentsOpen').click()
 const components=page.locator('#componentsDialog')
 assert.equal(await components.getByRole('listitem').filter({hasText:'Flux'}).getByRole('button').isDisabled(),true)
 assert.equal(await components.getByRole('listitem').filter({hasText:'Tekton'}).getByRole('button').isDisabled(),true)
 await components.getByRole('listitem').filter({hasText:'Zot'}).getByRole('button',{name:'설치 검토'}).click()
 assert.equal(await page.locator('#chartForm [name=namespace]').inputValue(),'registry')
 await page.locator('#chartForm').getByRole('button',{name:'Values 편집'}).click()
 await page.locator('#editor').waitFor()
 assert.match(await page.locator('#title').innerText(),/zot 설치/)
 await page.locator('#preview').click()
 await page.locator('#diff').waitFor()
 assert.match(await page.locator('#after').textContent(),/replicaCount: 1/)
})

test('보안 점검은 이미지별 Pod와 CVE를 연결하고 Helm 카드 높이를 맞춘다',async t=>{
 const page=await localPage(t)
 await page.route('**/api/operations',route=>{
  const body=route.request().postDataJSON()
  if(body.action!=='imagesecurity')return route.continue()
  return route.fulfill({json:body.input?
   {state:'검사 완료',items:[{id:'CVE-EXAMPLE',package:'example',severity:'High',fix:'2'}]}:
   {images:{sample:{image:'registry.example/demo/web',digest:'sha256:example',pods:['platform/web · app']}}}})
 })
 await openArea(page,'운영')
 await page.getByRole('button',{name:'보안 점검',exact:true}).click()
 await page.getByText(/registry.example\/demo\/web/).click()
 await page.getByText(/CVE-EXAMPLE/).waitFor()
 await page.getByText('platform/web · app').waitFor()
 assert.equal(await page.locator('section#securityPage:visible').count(),1)
 assert.equal(await page.locator('#sidebar button.active').getAttribute('id'),'securityOpen')
 assert.deepEqual(await page.locator('#securityStats strong').allTextContents(),['1','1','1','1'])
 await page.locator('#securityResults summary').first().click()
 await page.emulateMedia({media:'print'})
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')))
 assert.ok(await page.getByText(/CVE-EXAMPLE/).isVisible())
 assert.ok(await page.locator('#sidebar').isHidden())
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')))
 await page.emulateMedia({media:'screen'})
 assert.ok(await page.getByText(/CVE-EXAMPLE/).isHidden())
 await page.locator('#securityClose').click()
 assert.ok(await page.locator('main').isVisible())
 await openArea(page,'배포')
 await page.locator('#helm').click()
 await page.locator('#catalog button').first().waitFor()
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:850})
  const sizes=await page.locator('#catalog button').evaluateAll(cards=>cards.map(c=>c.offsetHeight))
  assert.ok(sizes.length>1)
  assert.equal(new Set(sizes).size,1)
 }
})

test('로컬 LLM 초안은 검토 후 편집기에만 적용된다',async t=>{
 const page=await localPage(t)
 await openArea(page,'배포')
 await page.getByText('CI 파이프라인',{exact:true}).click()
 await page.getByRole('button',{name:'Pipeline',exact:true}).click()
 await page.locator('#new').click()
 const form=page.locator('#pipelineForm')
 await form.getByLabel('네임스페이스').fill('platform')
 await form.getByText('AI로 파이프라인 설계').click()
 await page.route('**/api/operations',route=>{
  const data=route.request().postDataJSON()
  if(data.action!=='pipelineplan')return route.continue()
  assert.equal(data.namespace,'platform')
  return route.fulfill({json:{name:'test-build',summary:'테스트 후 빌드',steps:[{name:'test',image:'golang:1.25',script:'go test ./...'},{name:'build',image:'golang:1.25',script:'go build ./...'}]}})
 })
 await page.locator('#pipelinePrompt').fill('테스트 후 빌드')
 await page.locator('#pipelineGenerate').click()
 await page.locator('#pipelineAdopt').waitFor()
 assert.equal(await form.getByLabel('파이프라인 이름').inputValue(),'')
 await page.locator('#pipelineAdopt').click()
 assert.equal(await form.getByLabel('파이프라인 이름').inputValue(),'test-build')
 assert.equal(await page.locator('#pipelineSteps fieldset').count(),2)
 assert.equal(await page.locator('#pipelineSteps textarea').last().inputValue(),'go build ./...')
 assert.equal(await page.locator('#diff').isVisible(),false)
})

test('독립 설치 사용자·그룹 관리와 클러스터 선택',async t=>{
 const page=await localPage(t)
 const address=page.url()
 await page.goto('about:blank')
 const model={users:[{ID:1,Name:'admin',Admin:true,Source:'bootstrap'}],groups:[],subjects:{}}
 const {readFile}=await import('node:fs/promises')
 const html=await readFile('web/live.html','utf8')
 await page.route(address,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html.replace('<body ','<body data-password-auth="true" ')}))
 await page.route('**/targets',route=>route.fulfill({json:{admin:true,current:'primary',clusters:['primary','lab'],username:'admin'}}))
 await page.route('**/accounts',route=>{
  if(route.request().method()==='GET')return route.fulfill({json:model})
  const b=route.request().postDataJSON()
  if(b.action==='create'){model.users.push({ID:2,Name:b.name,Version:1});model.subjects[b.name]='ki2:local:test:user:2'}
  if(b.action==='group-create')model.groups.push({ID:3,Name:b.name,Subject:'ki2:local:test:group:3',Members:[]})
  if(b.action==='join'&&b.id===2&&b.groupID===3)model.groups[0].Members.push(2)
  return route.fulfill({json:{ok:true}})
 })
 await page.goto(address)
 await page.locator('#clusterSelect option[value=lab]').waitFor({state:'attached'})
 await page.locator('#nav>.nav-area>summary').filter({hasText:'클러스터 운영'}).click()
 await page.click('#localUsersButton')
 await page.click('#newUser')
 await page.fill('#userEdit [name=username]','developer')
 await page.fill('#userEdit [name=password]','test-password-only')
 await page.click('#userEdit [type=submit]')
 await page.locator('#userRows').getByText('developer',{exact:true}).waitFor()
 await page.click('#newGroup')
 await page.fill('#groupEdit [name=groupName]','viewers')
 await page.click('#groupEdit [type=submit]')
 await page.locator('#groupRows').getByText('구성원 추가').click()
 await page.locator('#groupRows').getByText('developer · 제외').waitFor()
 await page.click('#usersClose')
 let sessions=[{id:'s1',name:'developer',started:new Date().toISOString(),expires:new Date().toISOString()}]
 await page.route('**/sessions',route=>{
  if(route.request().method()==='POST')sessions=[]
  return route.fulfill({json:{sessions}})
 })
 await page.route('**/access-review',route=>route.fulfill({json:{allowed:route.request().postDataJSON().name==='developer'}}))
 await page.route('**/policy',route=>route.fulfill({json:{policy:{MinBytes:12,Attempts:5,SessionMinutes:120,LockMinutes:10},events:[]}}))
 await page.route('**/factor',route=>route.fulfill({json:route.request().method()==='GET'?{enabled:false}:{secret:'EXAMPLEKEY'}}))
 await page.click('#localAccessButton')
 await page.selectOption('#reviewAccess select[name=name]','developer')
 await page.click('#reviewAccess button')
 await page.locator('#reviewResult').getByText(/허용/).waitFor()
 await page.click('#sessionList button')
 await page.locator('#sessionList button').waitFor({state:'detached'})
 assert.equal(sessions.length,0)
 await page.click('#policyBox summary')
 await page.locator('#policyInfo').getByText(/10,000/).waitFor()
 await page.click('#policyForm button')
 await page.locator('#policyInfo').getByText(/저장했습니다/).waitFor()
 await page.click('#factorPanel summary')
 await page.getByRole('button',{name:'등록 시작',exact:true}).waitFor()
 await page.fill('#factorForm input[name=password]','test-only-secret')
 await page.click('#factorForm button')
 await page.locator('#factorValue').getByText('EXAMPLEKEY').waitFor()
 await page.click('#accessClose')
 assert.equal(await page.locator('#factorValue').textContent(),'')
 await page.selectOption('#clusterSelect','lab')
 await page.waitForURL('**/console/clusters/lab/')
})

test('기본 패키지는 Metrics Server를 kube-system에 계획하고 기존 Deployment는 제외한다',async t=>{
 const page=await localPage(t)
 const market=JSON.parse(await (await import('node:fs/promises')).readFile('cmd/api/market.json','utf8'))
 const plans=[]
 let installed=false
 await page.route('**/api/operations',route=>{
  const b=route.request().postDataJSON()
  const send=json=>route.fulfill({json})
  if(b.action==='catalog')return send({charts:[],market})
  if(b.action==='releases')return send({items:['flux','tekton','gitea','zot'].map(chartName=>({chartName,status:'deployed',name:chartName,namespace:'test'}))})
  if(b.action==='list')return send({items:installed?[{name:'metrics-server',namespace:'kube-system'}]:[]})
  if(b.action==='install'){plans.push(b);return send({ticket:b.chart,after:'sample'})}
  return route.fallback()
 })
 await openArea(page,'배포')
 await page.click('#marketOpen')
 await page.click('#kitOpen')
 assert.match(await page.innerText('#kitSummary'),/Metrics Server .kube-system/)
 await page.click('#kitForm [type=submit]')
 await page.locator('#marketApply:enabled').waitFor()
 assert.deepEqual(plans.map(p=>[p.chart,p.namespace]),[[market['metrics-server'][0].id,'kube-system']])
 installed=true
 await page.keyboard.press('Escape')
 await page.click('#marketOpen')
 await page.click('#kitOpen')
 assert.ok(await page.isDisabled('#kitForm [type=submit]'))
 assert.match(await page.innerText('#kitSummary'),/기존 설치 제외 · metrics-server/)
})

test('마켓플레이스 두 항목의 변경안을 먼저 확인하고 순차 적용한다',{timeout:45000},async t=>{
 const page=await localPage(t)
 const market=JSON.parse(await (await import('node:fs/promises')).readFile('cmd/api/market.json','utf8'))
 const plans=[],confirmed=[]
 await page.route('**/api/operations',route=>{
  const b=route.request().postDataJSON()
  const send=json=>route.fulfill({json})
  if(b.action==='catalog')return send({charts:[],market})
  if(['releases','list'].includes(b.action))return send({items:[]})
  if(b.action==='install'){plans.push(b.chart);return send({ticket:b.chart,after:'sample'})}
  if(b.action==='confirm'){confirmed.push(b.ticket);return send({ok:true})}
  return route.fallback()
 })
 await openArea(page,'배포')
 await page.click('#marketOpen')
 for(const name of ['Flux','Tekton']){
  await page.locator('#componentsList').getByRole('listitem').filter({hasText:name}).getByRole('button',{name:'설정',exact:true}).click()
  await page.click('#marketForm [type=submit]')
 }
 await page.click('#marketCheck')
 await page.locator('#marketApply:enabled').waitFor()
 assert.deepEqual(plans,[market.flux[0].id,market.tekton[0].id])
 assert.deepEqual(confirmed,[])
 await page.click('#marketApply')
 await page.locator('#marketProgress').filter({hasText:'전체 적용 완료'}).waitFor()
 assert.deepEqual(confirmed,plans)
 await page.setViewportSize({width:390,height:810})
 assert.ok(await page.locator('#componentsDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
})

test('백그라운드 설치는 승인한 차트만 작업 센터로 넘기고 새로고침 후 로그를 복원한다',async t=>{
 const page=await localPage(t)
 const market=JSON.parse(await (await import('node:fs/promises')).readFile('cmd/api/market.json','utf8'))
 const jobs=[],tickets=[]
 await page.route(page.url(),async route=>{
  const res=await route.fetch()
  await route.fulfill({response:res,body:(await res.text()).replace('Console · DEV','Console · DEV 실연결')})
 })
 await page.route('**/api/operations',route=>{
  const b=route.request().postDataJSON()
  const send=json=>route.fulfill({json})
  if(b.action==='helmtasks'){
   const cmd=JSON.parse(b.input)
   if(cmd.op==='start'){
    tickets.push(...cmd.tickets)
    jobs.push({ID:'task1',Started:Date.now(),State:'running',Done:0,Releases:['flux-system/flux']})
    return send({id:'task1'})
   }
   if(cmd.op==='logs')return send({lines:['Helm SDK · creating resource(s)']})
   return send({items:jobs})
  }
  if(b.action==='catalog')return send({charts:[],market})
  if(['releases','list'].includes(b.action))return send({items:[]})
  if(b.action==='install')return send({ticket:'approved-flux',after:'example'})
  return route.fallback()
 })
 await page.reload()
 await openArea(page,'배포')
 await page.click('#marketOpen')
 await page.locator('#componentsList li').filter({hasText:'Flux'}).first().getByRole('button',{name:'설정',exact:true}).click()
 await page.click('#marketForm [type=submit]')
 await page.click('#marketCheck')
 await page.check('#marketBackground',{timeout:5000})
 await page.click('#marketApply')
 await page.locator('#taskRows').filter({hasText:'진행 중'}).waitFor({timeout:5000})
 assert.deepEqual(tickets,['approved-flux'])
 jobs[0].State='done';jobs[0].Done=1
 await page.reload()
 await page.click('#taskBell')
 await page.click('#taskFull')
 await page.locator('#taskLog').filter({hasText:'Helm SDK'}).waitFor()
 assert.match(await page.innerText('#taskRows'),/완료 · 1\/1/)
 assert.equal(await page.locator('#sidebar button.active').getAttribute('id'),'tasks')
})
test('네임스페이스 검색 폭과 적용 버튼 정렬',async t=>{
 const page=await localPage(t)
 for(const width of [1440,1360,1080,801,768,375]){
  await page.setViewportSize({width,height:900})
  const ns=await page.locator('#ns').boundingBox()
  const apply=await page.locator('#nsApply').boundingBox()
  const all=await page.locator('#all').boundingBox()
  assert.ok(ns.width>=120&&ns.width<=280&&apply.x>=ns.x+ns.width-1&&all.x+all.width<=width)
  assert.ok(Math.abs(apply.y-ns.y)<4)
 }
})
test('스케일 그래프와 한 단계 증감 검토',async t=>{
 const page=await localPage(t)
 const requests=[]
 await page.route('**/api/operations',route=>{
  const data=route.request().postDataJSON()
  if(data.action==='scale-history')return route.fulfill({json:{history:[1,3,1].map((n,i)=>({at:Date.now()-(2-i)*30000,values:{Ready:n,'목표':n}}))}})
  if(data.action!=='scale')return route.continue()
  requests.push(data)
  return route.fulfill({json:{ticket:'test',before:'replicas: 2',after:'replicas: '+data.replicas}})
 })
 await page.evaluate(()=>{
  renderPage('deployments','scale-test',false,{items:[{name:'web-step',phase:'2/2'}]},generation)
  renderPage('replicasets','scale-test',false,{items:[{name:'solo-step',phase:'2/2'},{name:'owned-step',phase:'1/1',scaleOwner:'Deployment/web'},{name:'zero-step',phase:'0/0'}]},generation)
  renderPage('deployments','scale-test',false,{items:[{name:'hpa-demo',phase:'2 / 3',hpa:{min:1,max:5,current:2,desired:3}},{name:'vpa-demo',phase:'추천',vpa:[{label:'app cpu',target:'200m',upper:'400m',ratio:0.5}]}]},generation)
 })
 const control=page.locator('[data-name="web-step"] .phase.replicaControl')
 assert.equal(await control.locator('.replicaStepper button svg').count(),2)
 assert.equal(await control.textContent(),'Ready 2 / 2')
 await page.evaluate(()=>{for(let el=document.querySelector('#items');el;el=el.parentElement)el.hidden=false})
 for(const width of [375,1440]){
  await page.setViewportSize({width,height:900})
  const bounds=await control.boundingBox()
  assert.ok(bounds.width>=140&&bounds.height<=80&&bounds.x+bounds.width<=width)
 }
 assert.equal(await control.locator('button').first().getAttribute('aria-label'),'Pod 늘리기 web-step')
 assert.equal(await page.locator('[data-name="owned-step"] [aria-label^="Pod 늘리기"]').count(),0)
 assert.equal(await page.locator('[aria-label="Pod 줄이기 zero-step"]').isDisabled(),true)
 assert.equal(await page.locator('[data-name="hpa-demo"] .scaleTrack').count(),2)
 assert.equal(await page.locator('[data-name="vpa-demo"] .scaleTrack span').evaluate(el=>el.style.width),'50%')
 await page.locator('[data-name="web-step"]').getByText('스케일링 이력').evaluate(el=>el.click())
 await page.locator('#scaleDetail svg').waitFor()
 assert.equal(await page.locator('#scaleDetail circle').count(),6)
 await page.keyboard.press('Escape')
 for(const label of ['Pod 늘리기 web-step','Pod 줄이기 solo-step']){
  await page.locator('[aria-label="'+label+'"]').evaluate(el=>el.click())
  await page.locator('#target').filter({hasText:'2 →'}).waitFor()
  await page.click('#back')
 }
 assert.deepEqual(requests.map(r=>[r.resource,r.expectedreplicas,r.replicas]),[['deployments',2,3],['replicasets',2,1]])
})
