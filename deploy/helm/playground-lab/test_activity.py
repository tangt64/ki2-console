import sqlite3,time,unittest,admin_web

class ActivityTest(unittest.TestCase):
    def test_counts(self):
        c=sqlite3.connect(':memory:')
        self.addCleanup(c.close)
        c.executescript('CREATE TABLE auth(id TEXT PRIMARY KEY,expires INTEGER);CREATE TABLE requests(approved INTEGER,expires INTEGER);')
        admin_web.activity_init(c)
        t=int(time.time())
        c.execute('INSERT INTO requests VALUES(0,?)',(t+120,))
        self.assertEqual(admin_web.activity(c,t)['pending'],1)
        for i in (3,5,3,4,4):c.execute('UPDATE requests SET approved=?',(i,))
        c.execute("INSERT OR REPLACE INTO auth VALUES('private',?)",(t+10,))
        c.execute('DELETE FROM requests')
        now=admin_web.activity(c,t)
        self.assertEqual(now['active'],1)
        self.assertEqual({k:n for h,k,n in now['hours']},{'request':1,'sent':1,'failed':1,'login':1})
        self.assertNotIn('private',str(now))
        self.assertEqual(admin_web.activity(c,t+11)['active'],0)
        self.assertFalse(admin_web.activity(c,t+168*3600)['hours'])
