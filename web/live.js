const form = document.querySelector('form')
const kind = form.querySelector('select')
const ns = form.querySelector('input')
const list = document.querySelector('ul')
const statusText = document.querySelector('[role=status]')
const names = 'Pods Deployments StatefulSets DaemonSets ReplicaSets Jobs CronJobs Services Ingresses NetworkPolicies PersistentVolumeClaims ConfigMaps ServiceAccounts ResourceQuotas Namespaces Nodes PersistentVolumes StorageClasses'.split(' ')
for (const name of names) kind.add(new Option(name, name.toLowerCase()))
let request
function reset() {
  request?.abort()
  list.replaceChildren()
  statusText.textContent = ''
  ns.disabled = ['namespaces','nodes','persistentvolumes','storageclasses'].includes(kind.value)
  ns.parentElement.hidden = ns.disabled
}
kind.onchange = ns.oninput = reset
form.onsubmit = async e => {
  e.preventDefault()
  reset()
  request = new AbortController()
  const {signal} = request
  statusText.textContent = '조회 중'
  try {
    const query = ns.disabled ? '' : '?namespace='+encodeURIComponent(ns.value)
    const r = await fetch('./api/v1/'+kind.value+query, {signal,cache:'no-store'})
    if (!r.ok) throw Error(({400:'네임스페이스를 확인하세요.',401:'다시 로그인하세요.',403:'접근 권한이 없습니다.',404:'자원을 찾을 수 없습니다.'})[r.status] || '조회 실패')
    const data = await r.json()
    if (signal.aborted) return
    for (const item of data.items) {
      const li = document.createElement('li')
      li.textContent = item.name+' · '+item.phase
      list.append(li)
    }
    statusText.textContent = data.items.length+'개'+(data.truncated?' · 일부 표시':'')
  } catch (error) { if (!signal.aborted) statusText.textContent = error.message }
}
