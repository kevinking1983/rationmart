"""Outcome tracking: what happened after people decided on AI suggestions (ai_recommendations).

For every feature: how many suggestions were accepted, edited, rejected or failed, and how often an
accepted one was carried out through the human path (`applied`). For purchase-order suggestions
(admin_reorder, production's ReorderPlan shape: orders[].store_id, orders[].lines[].product_id):
how often an item ran out at that location within 7 days of the decision, by decision. A suggestion
that was right should show fewer stock-outs when accepted than when rejected; the gap is the
measured value of the suggestion (and a check on it). Read-only: it reads the analytics store.
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from ai.common import tables as T

DECIDED = ("accepted", "edited", "rejected")


def _json(v):
    if isinstance(v, (dict, list)) or v is None:
        return v
    try:
        return json.loads(v)
    except (TypeError, ValueError):
        return None


def by_feature(recs: pd.DataFrame) -> dict:
    out = {}
    for f, g in recs.groupby("feature"):
        counts = g["status"].value_counts().to_dict()
        decided = sum(counts.get(s, 0) for s in DECIDED)
        accepted = counts.get("accepted", 0) + counts.get("edited", 0)
        applied = int(g["applied"].notna().sum()) if "applied" in g else 0
        out[f] = {"suggestions": int(len(g)), **{s: int(counts.get(s, 0)) for s in (*DECIDED, "failed", "pending", "expired")},
                  "acceptance": round(accepted / decided, 4) if decided else None,
                  "applied_share_of_accepted": round(applied / accepted, 4) if accepted else None}
    return out


def reorder_stockouts(recs: pd.DataFrame, outages: pd.DataFrame, days: int = 7) -> dict:
    """Share of suggested items that ran out within `days` after the decision, by decision."""
    rows = []
    for r in recs[(recs["feature"] == "admin_reorder") & recs["status"].isin(DECIDED)].itertuples(index=False):
        plan = _json(r.output) or {}
        for o in plan.get("orders", []):
            for line in o.get("lines", []):
                rows.append((r.status, str(o.get("store_id")), str(line.get("product_id")), r.decided_at))
    if not rows:
        return {}
    lines = pd.DataFrame(rows, columns=["status", "store_id", "product_id", "decided_at"])
    out = outages[["store_id", "product_id", "started_at", "ended_at"]].astype({"store_id": str, "product_id": str})
    m = lines.reset_index().merge(out, on=["store_id", "product_id"], how="left")
    end = m["decided_at"] + pd.Timedelta(days=days)
    hit = m["started_at"].notna() & (m["started_at"] <= end) & (m["ended_at"].isna() | (m["ended_at"] >= m["decided_at"]))
    per_line = hit.groupby(m["index"]).any()
    lines["ran_out"] = per_line.reindex(lines.index, fill_value=False).to_numpy()
    res = {}
    for s, g in lines.groupby("status"):
        res[s] = {"items": int(len(g)), "ran_out_within_days": days, "share_ran_out": round(float(g["ran_out"].mean()), 4)}
    return res


def track(folder: Path | str) -> dict:
    recs = T.read_table(folder, "ai_recommendations")
    if recs.empty:
        return {"features": {}, "reorder": {}}
    outages = T.read_table(folder, "stock_outages")
    return {"features": by_feature(recs), "reorder": reorder_stockouts(recs, outages) if not outages.empty else {}}
