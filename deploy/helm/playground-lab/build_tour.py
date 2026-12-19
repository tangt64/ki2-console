"""Build a self-contained console tour. Never send API calls to the host."""
from pathlib import Path
import re
root=Path(__file__).resolve().parent
web=root.parents[2]/'web'
def read(f):return f.read_text(encoding='utf-8')
def script(s):return '<script>'+s.replace('</script','<\\/script')+'</script>'
html=read(web/'live.html').replace('<title>KI² Console · Kubernetes</title>','<title>KI² Console · beta.5 둘러보기</title>').replace('<body ','<body data-preview="true" data-password-auth="true" data-default-namespace="demo" ')
# Handle taps before the large, inline console scripts finish downloading.
early = """
(()=>{
 let opened=false
 const sync=()=>{
  const button=document.getElementById('toggle')
  const menu=document.getElementById('sidebar')
  if(button)button.setAttribute('aria-expanded',String(opened))
  if(menu)menu.classList.toggle('open',opened)
 }
 function tap(event){
  if(!event.target.closest('#toggle'))return
  event.stopImmediatePropagation()
  opened=!opened
  sync()
 }
 document.addEventListener('click',tap,true)
 document.addEventListener('DOMContentLoaded',()=>{
  document.removeEventListener('click',tap,true)
  document.body.removeAttribute('data-menu-loading')
  document.getElementById('menuProgress').remove()
  sync()
 },{once:true})
})()
"""
html=html.replace('<body ', '<body data-menu-loading ').replace('<header>',script(early)+'<header>',1)
html=html.replace('<aside id="sidebar">','<aside id="sidebar"><div id="menuProgress" role="status">메뉴를 불러오는 중입니다…</div>'+script("document.getElementById('sidebar').classList.toggle('open',document.getElementById('toggle').getAttribute('aria-expanded')==='true')"))
html=html.replace('</head>','<style>body[data-menu-loading] #sidebar>:not(#menuProgress){display:none}#menuProgress{padding:12px;color:#ffdb45}</style></head>')
assert html.index(early)<html.index('id="toggle"')<html.index('id="menuProgress"')
html=html.replace('<script src="./web/xterm.js"></script>',script(read(root/'tour.js'))).replace('<link rel="stylesheet" href="./web/xterm.css">','')
for js in ('yaml-editor.js','live.js'):
    html=html.replace(f'<script src="./web/{js}"></script>',script(read(web/js).replace('자동 갱신 연결 중…','둘러보기 · 예시 데이터')))
html=html.replace('<link rel="stylesheet" href="./web/yaml-editor.css">','<style>'+read(web/'yaml-editor.css')+'</style>')
assert 'id="sidebar"' in html and './web/live.js' not in html
(root/'tour.html').write_text(html,encoding='utf8')
