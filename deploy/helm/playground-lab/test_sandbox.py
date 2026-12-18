import unittest
import sandbox


class SandboxTests(unittest.TestCase):
    def test_process_limit_only_for_sandbox(self):
        base={'process':{'rlimits':[{'type':'RLIMIT_NOFILE','soft':128,'hard':128}]},'linux':{}}
        doc=sandbox.profile(base)
        self.assertEqual(1,len(base['process']['rlimits']))
        self.assertEqual(doc,sandbox.profile(doc))
        self.assertEqual(doc['process']['rlimits'][1],dict(type='RLIMIT_NPROC',hard=32,soft=32))

    def test_no_runtime_fallback(self):
        good={'handler':sandbox.HANDLER}
        policy={'spec':sandbox.POLICY}
        sandbox.verify(good,policy)
        with self.assertRaises(PermissionError):
            sandbox.verify({'handler':'runc'},policy)
        with self.assertRaises(PermissionError):
            sandbox.verify(good,{'spec':dict(sandbox.POLICY,egressDeny=[])})

    def test_guest_attestation(self):
        limits='Max processes   32   32   processes'
        sandbox.verify_guest('Linux 4.19-gvisor',limits)
        for version,data in [('Linux 6.6',limits),('gVisor',''),('gVisor','Max processes 32 unlimited')]:
            with self.assertRaises(PermissionError):
                sandbox.verify_guest(version,data)
