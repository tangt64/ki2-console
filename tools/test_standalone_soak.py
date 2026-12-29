import io
import json
import unittest
from unittest.mock import patch

from standalone_soak import probe, run


class SoakTest(unittest.TestCase):
    def setUp(self):
        self.pin = dict(image="digest", uid="pod", pvc="claim")
        self.container = dict(name="console", ready=True, restartCount=0, imageID="digest")
        self.pod = dict(metadata=dict(uid="pod"), status=dict(containerStatuses=[self.container]))

    def sample(self, pvc="claim"):
        with patch("standalone_soak.subprocess.check_output",
                   side_effect=[json.dumps(dict(items=[self.pod])), pvc]), \
             patch("standalone_soak.check_http") as http:
            result = probe([], 18977, {}, self.pin)
            return result, http.called

    def test_restart_keeps_http_diagnostics_but_fails(self):
        self.container.update(restartCount=1, lastState=dict(terminated=dict(
            reason="Error", exitCode=137, message="private")))
        result, called = self.sample()
        self.assertTrue(called)
        self.assertEqual(result["faults"], ["restarted"])
        self.assertEqual(result["termination"], dict(reason="Error", exitCode=137))
        self.assertNotIn("private", json.dumps(result))

    def test_changed_identity_blocks_credentials(self):
        self.container["imageID"] = "new"
        self.pod["metadata"]["uid"] = "different"
        result, called = self.sample("replacement")
        self.assertFalse(called)
        self.assertEqual(result["faults"], ["uid-changed", "image-changed", "pvc-changed"])

    def test_readiness_and_timeout_are_separate(self):
        self.container["ready"] = False
        row, called = self.sample()
        self.assertFalse(called)
        self.assertEqual(row["faults"], ["not-ready"])
        with patch("standalone_soak.subprocess.check_output", side_effect=TimeoutError):
            row = probe([], 18977, {}, self.pin)
            self.assertEqual(row["stage"], "pod")
            self.assertEqual(row["faults"], ["TimeoutError"])

    def test_gap_fails_even_if_probe_passes(self):
        log = io.StringIO()
        with patch("standalone_soak.time.sleep"), patch("standalone_soak.time.time",
                                                       side_effect=[100, 200]):
            self.assertEqual(run(lambda: dict(faults=[]), log, 2), 1)
        self.assertEqual(json.loads(log.getvalue().splitlines()[-1])["error"], "sampling-gap")


if __name__ == "__main__":
    unittest.main()
