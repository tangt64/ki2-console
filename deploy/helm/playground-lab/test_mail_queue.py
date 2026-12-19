import sqlite3
import unittest
from unittest.mock import patch
import invite_mail
import mail_queue


class MailQueueTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.executescript("""
        CREATE TABLE requests(name TEXT PRIMARY KEY, approved INTEGER, expires INTEGER);
        CREATE TABLE links(name TEXT PRIMARY KEY, token TEXT, expires INTEGER);
        CREATE TABLE invites(id TEXT PRIMARY KEY, name TEXT UNIQUE, expires INTEGER);
        CREATE TABLE auth(name TEXT PRIMARY KEY, expires INTEGER);
        CREATE TABLE admin_session(expires INTEGER);
        INSERT INTO requests VALUES('guest',0,9000);
        """)
        invite_mail.init(self.db)
        mail_queue.init(self.db)
        self.db.execute("INSERT INTO mail_requests(name,address) VALUES('guest','person@example.test')")
        self.db.commit()
        self.clock = patch('time.time',return_value=1000)
        self.now = self.clock.start()
        self.addCleanup(self.clock.stop)

    def process(self, result):
        with self.db:
            return mail_queue.process(self.db,result)

    def approve(self, op='approve'):
        with self.db, patch.object(invite_mail,'queued',return_value=True):
            invite_mail.deliver(self.db,'guest',op)
        job=self.process({})
        return dict(attempt=job['attempt'],token='t'*43,digest='d'*64)

    def test_pending_single_claim_and_result(self):
        self.assertEqual(self.process({}),{})
        result=self.approve()
        self.assertEqual(self.process({}),{})
        self.assertTrue(self.process(result)['accepted'])
        self.assertFalse(self.process(result)['accepted'])
        self.assertEqual(self.db.execute('SELECT expires FROM invites').fetchone(),(1900,))

    def test_late_after_revoke(self):
        result=self.approve()
        with self.db:self.db.execute('DELETE FROM requests')
        self.assertFalse(self.process(result)['accepted'])

    def test_reissue_and_failure(self):
        first=self.approve()
        self.now.return_value+=61
        second=self.approve('resend')
        self.assertFalse(self.process(first)['accepted'])
        self.process(dict(attempt=second['attempt'],failed=True))
        self.assertEqual(self.db.execute('SELECT approved FROM requests').fetchone(),(5,))
        self.assertIsNone(self.db.execute('SELECT name FROM links').fetchone())

    def test_timeout(self):
        result=self.approve()
        self.now.return_value+=121
        self.process({})
        self.assertFalse(self.process(result)['accepted'])
