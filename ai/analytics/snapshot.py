"""Nightly snapshots of the live database into the analytics store, without slowing it down.

    python3 -m ai.analytics.snapshot                       off-peak only (01:00 to 05:30 by default)
    python3 -m ai.analytics.snapshot --any-time            a manual run outside the window
    python3 -m ai.analytics.snapshot --exclude-orders FILE leave out these order ids (Console 2's own and pushed orders)
    python3 -m ai.analytics.snapshot --status

How it stays light: it connects as ration_analytics (migration 0091: the `analytics` views only,
read-only, statement and idle limits, two connections at most), reads each big table in date
slices (30 days by default) with a pause between them, waits while other queries are running
(analytics.active_queries), and after the first night copies only what changed since the last
snapshot (each table's own time column, an hour of overlap). Each slice is one read-only
repeatable-read COPY, streamed to a file.

Where it goes (RATION_AI_HOME, default ~/ration-ai):
    analytics/current/<table>/part-*.parquet       every row, as of the last snapshot (the models read this)
    analytics/snapshots/<date>/<table>/...         what that night brought (kept 14 nights)
    analytics/snapshots/<date>/manifest.json       rows, slices, seconds, watermarks
    analytics/state.json                           each table's watermark

The connection: RATION_ANALYTICS_DSN (postgresql://ration_analytics:<password>@127.0.0.1:54322/postgres,
kept outside the repository) or --psql "docker exec -i <db container> psql -U ration_analytics -d postgres".
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import os
import shlex
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

from ai.common import tables as T


@dataclass(frozen=True)
class Table:
    name: str
    key: tuple  # the row's identity, for merging changes
    since: str | None = None  # the column that moves when a row is added or changed; None: copied whole each night


TABLES = [
    Table("stores", ("id",)), Table("categories", ("id",)), Table("products", ("id",)), Table("inventory", ("store_id", "product_id")),
    Table("customers", ("id",)), Table("staff", ("id", "role", "store_id")), Table("suppliers", ("id",)), Table("supplier_products", ("supplier_id", "product_id")),
    Table("stock_outages", ("id",)), Table("stock_batches", ("id",)), Table("ai_features", ("key",)), Table("demand_forecasts", ("store_id", "product_id")),
    Table("delivery_time_estimates", ("store_id", "hour")),
    Table("orders", ("id",), "updated_at"), Table("order_items", ("id",), "order_updated_at"), Table("order_events", ("id",), "created_at"),
    Table("payments", ("id",), "updated_at"), Table("refunds", ("id",), "updated_at"), Table("stock_movements", ("id",), "created_at"),
    Table("analytics_events", ("id",), "created_at"), Table("support_tickets", ("id",), "updated_at"), Table("order_ratings", ("order_id",), "updated_at"),
    Table("purchase_orders", ("id",), "updated_at"), Table("purchase_order_lines", ("id",), "po_updated_at"), Table("purchase_receipts", ("id",), "received_at"),
    Table("supplier_price_history", ("id",), "recorded_at"), Table("ai_recommendations", ("id",), "changed_at"), Table("failed_deliveries", ("order_id",), "failed_at"),
    Table("demand_forecast_days", ("store_id", "product_id", "day"), "made_at"),
]
ORDER_KEYED = {"orders": "id", "order_items": "order_id", "order_events": "order_id", "payments": "order_id", "support_tickets": "order_id",
               "order_ratings": "order_id", "failed_deliveries": "order_id"}
OVERLAP = pd.Timedelta(hours=1)


@dataclass
class Settings:
    window: str = "01:00-05:30"  # India time on the PC's clock
    slice_days: int = 30
    pause_seconds: float = 2.0
    busy_queries: int = 6  # wait while more queries than this are running
    busy_wait_seconds: float = 30.0
    keep_nights: int = 14


class PsqlSource:
    """Reads views through psql (no database driver needed): one read-only COPY per slice."""

    def __init__(self, dsn: str | None = None, psql_cmd: str | None = None):
        if psql_cmd:
            self.cmd = shlex.split(psql_cmd)
        elif dsn:
            self.cmd = ["psql", dsn]
        else:
            raise SystemExit("Set RATION_ANALYTICS_DSN or pass --psql (ai/README.md, One-time steps)")
        self.cmd += ["-X", "-q", "-v", "ON_ERROR_STOP=1"]

    def _run(self, sql: str) -> bytes:
        res = subprocess.run(self.cmd, input=sql.encode(), capture_output=True, timeout=3600)
        if res.returncode != 0:
            raise RuntimeError(f"psql failed: {res.stderr.decode(errors='replace')[-500:]}")
        return res.stdout

    def fetch(self, view: str, since: str | None = None, lo=None, hi=None) -> pd.DataFrame:
        where = ""
        if since and lo is not None:
            where = f" where {since} >= '{pd.Timestamp(lo).isoformat()}'::timestamptz"
        if since and hi is not None:
            where += (" and" if where else " where") + f" {since} < '{pd.Timestamp(hi).isoformat()}'::timestamptz"
        sql = ("set application_name = 'ration-analytics';\n"
               "begin isolation level repeatable read read only;\n"
               f"copy (select * from analytics.{view}{where}) to stdout with (format csv, header);\n"
               "commit;\n")
        out = self._run(sql)
        if not out.strip():
            return pd.DataFrame()
        return pd.read_csv(io.BytesIO(out), low_memory=False)

    def bounds(self, view: str, since: str):
        out = self._run(f"copy (select min({since}), max({since}) from analytics.{view}) to stdout with (format csv);\n").decode().strip()
        lo, hi = (out.split(",") + [""])[:2]
        return (pd.Timestamp(lo) if lo else None), (pd.Timestamp(hi) if hi else None)

    def active_queries(self) -> int | None:
        out = self._run("copy (select analytics.active_queries()) to stdout;\n").decode().strip()
        return int(out) if out.isdigit() else None


def in_window(window: str, now: dt.datetime) -> bool:
    a, b = window.split("-")
    start = dt.time.fromisoformat(a)
    end = dt.time.fromisoformat(b)
    t = now.time()
    return start <= t < end if start <= end else (t >= start or t < end)


def _merge(current: pd.DataFrame, delta: pd.DataFrame, key: tuple) -> pd.DataFrame:
    if current.empty:
        return delta.drop_duplicates(list(key), keep="last")
    both = pd.concat([current, delta], ignore_index=True)
    k = list(key)
    both[k] = both[k].astype(str)
    return both.drop_duplicates(k, keep="last").reset_index(drop=True)


def _exclude(df: pd.DataFrame, table: str, excluded: set) -> pd.DataFrame:
    col = ORDER_KEYED.get(table)
    if not excluded or not col or col not in df.columns or df.empty:
        return df
    return df[~df[col].astype(str).isin(excluded)]


class Snapshot:
    def __init__(self, source, home: Path | str | None = None, settings: Settings | None = None, clock=dt.datetime.now, sleep=time.sleep, log=print):
        self.source = source
        self.root = (Path(home) if home else T.ai_home()) / "analytics"
        self.s = settings or Settings()
        self.clock, self.sleep, self.log = clock, sleep, log

    def _wait_if_busy(self) -> None:
        for _ in range(20):
            n = self.source.active_queries()
            if n is None or n <= self.s.busy_queries:
                return
            self.log(f"  the database is busy ({n} queries running): waiting {self.s.busy_wait_seconds:.0f} s")
            self.sleep(self.s.busy_wait_seconds)

    def run(self, any_time: bool = False, exclude_orders: set | None = None, tables: list | None = None) -> dict:
        now = self.clock()
        if not any_time and not in_window(self.s.window, now):
            raise SystemExit(f"Outside the snapshot window {self.s.window} (it is {now:%H:%M}); use --any-time for a manual run.")
        state = T.read_json(self.root / "state.json", {"watermarks": {}})
        night = self.root / "snapshots" / now.strftime("%Y-%m-%d")
        manifest = {"started_at": now.isoformat(timespec="seconds"), "tables": {}}
        excluded = exclude_orders or set()
        for t in TABLES:
            if tables and t.name not in tables:
                continue
            t0 = time.time()
            self._wait_if_busy()
            slices = 0
            if t.since is None:
                delta = T.normalize(self.source.fetch(t.name))
                slices = 1
                current = delta
            else:
                wm = state["watermarks"].get(t.name)
                lo = pd.Timestamp(wm) - OVERLAP if wm else None
                if lo is None:
                    first, _ = self.source.bounds(t.name, t.since)
                    lo = first
                frames = []
                if lo is not None:
                    hi_all = pd.Timestamp.now(tz="UTC") + pd.Timedelta(days=1)
                    cur = pd.Timestamp(lo)
                    if cur.tzinfo is None:
                        cur = cur.tz_localize("UTC")
                    while cur <= hi_all:
                        nxt = cur + pd.Timedelta(days=self.s.slice_days)
                        self._wait_if_busy()
                        part = self.source.fetch(t.name, t.since, cur, nxt)
                        slices += 1
                        if not part.empty:
                            frames.append(part)
                        cur = nxt
                        if cur <= hi_all:
                            self.sleep(self.s.pause_seconds)
                delta = T.normalize(pd.concat(frames, ignore_index=True)) if frames else pd.DataFrame()
                if not delta.empty:
                    mx = pd.to_datetime(delta[t.since], utc=True, format="mixed").max()
                    state["watermarks"][t.name] = mx.isoformat()
                current = _merge(T.read_table(self.root / "current", t.name), delta, t.key) if not delta.empty else None
            delta = _exclude(delta, t.name, excluded)
            if not delta.empty:
                T.write_table(night, t.name, delta)
            if current is not None:
                T.write_table(self.root / "current", t.name, _exclude(current, t.name, excluded))
            manifest["tables"][t.name] = {"rows": int(len(delta)), "whole_table": t.since is None, "slices": slices, "seconds": round(time.time() - t0, 1),
                                          "watermark": state["watermarks"].get(t.name)}
            self.log(f"  {t.name:26} {len(delta):>9} rows {'(whole table)' if t.since is None else 'new or changed'}  {slices} slice(s)")
            T.write_json(self.root / "state.json", state)  # each table's watermark as soon as it is safe
        manifest["finished_at"] = self.clock().isoformat(timespec="seconds")
        manifest["excluded_orders"] = len(excluded)
        T.write_json(night / "manifest.json", manifest)
        self._prune()
        return manifest

    def _prune(self) -> None:
        nights = sorted(p for p in (self.root / "snapshots").iterdir() if p.is_dir()) if (self.root / "snapshots").exists() else []
        for old in nights[: max(0, len(nights) - self.s.keep_nights)]:
            shutil.rmtree(old)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m ai.analytics.snapshot", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--any-time", action="store_true")
    ap.add_argument("--psql", help='a psql command, e.g. "docker exec -i supabase_db_ration psql -U ration_analytics -d postgres"')
    ap.add_argument("--exclude-orders", help="a file of order ids (one per line) to leave out: Console 2's own and pushed orders")
    ap.add_argument("--window", default=Settings.window)
    ap.add_argument("--slice-days", type=int, default=Settings.slice_days)
    ap.add_argument("--pause", type=float, default=Settings.pause_seconds)
    ap.add_argument("--home")
    ap.add_argument("--status", action="store_true")
    a = ap.parse_args(argv)
    home = Path(a.home) if a.home else T.ai_home()
    if a.status:
        st = T.read_json(home / "analytics" / "state.json", {})
        for k, v in sorted((st.get("watermarks") or {}).items()):
            print(f"{k:26} up to {v}")
        return 0
    excluded = set()
    if a.exclude_orders:
        excluded = {line.strip() for line in Path(a.exclude_orders).read_text().splitlines() if line.strip()}
    src = PsqlSource(os.environ.get("RATION_ANALYTICS_DSN"), a.psql)
    snap = Snapshot(src, home, Settings(window=a.window, slice_days=a.slice_days, pause_seconds=a.pause))
    m = snap.run(any_time=a.any_time, exclude_orders=excluded)
    print(f"Snapshot done: {len(m['tables'])} tables, {sum(v['rows'] for v in m['tables'].values() if not v['whole_table'])} new or changed rows in the growing ones")
    return 0


if __name__ == "__main__":
    sys.exit(main())
