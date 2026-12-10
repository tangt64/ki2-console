(()=>{
 const modal=document.querySelector('#examplesWindow'),frame=modal.querySelector('iframe')
 let loaded=false,view
 function navigate(){frame.contentWindow.postMessage({preview:view},'*')}
 frame.onload=()=>{if(frame.hasAttribute('src')){loaded=true;navigate()}}
 document.querySelector('#examples').onclick=e=>{
  if(!e.target.dataset.preview)return
  view=e.target.dataset.preview
  modal.showModal()
  if(!frame.hasAttribute('src'))frame.src='./prototype/index.html'
  else if(loaded)navigate()
 }
 document.querySelector('#leaveExamples').onclick=()=>modal.close()
 const requested=new URLSearchParams(location.search).get('demo')
 const shortcut=Array.from(document.querySelectorAll('#examples [data-preview]')).find(b=>b.dataset.preview===requested)
 if(shortcut){
  document.querySelector('#examples').open=true
  shortcut.click()
  const url=new URL(location.href)
  url.searchParams.delete('demo')
  history.replaceState(null,'',url)
 }
})()
