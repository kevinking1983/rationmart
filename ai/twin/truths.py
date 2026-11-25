"""The planted truths: what really drives the twin's data, recorded beside it.

truths.json lists every truth with its value and how a model is scored against it; the hidden
agents (customers' segments and traits, riders' and packers' speeds and error rates, suppliers'
rates, products' elasticities and cost trends) go into truth/, which models must never read for
training: only scoring reads them.

Each truth: {id, area, statement, kind, value, tolerance}. kind says how an estimate is scored:
  scalar     a number; passes when |estimate - value| <= tolerance (absolute)
  ratio      a multiplier; passes when |estimate / value - 1| <= tolerance (relative)
  by_id      a number per agent; passes when the rank correlation with value >= tolerance
  shares     shares that add up to 1; passes when the largest difference <= tolerance
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T
from ai.twin import world as W


def build(tw) -> list[dict]:
    """The truths of a finished twin (tw: ai.twin.sim.Twin)."""
    from ai.twin.sim import _id

    weekday = np.array(W.WEEKDAY) / np.mean(W.WEEKDAY)
    seg_churn = {s.key: s.churn for s in W.SEGMENTS}
    return [
        {"id": "demand.milk_salary_day_lift", "area": "demand", "kind": "scalar", "value": W.MILK_SALARY_LIFT, "tolerance": 0.1,
         "statement": f"Milk ({W.MILK}) units wanted are {W.MILK_SALARY_LIFT:.0%} higher on salary days (days {', '.join(map(str, W.SALARY_DAYS))} of the month); nothing else changes on salary days.",
         "product_id": _id("product", W.MILK)},
        {"id": "pricing.atta_elasticity", "area": "pricing", "kind": "scalar", "value": -1.6, "tolerance": 0.35,
         "statement": f"Atta ({W.ATTA}) units wanted move with price as price^-1.6 (offers move its price every 14 days).",
         "product_id": _id("product", W.ATTA)},
        {"id": "demand.weekday_index", "area": "demand", "kind": "by_id", "value": {str(i): round(float(v), 4) for i, v in enumerate(weekday)}, "tolerance": 0.8,
         "statement": "Orders by weekday (0 Sunday .. 6 Saturday) against the average day: Sunday 1.2x, Monday to Wednesday about 0.9x."},
        {"id": "demand.diwali_lift", "area": "demand", "kind": "ratio", "value": 1.6, "tolerance": 0.25,
         "statement": "Diwali day has 1.6x the orders of a normal day of the same weekday (the 3 days before, 1.3x); sweets and dry fruits 4x."},
        {"id": "demand.rain_order_lift", "area": "demand", "kind": "ratio", "value": W.RAIN_ORDER_LIFT, "tolerance": 0.08,
         "statement": "Rainy days have 1.15x the orders."},
        {"id": "demand.heat_icecream_lift", "area": "demand", "kind": "ratio", "value": W.HEAT_LEAN["ice-creams-more"], "tolerance": 0.3,
         "statement": "On heat days (April, May) ice cream sells 3x and drinks 2x.", "product_id": _id("product", W.ICE_CREAM)},
        {"id": "ops.rain_travel_slowdown", "area": "operations", "kind": "ratio", "value": W.RAIN_TRAVEL_SLOWDOWN, "tolerance": 0.1,
         "statement": "Riders take 1.35x as long from pickup to the door when it rains."},
        {"id": "ops.rider_minutes_per_km", "area": "operations", "kind": "by_id", "value": {x["id"]: round(x["mpk"], 3) for x in tw.riders}, "tolerance": 0.7,
         "statement": "Each rider has their own minutes per km (2.6 to 5.4); the order of riders by speed is the truth."},
        {"id": "ops.packer_items_per_minute", "area": "operations", "kind": "by_id", "value": {x["id"]: round(x["speed"], 3) for x in tw.packers}, "tolerance": 0.7,
         "statement": "Each packer packs at their own speed (2.5 to 6 items a minute, after a fixed 0.8 minutes per order); the order of packers by speed is the truth."},
        {"id": "ops.packer_error_rate", "area": "operations", "kind": "by_id", "value": {x["id"]: x["error"] for x in tw.packers}, "tolerance": 0.5,
         "statement": "Each packer leaves an item out of a share of their orders (0.5 % to 4.5 %); 85 % of those customers raise a missing-item ticket."},
        {"id": "customers.late_churn", "area": "customers", "kind": "scalar", "value": W.LATE_CHURN_PROB, "tolerance": 0.15,
         "statement": f"A hidden segment ({W.PUNCTUAL_SHARE:.0%} of customers, truth/customers.csv 'punctual') leaves after its second late delivery with probability {W.LATE_CHURN_PROB}; other customers ignore lateness."},
        {"id": "customers.segment_churn_month", "area": "customers", "kind": "by_id", "value": seg_churn, "tolerance": 0.7,
         "statement": "Each segment's chance of leaving in a month, besides late deliveries."},
        {"id": "supply.on_time_rate", "area": "supply", "kind": "by_id", "value": {tw.sup_ids[k]: v["on_time"] for k, v in W.SUPPLIERS.items()}, "tolerance": 0.7,
         "statement": "Each supplier delivers on the expected day with this probability (else 1 to 3 days late)."},
        {"id": "supply.fill_rate", "area": "supply", "kind": "by_id", "value": {tw.sup_ids[k]: v["fill"] for k, v in W.SUPPLIERS.items()}, "tolerance": 0.6,
         "statement": "Each supplier delivers a line in full with this probability (else 50 to 90 % of it)."},
        {"id": "supply.oil_cost_trend", "area": "supply", "kind": "scalar", "value": W.OIL_TREND, "tolerance": 0.004,
         "statement": f"Sunflower oil ({W.OIL}) costs 1.5 % more each month.", "product_id": _id("product", W.OIL)},
        {"id": "service.acceptance", "area": "service", "kind": "shares",
         "value": {k: {"accepted": v["accept"], "edited": v["edit"], "rejected": v["reject"]} for k, v in W.AI_FEATURES.items()}, "tolerance": 0.06,
         "statement": "People accept, edit or reject each AI feature's suggestions at these rates."},
    ]


def write(tw, out: Path) -> None:
    out = Path(out)
    n = tw.n
    seg_keys = [s.key for s in W.SEGMENTS]
    from ai.twin.sim import _id, _ts
    import datetime as dt

    reasons = np.array(["", "base", "late_deliveries"])
    churned_at = [None if tw.c_churned[i] < 0 else _ts(tw.start + dt.timedelta(days=int(tw.c_churned[i])), 0) for i in range(n)]
    cust = pd.DataFrame({
        "id": [_id("customer", i) for i in range(n)],
        "segment": [seg_keys[s] for s in tw.c_seg[:n]],
        "home_store": [tw.store_ids[s] for s in tw.c_store[:n]],
        "orders_a_month": np.round(tw.c_rate[:n] * 30, 3),
        "loyalty": np.round(tw.c_loyal[:n], 3),
        "budget_paise": np.round(tw.c_budget[:n]).astype(np.int64),
        "price_sensitivity": np.round(tw.c_sens[:n], 3),
        "punctual": tw.c_punctual[:n],
        "late_deliveries": tw.c_lates[:n],
        "churned_at": churned_at,
        "churn_reason": reasons[tw.c_reason[:n]],
    })
    hidden = out / "truth"
    T.write_table(hidden, "customers", cust)
    T.write_table(hidden, "riders", pd.DataFrame([{"id": x["id"], "store_id": tw.store_ids[x["store"]], "minutes_per_km": x["mpk"]} for x in tw.riders]))
    T.write_table(hidden, "packers", pd.DataFrame([{"id": x["id"], "store_id": tw.store_ids[x["store"]], "items_per_minute": x["speed"], "error_rate": x["error"]} for x in tw.packers]))
    T.write_table(hidden, "suppliers", pd.DataFrame([{"id": tw.sup_ids[k], "key": k, **v} for k, v in W.SUPPLIERS.items()]))
    T.write_table(hidden, "products", pd.DataFrame([{"id": tw.prod_ids[i], "slug": p.slug, "elasticity": p.elasticity, "monthly_cost_trend": float(tw.cost_trend[i]),
                                                      "price_moves": p.varies} for i, p in enumerate(tw.products)]))
    T.write_json(out / "truths.json", {"twin": tw.config(), "truths": build(tw)})
    T.write_json(out / "summary.json", {"twin": tw.config(), **tw.summary(out)})


def load(folder: Path | str) -> dict:
    """truths.json as {id: truth}."""
    data = T.read_json(Path(folder) / "truths.json")
    if not data:
        raise FileNotFoundError(f"{folder}/truths.json is missing: build the twin first (python3 -m ai.twin.run)")
    return {t["id"]: t for t in data["truths"]}


def _spearman(a: list, b: list) -> float:
    if len(a) < 3:
        return float("nan")
    ra = pd.Series(a).rank().to_numpy()
    rb = pd.Series(b).rank().to_numpy()
    if ra.std() == 0 or rb.std() == 0:
        return 0.0
    return float(np.corrcoef(ra, rb)[0, 1])


def score(truth: dict, estimate) -> dict:
    """How well an estimate recovers a truth: {passed, error, score (0 to 100)}."""
    kind, value, tol = truth["kind"], truth["value"], truth["tolerance"]
    if estimate is None:
        return {"passed": False, "error": None, "score": 0.0, "note": "no estimate"}
    if kind == "scalar":
        err = abs(float(estimate) - float(value))
        return {"passed": err <= tol, "error": round(err, 4), "score": round(max(0.0, 100 * (1 - err / (2 * tol))), 1)}
    if kind == "ratio":
        err = abs(float(estimate) / float(value) - 1)
        return {"passed": err <= tol, "error": round(err, 4), "score": round(max(0.0, 100 * (1 - err / (2 * tol))), 1)}
    if kind == "by_id":
        keys = [k for k in value if k in estimate and estimate[k] is not None and np.isfinite(estimate[k])]
        rho = _spearman([value[k] for k in keys], [estimate[k] for k in keys])
        ok = np.isfinite(rho)
        return {"passed": bool(ok and rho >= tol), "error": None if not ok else round(1 - rho, 4), "score": round(max(0.0, 100 * rho), 1) if ok else 0.0,
                "matched": len(keys)}
    if kind == "shares":
        diffs = [abs(float(estimate.get(f, {}).get(k, 0)) - float(v)) for f, shares in value.items() for k, v in shares.items()]
        err = max(diffs) if diffs else 1.0
        return {"passed": err <= tol, "error": round(err, 4), "score": round(max(0.0, 100 * (1 - err / (2 * tol))), 1)}
    raise ValueError(f"unknown truth kind {kind}")
