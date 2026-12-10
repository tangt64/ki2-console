// The archived prototype is served only by the loopback fixture server.
const views=new Map([
 ['home','운영 개요'],['studio','YAML Studio · 앱 빌더'],['ci','CI/CD'],['zot','레지스트리 관리'],
 ['platform','플랫폼 운영'],['vms','VM 콘솔 · 백업'],['security','인증 및 보안'],['monitor','모니터링 · 알림'],['login','예시 계정 로그인']
])
export function withDemo(html){
 const buttons=Array.from(views,([key,name])=>'<button data-preview="'+key+'">'+name+'</button>').join('')
 return html.replace('</aside>','<details id="examples"><summary>JS 데모 · 예시 전용</summary>'+buttons+'</details></aside>')
 .replace('</body>',`<dialog id="examplesWindow" aria-labelledby="examplesTitle">
 <div class="row"><strong id="examplesTitle">JS 데모 · 별도 예시 데이터</strong><button class="push" id="leaveExamples">DEV로 돌아가기</button></div>
 <iframe sandbox="allow-scripts allow-forms allow-downloads" title="KI² 예시 전용 콘솔"></iframe></dialog>
 <style>
 #examplesWindow{width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;border:none;padding:0;border-radius:0;overflow:hidden}
 #examplesWindow[open]{display:flex;flex-direction:column}
 #examplesWindow .row{padding:6px 12px;background:#ffdb44;color:#202124;margin:0;font-size:13px}
 #examplesWindow iframe{width:100%;flex:1;border:none;min-height:0}
 #examples button{display:block;width:100%;text-align:left}
 </style><script src="./web/examples.js"></script></body>`)
}
export function demoPage(html){
 return html.replace('</body>','<script src="../web/demo-frame.js"></script></body>')
}
