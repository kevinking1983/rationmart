"""The service scorecard (recovers the twin's planted acceptance rates) and the role-by-role service map."""

from __future__ import annotations

import unittest
from pathlib import Path

import pandas as pd

from ai.service import scorecard, servicemap
from ai.tests.fixtures import ci_twin
from ai.twin import world as W


class Scorecard(unittest.TestCase):
    def test_recovers_the_planted_acceptance(self):
        rows = {r["feature"]: r for r in scorecard.from_folder(ci_twin(), days=None)}
        self.assertEqual(set(rows), set(W.AI_FEATURES))
        for f, planted in W.AI_FEATURES.items():
            r = rows[f]
            self.assertAlmostEqual(r["acceptance"], planted["accept"] + planted["edit"], delta=0.06, msg=f)
            self.assertAlmostEqual(r["accepted_unchanged"], planted["accept"], delta=0.06, msg=f)
            self.assertAlmostEqual(r["ai_ms_median"], planted["latency_ms"], delta=planted["latency_ms"] * 0.15, msg=f)
            self.assertEqual(r["task_completion"], 1.0)
            self.assertGreater(r["complaints_per_100"], 0)
        self.assertIn("| Voice ordering |", scorecard.to_markdown(list(rows.values())))

    def test_definitions(self):
        t = pd.Timestamp("2026-11-01", tz="UTC")
        recs = pd.DataFrame([
            {"feature": "f", "status": "accepted", "created_at": t, "decided_at": t + pd.Timedelta(minutes=2), "latency_ms": 100, "has_note": False},
            {"feature": "f", "status": "edited", "created_at": t, "decided_at": t + pd.Timedelta(minutes=4), "latency_ms": 300, "has_note": False},
            {"feature": "f", "status": "rejected", "created_at": t, "decided_at": t + pd.Timedelta(minutes=6), "latency_ms": 200, "has_note": True},
            {"feature": "f", "status": "failed", "created_at": t, "decided_at": None, "latency_ms": None, "has_note": False},
        ])
        recs["decided_at"] = pd.to_datetime(recs["decided_at"], utc=True)
        r = scorecard.compute(recs, None, days=None)[0]
        self.assertEqual((r["suggestions"], r["task_completion"], r["decided"]), (4, 0.75, 0.75))
        self.assertEqual((r["acceptance"], r["accepted_unchanged"]), (0.6667, 0.3333))
        self.assertEqual((r["ai_ms_median"], r["decide_min_median"], r["complaints_per_100"]), (200.0, 4.0, 25.0))


class ServiceMap(unittest.TestCase):
    def test_every_feature_on_the_map_and_registered(self):
        self.assertEqual(servicemap.problems(), [])
        reg = servicemap.registered_features()
        self.assertIn("voice_order", reg)
        self.assertGreaterEqual(len(reg), 26)

    def test_a_new_feature_must_be_placed(self):
        reg = {**servicemap.registered_features(), "new_thing": "New thing"}
        self.assertEqual(servicemap.problems(register=reg), ["new_thing (New thing) is registered but on no role's moment"])

    def test_the_readme_shows_the_current_map(self):
        text = (Path(servicemap.HERE) / "README.md").read_text(encoding="utf-8")
        self.assertEqual(text, servicemap.readme_with_map(text), "run python3 -m ai.service.servicemap --write")

    def test_markdown(self):
        md = servicemap.to_markdown()
        self.assertIn("| Support agent | A new ticket arrives | Ticket triage, Ticket translation |", md)
        roles = {r["role"] for r in servicemap.load()["roles"]}
        self.assertTrue({"customer", "packer", "rider", "store_manager", "support_agent", "buyer", "ops_admin", "owner", "accountant", "developer"} <= roles)


if __name__ == "__main__":
    unittest.main()
