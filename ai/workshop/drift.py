"""Drift checks: has the business moved away from what the models learned? Information only.

Population stability index (PSI) of the recent 28 days against the 56 days before them, for the
shapes the models depend on (items per order, order value, hour of ordering, minutes to deliver,
each store's share of orders), and the demand champion's error on the recent days against its
backtest. PSI under 0.1: steady; 0.1 to 0.25: watch; above 0.25: drifted (retrain, look at why).
Nothing is changed by a drift alert; it goes in the morning report for a person.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T

LEVELS = ((0.1, "steady"), (0.25, "watch"), (float("inf"), "drifted"))


def psi(reference, recent, bins: int = 10) -> float:
    ref = np.asarray(reference, dtype=float)
    rec = np.asarray(recent, dtype=float)
    ref, rec = ref[np.isfinite(ref)], rec[np.isfinite(rec)]
    if len(ref) < 20 or len(rec) < 20:
        return float("nan")
    edges = np.unique(np.quantile(ref, np.linspace(0, 1, bins + 1)))
    if len(edges) < 3:
        edges = np.unique(np.concatenate([edges, [ref.min() - 1, ref.max() + 1]]))
    edges[0], edges[-1] = -np.inf, np.inf
    a = np.histogram(ref, edges)[0] / len(ref)
    b = np.histogram(rec, edges)[0] / len(rec)
    a, b = np.clip(a, 1e-4, None), np.clip(b, 1e-4, None)
    return float(np.sum((b - a) * np.log(b / a)))


def categorical_psi(reference, recent) -> float:
    ref = pd.Series(reference).value_counts(normalize=True)
    rec = pd.Series(recent).value_counts(normalize=True)
    keys = ref.index.union(rec.index)
    a = np.clip(ref.reindex(keys, fill_value=0).to_numpy(), 1e-4, None)
    b = np.clip(rec.reindex(keys, fill_value=0).to_numpy(), 1e-4, None)
    return float(np.sum((b - a) * np.log(b / a)))


def level(value: float) -> str:
    if not np.isfinite(value):
        return "too little data"
    return next(name for limit, name in LEVELS if value < limit)


def check(folder: Path | str, recent_days: int = 28, reference_days: int = 56) -> list[dict]:
    orders = T.read_table(folder, "orders")
    orders = orders[orders["status"] == "delivered"]
    if orders.empty:
        return []
    end = orders["created_at"].max()
    rec_from = end - pd.Timedelta(days=recent_days)
    ref_from = rec_from - pd.Timedelta(days=reference_days)
    rec = orders[orders["created_at"] > rec_from]
    ref = orders[(orders["created_at"] > ref_from) & (orders["created_at"] <= rec_from)]
    items = T.read_table(folder, "order_items", ["order_id", "quantity"]).groupby("order_id")["quantity"].sum()
    hour = lambda o: ((o["created_at"] + pd.Timedelta(hours=5, minutes=30)).dt.hour)  # noqa: E731
    mins = lambda o: (o["delivered_at"] - o["created_at"]).dt.total_seconds() / 60  # noqa: E731
    out = [
        {"metric": "items per order", "psi": psi(items.reindex(ref["id"]).to_numpy(), items.reindex(rec["id"]).to_numpy())},
        {"metric": "order value", "psi": psi(ref["total"], rec["total"])},
        {"metric": "hour of ordering", "psi": categorical_psi(hour(ref), hour(rec))},
        {"metric": "minutes to deliver", "psi": psi(mins(ref), mins(rec))},
        {"metric": "orders by store", "psi": categorical_psi(ref["store_id"], rec["store_id"])},
    ]
    for r in out:
        r["psi"] = round(r["psi"], 4) if np.isfinite(r["psi"]) else None
        r["level"] = level(r["psi"] if r["psi"] is not None else float("nan"))
    return out


def error_drift(recent_wape: float | None, backtest_wape: float | None) -> dict:
    """The champion's recent error against its backtest: 1.25x is worth watching, 1.5x is drift."""
    if not recent_wape or not backtest_wape:
        return {"metric": "demand forecast error", "ratio": None, "level": "too little data"}
    ratio = recent_wape / backtest_wape
    return {"metric": "demand forecast error", "ratio": round(ratio, 3), "level": "steady" if ratio < 1.25 else ("watch" if ratio < 1.5 else "drifted")}
