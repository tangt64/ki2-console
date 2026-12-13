import {randomUUID} from 'node:crypto'

function terminalInput(session,input){
 let output=''
 if(session.first){
  output='KI² DEV 모의 터미널 · help로 예시 명령을 확인하세요.\r\n$ '
  session.first=false
 }
 for(const char of input){
  if(char==='\r'||char==='\n'){
   const cmd=session.line.trim()
   session.line=''
   const answers=new Map([['help','hostname, whoami, pwd, exit'],['hostname',session.name],['whoami','dev'],['pwd','/workspace'],['','']])
   if(cmd==='exit'){session.done=true;return output+'\r\n연결 종료\r\n'}
   output+='\r\n'+(answers.get(cmd)??'DEV 예시 명령만 지원합니다.')+'\r\n$ '
  }else if(char==='\u007f'||char==='\b'){
   if(session.line){session.line=session.line.slice(0,-1);output+='\b \b'}
  }else if(char==='\u0003'){
   session.line='';output+='^C\r\n$ '
  }else if(char>=' '&&char<='~'&&session.line.length<200){
   session.line+=char;output+=char
  }
 }
 return output
}

export function localStreams(){
 const sessions=new Map()
 return function stream(request,reply,pod){
  const now=Date.now()
  for(const [id,session] of sessions)if(session.until<now)sessions.delete(id)
  const {action,id}=request
  if(action==='exec'||action==='log'){
   const {name,container,namespace}=request
   if(!pod||!pod.spec?.containers?.some(c=>c.name===container))return reply(404,{error:'컨테이너를 확인하세요.'})
   if(sessions.size>=64)return reply(429,{error:'DEV 세션 한도에 도달했습니다.'})
   const key=randomUUID()
   sessions.set(key,{name,namespace,container,action,recent:action==='log'&&id==='recent',line:'',first:true,count:0,until:now+60000})
   return reply(200,{id:key})
  }
  if(action==='close'){sessions.delete(id);return reply(200,{})}
  const session=sessions.get(id)
  if(!session)return reply(200,{output:'',done:true})
  session.until=now+60000
  const output=session.action==='log'
   ?[new Date(now).toISOString(),'DEV',session.namespace,session.name,session.container,'GET /health 200',++session.count].join(' ')+'\n'
   :terminalInput(session,String(request.input||''))
  if(session.recent)session.done=true
  if(session.done)sessions.delete(id)
  return reply(200,{output:Buffer.from(output).toString('base64'),done:!!session.done})
 }
}
