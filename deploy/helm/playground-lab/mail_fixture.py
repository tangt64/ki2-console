import gc
import json
import os
import re
import socketserver
import sys
import tempfile
import threading
from email import policy
from email.parser import BytesParser
from pathlib import Path


class Mailbox(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(b'220 localhost\r\n')
        for line in self.rfile:
            op = line.split()[0].upper()
            if op == b'QUIT':
                self.wfile.write(b'221 bye\r\n')
                return
            if op == b'DATA':
                self.wfile.write(b'354 data\r\n')
                msg = BytesParser(policy=policy.default).parsebytes(
                    b''.join(iter(self.rfile.readline, b'.\r\n')))
                assert msg['To'] == 'visitor@example.test'
                body = msg.get_content()
                assert '15분' in body
                code = re.search(r'(?m)^([\w-]{43})\r?$', body)[1]
                print(code, flush=True)
            self.wfile.write(b'250 OK\r\n')


def serve(d):
    os.environ['KI2_RUN'] = d
    os.environ['KI2_ORIGIN'] = 'http://localhost'
    os.getuid = lambda: 60541
    import public_https as h

    class TestEdge(h.Secure):
        def forward(self):
            if self.path == '/' and self.principal():
                self.send_response(200)
                self.end_headers()
                return self.wfile.write(self.principal().encode())
            super().forward()

    (Path(d)/'auth').mkdir()
    with h.db() as c:
        h.admin_web.init(c)
        h.admin_web.password(c, sys.stdin.readline().strip())
        c.execute('CREATE TABLE requests (id TEXT PRIMARY KEY,name TEXT UNIQUE,expires INTEGER,approved INTEGER)')
        for t in ('auth','invites'):
            c.execute(f'CREATE TABLE {t} (id TEXT PRIMARY KEY,name TEXT UNIQUE,expires INTEGER)')
        h.invite_mail.init(c)
    c.close()
    with socketserver.TCPServer(('127.0.0.1',0),Mailbox) as smtp, \
            h.ThreadingHTTPServer(('127.0.0.1',0),TestEdge) as web:
        h.ORIGIN = h.base.ORIGIN = os.environ['KI2_ORIGIN'] = 'http://localhost:'+str(web.server_port)
        h.HOST = h.urlsplit(h.ORIGIN)
        h.invite_mail.config_file().write_text(json.dumps(dict(
            host='127.0.0.1',port=smtp.server_address[1],mode='loopback',
            **{'from':'lab@example.test'})))
        for srv in (smtp,web):
            threading.Thread(target=srv.serve_forever, daemon=True).start()
        print(h.ORIGIN,flush=True)
        sys.stdin.readline()
        web.shutdown()
        smtp.shutdown()
        gc.collect()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as d:
        serve(d)
