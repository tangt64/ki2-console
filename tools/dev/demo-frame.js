// This sandbox has no Kubernetes API access. Only built-in example accounts are used.
if(parent!==window)addEventListener('message',event=>{
 if(event.source!==parent||event.origin!==location.origin)return
 const key=event.data?.preview
 const gate=document.querySelector('#kk-gate')
 if(key==='login'){
  if(gate.hidden)document.querySelector('#kk-signout').click()
  return
 }
 if(!['home','studio','ci','zot','platform','vms','security','monitor'].includes(key))return
 if(!gate.hidden){
  gate.querySelector('[data-iam="back"]')?.click()
  gate.querySelector('[data-iam="admin"]')?.click()
  gate.querySelector('form')?.requestSubmit()
  const otp=document.querySelector('#kk-otp')
  if(otp){otp.value='123456';otp.form.requestSubmit()}
 }
 document.querySelector('nav [data-suite="'+key+'"],nav [data-view="'+key+'"]')?.click()
})
