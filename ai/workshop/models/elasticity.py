"""Price sensitivity (elasticity) models: how units wanted move with an item's price.

before_after_v1   production's method today (0059 report_price_sensitivity_core, simplified to the
                  chain's daily price): for each price change of 2 % or more, units a day over up
                  to 14 days before and after; elasticity = log(units ratio) / log(price ratio); the
                  median over an item's changes. The first champion.
loglog_v1         a regression of log(units wanted per order) on log(price) over every day, leaving
                  out festival days: uses all the days, and dividing by the day's orders removes
                  weekday, weather and growth.
Both only inform: prices change only through Inventory, by a person (CLAUDE.md).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T
from ai.twin import world as W

IST = pd.Timedelta(hours=5, minutes=30)


def daily_prices(folder: Path | str) -> pd.DataFrame:
    """Per day and product: median price, units wanted, the day's orders, a festival flag."""
    orders = T.read_table(folder, "orders", ["id", "status", "created_at"])
    orders = orders[~orders["status"].isin(["cancelled", "pending_payment", "refunded"])]
    orders["day"] = (orders["created_at"] + IST).dt.tz_localize(None).dt.normalize()
    per_day = orders.groupby("day").size().rename("orders")
    items = T.read_table(folder, "order_items", ["order_id", "product_id", "quantity", "unit_price"]).merge(orders[["id", "day"]], left_on="order_id", right_on="id")
    g = items.groupby(["product_id", "day"]).agg(units=("quantity", "sum"), price=("unit_price", "median")).reset_index()
    ev = T.read_table(folder, "analytics_events", ["created_at", "event", "product_id", "available", "quantity"])
    ev = ev[(ev["event"] == "product_view") & (ev["available"].fillna(1) <= 0) & ev["product_id"].notna()]
    ev["day"] = (ev["created_at"] + IST).dt.tz_localize(None).dt.normalize()
    unmet = ev.groupby(["product_id", "day"])["quantity"].sum().rename("unmet").reset_index()
    g = g.merge(unmet, on=["product_id", "day"], how="left").fillna({"unmet": 0})
    g["wanted"] = g["units"] + g["unmet"]
    g = g.merge(per_day, left_on="day", right_index=True)
    g["festival"] = [bool(W.festival_on(d.date())) for d in g["day"]]
    return g


def _varying(g: pd.DataFrame) -> list:
    spread = g.groupby("product_id")["price"].agg(lambda p: p.max() / max(p.min(), 1) - 1)
    return list(spread[spread >= 0.02].index)


class BeforeAfter:
    method = "before_after_v1"

    def fit(self, g: pd.DataFrame) -> dict:
        out = {}
        for pid in _varying(g):
            s = g[g["product_id"] == pid].sort_values("day").reset_index(drop=True)
            changes = []
            for i in range(1, len(s)):
                p0, p1 = s.loc[i - 1, "price"], s.loc[i, "price"]
                if abs(p1 / p0 - 1) < 0.02:
                    continue
                before = s.iloc[max(0, i - 14):i]
                after = s.iloc[i:i + 14]
                after = after[after["price"] == p1]
                before = before[before["price"] == p0]
                if len(before) < 3 or len(after) < 3 or before["wanted"].mean() <= 0 or after["wanted"].mean() <= 0:
                    continue
                changes.append(float(np.log(after["wanted"].mean() / before["wanted"].mean()) / np.log(p1 / p0)))
            if changes:
                out[str(pid)] = {"elasticity": float(np.median(changes)), "changes": len(changes), "ref_price": float(s["price"].median()),
                                 "per_order": float((s["wanted"] / s["orders"]).mean())}
        return {"products": out}


class LogLog(BeforeAfter):
    method = "loglog_v1"

    def fit(self, g: pd.DataFrame) -> dict:
        out = {}
        for pid in _varying(g):
            s = g[(g["product_id"] == pid) & ~g["festival"] & (g["wanted"] > 0)]
            if len(s) < 20:
                continue
            ref = float(s["price"].median())
            x = np.log(s["price"] / ref)
            y = np.log(s["wanted"] / s["orders"])
            X = np.column_stack([np.ones(len(x)), x])
            beta, *_ = np.linalg.lstsq(X, y.to_numpy(), rcond=None)
            out[str(pid)] = {"elasticity": float(beta[1]), "changes": int(s["price"].nunique()), "ref_price": ref,
                             "per_order": float(np.exp(beta[0]))}
        return {"products": out}


MODELS = {m.method: m for m in (BeforeAfter, LogLog)}


def predict(params: dict, rows: pd.DataFrame) -> np.ndarray:
    """Units wanted for rows (product_id, price, orders) from per-order demand at the reference price."""
    out = np.full(len(rows), np.nan)
    for i, r in enumerate(rows.itertuples(index=False)):
        p = params["products"].get(str(r.product_id))
        if p:
            out[i] = p["per_order"] * (r.price / p["ref_price"]) ** p["elasticity"] * r.orders
    return out


def backtest(model, g: pd.DataFrame, holdout_days: int = 28) -> dict:
    """Fit before the last `holdout_days`, predict those days' units from their prices (and orders)."""
    cut = g["day"].max() - pd.Timedelta(days=holdout_days)
    train, test = g[g["day"] <= cut], g[(g["day"] > cut) & ~g["festival"]]
    params = model.fit(train)
    test = test[test["product_id"].astype(str).isin(params["products"])]
    if test.empty:
        return {"wape": None, "backtest_score": None, "products": len(params["products"])}
    pred = predict(params, test[["product_id", "price", "orders"]])
    wape = float(np.abs(pred - test["wanted"].to_numpy()).sum() / test["wanted"].sum())
    return {"wape": round(wape, 4), "backtest_score": round(100 * (1 - wape), 2), "products": len(params["products"])}


def implied(params: dict, products: pd.DataFrame) -> dict:
    pid = products.loc[products["slug"] == W.ATTA, "id"]
    if pid.empty:
        return {}
    e = params["products"].get(str(pid.iloc[0]), {}).get("elasticity")
    return {"pricing.atta_elasticity": e} if e is not None else {}
