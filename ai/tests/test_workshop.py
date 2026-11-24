"""The model workshop: champion/challenger decisions, jobs that resume, the nightly run on the twin,
the 0059 forecast port, drift and outcome tracking."""

from __future__ import annotations

import json
import os
import unittest

import numpy as np

from ai.tests.fixtures import ci_twin, tmpdir
from ai.workshop import champion, drift, nightly, outcomes
from ai.workshop.models import demand
from ai.workshop.registry import Registry
from ai.workshop.runner import Job, Runner, Step, deadline_at


def meta(version, truth, backtest, **extra):
    return {"version": version, "metrics": {"truth_score": truth, "backtest_score": backtest, **extra}}


class ChampionChallenger(unittest.TestCase):
    def test_no_champion_yet(self):
        self.assertTrue(champion.decide(None, meta("v1", 50, 70))["replace"])

    def test_better_on_both_replaces(self):
        d = champion.decide(meta("v1", 50, 70), meta("v2", 80, 71))
        self.assertTrue(d["replace"], d)

    def test_better_on_one_only_keeps_the_champion(self):
        self.assertFalse(champion.decide(meta("v1", 50, 70), meta("v2", 90, 69))["replace"])  # truth only
        self.assertFalse(champion.decide(meta("v1", 50, 70), meta("v2", 40, 75))["replace"])  # backtest only

    def test_within_the_margin_keeps_the_champion(self):
        self.assertFalse(champion.decide(meta("v1", 50, 70), meta("v2", 50.5, 75))["replace"])
        self.assertFalse(champion.decide(meta("v1", 50, 70), meta("v2", 80, 70.05))["replace"])
        self.assertTrue(champion.decide(meta("v1", 50, 70), meta("v2", 50.5, 75), {"truth": 0.1})["replace"])

    def test_real_data_without_truths_uses_the_backtest(self):
        self.assertTrue(champion.decide(meta("v1", None, 70), meta("v2", None, 72))["replace"])
        self.assertFalse(champion.decide(meta("v1", None, 70), meta("v2", None, 69))["replace"])

    def test_no_backtest_or_a_failed_guard_never_wins(self):
        self.assertFalse(champion.decide(None, meta("v2", 99, None))["replace"])
        self.assertFalse(champion.decide(None, meta("v2", 99, 99, guard_failed="negative forecasts"))["replace"])
        self.assertFalse(champion.decide(meta("v1", 50, 70), meta("v2", None, 90))["replace"])  # the champion has a truth score, the challenger none

    def test_promote_records_every_decision(self):
        reg = Registry(tmpdir("reg"), "twin")
        a = reg.register("t", "m1", {}, {"truth_score": 50, "backtest_score": 70}, {})
        b = reg.register("t", "m2", {}, {"truth_score": 40, "backtest_score": 71}, {})
        c = reg.register("t", "m3", {}, {"truth_score": 60, "backtest_score": 72}, {})
        for m in (a, b, c):
            champion.promote(reg, "t", m)
        self.assertEqual(reg.champion("t")["version"], c["version"])
        log = [json.loads(x) for x in (reg.task_dir("t") / "decisions.jsonl").read_text().splitlines()]
        self.assertEqual([d["replace"] for d in log], [True, False, True])
        hist = json.loads((reg.task_dir("t") / "champion.json").read_text())["history"]
        self.assertEqual([h["version"] for h in hist], [a["version"]])
        self.assertEqual(reg.params("t", a["version"]), {})
        self.assertEqual(Registry(reg.root.parent.parent, "real").champion("t"), None)  # twin and real models never mix


class Jobs(unittest.TestCase):
    def test_steps_resume_after_a_failure(self):
        home = tmpdir("jobs1")
        calls = []
        flaky = {"fail": True}

        def a(ctx):
            calls.append("a")
            return 1

        def b(ctx):
            calls.append("b")
            if flaky["fail"]:
                raise RuntimeError("the laptop slept")
            return ctx.results["a"] + 1

        job = Job("j", [Step("a", a), Step("b", b)], {"x": 1})
        r = Runner(home, quiet=True).run(job)
        self.assertEqual(r["status"], "failed")
        flaky["fail"] = False
        r = Runner(home, quiet=True).run(job)
        self.assertEqual(r["status"], "done")
        self.assertEqual(calls, ["a", "b", "b"])  # a is not done again
        self.assertEqual(r["results"]["b"], 2)

    def test_a_long_step_saves_progress_and_pauses_at_the_deadline(self):
        home = tmpdir("jobs2")
        clock = {"stop_after": 3}
        done_items = []

        def long(ctx):
            items = ctx.saved.get("items", [])
            for i in range(len(items), 10):
                if ctx.should_stop():
                    return ctx.pause()
                items.append(i)
                done_items.append(i)
                ctx.save({"items": items})
            return len(items)

        ticks = {"n": 0}

        def deadline():
            ticks["n"] += 1
            return ticks["n"] > clock["stop_after"]

        job = Job("long", [Step("work", long), Step("after", lambda ctx: "ok")])
        r = Runner(home, quiet=True).run(job, deadline)
        self.assertEqual(r["status"], "paused")
        self.assertIn("work", r["left"])
        r = Runner(home, quiet=True).run(job, None)
        self.assertEqual(r["status"], "done")
        self.assertEqual(r["results"]["work"], 10)
        self.assertEqual(done_items, list(range(10)))  # nothing done twice

    def test_new_settings_start_afresh_and_keep_the_old_state(self):
        home = tmpdir("jobs3")
        Runner(home, quiet=True).run(Job("j", [Step("a", lambda ctx: 1)], {"v": 1}))
        r = Runner(home, quiet=True).run(Job("j", [Step("a", lambda ctx: 2)], {"v": 2}))
        self.assertEqual(r["results"]["a"], 2)
        self.assertEqual(len(list((home / "jobs" / "j").glob("state-*.json"))), 1)

    def test_one_runner_at_a_time(self):
        home = tmpdir("jobs4")
        lock = home / "jobs" / ".lock"
        lock.parent.mkdir(parents=True)
        lock.write_text(str(os.getppid()))  # a live process that is not this one
        with self.assertRaises(SystemExit):
            Runner(home, quiet=True).run(Job("j", [Step("a", lambda ctx: 1)]))
        lock.write_text("999999999")  # a dead one: taken over
        self.assertEqual(Runner(home, quiet=True).run(Job("j", [Step("a", lambda ctx: 1)]))["status"], "done")

    def test_deadline_at(self):
        import datetime as dt

        t = {"now": dt.datetime(2026, 11, 24, 23, 0)}
        d = deadline_at("06:30", lambda: t["now"])
        self.assertFalse(d())
        t["now"] = dt.datetime(2026, 11, 25, 6, 31)
        self.assertTrue(d())


class ForecastPort(unittest.TestCase):
    def test_matches_production_forecast_series(self):
        # The same inputs through public.forecast_series (migration 0059) on Postgres gave these.
        level, idx, fc = demand.forecast_series([5, 7, None, 4, 9, 12, 15, 6, 8, 5, None, 10, 14, 16, 7, 6, 4, 8, 11, 13, 17], [1, 2, 3, 4, 5, 6, 7] * 3, [1, 2, 3, 4, 5, 6, 7])
        self.assertEqual(level, 9.4998)
        self.assertEqual(idx, [0.6441, 0.7514, 0.6554, 0.7627, 1.0734, 1.3955, 1.7175])
        self.assertEqual(fc, [6.12, 7.14, 6.23, 7.25, 10.2, 13.26, 16.32])
        self.assertEqual(demand.forecast_series([0, 0, 3, None], [1, 2, 3, 4], [3, 4]), (0.7458, [0.6667, 0.6667, 1.6667, 1.0, 1.0, 1.0, 1.0], [1.24, 0.75]))


class Nightly(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tmpdir("nightly")
        cls.folder = ci_twin()
        cls.res = Runner(cls.home, quiet=True).run(nightly.job(cls.folder))

    def test_the_challenger_that_knows_salary_days_replaces_the_0059_method(self):
        self.assertEqual(self.res["status"], "done")
        d = self.res["results"]["demand_forecast"]
        self.assertTrue(d["champion"].endswith("ses_dow_events_v1"), d)
        models = d["models"]
        self.assertGreater(models["ses_dow_events_v1"]["truth_score"], models["ses_dow_v1"]["truth_score"])
        self.assertFalse(models["naive_mean7"]["decision"]["replace"])

    def test_elasticity_models_recover_atta(self):
        reg = Registry(self.home, "twin")
        for v in reg.versions("price_elasticity"):
            self.assertAlmostEqual(v["metrics"]["implied"]["pricing.atta_elasticity"], -1.6, delta=0.4)

    def test_report_drift_outcomes_scorecard(self):
        r = self.res["results"]
        self.assertTrue(os.path.exists(r["report"]["report"]))
        self.assertTrue(all(c["level"] in ("steady", "watch", "drifted", "too little data") for c in r["drift"]["checks"]))
        reorder = r["outcomes"]["reorder"]
        # A rejected purchase-order suggestion is followed by more stock-outs than an accepted one.
        self.assertGreater(reorder["rejected"]["share_ran_out"], reorder["accepted"]["share_ran_out"])
        names = {row["feature"] for row in r["scorecard"]["rows"]}
        self.assertEqual(names, {"admin_reorder", "support_reply_draft", "voice_order"})

    def test_the_same_data_again_does_nothing_new(self):
        r = Runner(self.home, quiet=True).run(nightly.job(self.folder))
        self.assertEqual(r["status"], "done")
        self.assertEqual(len(Registry(self.home, "twin").versions("demand_forecast")), 3)

    def test_a_stopped_night_carries_on(self):
        home = tmpdir("nightly-stop")
        ticks = {"n": 0}

        def deadline():
            ticks["n"] += 1
            return ticks["n"] > 2  # stops inside the demand step, after the first model

        r = Runner(home, quiet=True).run(nightly.job(self.folder), deadline)
        self.assertEqual(r["status"], "paused")
        self.assertEqual(len(Registry(home, "twin").versions("demand_forecast")), 1)
        r = Runner(home, quiet=True).run(nightly.job(self.folder))
        self.assertEqual(r["status"], "done")
        self.assertEqual(len(Registry(home, "twin").versions("demand_forecast")), 3)  # the first model was not trained twice

    def test_next_night_retrains_the_champion_first(self):
        home = tmpdir("nightly-2")
        Runner(home, quiet=True).run(nightly.job(self.folder))
        job = nightly.job(self.folder)
        job.settings["fingerprint"] = "another night"
        Runner(home, quiet=True).run(job)
        log = [json.loads(x) for x in (Registry(home, "twin").task_dir("demand_forecast") / "decisions.jsonl").read_text().splitlines()]
        self.assertIn("retrained", log[3]["reasons"][0])
        self.assertEqual(log[3]["challenger"].split("-", 1)[1], "ses_dow_events_v1")


class Drift(unittest.TestCase):
    def test_psi(self):
        rng = np.random.default_rng(1)
        a = rng.normal(0, 1, 5000)
        self.assertLess(drift.psi(a, rng.normal(0, 1, 5000)), 0.02)
        self.assertGreater(drift.psi(a, rng.normal(1, 1, 5000)), 0.25)
        self.assertEqual(drift.level(0.05), "steady")
        self.assertEqual(drift.level(0.2), "watch")
        self.assertEqual(drift.level(0.5), "drifted")
        self.assertLess(drift.categorical_psi(list("aabbc") * 50, list("aabbc") * 40), 0.01)
        self.assertEqual(drift.error_drift(0.4, 0.2)["level"], "drifted")


class Outcomes(unittest.TestCase):
    def test_reads_productions_reorder_shape(self):
        import pandas as pd

        t = pd.Timestamp("2026-01-01", tz="UTC")
        plan = {"type": "reorder", "orders": [{"store_id": "s1", "lines": [{"product_id": "p1", "quantity": 4}, {"product_id": "p2", "quantity": 2}]}]}
        recs = pd.DataFrame([
            {"feature": "admin_reorder", "status": "accepted", "output": json.dumps(plan), "decided_at": t, "applied": '{"purchase_order_id": "x"}'},
            {"feature": "admin_reorder", "status": "rejected", "output": plan, "decided_at": t, "applied": None},
        ])
        outages = pd.DataFrame([{"store_id": "s1", "product_id": "p1", "started_at": t + pd.Timedelta(days=2), "ended_at": None}])
        r = outcomes.reorder_stockouts(recs, outages)
        self.assertEqual(r["accepted"]["share_ran_out"], 0.5)
        f = outcomes.by_feature(recs)
        self.assertEqual(f["admin_reorder"]["acceptance"], 0.5)
        self.assertEqual(f["admin_reorder"]["applied_share_of_accepted"], 1.0)


if __name__ == "__main__":
    unittest.main()
