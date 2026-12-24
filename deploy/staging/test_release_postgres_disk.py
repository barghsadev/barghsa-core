import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs

spec = importlib.util.spec_from_file_location("disk", Path(__file__).with_name("check-postgres-disk.py"))
disk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(disk)


class PostgresDiskReadbackTests(unittest.TestCase):
    def setUp(self):
        self.rules = [
            {
                "name": name,
                "health": "ok",
                "state": "inactive",
                "labels": {"priority": "P2"},
                "lastEvaluation": "2026-01-01T00:00:00Z",
            }
            for name in disk.ALERTS
        ]
        self.samples = [{"value": [1767225600, "0.2"]}]
        self.volume = SimpleNamespace(f_bavail=200, f_blocks=1000, f_frsize=4096)

    def read(self, path):
        if path == "rules?type=alert":
            return {"groups": [{"rules": self.rules}]}
        query = parse_qs(path.split("?", 1)[1])["query"][0]
        self.assertIn('environment="staging",database="core"', query)
        self.assertIn("timestamp(", query)
        self.assertIn("<= 60", query)
        return {"resultType": "vector", "result": self.samples}

    def verify(self):
        with patch.object(disk.os, "statvfs", return_value=self.volume), patch.object(
            disk.time, "time", return_value=1767225600
        ):
            return disk.check("/var/lib/docker", self.read)["problems"]

    def test_exact_threshold_and_host_readback(self):
        self.assertEqual(self.verify(), [])
        self.volume.f_bavail = 199
        self.assertIn("low_space", self.verify())
        self.volume.f_bavail = 400
        self.assertIn("low_or_inconsistent_sample", self.verify())

    def test_healthy_exporter_does_not_prove_alerts_are_loaded(self):
        self.rules.clear()
        self.assertEqual(len(self.verify()), 2)

    def test_firing_pending_stale_and_wrong_priority_do_not_pass(self):
        for update in (
            {"state": "pending"}, {"state": "firing"}, {"health": "err"},
            {"lastEvaluation": "2025-12-31T23:58:59Z"}, {"labels": {"priority": "P3"}},
        ):
            with self.subTest(update=update), patch.dict(self.rules[0], update):
                self.assertEqual(self.verify(), [disk.ALERTS[0] + ":active_or_unhealthy"])
        self.rules.append(self.rules[1])
        self.assertEqual(self.verify(), [disk.ALERTS[1] + ":missing_or_duplicate"])

    def test_ambiguous_or_absent_metrics_do_not_pass(self):
        self.samples *= 2
        self.assertEqual(self.verify(), ["missing_or_ambiguous_sample"])
        self.samples.clear()
        self.assertEqual(self.verify(), ["missing_or_ambiguous_sample"])

    def test_invalid_samples_and_old_responses_fail_closed(self):
        for sample in ([1767225600, "NaN"], [1767225600, "2"], [1767225420, "0.2"]):
            with self.subTest(sample=sample), self.assertRaises(ValueError):
                self.samples = [{"value": sample}]
                self.verify()
