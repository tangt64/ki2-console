import os
from pathlib import Path
import sqlite3
import tempfile
import unittest

from cryptography.exceptions import InvalidTag
from console_recovery import backup, restore

class RecoveryTest(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state = root/"state"
            state.mkdir()
            key = root/"key"
            key.write_bytes(os.urandom(32))
            key.chmod(0o600)
            factor = os.urandom(32)
            (state/"factor.key").write_bytes(factor)
            db = sqlite3.connect(state/"accounts.db")
            db.executescript("""
              CREATE TABLE accounts(admin INTEGER,disabled INTEGER);
              INSERT INTO accounts VALUES(1,0);
              CREATE TABLE members(id INTEGER);
              CREATE TABLE user_groups(id INTEGER);
              CREATE TABLE identity_scope(id INTEGER);
              CREATE TABLE account_tickets(id INTEGER);
              INSERT INTO account_tickets VALUES(42);
            """)
            db.close()
            bundle = root/"snapshot"
            dest = root/"new"
            backup(state,bundle,key)
            with self.assertRaises(FileExistsError):
                backup(state,bundle,key)
            restore(bundle,dest,key)
            self.assertEqual((dest/"auth-state/factor.key").read_bytes(),factor)
            db = sqlite3.connect(dest/"auth-state/accounts.db")
            self.assertEqual(db.execute("SELECT * FROM account_tickets").fetchall(),[])
            db.close()
            with self.assertRaises(FileExistsError):
                restore(bundle,dest,key)
            bundle.write_bytes(bundle.read_bytes()[:-1])
            with self.assertRaises(InvalidTag):
                restore(bundle,root/"broken",key)
            self.assertFalse((root/"broken").exists())

if __name__ == "__main__":
    unittest.main()
