import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const origin = 'https://www.terminal-lab.kr'
const consolePath = '/api/magnum/clusters/1/ki2/'
const browser = await chromium.launch({channel:'chrome', headless:false})
try {
  const context = await browser.newContext({serviceWorkers:'block'})
  for (const [suffix, file, marker] of [
    ['', 'live.html', 'id="clusterSelect"'],
    ['web/live.js', 'live.js', 'loadClusterChoices'],
  ]) {
    await context.route(origin+consolePath+suffix, async route => {
      if (route.request().method() !== 'GET') return route.continue()
      const response = await route.fetch({maxRedirects:0,timeout:120000})
      try {
        if (response.status() !== 200 || !(await response.text()).includes(marker)) {
          return await route.fulfill({response})
        }
        const body = await readFile(new URL('../../web/'+file, import.meta.url),'utf8')
        const headers = {...response.headers(),'cache-control':'no-store'}
        for (const key of ['content-length','content-encoding','etag','last-modified']) delete headers[key]
        await route.fulfill({response,headers,body})
      } finally { await response.dispose() }
    })
  }
  const page = await context.newPage()
  await page.goto(origin+'/?view=magnum',{waitUntil:'domcontentloaded'})
  console.log('로컬 베타 UI · 터미널랩 SSO · 테스트 클러스터 1')
  await new Promise(resolve => browser.on('disconnected', resolve))
} finally { await browser.close() }
