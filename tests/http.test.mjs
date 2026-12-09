import {spawn} from 'node:child_process'
import {once} from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:net'
async function withServer(demo,check){
  const probe=createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const port=probe.address().port
  await new Promise(resolve=>probe.close(resolve))
  const server=spawn(process.execPath,['server/main.mjs',...(demo?['--demo']:[])],{env:{...process.env,PORT:String(port),BIND:'127.0.0.1',KI2_API:'https://example.invalid',KI2_CA:'',KI2_AUDIT_FILE:''}})
  try{
    await once(server.stdout,'data',{signal:AbortSignal.timeout(5000)})
    const origin='http://127.0.0.1:'+port
    await check(path=>fetch(origin+path),origin)
  }finally{server.kill()}
}
test('demo fixture and live API cannot be served together',async()=>{
  await withServer(true,async(get,origin)=>{
    assert.equal((await (await get('/healthz')).json()).mode,'demo')
    assert.equal((await get('/api/v1/pods?namespace=default')).status,404)
    assert.equal((await get('/web/console.js')).status,200)
    if(process.env.KI2_BROWSER_TEST==='1'){
      const b=spawn(process.execPath,['tests/browser.cjs'],{env:{...process.env,DEMO_URL:origin},stdio:'inherit'})
      assert.equal((await once(b,'exit'))[0],0)
    }
  })
  await withServer(false,async get=>{
    assert.equal((await (await get('/healthz')).json()).mode,'live')
    assert.equal((await get('/api/v1/pods?namespace=default')).status,401)
    for(const p of ['/web/console.js','/prototype/index.html','/server/main.mjs','/.git/config'])assert.equal((await get(p)).status,404)
    assert.doesNotMatch(await (await get('/')).text(),/demo1234|123456/)
  })
})
