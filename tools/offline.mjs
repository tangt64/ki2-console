import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
mkdirSync('dist',{recursive:true})
execFileSync('helm',['package','deploy/helm/ki2-console','-d','dist'],{stdio:'inherit'})
const demo='dist/ki2-demo.tar'
execFileSync('tar',['-cf',demo,'prototype','web','LICENSE','NOTICE'])
const files=[demo,'dist/ki2-console-0.1.0-alpha.5.tgz']
if(process.argv[2]){copyFileSync(process.argv[2],'dist/image.tar');files.push('dist/image.tar')}
writeFileSync('dist/SHA256SUMS',files.map(f=>createHash('sha256').update(readFileSync(f)).digest('hex')+'  '+f.slice(5)).join('\n')+'\n')
console.log(files.join('\n'),process.argv[2]?'image included':'Supply an exported image tar to include the runtime')
