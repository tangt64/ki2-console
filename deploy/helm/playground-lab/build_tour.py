"""Build a self-contained console tour. Never send API calls to the host."""
from pathlib import Path
import re
root=Path(__file__).resolve().parent
web=root.parents[2]/'web'
def read(f):return f.read_text(encoding='utf-8')
def script(s):return '<script>'+s.replace('</script','<\\/script')+'</script>'
html=read(web/'live.html').replace('<title>KI² Console · Kubernetes</title>','<title>KI² Console · beta.5 둘러보기</title>').replace('<body ','<body data-playground="full" data-default-namespace="demo" ')
html=html.replace('<script src="./web/xterm.js"></script>',script(read(root/'tour.js'))).replace('<link rel="stylesheet" href="./web/xterm.css">','')
for js in ('yaml-editor.js','live.js'):
    html=html.replace(f'<script src="./web/{js}"></script>',script(read(web/js)))
html=html.replace('<link rel="stylesheet" href="./web/yaml-editor.css">','<style>'+read(web/'yaml-editor.css')+'</style>')
lab=read(root/'full.js')
lab=lab[:lab.index(" q('#labend').onclick=async")]+"""
 q('#labtime').textContent='미리보기 · 예시 데이터'
 q('#labend').textContent='직접 실습하기 →'
 q('#labend').onclick=()=>location.assign('/#practice')
 accountButton.textContent='직접 실습하기'
 clusterSelect.replaceChildren(new Option('미리보기 · demo','demo'))
 q('#labrun').textContent='모의 실습'
 q('#labbar').style.border='2px solid #ffda42'
 const notice=document.createElement('div')
 notice.style='margin:12px 0;padding:12px 16px;background:#fff4bd;color:#342e11;border-radius:10px;line-height:1.6;font-size:14px'
 notice.innerHTML='<b>beta.5 미리보기</b>　예시 데이터만 표시됩니다. 실제 Pod 실행과 터미널은 <a href="/#practice" style="color:inherit;font-weight:700">직접 실습하기</a>에서 이용하세요.'
 document.querySelector('main').prepend(notice)
})()
"""
lab=re.sub(r" const direct=new Map.*"," const direct=new Map()",lab).replace("if(location.protocol==='https:')","if(false)").replace("el.dataset.mode=direct.has(el)||","el.dataset.mode='모의'//").replace("if(el.dataset.mode==='모의'","if(!['studio','home','resources'].includes(el.id)&&el.dataset.mode==='모의'")
html=html.replace('</body></html>',script(lab)+'</body></html>')
assert 'beta.5 미리보기' in html
(root/'tour.html').write_text(re.sub(r'v0\.2\.0-beta\.[1234]','v0.2.0-beta.5',html),encoding='utf8')
