(()=>{
  const root=document.getElementById('kiki-preview')
  const top=document.createElement('div')
  top.id='ki-shell'
  top.innerHTML='<strong>KI² · DEMO</strong><span>예시 전용 · 실제 자격 증명 입력 금지</span><button id="ki-lang">English</button><button id="ki-dark">다크 모드</button><button id="ki-layout">화면 설정</button><div id="ki-options" hidden></div>'
  root.before(top)
  const by=id=>document.getElementById(id)
  const strings={'운영 개요':'Overview','로그인':'Sign in','콘솔 로그인':'Console sign-in','클러스터 관리':'Clusters','실행 자원(Workloads)':'Workloads','레지스트리 관리':'Registry','플랫폼 운영':'Platform','사용자 및 권한':'Access','네트워크':'Network','스토리지':'Storage','인증 및 보안':'Security','설정 및 Secret':'Config & Secrets','가상머신':'Virtual machines','연결 및 관리':'Connections','작업 이력':'Activity','통합 검색':'Search','로그아웃':'Sign out','AI 장애 분석':'AI analysis','헬름 관리':'Helm','Helm 관리':'Helm','모니터링':'Monitoring','승인 · 롤백':'Approvals','실행 · 로그':'Runs & logs','설치 카탈로그':'Catalog','상태 · 인증서':'Health & TLS','일괄 작업 · 유지보수':'Maintenance','스냅샷 · 최적화':'Snapshots','타임라인 · 감사':'Audit','변경 승인':'Approvals','프로젝트':'Projects','토폴로지':'Topology','백업 · 복원':'Backups','정책 · 보안':'Policies','환경 설정':'Settings','비용':'Cost','개요':'Overview','예시 계정으로 체험':'Demo accounts'}
  let active='',p={},scheduled=false
  const name=()=>'ki2.ui.1.'+active
  function save(){try{localStorage.setItem(name(),JSON.stringify(p))}catch{}}
  function translate(){
    scheduled=false
    for(const el of root.querySelectorAll('nav button, .idleft button, h2, .kiops .xbar button, .idexamples strong, #kk-gate button[type=submit]')){
      for(const node of el.childNodes)if(node.nodeType===3){
        for(const [ko,en] of Object.entries(strings)){
          const value=node.data.trim().replace(/ [▸▾]$/,'')
          if(value===(p.en?ko:en)){node.data=node.data.replace(value,p.en?en:ko);break}
        }
      }
    }
  }
  function apply(){
    document.body.classList.toggle('ki-dark',!!p.dark)
    document.body.classList.toggle('ki-compact',!!p.compact)
    by('ki-dark').textContent=p.en?(p.dark?'Light':'Dark'):(p.dark?'라이트 모드':'다크 모드')
    by('ki-lang').textContent=p.en?'한국어':'English'
    by('ki-layout').textContent=p.en?'Layout':'화면 설정'
    top.querySelector('span').textContent=p.en?'Demo only · Do not enter real credentials':'예시 전용 · 실제 자격 증명 입력 금지'
    by('ki-options').innerHTML=['compact','hideCards','hideEvents'].map((k,i)=>'<label><input type="checkbox" value="'+k+'" '+(p[k]?'checked':'')+'>'+ (p.en?['Compact','Hide summary','Hide recent events']:['간격 좁게','요약 카드 숨김','최근 이벤트 숨김'])[i]+'</label>').join('')
    root.classList.toggle('ki-nocards',!!p.hideCards)
    root.classList.toggle('ki-noevents',!!p.hideEvents)
    translate()
  }
  by('ki-options').onchange=e=>{p[e.target.value]=e.target.checked;save();apply()}
  by('ki-layout').onclick=()=>by('ki-options').hidden=!by('ki-options').hidden
  for(const [id,key] of [['ki-lang','en'],['ki-dark','dark']])by(id).onclick=()=>{p[key]=!p[key];save();apply()}
  new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(translate)}}).observe(root,{subtree:true,childList:true})
  window.kiSession=user=>{active=user;try{p=JSON.parse(localStorage.getItem(name()))||{}}catch{p={}}apply()}
  window.kiSession('')
})()
