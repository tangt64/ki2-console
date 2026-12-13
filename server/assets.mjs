import {createRequire} from 'node:module'
import {readFileSync,readdirSync} from 'node:fs'
import {dirname,extname,join,relative,sep} from 'node:path'
const require=createRequire(import.meta.url)
export function xterm(css) {
  return readFileSync(require.resolve(css?'@xterm/xterm/css/xterm.css':'@xterm/xterm'))
}
export function noVNCAssets(){
 const root=dirname(dirname(require.resolve('@novnc/novnc')))
 const files=new Map()
 for(const folder of ['core','vendor']){
  for(const entry of readdirSync(join(root,folder),{recursive:true,withFileTypes:true})){
   if(!entry.isFile()||extname(entry.name)!=='.js')continue
   const file=join(entry.parentPath,entry.name)
   files.set('/web/novnc/'+relative(root,file).split(sep).join('/'),file)
  }
 }
 return files
}
export function sameOrigin(req){
  return req.headers['x-ki2-action']==='1' && /^application\/json(?:;|$)/i.test(req.headers['content-type']||'')
    && (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site']==='same-origin')
}
