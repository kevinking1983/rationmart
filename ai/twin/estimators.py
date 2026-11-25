"""Simple estimators that recover each planted truth from the twin's tables.

They prove the truths are in the data (a test runs them on the CI twin), and they are the
baseline every later model must beat on the planted-truth score. Each reads only the observable
tables (the ones the analytics store has for the real business) plus, where noted, the twin's
calendar (twin_days: the weather feed a real system would buy) or the hidden segment that defines
the truth being checked.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T
from ai.twin import truths as TR
from ai.twin import world as W

IST = pd.Timedelta(hours=5, minutes=30)


def ist_day(ts: pd.Series) -> pd.Series:
    return (ts + IST).dt.tz_localize(None).dt.normalize()


class Data:
    """The tables an estimator needs, read once."""

    def __init__(self, folder: Path | str):
        self.folder = Path(folder)
        self._cache: dict = {}

    def __getitem__(self, name: str) -> pd.DataFrame:
        if name not in self._cache:
            root = self.folder / "truth" if name.startswith("truth/") else self.folder
            self._cache[name] = T.read_table(root, name.split("/")[-1])
        return self._cache[name]

    def product_id(self, slug: str) -> str:
        p = self["products"]
        return str(p.loc[p["slug"] == slug, "id"].iloc[0])

    def daily_orders(self) -> pd.DataFrame:
        if "_daily" not in self._cache:
            o = self["orders"]
            o = o[o["status"] != "cancelled"]
            d = ist_day(o["created_at"]).value_counts().sort_index().rename("orders").to_frame()
            d.index.name = "day"
            days = self["twin_days"].copy()
            if len(days):
                days["day"] = pd.to_datetime(days["day"])
                d = d.join(days.set_index("day")[["dow", "salary_day", "festival", "rain", "heat"]], how="left")
                d["festival"] = d["festival"].fillna("").astype(str)
            self._cache["_daily"] = d
        return self._cache["_daily"]

    def wanted_by_day(self, product_id: str) -> pd.DataFrame:
        """Units of one product wanted per day: sold, plus what people looked for while it was out."""
        items = self["order_items"]
        items = items[items["product_id"] == product_id].merge(self["orders"][["id", "created_at", "status"]], left_on="order_id", right_on="id")
        items = items[items["status"] != "cancelled"]
        sold = items.groupby(ist_day(items["created_at"]))["quantity"].sum()
        ev = self["analytics_events"]
        ev = ev[(ev["product_id"] == product_id) & (ev["event"] == "product_view") & (ev["available"] == 0)]
        unmet = ev.groupby(ist_day(ev["created_at"]))["quantity"].sum()
        price = items.groupby(ist_day(items["created_at"]))["unit_price"].median()
        out = pd.DataFrame({"sold": sold, "unmet": unmet, "price": price}).fillna({"sold": 0, "unmet": 0})
        out["wanted"] = out["sold"] + out["unmet"]
        out.index.name = "day"
        return out


def milk_salary_day_lift(D: Data) -> float:
    w = D.wanted_by_day(D.product_id(W.MILK)).join(D.daily_orders()["orders"], how="inner")
    per_order = w["wanted"] / w["orders"]
    salary = pd.Series(w.index.day.isin(W.SALARY_DAYS), index=w.index)
    return float(per_order[salary].mean() / per_order[~salary].mean() - 1)


def atta_elasticity(D: Data) -> float:
    """Log-log regression of atta wanted per order on its price (days it was offered at all)."""
    w = D.wanted_by_day(D.product_id(W.ATTA)).join(D.daily_orders()[["orders", "festival"]], how="inner")
    w = w[(w["wanted"] > 0) & w["price"].notna() & (w["festival"] == "")]
    y = np.log(w["wanted"] / w["orders"])
    x = np.log(w["price"] / w["price"].median())
    X = np.column_stack([np.ones(len(x)), x])
    beta, *_ = np.linalg.lstsq(X, y.to_numpy(), rcond=None)
    return float(beta[1])


def _calendar_fit(D: Data) -> dict:
    """log(orders) on weekday, rain, festival days and a trend: the calendar effects at once."""
    d = D.daily_orders().copy()
    d = d[d["orders"] > 0]
    t = np.arange(len(d)) / max(1, len(d))
    cols = [np.ones(len(d)), t, t**2]
    names = ["const", "t", "t2"]
    for k in range(1, 7):
        cols.append((d["dow"] == k).astype(float).to_numpy())
        names.append(f"dow{k}")
    cols.append(d["rain"].astype(float).to_numpy())
    names.append("rain")
    fest = d["festival"].astype(str)
    for name in sorted(set(fest) - {""}):
        cols.append((fest == name).astype(float).to_numpy())
        names.append(f"fest:{name}")
    X = np.column_stack(cols)
    beta, *_ = np.linalg.lstsq(X, np.log(d["orders"].to_numpy()), rcond=None)
    return dict(zip(names, beta))


def weekday_index(D: Data) -> dict:
    b = _calendar_fit(D)
    raw = np.exp([0.0] + [b[f"dow{k}"] for k in range(1, 7)])
    idx = raw / raw.mean()
    return {str(i): float(v) for i, v in enumerate(idx)}


def diwali_lift(D: Data):
    b = _calendar_fit(D)
    return float(np.exp(b["fest:Diwali"])) if "fest:Diwali" in b else None


def rain_order_lift(D: Data) -> float:
    return float(np.exp(_calendar_fit(D)["rain"]))


def heat_icecream_lift(D: Data):
    d = D.daily_orders()
    w = D.wanted_by_day(D.product_id(W.ICE_CREAM)).join(d[["orders", "heat", "rain", "festival"]], how="right").fillna({"wanted": 0})
    w = w[w.index.month.isin(W.HEAT_MONTHS) & (w["festival"] == "")]
    if w["heat"].sum() < 5:
        return None
    per = w["wanted"] / w["orders"]
    return float(per[w["heat"].astype(bool)].mean() / per[~w["heat"].astype(bool)].mean())


def _legs(D: Data) -> pd.DataFrame:
    if "_legs" not in D._cache:
        ev = D["order_events"]
        pick = ev[ev["status"] == "picked_up"][["order_id", "created_at", "actor_id"]].rename(columns={"created_at": "picked", "actor_id": "rider"})
        done = ev[ev["status"] == "delivered"][["order_id", "created_at"]].rename(columns={"created_at": "delivered"})
        legs = pick.merge(done, on="order_id")
        legs["minutes"] = (legs["delivered"] - legs["picked"]).dt.total_seconds() / 60
        legs["day"] = ist_day(legs["picked"])
        days = D["twin_days"].copy()
        days["day"] = pd.to_datetime(days["day"])
        D._cache["_legs"] = legs.merge(days[["day", "rain"]], on="day", how="left")
    return D._cache["_legs"]


def rain_travel_slowdown(D: Data) -> float:
    legs = _legs(D)
    rain = legs["rain"].astype(bool)
    return float(legs.loc[rain, "minutes"].median() / legs.loc[~rain, "minutes"].median())


def rider_minutes_per_km(D: Data) -> dict:
    legs = _legs(D)
    legs = legs[~legs["rain"].astype(bool)]
    return {k: float(v) for k, v in legs.groupby("rider")["minutes"].median().items()}


def packer_items_per_minute(D: Data) -> dict:
    """Items an order holds over the minutes from accepted to ready, per packer (the median order)."""
    ev = D["order_events"]
    acc = ev[ev["status"] == "accepted"][["order_id", "created_at"]].rename(columns={"created_at": "accepted"})
    ready = ev[ev["status"] == "ready"][["order_id", "created_at", "actor_id"]].rename(columns={"created_at": "ready"})
    items = D["order_items"].groupby("order_id")["quantity"].sum().rename("items")
    p = acc.merge(ready, on="order_id").join(items, on="order_id")
    p["minutes"] = (p["ready"] - p["accepted"]).dt.total_seconds() / 60
    p = p[p["minutes"] > 0]
    return {k: float(v) for k, v in (p["items"] / p["minutes"]).groupby(p["actor_id"]).median().items()}


def packer_error_rate(D: Data) -> dict:
    ev = D["order_events"]
    packed = ev[ev["status"] == "ready"][["order_id", "actor_id"]]
    tickets = D["support_tickets"]
    missing = set(tickets.loc[tickets["category"] == "missing_item", "order_id"])
    packed = packed.assign(missing=packed["order_id"].isin(missing))
    return {k: float(v) for k, v in packed.groupby("actor_id")["missing"].mean().items()}


def late_churn(D: Data, punctual: bool = True, window_days: int = 30):
    """Share of (punctual) customers with a second late delivery who never ordered again.

    Uses the hidden segment flag only to say which customers the truth is about."""
    o = D["orders"]
    o = o[o["status"] == "delivered"].sort_values("created_at")
    o = o.assign(late=o["delivered_at"] > o["promised_at"])
    o["lates"] = o.groupby("user_id")["late"].cumsum()
    second = o[(o["late"]) & (o["lates"] == 2)][["user_id", "created_at"]].rename(columns={"created_at": "second_late"})
    end = o["created_at"].max()
    second = second[second["second_late"] < end - pd.Timedelta(days=window_days)]
    cust = D["truth/customers"][["id", "punctual"]]
    cust = cust.assign(punctual=cust["punctual"].astype(str).str.lower().isin(["true", "1"]))
    second = second.merge(cust, left_on="user_id", right_on="id")
    second = second[second["punctual"] == punctual]
    if len(second) < 10:
        return None
    last = o.groupby("user_id")["created_at"].max()
    gone = second.apply(lambda r: last[r["user_id"]] <= r["second_late"], axis=1)
    return float(gone.mean())


def segment_churn_month(D: Data) -> dict:
    o = D["orders"]
    o = o[o["status"] == "delivered"]
    end = o["created_at"].max()
    first = o.groupby("user_id")["created_at"].min()
    last = o.groupby("user_id")["created_at"].max()
    cust = D["truth/customers"][["id", "segment"]].set_index("id")
    df = pd.DataFrame({"first": first, "last": last}).join(cust)
    df["gone"] = df["last"] < end - pd.Timedelta(days=60)
    months = ((df["last"].where(df["gone"], end) - df["first"]).dt.total_seconds() / 86400 / 30.44).clip(lower=0.5)
    g = df.assign(months=months).groupby("segment")
    return {k: float(v) for k, v in (g["gone"].sum() / g["months"].sum()).items()}


def _supply(D: Data) -> pd.DataFrame:
    po = D["purchase_orders"][["id", "supplier_id"]]
    return po


def on_time_rate(D: Data) -> dict:
    rec = D["purchase_receipts"].merge(_supply(D), left_on="purchase_order_id", right_on="id")
    return {k: float(v) for k, v in (rec["days_late"] <= 0).groupby(rec["supplier_id"]).mean().items()}


def fill_rate(D: Data) -> dict:
    lines = D["purchase_order_lines"].merge(_supply(D), left_on="purchase_order_id", right_on="id")
    rec = set(D["purchase_receipts"]["purchase_order_id"])
    lines = lines[lines["purchase_order_id"].isin(rec)]
    full = lines["quantity_received"] >= lines["quantity_ordered"]
    return {k: float(v) for k, v in full.groupby(lines["supplier_id"]).mean().items()}


def oil_cost_trend(D: Data) -> float:
    h = D["supplier_price_history"]
    h = h[h["product_id"] == D.product_id(W.OIL)].sort_values("recorded_at")
    months = (h["recorded_at"] - h["recorded_at"].min()).dt.total_seconds() / 86400 / 30.44
    slope = np.polyfit(months, np.log(h["unit_price"].astype(float)), 1)[0]
    return float(np.exp(slope) - 1)


def acceptance(D: Data) -> dict:
    r = D["ai_recommendations"]
    r = r[r["status"].isin(["accepted", "edited", "rejected"])]
    shares = r.groupby("feature")["status"].value_counts(normalize=True)
    return {f: {s: float(shares[f].get(s, 0.0)) for s in ("accepted", "edited", "rejected")} for f in shares.index.get_level_values(0).unique()}


ESTIMATORS = {
    "demand.milk_salary_day_lift": milk_salary_day_lift,
    "pricing.atta_elasticity": atta_elasticity,
    "demand.weekday_index": weekday_index,
    "demand.diwali_lift": diwali_lift,
    "demand.rain_order_lift": rain_order_lift,
    "demand.heat_icecream_lift": heat_icecream_lift,
    "ops.rain_travel_slowdown": rain_travel_slowdown,
    "ops.rider_minutes_per_km": rider_minutes_per_km,
    "ops.packer_items_per_minute": packer_items_per_minute,
    "ops.packer_error_rate": packer_error_rate,
    "customers.late_churn": late_churn,
    "customers.segment_churn_month": segment_churn_month,
    "supply.on_time_rate": on_time_rate,
    "supply.fill_rate": fill_rate,
    "supply.oil_cost_trend": oil_cost_trend,
    "service.acceptance": acceptance,
}


def recover(folder: Path | str, only: list[str] | None = None) -> dict:
    """Every truth: the estimate and its score. A truth the window cannot show (no Diwali, no heat) is 'not in this run'."""
    D = Data(folder)
    truths = TR.load(folder)
    out = {}
    for tid, fn in ESTIMATORS.items():
        if only and tid not in only:
            continue
        est = fn(D)
        res = TR.score(truths[tid], est) if est is not None else {"passed": None, "score": None, "note": "not in this run"}
        out[tid] = {"estimate": est, **res}
    return out
