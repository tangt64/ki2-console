import json
import unittest
from unittest.mock import patch

from preflight import CHECKS, diagnose, support_report


class SupportReportTest(unittest.TestCase):
    def test_no_source_strings(self):
        marker = "PRIVATE-DEMO"
        rows = [{"name": "DNS", "status": "PASS", "detail": marker},
                {"name": "Metrics", "status": marker},
                {"name": marker, "status": "WARN"}]
        doc = support_report(rows)
        self.assertNotIn(marker, json.dumps(doc))
        self.assertEqual(doc["checks"]["Metrics"], "UNKNOWN")
        self.assertEqual(doc["counts"]["NOT_RUN"], len(CHECKS) - 2)
        self.assertEqual(doc["counts"]["PASS"], 1)

    @patch("preflight.subprocess.run")
    def test_bad_config_stops_before_cluster_requests(self, run):
        run.return_value.stdout = '{"clusters":[]}'
        doc = support_report(diagnose("PRIVATE", "PRIVATE", "PRIVATE"))
        self.assertEqual(run.call_count, 1)
        self.assertEqual(doc["checks"]["TLS"], "FAIL")
        self.assertEqual(doc["counts"]["NOT_RUN"], len(CHECKS) - 1)
        self.assertNotIn("PRIVATE", json.dumps(doc))
