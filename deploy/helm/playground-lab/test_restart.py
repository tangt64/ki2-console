"""Restart eligibility must not allow another identity or hide an expired login."""
import os
import unittest
from unittest.mock import patch

with patch.dict(os.environ, KI2_RUN='/nonexistent/ki2-test'):
    from guard_gateway import RestartWindow


class RestartTests(unittest.TestCase):
    def setUp(self):
        self.window=RestartWindow()
        self.window.adapt('alice','/close',200,b'{}',lambda:True)

    def test_reclaiming_slot(self):
        for path,code in [('/open',409),('/open',429),('/status',401)]:
            with self.subTest(code=code):
                self.assertEqual(self.window.adapt('alice',path,code,b'{}',lambda:True),
                                 (202,b'{"state":"cleaning"}'))
                self.assertEqual(self.window.adapt('bob',path,code,b'{}',lambda:True)[0],code)
                self.assertEqual(self.window.adapt('alice',path,code,b'{}',lambda:False)[0],code)

    def test_other_errors_unmodified(self):
        for path,code in [('/open',401),('/status',403),('/practice',401),('/api/operations',401),('/open',503)]:
            self.assertEqual(self.window.adapt('alice',path,code,b'{}',lambda:True)[0],code)

    def test_ready_and_logout_end_retries(self):
        for path in ['/status','/logout']:
            self.setUp()
            self.window.adapt('alice',path,200,b'{"state":"ready"}',lambda:True)
            self.assertEqual(self.window.adapt('alice','/status',401,b'{}',lambda:True)[0],401)

    def test_timeout(self):
        with patch('guard_gateway.time.monotonic',return_value=self.window.deadlines['alice']):
            self.assertEqual(self.window.adapt('alice','/status',401,b'{}',lambda:True)[0],401)
