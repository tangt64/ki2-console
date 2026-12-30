from argparse import Namespace
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tls_observe import certificate_status, observe, monitor


class TLSChecks(unittest.TestCase):
    @patch("tls_observe.time.sleep")
    @patch("tls_observe.observe")
    @patch("builtins.print")
    def test_rotation(self, output, sample, sleep):
        sample.side_effect = [dict(status="PASS", sha256="a"), OSError(),
                              dict(status="PASS", sha256="b"), dict(status="PASS", sha256="b")]
        self.assertEqual(monitor(Namespace(previous=None), 4, 5), 1)
        rows = [json.loads(c.args[0]) for c in output.call_args_list]
        self.assertEqual([r["status"] for r in rows], ["PASS", "FAIL", "WARN", "WARN"])
        self.assertEqual(sleep.call_count, 3)

    def test_comparison(self):
        expiry = datetime(2027, 1, 1, tzinfo=timezone.utc)
        row = {"spec": {"secretName": "demo"}, "status": {
            "notAfter": "2027-01-01T00:00:00Z",
            "conditions": [{"type": "Ready", "status": "True"}],
        }}
        self.assertEqual(certificate_status([row], "demo", expiry), "expiry-match")
        self.assertEqual(certificate_status([row], "demo", expiry + timedelta(seconds=1)), "expiry-mismatch")
        self.assertEqual(certificate_status([row, row], "demo", expiry), "unknown")
        self.assertEqual(certificate_status([row], "other", expiry), "unknown")
        row["status"]["conditions"] = []
        self.assertEqual(certificate_status([row], "demo", expiry), "not-ready")

    @patch("tls_observe.inspect_tls")
    @patch("tls_observe.subprocess.run")
    def test_changes(self, kube, tls):
        args = Namespace(node="node", context="kind-test", ca=None, host=None, ingress=None,
                         namespace=None, ip="127.0.0.1", port=None, previous=None)
        kube.return_value.stdout = json.dumps({"status": {"addresses": [
            {"type": "InternalIP", "address": args.ip}]}})
        expiry = datetime.now(timezone.utc) + timedelta(days=90)
        tls.return_value = expiry, "a"*64
        with tempfile.TemporaryDirectory() as tmp:
            initial = observe(args)
            self.assertEqual(initial["status"], "PASS")
            args.previous = Path(tmp)/"baseline.json"
            args.previous.write_text(json.dumps(initial))
            self.assertFalse(observe(args)["changed"])
            tls.return_value = expiry, "b"*64
            changed = observe(args)
            self.assertTrue(changed["changed"])
            self.assertEqual(changed["status"], "WARN")
            args.context = "kind-other"
            with self.assertRaises(ValueError):
                observe(args)
            args.ip = "127.0.0.2"
            tls.reset_mock()
            with self.assertRaises(ValueError):
                observe(args)
            tls.assert_not_called()


if __name__ == "__main__":
    unittest.main()
