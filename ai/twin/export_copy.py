"""The twin's tables as the test system's table files: ration-test loads them with
`node test-system/run.mjs testset load --twin <out>` (testset/twin.mjs) and scores them with
`testset score --twin`.

ration-test's Test Set 1 writes one file per table in PostgreSQL's COPY text format (tab between
columns, \\N for null) with a tables.json list, and an answer key of planted incidents
(testset/out.mjs, testset/load.mjs, answer-key.json). This writes a twin in the same shapes:

    <out>/<table>.tsv         COPY text, columns as in tables.json (twin_days: the twin's calendar)
    <out>/tables.json         [{name, columns, rows}]
    <out>/answer-key.json     the planted truths as answer-key entries: {id, title, what, expect, value,
                              kind, tolerance, area, product, product_slug, measured_in_test_system}
    <out>/twin.json           the twin's size, seed, window and counts (the test system shows them)

Only the twin's columns are written (the analytics views' columns: no names, phones or addresses).
The test system's mapping step adds the live tables' remaining columns: made-up people with
made-up phone numbers, the real catalogue's product ids by slug, its stores, profiles rows
(ai/README.md, "Feeding the test system").
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

import pandas as pd

from ai.common import tables as T
from ai.twin import sim
from ai.twin import truths as TR


def _esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n").replace("\r", "\\r")


def cell(v) -> str:
    """One value as COPY text (as ration-test's out.mjs cell())."""
    if v is None or (isinstance(v, float) and math.isnan(v)) or v is pd.NaT:
        return "\\N"
    if isinstance(v, bool):
        return "t" if v else "f"
    if isinstance(v, pd.Timestamp):
        return v.isoformat()
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
        return str(int(v))
    if isinstance(v, (dict, list)):
        return _esc(json.dumps(v, ensure_ascii=False))
    return _esc(str(v))


def export(folder: Path | str, out: Path | str) -> list[dict]:
    folder, out = Path(folder), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    info = []
    for name, cols in sim.TABLES.items():
        df = T.read_table(folder, name)
        if df.empty:
            continue
        df = df.astype(object).where(df.notna(), None)
        with open(out / f"{name}.tsv", "w", encoding="utf-8") as f:
            for row in df[cols].itertuples(index=False):
                f.write("\t".join(cell(v) for v in row) + "\n")
        info.append({"name": name, "columns": cols, "rows": int(len(df))})
    (out / "tables.json").write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    slugs = {}
    products = T.read_table(folder, "products")
    if not products.empty:
        slugs = dict(zip(products["id"], products["slug"]))
    key = [{"id": t["id"], "title": title(t["statement"]), "from": None, "to": None, "stores": None, "product": t.get("product_id"),
            "product_slug": slugs.get(t.get("product_id")), "supplier": None, "area": t["area"], "kind": t["kind"], "tolerance": t["tolerance"],
            "what": t["statement"], "expect": f"A model scores {t['kind']} against {t['id']} within {t['tolerance']} (ai/twin/truths.py)", "value": t["value"],
            "measured_in_test_system": t["id"] in MEASURED}
           for t in TR.load(folder).values()]
    (out / "answer-key.json").write_text(json.dumps(key, indent=1, default=str) + "\n", encoding="utf-8")
    summary = T.read_json(folder / "summary.json") or {}
    days = T.read_table(folder, "twin_days")
    meta = {"format": 1, "twin": summary.get("twin"), "counts": {k: v for k, v in summary.items() if k != "twin"},
            "first_day": str(days["day"].min()) if not days.empty else None, "last_day": str(days["day"].max()) if not days.empty else None,
            "tables": {t["name"]: t["rows"] for t in info}}
    (out / "twin.json").write_text(json.dumps(meta, indent=1, default=str) + "\n", encoding="utf-8")
    return info


# The truths ration-test's `testset score --twin` measures from the loaded database (testset/twin.mjs,
# twinScore): from the Console's reports' own definitions and the orders, stock and buying tables.
MEASURED = {"demand.milk_salary_day_lift", "demand.weekday_index", "demand.rain_order_lift", "supply.on_time_rate", "supply.fill_rate",
            "supply.oil_cost_trend", "service.acceptance"}


def title(statement: str) -> str:
    """The first sentence: a full stop, a space and a capital end it (1.6 and "Sunday .. 6" stay whole)."""
    first = re.split(r"(?<=[^.])\.\s+(?=[A-Z])", statement, maxsplit=1)[0]
    return first[:-1] if first.endswith(".") else first
