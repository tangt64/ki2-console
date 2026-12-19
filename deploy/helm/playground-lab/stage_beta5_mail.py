"""Stage the mail routes for the isolated beta.5 gateway, without secrets."""
from pathlib import Path
import sys


def build():
    def file(name):
        return Path(__file__).with_name(name).read_text(encoding='utf8')
    files={n:file(n) for n in ['invite_admin.py','invite.py','invite_mail.py','admin_web.py','mail_queue.py','public_https.py','welcome.html','admin.html']}
    files['public_https.py']=files['public_https.py'].replace('__Host-ki2','__Secure-ki2trial5').replace('__Host-request','__Secure-b5request').replace('Path=/;', 'Path=/beta5/;').replace("'Location','/'","'Location','/beta5/'")
    files['admin_web.py']=files['admin_web.py'].replace('__Host-ki2admin','__Secure-b5admin').replace('Path=/;', 'Path=/beta5/;')
    files['admin.html']=files['admin.html'].replace('href="/"','href="/beta5/"').replace("fetch('/admin'","fetch('/beta5/admin'").replace('<section><h2>일회용 코드 직접 발급','<section hidden><h2>일회용 코드 직접 발급')
    files['welcome.html']=files['welcome.html'].replace('href="/admin"','href="/beta5/admin"').replace('action="/login"','action="/beta5/login"').replace("fetch('/","fetch('/beta5/").replace("location.replace('/')","location.replace('/beta5/')")
    return files


if __name__=='__main__':
    dest=Path(sys.argv[1])
    dest.mkdir(mode=0o700)
    for name,source in build().items():
        (dest/name).write_bytes(source.encode())
