"""The twin's tables as the test system's table files (the interface for ration-test, not used by it yet).

ration-test's Test Set 1 writes one file per table in PostgreSQL's COPY text format (tab between
columns, \\N for null) with a tables.json list, and an answer key of planted incidents
(testset/out.mjs, testset/load.mjs, answer-key.json). This writes a twin in the same shapes:

    <out>/<table>.tsv         COPY text, columns as in tables.json
    <out>/tables.json         [{name, columns, rows}]
    <out>/answer-key.json     the planted truths as answer-key entries {id, title, what, expect, ...}

Only the twin's columns are written (the analytics views' columns: no names, phones or addresses).
To load a twin into a test system, ration-test's load.mjs needs a mapping step that adds the live
tables' remaining columns (made-up people and addresses as Test Set 1 makes them, the real
catalogue's product ids by slug); see ai/README.md, "Feeding the test system".
"""

from __future__ import annotations

import json
import math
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
    key = [{"id": t["id"], "title": t["statement"].split(".")[0], "from": None, "to": None, "stores": None, "product": t.get("product_id"), "supplier": None,
            "what": t["statement"], "expect": f"A model scores {t['kind']} against {t['id']} within {t['tolerance']} (ai/twin/truths.py)", "value": t["value"]}
           for t in TR.load(folder).values()]
    (out / "answer-key.json").write_text(json.dumps(key, indent=1, default=str) + "\n", encoding="utf-8")
    return info
