"""The service scorecard: per assistant (AI feature), how well it serves the people who use it.

The same definitions as the database's admin_ai_scorecard (migration 0091), so the Console and the
PC's workshop read the same numbers:

  suggestions          suggestions made in the period
  task_completion      share answered (not failed): the assistant did its part
  decided              share a person decided (accepted, edited or rejected)
  acceptance           of those decided, share accepted or edited (the person used it)
  accepted_unchanged   of those decided, share accepted as suggested
  ai_ms_median         the model's answer time (median, milliseconds)
  decide_min_median    a person's time from suggestion to decision (median, minutes)
  complaints           rejections with a note (the person said what was wrong), per 100 suggestions
  expired              share nobody decided within the days in Settings (marked Expired by the nightly job, 0196)

From the analytics store (ai_recommendations has `has_note`, not the note) or the twin.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T


def compute(recs: pd.DataFrame, features: pd.DataFrame | None = None, days: int | None = 30, now: pd.Timestamp | None = None) -> list[dict]:
    if recs.empty:
        return []
    if days:
        now = now if now is not None else recs["created_at"].max()
        recs = recs[recs["created_at"] > now - pd.Timedelta(days=days)]
    names = dict(zip(features["key"], features["name"])) if features is not None and not features.empty else {}
    out = []
    for f, g in recs.groupby("feature"):
        n = len(g)
        st = g["status"]
        decided = st.isin(["accepted", "edited", "rejected"])
        used = st.isin(["accepted", "edited"])
        wait = (g.loc[decided, "decided_at"] - g.loc[decided, "created_at"]).dt.total_seconds() / 60
        note = g["has_note"].astype(str).str.lower().isin(["true", "1", "t"]) if "has_note" in g else pd.Series(False, index=g.index)
        out.append({
            "feature": f, "name": names.get(f, f), "suggestions": int(n),
            "task_completion": round(float((st != "failed").mean()), 4),
            "decided": round(float(decided.mean()), 4),
            "acceptance": round(float(used.sum() / decided.sum()), 4) if decided.any() else None,
            "accepted_unchanged": round(float((st == "accepted").sum() / decided.sum()), 4) if decided.any() else None,
            "ai_ms_median": float(np.median(g["latency_ms"].dropna())) if g["latency_ms"].notna().any() else None,
            "decide_min_median": round(float(wait.median()), 2) if len(wait) else None,
            "complaints_per_100": round(100 * float((note & (st == "rejected")).sum()) / n, 2),
            "expired": round(float((st == "expired").mean()), 4),
        })
    return sorted(out, key=lambda r: -r["suggestions"])


def from_folder(folder: Path | str, days: int | None = 30) -> list[dict]:
    return compute(T.read_table(folder, "ai_recommendations"), T.read_table(folder, "ai_features"), days)


def to_markdown(rows: list[dict]) -> str:
    head = "| Assistant | Suggestions | Completed | Decided | Accepted or edited | Accepted as is | AI time | Person's time | Complaints /100 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n"

    def pct(v):
        return "-" if v is None else f"{100 * v:.0f}%"

    def secs(v):
        return "-" if v is None else f"{v / 1000:.1f} s"

    def mins(v):
        return "-" if v is None else f"{v:.1f} min"

    body = "".join(
        f"| {r['name']} | {r['suggestions']} | {pct(r['task_completion'])} | {pct(r['decided'])} | {pct(r['acceptance'])} | {pct(r['accepted_unchanged'])} | "
        f"{secs(r['ai_ms_median'])} | {mins(r['decide_min_median'])} | {r['complaints_per_100']} |\n"
        for r in rows)
    return head + body
