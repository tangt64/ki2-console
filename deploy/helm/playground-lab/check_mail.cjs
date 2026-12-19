const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const child = require('node:child_process').spawn(process.env.PYTHON || 'python', ['mail_fixture.py'], {
  cwd: __dirname, stdio: ['pipe', 'pipe', 'inherit']
})
const lines = require('node:readline').createInterface({input: child.stdout})[Symbol.asyncIterator]()
const password = require('node:crypto').randomBytes(20).toString('hex')
child.stdin.write(password+'\n')

async function run() {
  const base = (await lines.next()).value
  assert.match(base, /^http:\/\/localhost:\d+$/)
  const b = await chromium.launch(process.env.CHANNEL ? {channel:process.env.CHANNEL} : {})
  try {
    const a = await b.newPage(), p = await b.newPage()
    const q = await b.newPage({isMobile:true,viewport:{width:390,height:844}})
    for (const page of [a,p,q]) page.setDefaultTimeout(6000)
    a.on('dialog',d=>d.accept())
    await a.goto(base+'/admin')
    await a.fill('[name=user]','admin')
    await a.fill('#signin [name=password]',password)
    await a.click('#signin button')
    await a.waitForSelector('#panel')
    await p.goto(base)
    await p.fill('#mail','visitor@example.test')
    await p.click('#apply')
    await p.waitForFunction(()=>document.querySelector('#note').textContent.includes('guest-'))
    const key = (await p.innerText('#note')).match(/guest-[a-f0-9]+/)[0]
    await a.click('#refresh')
    const row = a.locator('.record').filter({hasText:key})
    await row.getByText('승인',{exact:true}).click()
    await row.getByText('재발급').waitFor()
    const first = (await lines.next()).value
    const status = await p.evaluate(async()=> (await fetch('/invitation')).json())
    assert.equal(status.delivery,'sent')
    assert.ok(!status.code && !(await row.innerText()).includes('visitor@'))
    console.log('PASS approval, SMTP, masked address, no browser code')
    await a.waitForTimeout(61000)
    await row.getByText('재발급').click()
    await a.waitForFunction(()=>document.querySelector('.record button:not(:disabled)'))
    const second = (await lines.next()).value
    assert.ok(first && second && first!==second)
    const denied = code=>p.evaluate(async code=>(await fetch('/login',{method:'POST',body:new URLSearchParams({code})})).status,code)
    assert.equal(await denied(first),401)
    await q.goto(base)
    assert.equal((await q.context().cookies()).length,0)
    await q.fill('form input',second)
    await q.click('form button')
    await q.getByText(key,{exact:true}).waitFor()
    assert.equal(await denied(second),401)
    console.log('PASS reissue, old code denied, mobile context session, replay denied')
  } finally { await b.close() }
}
const limit = setTimeout(()=>{child.kill();process.exit(1)},95000)
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(limit);child.stdin.end()})
