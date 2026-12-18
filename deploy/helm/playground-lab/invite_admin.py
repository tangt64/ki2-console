"""Invitation operations for the web edge and optional SSH client."""
import json, os, re, secrets, sqlite3, subprocess, sys, time
from pathlib import Path

def control(request):
    from invite import issue
    root=Path(os.environ['KI2_RUN'])/'auth'
    if os.getuid()!=60541: raise PermissionError()
    op=request['action']
    name=request.get('name','')
    if op=='issue':
        dest=root/('issue-'+secrets.token_hex(16))
        try:
            issue(name,dest,int(request['ttl']))
            return {'code':dest.read_text().strip()}
        finally: dest.unlink(missing_ok=True)
    with sqlite3.connect(root/'access.db',timeout=5) as db:
        now=int(time.time())
        if op=='approve':
            if not db.execute('UPDATE requests SET approved=1 WHERE name=? AND approved=0 AND expires>?',(name,now)).rowcount:raise ValueError()
        elif op=='reject':
            if not db.execute('UPDATE requests SET approved=-1 WHERE name=? AND approved=0 AND expires>?',(name,now)).rowcount:raise ValueError()
        elif op=='revoke':
            if not re.fullmatch('[a-z0-9-]{1,32}',name):raise ValueError()
            for t in ('auth','invites','requests'):
                db.execute(f'DELETE FROM {t} WHERE name=?',(name,))
        elif op!='list':raise ValueError()
        return {'rows':db.execute("SELECT name,CASE WHEN approved=-1 THEN '거절' WHEN approved=0 THEN '신청' ELSE '승인' END,expires FROM requests WHERE approved<2 AND expires>? UNION ALL SELECT name,'발급',expires FROM invites WHERE expires>? UNION ALL SELECT name,'접속 허용',expires FROM auth WHERE expires>? ORDER BY 3",(now,now,now)).fetchall()}

def remote(request):
    args=['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',os.environ.get('KI2_ADMIN_SSH_HOST','ki2-playground'),'podman','exec','-i','-u','60541:60541','-e','KI2_RUN=/run/ki2','-w','/tmp/b4/deploy/helm/playground-lab','ki2-b4-edge','python3','invite_admin.py','--stdio']
    if os.name=='nt':args=['wsl.exe','-d','Rocky-9','--']+args
    return json.loads(subprocess.run(args,input=json.dumps(request).encode(),capture_output=True,check=True,timeout=25).stdout)

def window():
    import tkinter as tk
    from tkinter import ttk,messagebox
    from concurrent.futures import ThreadPoolExecutor
    worker=ThreadPoolExecutor(1)
    w=tk.Tk();w.title('KI² Console · 초대 관리')
    tk.Label(w,text='KI²   Playground   /   초대 관리',bg='#22221e',fg='#ffda42',font=('Malgun Gothic',15,'bold'),anchor='w',padx=20,pady=16).pack(fill='x')
    f=ttk.Frame(w,padding=18);f.pack(fill='both',expand=True)
    line=ttk.Frame(f);line.pack(fill='x')
    ttk.Label(line,text='사용자 ID').pack(side='left')
    name=ttk.Entry(line,width=25);name.pack(side='left',padx=8)
    times={'15분':900,'1시간':3600,'하루':86400}
    ttl=ttk.Combobox(line,values=list(times),state='readonly',width=10);ttl.current(1);ttl.pack(side='left')
    msg=tk.StringVar()
    table=ttk.Treeview(f,columns=('name','state','expiry'),show='headings',height=10)
    for key,title in zip(table['columns'],('사용자','상태','만료 시각 (로컬)')):table.heading(key,text=title)
    table.pack(fill='both',expand=True,pady=12)
    bar=ttk.Frame(f);bar.pack(fill='x')
    ttk.Label(f,textvariable=msg).pack(anchor='w',pady=8)
    def send(action):
        user=name.get().strip()
        if action=='issue' and not re.fullmatch('[a-z0-9-]{1,32}',user):
            msg.set('영문 소문자와 숫자, 하이픈으로 1~32자를 입력하세요.');return
        if action in ('approve','revoke'):
            if not table.selection():return
            user=table.item(table.selection()[0])['values'][0]
            if action=='approve' and not messagebox.askyesno('승인',f'{user}의 번호를 신청자와 대조하셨나요? 실제 셸 권한을 허용합니다.'):return
            if action=='revoke' and not messagebox.askyesno('회수',f'{user}의 초대 및 로그인 권한을 회수할까요?'):return
        for b in buttons:b.config(state='disabled')
        msg.set('확인 중…')
        future=worker.submit(remote,dict(action=action,name=str(user),ttl=times[ttl.get()]))
        def ready():
            if not future.done():w.after(100,ready);return
            for b in buttons:b.config(state='normal')
            if future.exception():msg.set('SSH 연결과 중복 ID를 확인하세요.');return
            result=future.result()
            if 'code' in result:
                d=tk.Toplevel(w);d.title('일회용 초대 코드')
                ttk.Label(d,text='이 창을 닫으면 코드를 다시 볼 수 없습니다.').pack(pady=10)
                e=ttk.Entry(d,width=56);e.insert(0,result['code']);e.config(state='readonly');e.pack(padx=12,pady=12)
                d.after(60000,d.destroy)
                send('list');return
            table.delete(*table.get_children())
            for u,s,t in result['rows']:table.insert('','end',values=(u,s,time.strftime('%Y-%m-%d %H:%M:%S',time.localtime(t))))
            msg.set('초대는 일회용입니다. 권한 회수 후 다음 요청부터 접근이 차단됩니다.')
        ready()
    buttons=[tk.Button(line,text='초대 발급',bg='#ffda42',command=lambda:send('issue')),ttk.Button(bar,text='새로고침',command=lambda:send('list')),ttk.Button(bar,text='신청 승인',command=lambda:send('approve')),ttk.Button(bar,text='선택 권한 회수',command=lambda:send('revoke'))]
    for b in buttons:b.pack(side='left',padx=8)
    send('list');w.mainloop()

if __name__=='__main__':
    if sys.argv[1:]==['--stdio']:print(json.dumps(control(json.load(sys.stdin))))
    else:window()
