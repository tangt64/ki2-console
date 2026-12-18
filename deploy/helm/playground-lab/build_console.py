"""Build the single-file Playground profile from the real KI² web console."""
from pathlib import Path
import sys
root = Path(__file__).resolve().parent
web = Path(sys.argv[1]) if len(sys.argv)>1 else root.parents[2]/'web'
html = (web/'live.html').read_text(encoding='utf8')
js = (web/'live.js').read_text(encoding='utf8')
def between(s, start, end):
    a=s.index(start)
    return s[a:s.index(end,a)]
def function(name):
    start=js.index('function '+name+'(')
    return js[start:js.index('\n}',start)+2]
css=between(html,'<style>\n','</style><style>')+'</style>'
logo=between(html,'<svg class="ki2-mark"','</svg>')+'</svg>'
rows=between(html,'<div class="columns" id="columns"','</section>')
shared='\n'.join(map(function,['button','empty','filter','scaleBar','scaleGraphs','resourceRow']))
# Reuse the dashboard metric renderer with only the resource types allowed in demo.
metric=between(js,' function metric(title,go){',' const cards=[')
template=(root/'console.html').read_text(encoding='utf8')
for key,content in [('CSS',css),('LOGO',logo),('ROWS',rows),('SHARED',shared),('METRIC',metric)]:
    template=template.replace('<!--'+key+'-->',content)
(root/'index.html').write_text(template,encoding='utf8')
