"""The digital twin: planted truths recoverable by simple estimators, reproducible, resumable, the
live database's shapes, real catalogue items."""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

import pandas as pd

from ai.common import tables as T
from ai.tests.fixtures import ci_twin, tmpdir
from ai.twin import estimators, export_copy, sim
from ai.twin import truths as TR
from ai.twin import world as W

REPO = Path(__file__).resolve().parents[2]
# A small twin for the runs that only check mechanics (reproducible, resumable).
TINY = sim.Size("tiny", 45, 1, 300, 3, 2, "2025-08-01")


def view_columns() -> dict:
    """Columns of each analytics view in migration 0091 (the live tables without personal data)."""
    sql = (REPO / "supabase" / "migrations" / "0091_ai_workshop.sql").read_text()
    out = {}
    for m in re.finditer(r"create or replace view analytics\.(\w+) as\s+select ", sql):
        cols, depth, cur, i = [], 0, "", m.end()
        while i < len(sql):
            if depth == 0 and re.match(r"\s+from\s", sql[i:i + 6]):
                break
            ch = sql[i]
            depth += ch == "("
            depth -= ch == ")"
            if ch == "," and depth == 0:
                cols.append(cur)
                cur = ""
            else:
                cur += ch
            i += 1
        cols.append(cur)
        names = set()
        for c in cols:
            c = " ".join(c.split())
            alias = re.search(r"\bas (\w+)$", c)
            names.add(alias.group(1) if alias else c.split(".")[-1])
        out[m.group(1)] = names
    return out


class TwinTruths(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = ci_twin()
        cls.res = estimators.recover(cls.folder)

    def test_every_truth_in_the_window_is_recovered(self):
        missed = {k: v for k, v in self.res.items() if v["passed"] is False}
        self.assertEqual(missed, {}, "planted truths the simple estimators could not recover")
        # The CI window (August to December) has no heat days: that truth is "not in this run".
        self.assertIsNone(self.res["demand.heat_icecream_lift"]["passed"])
        in_window = [k for k, v in self.res.items() if v["passed"] is not None]
        self.assertGreaterEqual(len(in_window), 14)

    def test_headline_truths(self):
        self.assertAlmostEqual(self.res["demand.milk_salary_day_lift"]["estimate"], 0.30, delta=0.1)
        self.assertAlmostEqual(self.res["pricing.atta_elasticity"]["estimate"], -1.6, delta=0.35)

    def test_only_the_punctual_segment_leaves_after_two_late_deliveries(self):
        D = estimators.Data(self.folder)
        punctual = estimators.late_churn(D, punctual=True)
        others = estimators.late_churn(D, punctual=False)
        self.assertGreater(punctual, 0.8)
        self.assertLess(others, 0.3)

    def test_truths_file_and_hidden_agents(self):
        t = TR.load(self.folder)
        self.assertEqual(t["pricing.atta_elasticity"]["value"], -1.6)
        cust = T.read_table(self.folder / "truth", "customers")
        self.assertTrue({"segment", "punctual", "budget_paise", "price_sensitivity", "loyalty", "churn_reason"} <= set(cust.columns))
        self.assertFalse(T.has_table(self.folder, "customers_hidden"))
        # The models' tables carry no hidden traits.
        self.assertNotIn("segment", T.read_table(self.folder, "customers").columns)

    def test_scoring_kinds(self):
        self.assertTrue(TR.score({"kind": "scalar", "value": -1.6, "tolerance": 0.3}, -1.5)["passed"])
        self.assertFalse(TR.score({"kind": "scalar", "value": -1.6, "tolerance": 0.3}, -1.0)["passed"])
        self.assertTrue(TR.score({"kind": "ratio", "value": 1.35, "tolerance": 0.1}, 1.4)["passed"])
        self.assertTrue(TR.score({"kind": "by_id", "value": {"a": 1, "b": 2, "c": 3}, "tolerance": 0.9}, {"a": 10, "b": 20, "c": 30})["passed"])
        self.assertFalse(TR.score({"kind": "by_id", "value": {"a": 1, "b": 2, "c": 3}, "tolerance": 0.9}, {"a": 30, "b": 20, "c": 10})["passed"])
        self.assertEqual(TR.score({"kind": "scalar", "value": 1, "tolerance": 1}, None)["score"], 0.0)


class TwinShapes(unittest.TestCase):
    def test_tables_have_the_analytics_views_columns(self):
        views = view_columns()
        self.assertIn("orders", views)
        for table, cols in sim.TABLES.items():
            if table.startswith("twin_"):
                continue  # the twin's own context: its calendar and weather, its refunds' destinations
            self.assertIn(table, views, f"the twin writes {table}, which has no analytics view")
            self.assertLessEqual(set(cols), views[table], f"{table}: twin columns not in the view: {set(cols) - views[table]}")

    def test_refunds_go_back_whole_where_the_customer_chose(self):
        """The whole-refund rule (migration 0093): a help request's refund goes back whole, to the online
        payment (a gateway refund) or to the RATION wallet; cash on delivery only to the wallet."""
        folder = ci_twin()
        refunds = T.read_table(folder, "refunds")
        dest = T.read_table(folder, "twin_refunds")
        pays = T.read_table(folder, "payments").set_index("id")
        self.assertGreater(len(dest), 10)
        self.assertEqual(set(dest["destination"]), {"wallet", "original"})
        # Every gateway refund is a refund to the original payment, of the whole amount, on an online payment.
        orig = dest[dest["destination"] == "original"]
        self.assertEqual(sorted(orig["refund_id"]), sorted(refunds["id"]))
        self.assertTrue((pays.loc[refunds["payment_id"], "provider"] != "cod").all())
        merged = orig.merge(refunds, left_on="refund_id", right_on="id")
        self.assertTrue((merged["amount_x"] == merged["amount_y"]).all())
        # Cash on delivery: to the wallet; no gateway refund.
        cod = dest[pays.loc[dest["payment_id"], "provider"].to_numpy() == "cod"]
        self.assertTrue(len(cod) > 0 and (cod["destination"] == "wallet").all())
        self.assertTrue(dest.loc[dest["destination"] == "wallet", "refund_id"].isna().all())

    def test_no_personal_columns_in_views(self):
        for view, cols in view_columns().items():
            for bad in ("phone", "full_name", "email", "address", "address_snapshot", "line1", "customer_note", "decision_note", "input_summary", "note", "contact_phone"):
                self.assertNotIn(bad, cols, f"analytics.{view} shows {bad}")

    def test_products_are_real_catalogue_items(self):
        catalog = (REPO / "supabase" / "seeds" / "catalog.sql").read_text(encoding="utf-8")
        for p in W.PRODUCTS:
            self.assertIn(f"'{p.slug}'", catalog, f"{p.slug} is not in the catalogue")

    def test_reorder_suggestion_has_productions_shape(self):
        recs = T.read_table(ci_twin(), "ai_recommendations")
        plan = json.loads(recs[recs["feature"] == "admin_reorder"]["output"].iloc[0])
        self.assertEqual(plan["type"], "reorder")
        self.assertTrue({"supplier_id", "store_id", "store_code", "lines", "total"} <= set(plan["orders"][0]))
        self.assertTrue({"product_id", "quantity", "cost"} <= set(plan["orders"][0]["lines"][0]))

    def test_copy_export_for_the_test_system(self):
        src, out = tmpdir("copy-src"), tmpdir("copy")
        sim.Twin(TINY, 2, days=31).run(src)
        info = export_copy.export(src, out)
        names = {t["name"] for t in info}
        self.assertTrue({"orders", "order_items", "stock_movements", "ai_recommendations"} <= names)
        first = (out / "orders.tsv").read_text().splitlines()[0].split("\t")
        self.assertEqual(len(first), len(sim.TABLES["orders"]))
        key = json.loads((out / "answer-key.json").read_text())
        ids = {k["id"] for k in key}
        self.assertEqual(ids, {t["id"] for t in json.loads((src / "truths.json").read_text())["truths"]})
        for k in key:
            self.assertTrue({"id", "title", "what", "expect", "value", "kind", "tolerance", "area", "measured_in_test_system"} <= set(k), k["id"])
            self.assertFalse(k["title"].endswith("."), k["title"])
        milk = next(k for k in key if k["id"] == "demand.milk_salary_day_lift")
        self.assertEqual(milk["product_slug"], W.MILK)  # the test system maps it to its own catalogue item by slug
        self.assertEqual({k["id"] for k in key if k["measured_in_test_system"]}, export_copy.MEASURED)
        self.assertEqual(export_copy.MEASURED, ids, "the test system's report card checks every planted truth")
        # The customer truths name whom they are about (the hidden flags), so the test system can score them.
        late = next(k for k in key if k["id"] == "customers.late_churn")
        seg = next(k for k in key if k["id"] == "customers.segment_churn_month")
        hidden = T.read_table(src / "truth", "customers")
        self.assertEqual(len(late["subjects"]["punctual"]), int(hidden["punctual"].astype(bool).sum()))
        self.assertEqual(len(seg["subjects"]["segment_of"]), len(hidden))
        heat = next(k for k in key if k["id"] == "demand.heat_icecream_lift")
        self.assertEqual(heat["product_slug"], W.ICE_CREAM)
        self.assertIn("twin_refunds", names)  # where each help request's refund went
        meta = json.loads((out / "twin.json").read_text())
        self.assertEqual((meta["twin"]["seed"], meta["first_day"], meta["tables"]["orders"]), (2, TINY.start, info_rows(info, "orders")))
        self.assertIn("twin_days", names)  # the calendar the test system scores on
        # The same twin exports the same files (the test system's mapping is seeded from them).
        out2 = tmpdir("copy2")
        export_copy.export(src, out2)
        for f in sorted(p.name for p in out.iterdir()):
            self.assertEqual((out / f).read_bytes(), (out2 / f).read_bytes(), f)
        self.assertEqual(export_copy.title("Orders by weekday (0 Sunday .. 6 Saturday) against the average day: about 0.9x."), "Orders by weekday (0 Sunday .. 6 Saturday) against the average day: about 0.9x")
        self.assertEqual(export_copy.title("Atta moves as price^-1.6 (offers). Nothing else."), "Atta moves as price^-1.6 (offers)")
        self.assertEqual(export_copy.cell(None), "\\N")
        self.assertEqual(export_copy.cell(True), "t")
        self.assertEqual(export_copy.cell("a\tb"), "a\\tb")


def info_rows(info: list, name: str) -> int:
    return next(t["rows"] for t in info if t["name"] == name)


class TwinRuns(unittest.TestCase):
    def test_same_seed_same_tables(self):
        a, b = tmpdir("a"), tmpdir("b")
        sim.Twin(TINY, 7, days=20).run(a)
        sim.Twin(TINY, 7, days=20).run(b)
        for t in ("orders", "order_items", "stock_movements", "ai_recommendations", "purchase_order_lines"):
            pd.testing.assert_frame_equal(T.read_table(a, t), T.read_table(b, t))
        c = tmpdir("c")
        sim.Twin(TINY, 8, days=20).run(c)
        self.assertFalse(T.read_table(a, "orders")["total"].equals(T.read_table(c, "orders")["total"]))

    def test_a_stopped_run_carries_on_to_the_same_result(self):
        whole, stopped = tmpdir("whole"), tmpdir("stopped")
        sim.Twin(TINY, 3, days=45).run(whole)
        res = sim.Twin(TINY, 3, days=45).run(stopped, should_stop=lambda: True)
        self.assertTrue(res["stopped"])
        self.assertEqual(res["day"], sim.CHUNK_DAYS)
        self.assertFalse((stopped / "truths.json").exists())
        res = sim.Twin(TINY, 3, days=45).run(stopped)  # a new process would do the same
        self.assertFalse(res["stopped"])
        for t in ("orders", "order_items", "stock_movements", "customers", "stock_outages", "ai_recommendations"):
            pd.testing.assert_frame_equal(T.read_table(whole, t), T.read_table(stopped, t), obj=t)

    def test_a_different_twin_in_the_same_folder_is_refused(self):
        d = tmpdir("other")
        sim.Twin(TINY, 3, days=31).run(d, should_stop=lambda: True)
        with self.assertRaises(SystemExit):
            sim.Twin(TINY, 4, days=31).run(d)


if __name__ == "__main__":
    unittest.main()
