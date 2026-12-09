import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const require=createRequire(import.meta.url)
export function xterm(css) {
  return readFileSync(require.resolve(css?'@xterm/xterm/css/xterm.css':'@xterm/xterm'))
}
export function sameOrigin(req){
  return req.headers['x-ki2-action']==='1' && /^application\/json(?:;|$)/i.test(req.headers['content-type']||'')
    && (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site']==='same-origin')
}
