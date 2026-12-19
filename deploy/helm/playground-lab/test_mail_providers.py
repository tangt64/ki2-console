import http.client
import http.server
import json
import os
import secrets
import ssl
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import invite_mail as mail


class Providers(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        env=patch.dict(os.environ, KI2_RUN=temp.name, KI2_ORIGIN='https://demo.example.test', KI2_MAIL_KEY='')
        env.start()
        self.addCleanup(env.stop)
        (self.root/'auth').mkdir()

    def config(self, **settings):
        (self.root/'auth/mail.json').write_text(json.dumps(settings))

    def test_disabled(self):
        self.config(provider='disabled')
        self.assertEqual(mail.provider(),'disabled')
        with self.assertRaises(ValueError):
            mail.send('guest@example.test','test')

    def test_no_plaintext(self):
        self.config(provider='webhook',url='http://localhost/test')
        with self.assertRaises(ValueError):
            mail.send('guest@example.test','test')

    def test_webhook(self):
        cert,key=self.root/'cert',self.root/'key'
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
                        '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
                        '-keyout',str(key),'-out',str(cert)],check=True,capture_output=True)
        messages=[]
        class Receiver(http.server.BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_POST(self):
                data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                messages.append((self.path,self.headers.get('Authorization'),data))
                self.send_response(204 if self.path=='/accept' else 302)
                self.end_headers()
        with http.server.HTTPServer(('127.0.0.1',0),Receiver) as srv:
            context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(cert,key)
            srv.socket=context.wrap_socket(srv.socket,server_side=True)
            threading.Thread(target=srv.serve_forever,daemon=True).start()
            try:
                token=self.root/'token'
                token.write_text(secrets.token_urlsafe())
                url='https://127.0.0.1:'+str(srv.server_port)
                with patch.dict(os.environ,SSL_CERT_FILE=str(cert)):
                    self.config(provider='webhook',url=url+'/accept',tokenFile=str(token))
                    code=secrets.token_urlsafe()
                    mail.send('guest@example.test',code)
                    self.assertEqual(messages[0][:2],('/accept','Bearer '+token.read_text()))
                    self.assertEqual(messages[0][2]['expiresIn'],900)
                    self.assertEqual(messages[0][2]['code'],code)
                    self.config(provider='webhook',url=url+'/redirect')
                    with self.assertRaises(OSError):
                        mail.send('guest@example.test',code)
                    self.assertEqual(len(messages),2)
            finally:
                srv.shutdown()
