"""Demand forecasting models for the workshop, all on daily units wanted per location and item.

ses_dow_v1          the method production runs today (migration 0059 forecast_series), ported line
                    by line: day-of-week indices blended towards 1 while a weekday has fewer than 3
                    days, scaled to average 1; the level from the first 7 deseasonalised days, then
                    exponential smoothing (alpha 0.3). The first champion.
ses_dow_events_v1   the same plus the calendar known in advance: a salary-day factor (days 1 to 3)
                    and a factor per festival, per item, learned from history and shrunk towards 1
                    while seen on few days. Its salary factor for milk is its estimate of a planted truth.
naive_mean7         the last 7 days' mean (a deliberately weak challenger: it must never win).

"Units wanted" = units ordered plus units people looked for while the item was out (0059 counts
the same), so stock-outs do not teach the model that nobody wanted the item.
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T
from ai.twin import world as W

IST = pd.Timedelta(hours=5, minutes=30)


def _day(ts: pd.Series) -> pd.Series:
    return (ts + IST).dt.tz_localize(None).dt.normalize()


def load_series(folder: Path | str) -> pd.DataFrame:
    """Units wanted per day (rows) and series "store_id|product_id" (columns); every day present."""
    orders = T.read_table(folder, "orders", ["id", "store_id", "status", "created_at"])
    orders = orders[~orders["status"].isin(["cancelled", "pending_payment", "refunded"])]
    items = T.read_table(folder, "order_items", ["order_id", "product_id", "quantity"]).merge(orders, left_on="order_id", right_on="id")
    items["day"] = _day(items["created_at"])
    sold = items.groupby(["day", "store_id", "product_id"])["quantity"].sum()
    ev = T.read_table(folder, "analytics_events", ["created_at", "event", "store_id", "product_id", "available", "quantity"])
    ev = ev[(ev["event"] == "product_view") & (ev["available"].fillna(1) <= 0) & ev["product_id"].notna()]
    ev = ev.assign(day=_day(ev["created_at"]), quantity=ev["quantity"].fillna(1))
    unmet = ev.groupby(["day", "store_id", "product_id"])["quantity"].sum()
    wanted = sold.add(unmet, fill_value=0).rename("units").reset_index()
    wanted["series"] = wanted["store_id"].astype(str) + "|" + wanted["product_id"].astype(str)
    table = wanted.pivot_table(index="day", columns="series", values="units", aggfunc="sum").fillna(0.0)
    full = pd.date_range(table.index.min(), table.index.max(), freq="D")
    return table.reindex(full, fill_value=0.0).sort_index(axis=1)


# --------------------------------------------------------------------------------------------
# 0059's forecast_series, line by line
# --------------------------------------------------------------------------------------------
def forecast_series(values, dows, next_dows, alpha: float = 0.3):
    """values: units a day oldest first (None/NaN: the day does not count); dows: ISO weekdays (1 Mon .. 7 Sun)."""
    vsum = [0.0] * 8
    vcnt = [0] * 8
    idx = [1.0] * 8
    total, obs = 0.0, 0
    for v, w in zip(values, dows):
        if v is not None and not (isinstance(v, float) and np.isnan(v)):
            vsum[w] += v
            vcnt[w] += 1
            total += v
            obs += 1
    level = 0.0
    if obs > 0 and total > 0:
        mean = total / obs
        norm = 0.0
        for w in range(1, 8):
            if vcnt[w] > 0:
                idx[w] = ((vsum[w] / vcnt[w]) / mean * min(vcnt[w], 3) + max(0, 3 - vcnt[w])) / 3.0
            norm += idx[w]
        for w in range(1, 8):
            idx[w] = idx[w] * 7 / norm
        init, init_n = 0.0, 0
        for v, w in zip(values, dows):
            if init_n >= 7:
                break
            if v is not None and not np.isnan(v) and idx[w] > 0:
                init += v / idx[w]
                init_n += 1
        level = init / init_n if init_n else 0.0
        for v, w in zip(values, dows):
            if v is not None and not np.isnan(v) and idx[w] > 0:
                level = alpha * (v / idx[w]) + (1 - alpha) * level
    forecast = [round(max(0.0, level * idx[d]), 2) for d in next_dows]
    return round(level, 4), [round(x, 4) for x in idx[1:]], forecast


def _iso(days) -> list[int]:
    return [d.isoweekday() for d in days]


class SesDow:
    method = "ses_dow_v1"
    history = 56

    def fit(self, hist: pd.DataFrame) -> dict:
        hist = hist.iloc[-self.history:]
        dows = _iso(hist.index)
        out = {}
        for col in hist.columns:
            level, idx, _ = forecast_series(hist[col].to_list(), dows, [])
            out[col] = {"level": level, "dow_index": idx}
        return {"series": out}

    def predict(self, params: dict, days) -> pd.DataFrame:
        days = pd.DatetimeIndex(days)
        cols = list(params["series"])
        m = np.zeros((len(days), len(cols)))
        for j, c in enumerate(cols):
            p = params["series"][c]
            for i, d in enumerate(days):
                m[i, j] = max(0.0, p["level"] * p["dow_index"][d.isoweekday() - 1] * self.day_factor(params, c, d))
        return pd.DataFrame(m, index=days, columns=cols)

    def day_factor(self, params, col, day) -> float:
        return 1.0

    def implied(self, params: dict, products: pd.DataFrame | None = None) -> dict:
        """The model's own estimates of planted truths (by truth id)."""
        idx = np.array([p["dow_index"] for p in params["series"].values()])
        if not len(idx):
            return {}
        w = idx.mean(axis=0)  # ISO Monday..Sunday
        sunday_first = np.roll(w, 1)
        out = {"demand.weekday_index": {str(i): float(v) for i, v in enumerate(sunday_first / sunday_first.mean())}}
        out["demand.milk_salary_day_lift"] = self._milk_lift(params, products)
        return out

    def _milk_lift(self, params, products) -> float | None:
        return 0.0  # no salary-day effect in this model: its implied lift is none


def _events(day: dt.date) -> tuple[bool, str]:
    fest = W.festival_on(day)
    return day.day in W.SALARY_DAYS, (fest[0] if fest else "")


class SesDowEvents(SesDow):
    method = "ses_dow_events_v1"
    history = 112  # events are rare: look further back for them; the level still uses 56 days
    shrink = 4.0  # days of evidence for half weight

    def fit(self, hist: pd.DataFrame) -> dict:
        hist = hist.iloc[-self.history:]
        days = [d.date() for d in hist.index]
        ev = [_events(d) for d in days]
        salary = np.array([e[0] for e in ev])
        fest = np.array([e[1] for e in ev])
        # Baseline: the plain model on non-event days, then each event day's ratio to it.
        products = {}
        for col in hist.columns:
            v = hist[col].to_numpy(dtype=float)
            plain = np.where(salary | (fest != ""), np.nan, v)
            dows = _iso(hist.index)
            _, idx, _ = forecast_series(list(plain), dows, [])
            with np.errstate(divide="ignore", invalid="ignore"):  # a weekday that never sells has index 0
                base = pd.Series(np.where(np.isnan(plain), np.nan, plain / np.array([idx[d - 1] for d in dows]))).rolling(15, center=True, min_periods=3).mean()
            base = base.ffill().bfill().to_numpy() * np.array([idx[d - 1] for d in dows])
            with np.errstate(divide="ignore", invalid="ignore"):
                ratio = np.where(base > 0, v / np.maximum(base, 1e-9), np.nan)
            prod = col.split("|")[1]
            agg = products.setdefault(prod, {"salary": [], "fest": {}})
            agg["salary"].extend(ratio[salary & (fest == "")][np.isfinite(ratio[salary & (fest == "")])].tolist())
            for name in set(fest) - {""}:
                r = ratio[fest == name]
                agg["fest"].setdefault(name, []).extend(r[np.isfinite(r)].tolist())
        factors = {}
        for prod, agg in products.items():
            s = agg["salary"]
            n = len(s)
            sal = 1 + (np.mean(s) - 1) * n / (n + self.shrink) if n else 1.0
            fe = {}
            for name, r in agg["fest"].items():
                k = len(r)
                fe[name] = float(1 + (np.mean(r) - 1) * k / (k + self.shrink)) if k else 1.0
            factors[prod] = {"salary": float(sal), "festival": fe}
        # The level and weekday indices on the last 56 days, with event days deflated by their factors.
        recent = hist.iloc[-56:]
        rdays = [d.date() for d in recent.index]
        out = {}
        for col in recent.columns:
            f = factors[col.split("|")[1]]
            adj = []
            for d, v in zip(rdays, recent[col].to_list()):
                s, fe = _events(d)
                k = (f["salary"] if s else 1.0) * (f["festival"].get(fe, 1.0) if fe else 1.0)
                adj.append(v / k if k > 0 else v)
            level, idx, _ = forecast_series(adj, _iso(recent.index), [])
            out[col] = {"level": level, "dow_index": idx}
        return {"series": out, "factors": factors}

    def day_factor(self, params, col, day) -> float:
        f = params["factors"].get(col.split("|")[1])
        if not f:
            return 1.0
        s, fe = _events(day.date() if hasattr(day, "date") else day)
        return (f["salary"] if s else 1.0) * (f["festival"].get(fe, 1.0) if fe else 1.0)

    def _milk_lift(self, params, products) -> float | None:
        if products is None:
            return None
        pid = products.loc[products["slug"] == W.MILK, "id"]
        if pid.empty or str(pid.iloc[0]) not in params["factors"]:
            return None
        return params["factors"][str(pid.iloc[0])]["salary"] - 1


class Naive7(SesDow):
    method = "naive_mean7"

    def fit(self, hist: pd.DataFrame) -> dict:
        return {"series": {c: {"level": float(hist[c].iloc[-7:].mean()), "dow_index": [1.0] * 7} for c in hist.columns}}

    def implied(self, params, products=None) -> dict:
        return {"demand.weekday_index": {str(i): 1.0 for i in range(7)}, "demand.milk_salary_day_lift": 0.0}


MODELS = {m.method: m for m in (SesDow, SesDowEvents, Naive7)}


def backtest(model, wanted: pd.DataFrame, origins: int = 8, step: int = 7, horizon: int = 7) -> dict:
    """Rolling origins over the last origins x step days: fit on what came before, forecast `horizon` days.

    WAPE = sum |forecast - actual| / sum actual; bias = (sum forecast - sum actual) / sum actual."""
    n = len(wanted)
    errs, acts, fcs = 0.0, 0.0, 0.0
    apes = []
    windows = []
    for k in range(origins, 0, -1):
        cut = n - k * step
        if cut < model.history // 2 or cut + horizon > n:
            continue
        hist = wanted.iloc[:cut]
        fut = wanted.iloc[cut:cut + horizon]
        params = model.fit(hist)
        pred = model.predict(params, fut.index)[fut.columns]
        a, f = fut.to_numpy(), pred.to_numpy()
        e = float(np.abs(f - a).sum())
        errs += e
        acts += float(a.sum())
        fcs += float(f.sum())
        mask = a > 0
        apes.extend((np.abs(f[mask] - a[mask]) / a[mask]).tolist())
        windows.append({"from": str(fut.index[0].date()), "wape": round(e / max(a.sum(), 1e-9), 4)})
    if acts <= 0:
        return {"wape": None, "bias": None, "mape": None, "backtest_score": None, "windows": windows}
    wape = errs / acts
    return {"wape": round(wape, 4), "bias": round((fcs - acts) / acts, 4), "mape": round(float(np.mean(apes)), 4) if apes else None,
            "backtest_score": round(100 * (1 - wape), 2), "windows": windows}
