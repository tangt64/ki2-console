import hashlib
import sqlite3
import unittest
from unittest.mock import patch

import invite_mail as mail


class InvitationTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE requests(name TEXT UNIQUE,expires INTEGER,approved INTEGER);
            CREATE TABLE invites(id TEXT PRIMARY KEY,name TEXT UNIQUE,expires INTEGER);
            INSERT INTO requests VALUES('guest',4600,0);
        """)
        mail.init(self.db)
        self.db.execute("INSERT INTO mail_requests(name,address) VALUES('guest','guest@example.test')")
        self.db.commit()

    def deliver(self, now, action='approve', failure=None):
        with patch.object(mail.time, 'time', return_value=now), patch.object(mail,'send',side_effect=failure) as send:
            with self.db:
                self.assertTrue(mail.deliver(self.db,'guest',action))
            return send.call_args.args[1]

    def test_boundary(self):
        code = self.deliver(1000)
        digest = hashlib.sha256(code.encode()).hexdigest()
        self.assertEqual(self.db.execute('SELECT id,expires FROM invites').fetchone(), (digest,1900))
        self.assertNotIn(code, ' '.join(self.db.iterdump()))
        for now, valid in [(1899,1),(1900,0)]:
            self.assertEqual(self.db.execute('SELECT count(*) FROM invites WHERE id=? AND expires>?',(digest,now)).fetchone()[0],valid)

    def test_failure(self):
        self.deliver(1000)
        with self.assertRaises(mail.RateLimited):
            self.deliver(1059,'resend')
        with self.assertRaises(mail.DeliveryError):
            self.deliver(1060,'resend',OSError())
        self.assertEqual(self.db.execute('SELECT count(*) FROM invites').fetchone()[0],0)
        self.deliver(1120,'resend')
        self.deliver(1180,'resend')
        with self.assertRaises(mail.RateLimited):
            self.deliver(1240,'resend')

    def test_revoke_during_send(self):
        def revoke(*args):
            self.db.execute('DELETE FROM requests')
            self.db.commit()
        with self.assertRaises(ValueError):
            self.deliver(1000,failure=revoke)
        for table in ('invites','mail_requests'):
            self.assertEqual(self.db.execute('SELECT count(*) FROM '+table).fetchone()[0],0)

    def test_bad_address(self):
        with self.assertRaises(ValueError):
            mail.address('guest@example.test\r\nCc:other@example.test')

    def test_internal_api(self):
        cfg = dict(provider='internal-api', socket='/run/mail.sock', tokenFile='/run/key')
        with patch.object(mail, 'settings', return_value=cfg), patch.object(mail, 'post_json') as post:
            mail.send('sample@example.org','a'*43,'b'*32)
            self.assertTrue(post.call_args.args[2])
            self.assertEqual(post.call_args.args[1]['template'],'playground-invite')
