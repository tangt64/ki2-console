"""No cluster required. Use python -m unittest test_gateway in this directory."""
import json
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import gateway as gw

class SessionTests(unittest.TestCase):
    def setUp(self):
        gw.users.clear()
        gw.hits.clear()
        self.launch=patch.object(gw,'launch',side_effect=self.launch_worker).start()
        patch.object(gw,'ttl',900).start()
        self.addCleanup(patch.stopall)

    def launch_worker(self, session, action):
        session.update(busy=True,state='waiting')

    def route(self,key,action,now):
        return gw.H.route(None,key,action,now)

    def open(self):
        code,_,key=self.route('','open',1000)
        self.assertEqual(code,202)
        session=gw.users[key]
        self.assertEqual(session['exp'],1180)
        return key,session

    def ready(self):
        key,s=self.open()
        worker=SimpleNamespace(returncode=0,stdout='SNAPSHOT='+json.dumps({'expires':1950,'items':[]}))
        with patch.object(gw.time,'time',return_value=1050),patch.object(gw.subprocess,'run',return_value=worker):
            gw.task(s,'open')
        self.assertFalse(s['busy'])
        self.assertEqual(s['state'],'ready')
        return key,s

    def test_deadline_starts_at_readiness_and_does_not_slide(self):
        key,s=self.ready()
        self.assertEqual(self.route(key,'status',1050)[1]['left'],900)
        self.assertEqual(self.route(key,'open',1949)[1]['left'],1)
        self.assertEqual(self.route(key,'read',1950)[0],401)
        self.assertNotIn(key,gw.users)
        self.launch.assert_called_with(s,'close')

    def test_separate_sessions(self):
        a,s=self.ready()
        b,t=self.ready()
        self.assertNotEqual(a,b)
        self.assertNotEqual(s['id'],t['id'])
        s['items']=[{'kind':'ConfigMap'}]
        self.assertEqual(self.route(b,'status',1080)[1]['items'],[])
        self.assertEqual(self.route('','open',1080)[0],503)
        self.assertEqual(self.route(a,'create',1080)[0],409)
        self.assertEqual(self.route(b,'create',1080)[0],200)
        self.assertEqual(self.route(b,'read',1081)[0],409)

    def test_manual_close(self):
        key,s=self.ready()
        self.assertEqual(self.route(key,'close',1170),(200,{},''))
        self.assertEqual(self.route(key,'status',1170)[0],401)
        gw.sweep(1171)
        self.assertNotIn(key,gw.users)
        self.launch.assert_called_with(s,'close')

    def test_busy_expiry(self):
        key,s=self.ready()
        self.route(key,'read',1949)
        gw.sweep(1950)
        self.assertEqual(self.route(key,'status',1951)[0],401)
        s['busy']=False
        gw.sweep(1952)
        self.assertNotIn(key,gw.users)
        self.launch.assert_called_with(s,'close')

    def test_abandoned_session(self):
        key,s=self.ready()
        gw.sweep(1949)
        self.assertIn(key,gw.users)
        gw.sweep(1950)
        gw.sweep(1951)
        self.assertEqual(self.launch.call_count,2)
        self.launch.assert_called_with(s,'close')

    def test_failed_open_is_reaped(self):
        key,s=self.open()
        with patch.object(gw.subprocess,'run',side_effect=TimeoutError()):
            gw.task(s,'open')
        gw.sweep(1030)
        self.assertNotIn(key,gw.users)
        self.launch.assert_called_with(s,'close')
