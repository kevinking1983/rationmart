"""The analytics snapshot with a fake database: whole and incremental copies, merging changes,
the off-peak window, waiting while the database is busy, leaving out Console 2's and pushed orders."""

from __future__ import annotations

import datetime as dt
import unittest

import pandas as pd

from ai.analytics import snapshot as SN
from ai.common import tables as T
from ai.tests.fixtures import tmpdir


class FakeSource:
    """The analytics views as frames; fetch filters as the real COPY's where clause does."""

    def __init__(self, views: dict, busy=None):
        self.views = views
        self.fetches = []
        self.busy = list(busy or [])

    def fetch(self, view, since=None, lo=None, hi=None):
        self.fetches.append((view, lo, hi))
        df = self.views.get(view, pd.DataFrame())
        if since and lo is not None and not df.empty:
            col = pd.to_datetime(df[since], utc=True)
            keep = col >= pd.Timestamp(lo)
            if hi is not None:
                keep &= col < pd.Timestamp(hi)
            df = df[keep]
        return df.copy()

    def bounds(self, view, since):
        df = self.views.get(view, pd.DataFrame())
        if df.empty:
            return None, None
        col = pd.to_datetime(df[since], utc=True)
        return col.min(), col.max()

    def active_queries(self):
        return self.busy.pop(0) if self.busy else 0


def ts(s):
    return pd.Timestamp(s, tz="UTC")


def orders(rows):
    return pd.DataFrame(rows, columns=["id", "store_id", "status", "total", "created_at", "updated_at"])


class Snapshots(unittest.TestCase):
    def setUp(self):
        self.home = tmpdir("snap")
        now = pd.Timestamp.now(tz="UTC").floor("s")
        self.now = now
        self.src = FakeSource({
            "stores": pd.DataFrame([{"id": "s1", "code": "RC01"}]),
            "orders": orders([("o1", "s1", "delivered", 100, now - pd.Timedelta(days=95), now - pd.Timedelta(days=95)),
                              ("o2", "s1", "delivered", 200, now - pd.Timedelta(days=10), now - pd.Timedelta(days=10)),
                              ("o3", "s1", "placed", 300, now - pd.Timedelta(hours=3), now - pd.Timedelta(hours=3))]),
            "order_items": pd.DataFrame([{"id": "i1", "order_id": "o1", "quantity": 1, "order_updated_at": now - pd.Timedelta(days=95)},
                                         {"id": "i3", "order_id": "o3", "quantity": 2, "order_updated_at": now - pd.Timedelta(hours=3)}]),
        })
        self.clock = lambda: dt.datetime(2026, 11, 24, 2, 0)
        self.slept = []

    def snap(self, **kw):
        return SN.Snapshot(self.src, self.home, SN.Settings(slice_days=30, pause_seconds=1), clock=self.clock, sleep=self.slept.append, log=lambda *a: None)

    def test_first_night_copies_in_slices_then_only_changes(self):
        m = self.snap().run(tables=["stores", "orders", "order_items"])
        cur = T.read_table(self.home / "analytics" / "current", "orders")
        self.assertEqual(sorted(cur["id"]), ["o1", "o2", "o3"])
        self.assertGreaterEqual(m["tables"]["orders"]["slices"], 4)  # 95 days in 30-day slices
        self.assertIn(1, self.slept)  # a pause between slices
        # Next night: o3 delivered (changed), o4 new.
        o = self.src.views["orders"]
        o.loc[o["id"] == "o3", ["status", "updated_at"]] = ["delivered", self.now + pd.Timedelta(minutes=30)]
        self.src.views["orders"] = pd.concat([o, orders([("o4", "s1", "placed", 50, self.now + pd.Timedelta(minutes=40), self.now + pd.Timedelta(minutes=40))])], ignore_index=True)
        self.src.fetches.clear()
        m2 = self.snap().run(tables=["orders"])
        self.assertEqual(m2["tables"]["orders"]["rows"], 2)  # o3 (changed) and o4 (new): nothing older than the watermark less an hour
        cur = T.read_table(self.home / "analytics" / "current", "orders").set_index("id")
        self.assertEqual(sorted(cur.index), ["o1", "o2", "o3", "o4"])
        self.assertEqual(cur.loc["o3", "status"], "delivered")
        self.assertEqual(len(self.src.fetches), 1)  # one slice: only since the watermark
        self.assertTrue(T.read_json(self.home / "analytics" / "state.json")["watermarks"]["orders"])

    def test_only_in_the_window_unless_asked(self):
        self.clock = lambda: dt.datetime(2026, 11, 24, 14, 0)
        with self.assertRaises(SystemExit):
            self.snap().run(tables=["stores"])
        self.snap().run(any_time=True, tables=["stores"])
        self.assertTrue(SN.in_window("23:00-02:00", dt.datetime(2026, 1, 1, 1, 0)))
        self.assertFalse(SN.in_window("01:00-05:30", dt.datetime(2026, 1, 1, 6, 0)))

    def test_waits_while_the_database_is_busy(self):
        self.src.busy = [12, 9, 2]
        s = self.snap()
        s._wait_if_busy()
        self.assertEqual(self.slept, [30.0, 30.0])

    def test_leaves_out_console_2_and_pushed_orders(self):
        self.snap().run(tables=["orders", "order_items"], exclude_orders={"o1"})
        self.assertNotIn("o1", set(T.read_table(self.home / "analytics" / "current", "orders")["id"]))
        self.assertNotIn("o1", set(T.read_table(self.home / "analytics" / "current", "order_items")["order_id"]))

    def test_keeps_fourteen_nights(self):
        for i in range(16):
            (self.home / "analytics" / "snapshots" / f"2026-10-{i + 1:02d}").mkdir(parents=True)
        self.snap().run(tables=["stores"])
        self.assertEqual(len(list((self.home / "analytics" / "snapshots").iterdir())), 14)

    def test_every_table_has_a_view_in_the_migration(self):
        from ai.tests.test_twin import view_columns

        views = view_columns()
        for t in SN.TABLES:
            self.assertIn(t.name, views)
            if t.since:
                self.assertIn(t.since, views[t.name], f"{t.name}.{t.since}")
            for k in t.key:
                self.assertIn(k, views[t.name], f"{t.name} key {k}")

    def test_psql_source_builds_a_read_only_copy(self):
        src = SN.PsqlSource(psql_cmd="psql -d x")
        seen = {}
        src._run = lambda sql: seen.setdefault("sql", sql) and b"id,code\ns1,RC01\n"
        df = src.fetch("stores", "updated_at", ts("2026-01-01"), ts("2026-02-01"))
        self.assertEqual(list(df["code"]), ["RC01"])
        self.assertIn("begin isolation level repeatable read read only", seen["sql"])
        self.assertIn("from analytics.stores where updated_at >= '2026-01-01T00:00:00+00:00'::timestamptz and updated_at < ", seen["sql"])


if __name__ == "__main__":
    unittest.main()
