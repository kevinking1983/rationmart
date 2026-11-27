"""The agent-based digital twin of RATION: a seeded, reproducible simulation of the business.

Agents: customers (segment, tastes per department, monthly budget, price sensitivity, loyalty,
churn; a share are "punctual" and leave after two late deliveries), packers (speed, error rate),
riders (minutes per km), suppliers (lead time, on-time and fill rates, cost trends) and store
managers and support agents who accept, edit or reject AI suggestions at planted rates. The world
around them: weekdays, salary days, festivals, rain and heat, offers that move prices.

It writes the tables in the shapes of the analytics store (the `analytics` views of migration
0091, themselves the live tables' columns without personal data), so every model reads twin data
and real snapshots the same way, and records the PLANTED TRUTHS beside them (truths.json and the
hidden agents in truth/), so every model can be scored against what really drives the data.

Everything follows from (size, seed, start): the same three give byte-identical tables. A long run
saves its state every chunk (30 days; 10 for the big twins) and carries on from there when started again.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import pickle
import shutil
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from ai.common import tables as T
from ai.twin import world as W

IST = dt.timedelta(hours=5, minutes=30)
NS = uuid.UUID("7d0c8a52-2f1e-4b8e-9a43-0f3c2d6b1a91")


@dataclass(frozen=True)
class Size:
    name: str
    days: int
    stores: int
    customers: int
    riders: int  # per store
    packers: int  # per store
    start: str


SIZES = {
    # CI: seconds. Aug to Dec 2025: salary days, monsoon rain, Ganesh, Dussehra and Diwali.
    "ci": Size("ci", 150, 2, 1800, 5, 3, "2025-08-01"),
    # A year with every season (heat in April and May).
    "small": Size("small", 365, 4, 6000, 8, 4, "2025-06-01"),
    "medium": Size("medium", 730, 8, 25000, 14, 6, "2024-11-01"),
    # Overnight on the PC: three years, Test Set 1's scale of customers.
    "large": Size("large", 1096, 16, 60000, 20, 8, "2023-11-01"),
}

TABLES = {
    "stores": ["id", "code", "name", "kind", "is_open", "promised_minutes", "price_area", "lat", "lng", "created_at"],
    "products": ["id", "slug", "name", "department", "unit_label", "mrp", "price", "tax_rate", "is_veg", "is_active", "created_at"],
    "customers": ["id", "created_at", "is_business"],
    "staff": ["id", "role", "store_id", "created_at"],
    "orders": ["id", "order_number", "user_id", "store_id", "status", "payment_method", "subtotal", "discount", "delivery_fee", "handling_fee", "tip", "total",
               "coupon_code", "promised_at", "delivered_at", "cancelled_at", "cancel_reason", "rider_id", "created_at", "updated_at", "channel", "pincode", "is_b2b"],
    "order_items": ["id", "order_id", "product_id", "quantity", "unit_price", "mrp", "line_total", "gst_rate", "original_quantity", "change"],
    "order_events": ["id", "order_id", "status", "actor_id", "created_at"],
    "payments": ["id", "order_id", "provider", "method", "amount", "status", "created_at"],
    "refunds": ["id", "payment_id", "amount", "reason", "status", "created_at", "processed_at"],
    "stock_movements": ["id", "store_id", "product_id", "kind", "quantity", "quantity_after", "unit_cost", "reference", "actor_id", "created_at"],
    "stock_outages": ["id", "store_id", "product_id", "started_at", "ended_at"],
    "inventory": ["store_id", "product_id", "quantity", "reserved", "price_override", "listed", "updated_at"],
    "suppliers": ["id", "name", "lead_time_days", "payment_terms_days", "min_order_value", "is_active", "created_at"],
    "supplier_products": ["supplier_id", "product_id", "case_size", "min_order_qty", "last_price", "is_preferred"],
    "supplier_price_history": ["id", "supplier_id", "product_id", "unit_price", "previous_price", "purchase_order_id", "recorded_at"],
    "purchase_orders": ["id", "po_number", "supplier_id", "store_id", "status", "expected_at", "created_at", "sent_at", "closed_at"],
    "purchase_order_lines": ["id", "purchase_order_id", "product_id", "quantity_ordered", "unit_price", "quantity_received", "quantity_rejected"],
    "purchase_receipts": ["id", "purchase_order_id", "received_at", "days_late"],
    "analytics_events": ["id", "created_at", "user_id", "session_id", "app", "event", "section", "store_id", "product_id", "query", "results", "available", "quantity"],
    "support_tickets": ["id", "order_id", "user_id", "store_id", "category", "status", "priority", "source", "kind", "created_at", "first_response_at", "resolved_at", "rating"],
    "order_ratings": ["order_id", "user_id", "rating", "created_at"],
    "ai_features": ["key", "name", "mode", "route", "local_model"],
    "ai_recommendations": ["id", "feature", "subject_type", "subject_id", "requested_by", "output", "model", "service_version", "provider", "status", "latency_ms",
                           "input_tokens", "output_tokens", "cost_usd", "decided_by", "decided_at", "has_note", "applied", "applied_at", "created_at"],
    # The twin's own context (not a live table): the calendar and weather each day.
    "twin_days": ["day", "dow", "salary_day", "festival", "festival_lift", "rain", "heat"],
    # Each help request's refund and where it went, whole (migration 0093): back to the online payment
    # (it is then also a `refunds` row) or to the RATION wallet (the live system's support_refunds and
    # wallet lines, which the analytics views leave out; the test system loads them from here).
    "twin_refunds": ["ticket_id", "order_id", "payment_id", "amount", "destination", "refund_id", "created_at"],
}
CHUNK_DAYS = 30
DRAWS = 5  # candidate items per wanted item; each kept with probability multiplier / DRAWS
SERVICE_VERSION = "twin-1"


KIND_CODES = {k: i + 1 for i, k in enumerate(("order", "item", "event", "pay", "refund", "move", "po", "pol", "rec", "ticket", "ai", "customer"))}


def _id(kind: str, n) -> str:
    """A stable id. Rows the twin makes by the million get a fast counter-based UUID (kind, number);
    the few fixed things (stores, products, people at work) a name-based one."""
    code = KIND_CODES.get(kind)
    if code is not None and isinstance(n, (int, np.integer)):
        return f"{code:08x}-7a1e-4000-8000-{int(n):012x}"
    return str(uuid.uuid5(NS, f"{kind}:{n}"))


def _ts(day: dt.date, minutes: float) -> pd.Timestamp:
    """A moment: a day (India) and minutes after India midnight, in UTC."""
    return pd.Timestamp(dt.datetime.combine(day, dt.time()) - IST + dt.timedelta(minutes=float(minutes)), tz="UTC")


class Twin:
    def __init__(self, size: str | Size = "ci", seed: int = 1, start: str | None = None, days: int | None = None):
        self.size = SIZES[size] if isinstance(size, str) else size
        self.seed = int(seed)
        self.start = dt.date.fromisoformat(start or self.size.start)
        self.days = int(days or self.size.days)
        # Bigger twins save (and free their buffers) more often, so memory stays small.
        self.chunk = CHUNK_DAYS if self.size.customers <= 10000 else 10
        self.rng = np.random.default_rng([self.seed, 20261124])
        self.day_index = 0
        self.part = 0
        self.counters = {k: 0 for k in ("order", "item", "event", "pay", "refund", "move", "out", "po", "pol", "rec", "ev", "ticket", "ai", "sph")}
        self._build_world()
        self._reset_buffers()

    # ----------------------------------------------------------------------------------------
    # The world
    # ----------------------------------------------------------------------------------------
    def config(self) -> dict:
        return {"size": self.size.name, "seed": self.seed, "start": self.start.isoformat(), "days": self.days, "version": SERVICE_VERSION}

    def _build_world(self) -> None:
        r = self.rng
        S = self.size.stores
        self.products = W.PRODUCTS
        P = len(self.products)
        self.prod_ids = [_id("product", p.slug) for p in self.products]
        self.dept_index = {d: i for i, d in enumerate(W.DEPTS)}
        self.prod_dept = np.array([self.dept_index[p.dept] for p in self.products])
        self.base_w = np.array([p.weight for p in self.products], dtype=float)
        self.elasticity = np.array([p.elasticity for p in self.products])
        self.list_price = np.array([p.price for p in self.products], dtype=float)
        self.milk = next(i for i, p in enumerate(self.products) if p.slug == W.MILK)
        self.atta = next(i for i, p in enumerate(self.products) if p.slug == W.ATTA)
        self.oil = next(i for i, p in enumerate(self.products) if p.slug == W.OIL)
        self.varies = [i for i, p in enumerate(self.products) if p.varies]
        # Within each department, which products and their base shares.
        self.dept_products = [np.where(self.prod_dept == d)[0] for d in range(len(W.DEPTS))]
        self.dept_share = [self.base_w[ix] / self.base_w[ix].sum() for ix in self.dept_products]
        self.qty_mean = np.array([float(np.dot(p.qty[0], p.qty[1])) for p in self.products])

        self.store_ids = [_id("store", s) for s in range(S)]
        self.store_codes = [f"TW{s + 1:02d}" for s in range(S)]
        # Packers: items a minute and the share of orders they pack with an item missing (planted truth).
        self.packers = []
        self.riders = []
        for s in range(S):
            for k in range(self.size.packers):
                self.packers.append({"id": _id("packer", (s, k)), "store": s, "speed": float(r.uniform(2.5, 6.0)), "error": float(r.choice([0.005, 0.01, 0.02, 0.03, 0.045]))})
            for k in range(self.size.riders):
                self.riders.append({"id": _id("rider", (s, k)), "store": s, "mpk": float(r.uniform(2.6, 5.4))})
        self.store_packers = [[i for i, p in enumerate(self.packers) if p["store"] == s] for s in range(S)]
        self.store_riders = [[i for i, x in enumerate(self.riders) if x["store"] == s] for s in range(S)]
        self.managers = [_id("manager", s) for s in range(S)]
        self.agents = [_id("agent", k) for k in range(max(2, S))]

        # Suppliers and costs: a margin per department, a monthly trend per supplier (oil: planted).
        self.sup_keys = list(W.SUPPLIERS)
        self.sup_ids = {k: _id("supplier", k) for k in self.sup_keys}
        self.prod_sup = [p.supplier for p in self.products]
        margin = np.array([0.1 if p.dept in ("dairy-bread-eggs", "atta-rice-dal", "oil-ghee-masala") else 0.22 for p in self.products])
        self.base_cost = self.list_price * (1 - margin)
        self.cost_trend = np.array([W.OIL_TREND if i == self.oil else W.SUPPLIERS[p.supplier]["trend"] for i, p in enumerate(self.products)])
        self.last_cost = np.round(self.base_cost).astype(np.int64)

        # Price schedule: products that "vary" move every 14 days among offer levels (and back).
        self.price_factor = np.ones(P)

        # Customers.
        self.seg_keys = [s.key for s in W.SEGMENTS]
        n0 = self.size.customers
        cap = int(n0 * (1 + 0.0025 * self.days) + 100)
        self.cap = cap
        self.n = 0
        self._new_customers: list[int] = []
        self.c_seg = np.zeros(cap, dtype=np.int16)
        self.c_store = np.zeros(cap, dtype=np.int16)
        self.c_rate = np.zeros(cap)
        self.c_taste = np.zeros((cap, len(W.DEPTS)), dtype=np.float32)
        self.c_budget = np.zeros(cap)
        self.c_sens = np.zeros(cap)
        self.c_punctual = np.zeros(cap, dtype=bool)
        self.c_joined = np.zeros(cap, dtype=np.int32)
        self.c_churned = np.full(cap, -1, dtype=np.int32)
        self.c_reason = np.zeros(cap, dtype=np.int8)  # 0 none, 1 base churn, 2 two late deliveries
        self.c_lates = np.zeros(cap, dtype=np.int16)
        self.c_spend = np.zeros(cap)
        self.c_loyal = np.zeros(cap)
        self._add_customers(n0, 0, initial=True)

        # Stock: inventory, on order, a demand estimate per store and product (the reorder rule's).
        exp = self._expected_daily_units()
        self.ewma = exp.copy()
        self.wanted = np.zeros_like(exp)
        self.inv = np.ceil(exp * 10 + 5).astype(np.int64)
        self.on_order = np.zeros((S, P), dtype=np.int64)
        self.out_since = {}  # (s, p) -> (outage id, started_at)
        self.pending_po = []  # dicts: arrival day index, store, supplier, lines

    def _add_customers(self, k: int, day: int, initial: bool = False) -> None:
        if k <= 0:
            return
        r = self.rng
        if self.n + k > self.cap:
            k = self.cap - self.n
        idx = np.arange(self.n, self.n + k)
        shares = np.array([s.share for s in W.SEGMENTS])
        seg = r.choice(len(W.SEGMENTS), size=k, p=shares / shares.sum())
        self.c_seg[idx] = seg
        self.c_store[idx] = r.integers(0, self.size.stores, size=k)
        loyal = r.gamma(3.0, 1 / 3.0, size=k)
        self.c_loyal[idx] = loyal
        self.c_rate[idx] = np.array([W.SEGMENTS[s].per_month / 30.0 for s in seg]) * loyal
        lean = np.ones((k, len(W.DEPTS)))
        for j, s in enumerate(seg):
            for d, v in W.SEGMENTS[s].lean.items():
                lean[j, self.dept_index[d]] = v
        taste = lean * r.gamma(3.0, 1 / 3.0, size=lean.shape)
        self.c_taste[idx] = (taste / taste.sum(axis=1, keepdims=True)).astype(np.float32)
        self.c_budget[idx] = np.array([W.SEGMENTS[s].budget for s in seg]) * r.lognormal(0, 0.35, size=k)
        self.c_sens[idx] = r.beta(2, 3, size=k)
        self.c_punctual[idx] = r.random(k) < W.PUNCTUAL_SHARE
        self.c_joined[idx] = -r.integers(30, 400, size=k) if initial else day
        self.n += k
        self._new_customers.extend(int(i) for i in idx)

    def _expected_daily_units(self) -> np.ndarray:
        S, P = self.size.stores, len(self.products)
        n = self.n
        items = np.array([(s.items[0] + s.items[1]) / 2 for s in W.SEGMENTS])[self.c_seg[:n]]
        per_cust = (self.c_rate[:n] * items)[:, None] * self.c_taste[:n]  # wanted items a day per department
        out = np.zeros((S, P))
        for s in range(S):
            dept = per_cust[self.c_store[:n] == s].sum(axis=0)
            for d, ix in enumerate(self.dept_products):
                out[s, ix] += dept[d] * self.dept_share[d] * self.qty_mean[ix]
        return out

    # ----------------------------------------------------------------------------------------
    # Buffers and output
    # ----------------------------------------------------------------------------------------
    def _reset_buffers(self) -> None:
        self.buf = {k: [] for k in TABLES}

    def _customer_rows(self) -> None:
        for i in self._new_customers:
            self.buf["customers"].append((_id("customer", i), _ts(self.start + dt.timedelta(days=int(self.c_joined[i])), 600), False))
        self._new_customers = []

    def _flush(self, out: Path) -> None:
        self._customer_rows()
        for name, rows in self.buf.items():
            if rows:
                df = pd.DataFrame(rows, columns=TABLES[name])
                T.write_part(out, name, df, self.part)
        self.part += 1
        self._reset_buffers()

    def _write_static(self, out: Path) -> None:
        t0 = _ts(self.start - dt.timedelta(days=400), 600)
        lat0, lng0 = 17.385, 78.4867
        stores = [(sid, self.store_codes[s], f"Twin dark store {s + 1}", "dark_store", True, W.PROMISE_MINUTES, "hyderabad",
                   round(lat0 + 0.03 * math.sin(s), 5), round(lng0 + 0.03 * math.cos(s), 5), t0) for s, sid in enumerate(self.store_ids)]
        T.write_table(out, "stores", pd.DataFrame(stores, columns=TABLES["stores"]))
        prods = [(self.prod_ids[i], p.slug, p.name, p.dept, p.unit_label, p.price, p.price, p.tax, p.dept != "chicken-meat-fish", True, t0)
                 for i, p in enumerate(self.products)]
        T.write_table(out, "products", pd.DataFrame(prods, columns=TABLES["products"]))
        staff = [(x["id"], "packer", self.store_ids[x["store"]], t0) for x in self.packers]
        staff += [(x["id"], "rider", self.store_ids[x["store"]], t0) for x in self.riders]
        staff += [(m, "manager", self.store_ids[s], t0) for s, m in enumerate(self.managers)]
        staff += [(a, "support_agent", None, t0) for a in self.agents]
        T.write_table(out, "staff", pd.DataFrame(staff, columns=TABLES["staff"]))
        sups = [(self.sup_ids[k], v["name"], v["lead"], 15, 0, True, t0) for k, v in W.SUPPLIERS.items()]
        T.write_table(out, "suppliers", pd.DataFrame(sups, columns=TABLES["suppliers"]))
        sp = [(self.sup_ids[p.supplier], self.prod_ids[i], p.case, p.case, int(self.base_cost[i]), True) for i, p in enumerate(self.products)]
        T.write_table(out, "supplier_products", pd.DataFrame(sp, columns=TABLES["supplier_products"]))
        feats = [(k, v["name"], "on", "{local}", "ration-assistant") for k, v in W.AI_FEATURES.items()]
        T.write_table(out, "ai_features", pd.DataFrame(feats, columns=TABLES["ai_features"]))
        # Opening stock.
        rows = []
        for s in range(self.size.stores):
            for p in range(len(self.products)):
                self.counters["move"] += 1
                rows.append((_id("move", self.counters["move"]), self.store_ids[s], self.prod_ids[p], "opening", int(self.inv[s, p]), int(self.inv[s, p]),
                             int(self.last_cost[p]), "OPENING", self.managers[s], _ts(self.start, 300)))
        self.buf["stock_movements"].extend(rows)

    # ----------------------------------------------------------------------------------------
    # One day
    # ----------------------------------------------------------------------------------------
    def _context(self, day: dt.date) -> dict:
        r = self.rng
        prev = getattr(self, "_prev_ctx", {"rain": False, "heat": False})
        p_rain = W.RAIN_BY_MONTH[day.month - 1]
        rain = bool(r.random() < (min(0.85, p_rain + 0.35) if prev["rain"] else p_rain))
        heat = False
        if day.month in W.HEAT_MONTHS:
            heat = bool(r.random() < (0.8 if prev["heat"] else W.HEAT_PROB * 0.5))
        fest = W.festival_on(day)
        ctx = {
            "day": day, "dow": (day.isoweekday() % 7),  # 0 Sunday .. 6 Saturday, as WEEKDAY
            "salary": day.day in W.SALARY_DAYS, "rain": rain, "heat": heat and not rain,
            "festival": fest[0] if fest else "", "fest_lift": fest[1] if fest else 1.0, "fest_lean": fest[2] if fest else {},
        }
        self._prev_ctx = ctx
        return ctx

    def _multipliers(self, ctx: dict) -> np.ndarray:
        """How much each product is wanted today relative to normal (each item kept with mult / DRAWS)."""
        m = np.power(self.price_factor, self.elasticity)
        for d, v in ctx["fest_lean"].items():
            m[self.dept_products[self.dept_index[d]]] *= v
        if ctx["heat"]:
            for d, v in W.HEAT_LEAN.items():
                m[self.dept_products[self.dept_index[d]]] *= v
        if ctx["salary"]:
            m[self.milk] *= 1 + W.MILK_SALARY_LIFT
        return np.minimum(m, DRAWS)

    def _prices(self, d: int) -> None:
        if d % 14 == 0:
            for i in self.varies:
                self.price_factor[i] = float(self.rng.choice([0.85, 0.9, 0.95, 1.0, 1.0, 1.05, 1.1, 1.15]))

    def step(self) -> None:
        d = self.day_index
        day = self.start + dt.timedelta(days=d)
        r = self.rng
        ctx = self._context(day)
        self.buf["twin_days"].append((day.isoformat(), ctx["dow"], ctx["salary"], ctx["festival"], round(ctx["fest_lift"], 3), ctx["rain"], ctx["heat"]))
        if day.day == 1:
            self.c_spend[: self.n] = 0
        self._prices(d)
        self._price_today = np.round(self.list_price * self.price_factor).astype(np.int64)
        self._receive(d, day)

        # New customers join; some leave (base churn).
        self._add_customers(int(r.poisson(self.size.customers * 0.0025)), d)
        n = self.n
        alive = (self.c_churned[:n] < 0) | (self.c_churned[:n] > d)
        seg_churn = np.array([s.churn / 30.0 for s in W.SEGMENTS])[self.c_seg[:n]]
        leave = alive & (r.random(n) < seg_churn)
        self.c_churned[:n][leave] = d
        self.c_reason[:n][leave] = 1
        alive &= ~leave

        # Who orders today.
        p = self.c_rate[:n] * W.WEEKDAY[ctx["dow"]] / np.mean(W.WEEKDAY) * ctx["fest_lift"] * (W.RAIN_ORDER_LIFT if ctx["rain"] else 1.0)
        over = self.c_spend[:n] > self.c_budget[:n]
        p = np.where(over, p * (1 - 0.7 * self.c_sens[:n]), p)
        buyers = np.where(alive & (r.random(n) < np.minimum(p, 0.9)))[0]
        if len(buyers):
            self._orders(d, day, ctx, buyers)
        self._night(d, day, ctx)
        self.day_index += 1

    def _orders(self, d: int, day: dt.date, ctx: dict, buyers: np.ndarray) -> None:
        r = self.rng
        seg = self.c_seg[buyers]
        # Hour and minute of each order, by segment.
        minutes = np.zeros(len(buyers))
        for s_i, s in enumerate(W.SEGMENTS):
            ix = np.where(seg == s_i)[0]
            if len(ix):
                w = np.array(W.HOURS[s.hours], dtype=float)
                minutes[ix] = r.choice(24, size=len(ix), p=w / w.sum()) * 60 + r.uniform(0, 60, size=len(ix))
        order = np.argsort(minutes, kind="stable")
        buyers, seg, minutes = buyers[order], seg[order], minutes[order]
        lo = np.array([s.items[0] for s in W.SEGMENTS])[seg]
        hi = np.array([s.items[1] for s in W.SEGMENTS])[seg]
        wanted = r.integers(lo, hi + 1)
        mult = self._multipliers(ctx)
        # Candidate items: department by the customer's taste, product by base share, kept with mult / DRAWS.
        draws = wanted * DRAWS
        owner = np.repeat(np.arange(len(buyers)), draws)
        cum = np.cumsum(self.c_taste[buyers], axis=1)
        u = r.random(len(owner)) * cum[owner, -1]
        dept = (cum[owner] < u[:, None]).sum(axis=1)
        dept = np.minimum(dept, len(W.DEPTS) - 1)
        prod = np.empty(len(owner), dtype=np.int64)
        for di, ix in enumerate(self.dept_products):
            sel = np.where(dept == di)[0]
            if len(sel):
                prod[sel] = r.choice(ix, size=len(sel), p=self.dept_share[di])
        keep = r.random(len(owner)) < mult[prod] / DRAWS
        owner, prod = owner[keep], prod[keep]
        qty = np.ones(len(prod), dtype=np.int64)
        for i in np.unique(prod):
            pq = self.products[i].qty
            if len(pq[0]) > 1:
                sel = np.where(prod == i)[0]
                qty[sel] = r.choice(pq[0], size=len(sel), p=pq[1])
        # Lines per order (a product drawn twice adds up).
        starts = np.searchsorted(owner, np.arange(len(buyers) + 1))
        hour_load = {}
        for k, c in enumerate(buyers):
            key = (int(self.c_store[c]), int(minutes[k] // 60))
            hour_load[key] = hour_load.get(key, 0) + 1
        for k, c in enumerate(buyers):
            lines = {}
            for j in range(starts[k], starts[k + 1]):
                lines[int(prod[j])] = lines.get(int(prod[j]), 0) + int(qty[j])
            self._one_order(d, day, ctx, int(c), float(minutes[k]), lines, hour_load[(int(self.c_store[c]), int(minutes[k] // 60))])

    def _one_order(self, d, day, ctx, c, minute, lines, load) -> None:
        r = self.rng
        s = int(self.c_store[c])
        cid = _id("customer", c)
        t0 = _ts(day, minute)
        sid = self.store_ids[s]
        price = self._price_today
        got = {}
        for p, q in lines.items():
            self.wanted[s, p] += q  # today's wanted units (the reorder rule smooths them at night)
            if self.inv[s, p] >= q:
                got[p] = q
            else:
                if self.inv[s, p] > 0:
                    got[p] = int(self.inv[s, p])
                self._event(t0, cid, sid, p, "product_view", available=0, quantity=q - got.get(p, 0))
        if not got:
            return
        self.counters["order"] += 1
        on = self.counters["order"]
        oid = _id("order", on)
        number = f"TW{day.year % 100:02d}{on:012d}"  # letters and digits only (0111)
        voice = r.random() < W.VOICE_SHARE
        if voice:
            self._recommend("voice_order", "cart", oid, cid, {"items": len(lines)}, t0 - pd.Timedelta(seconds=40), None, actor=cid)
        # Cancelled before packing (1 %): no stock taken.
        if r.random() < 0.01:
            self.buf["orders"].append((oid, number, cid, sid, "cancelled", "upi", 0, 0, 0, 0, 0, 0, None, t0 + pd.Timedelta(minutes=W.PROMISE_MINUTES), None,
                                       t0 + pd.Timedelta(minutes=2), "customer", None, t0, t0 + pd.Timedelta(minutes=2), "ten_min", None, False))
            return
        seg = W.SEGMENTS[int(self.c_seg[c])]
        # Packing and delivery.
        pk = self.packers[int(r.choice(self.store_packers[s]))]
        rd = self.riders[int(r.choice(self.store_riders[s]))]
        items = sum(got.values())
        pack = 0.8 + items / pk["speed"] + r.exponential(0.4)
        busy = max(0.0, load / (len(self.store_riders[s]) * 2.5) - 0.5)
        wait = r.exponential(0.8 + 2.5 * busy)
        dist = r.uniform(0.4, 2.4)
        travel = dist * rd["mpk"] * (W.RAIN_TRAVEL_SLOWDOWN if ctx["rain"] else 1.0) * r.lognormal(0, 0.12)
        t_acc = t0 + pd.Timedelta(minutes=0.3)
        t_ready = t_acc + pd.Timedelta(minutes=pack)
        t_pick = t_ready + pd.Timedelta(minutes=wait)
        t_del = t_pick + pd.Timedelta(minutes=travel)
        promised = t0 + pd.Timedelta(minutes=W.PROMISE_MINUTES)
        missing = None
        if r.random() < pk["error"] and len(got) > 0:
            missing = int(r.choice(list(got)))
        subtotal = 0
        for p, q in got.items():
            self.counters["item"] += 1
            unit = int(price[p])
            q_given = q - (1 if missing == p else 0)
            self.buf["order_items"].append((_id("item", self.counters["item"]), oid, self.prod_ids[p], q, unit, int(self.list_price[p]), unit * q,
                                            self.products[p].tax, q, None))
            subtotal += unit * q
            self.inv[s, p] -= q_given
            self.counters["move"] += 1
            self.buf["stock_movements"].append((_id("move", self.counters["move"]), sid, self.prod_ids[p], "sale", -q_given, int(self.inv[s, p]),
                                                int(self.last_cost[p]), number, pk["id"], t_ready))
            if self.inv[s, p] <= 0 and (s, p) not in self.out_since:
                self.counters["out"] += 1
                self.out_since[(s, p)] = (self.counters["out"], t_ready)
        fee = 0 if subtotal >= 19900 else 2500
        tip = 2000 if r.random() < 0.08 else 0
        total = subtotal + fee + 500 + tip
        method = r.choice(list(seg.pay), p=np.array(list(seg.pay.values())) / sum(seg.pay.values()))
        self.c_spend[c] += total
        self.buf["orders"].append((oid, number, cid, sid, "delivered", str(method), subtotal, 0, fee, 500, tip, total, None, promised, t_del, None, None,
                                   rd["id"], t0, t_del, "ten_min", f"5000{s + 32:02d}", False))
        for st, t, actor in (("placed", t0, cid), ("accepted", t_acc, pk["id"]), ("packing", t_acc, pk["id"]), ("ready", t_ready, pk["id"]),
                             ("picked_up", t_pick, rd["id"]), ("delivered", t_del, rd["id"])):
            self.counters["event"] += 1
            self.buf["order_events"].append((_id("event", self.counters["event"]), oid, st, actor, t))
        self.counters["pay"] += 1
        pay_id = _id("pay", self.counters["pay"])
        self.buf["payments"].append((pay_id, oid, "cod" if method == "cod" else "cashfree", str(method), total, "captured", t0))
        self._event(t0, cid, sid, None, "order_placed")
        late = t_del > promised
        late_min = (t_del - promised).total_seconds() / 60
        if late:
            self.c_lates[c] += 1
            if self.c_punctual[c] and self.c_lates[c] == 2 and r.random() < W.LATE_CHURN_PROB and self.c_churned[c] < 0:
                self.c_churned[c] = d + 1
                self.c_reason[c] = 2
        # Tickets: a missing item (most customers report it), a very late order (some do).
        if missing is not None and r.random() < 0.85:
            self._ticket(oid, cid, sid, "missing_item", t_del + pd.Timedelta(minutes=float(r.uniform(5, 180))), pay_id, int(price[missing]),
                         to_wallet=method == "cod" or W.refund_to_wallet(c))
        elif late_min > 8 and r.random() < 0.3:
            self._ticket(oid, cid, sid, "late_delivery", t_del + pd.Timedelta(minutes=float(r.uniform(1, 60))), None, 0)
        if r.random() < 0.2:
            rating = 5 if not late else (4 if late_min < 5 else 2)
            if missing is not None:
                rating = min(rating, 2)
            self.buf["order_ratings"].append((oid, cid, int(rating), t_del + pd.Timedelta(minutes=30)))

    def _event(self, t, cid, sid, p, event, available=None, quantity=None) -> None:
        self.counters["ev"] += 1
        self.buf["analytics_events"].append((self.counters["ev"], t, cid, f"s-{cid[:8]}-{t.strftime('%Y%m%d')}", "customer", event, "ten_min", sid,
                                             self.prod_ids[p] if p is not None else None, None, None, available, quantity))

    def _ticket(self, oid, cid, sid, category, t, pay_id, refund, to_wallet: bool = False) -> None:
        r = self.rng
        self.counters["ticket"] += 1
        tid = _id("ticket", self.counters["ticket"])
        agent = self.agents[int(r.integers(len(self.agents)))]
        resp = t + pd.Timedelta(minutes=float(r.lognormal(math.log(8), 0.6)))
        self.buf["support_tickets"].append((tid, oid, cid, sid, category, "resolved", "high" if category == "missing_item" else "normal", "app", "customer",
                                            t, resp, resp + pd.Timedelta(minutes=float(r.uniform(5, 90))), int(r.choice([3, 4, 5, 5]))))
        self._recommend("support_reply_draft", "ticket", tid, agent, {"category": category}, t + pd.Timedelta(seconds=30), None, actor=agent)
        if refund and pay_id:
            # Whole, where the customer chose (0093): the wallet (always for cash on delivery), or the
            # online payment, which the gateway refunds.
            refund_id = None
            if not to_wallet:
                self.counters["refund"] += 1
                refund_id = _id("refund", self.counters["refund"])
                self.buf["refunds"].append((refund_id, pay_id, refund, "missing_item", "processed", resp, resp + pd.Timedelta(days=2)))
            self.buf["twin_refunds"].append((tid, oid, pay_id, refund, "wallet" if to_wallet else "original", refund_id, resp))

    def _recommend(self, feature, subject_type, subject_id, requester, output, t, applied, actor) -> str:
        """An AI suggestion and the person's decision, at the planted rates (truth service.acceptance)."""
        r = self.rng
        f = W.AI_FEATURES[feature]
        self.counters["ai"] += 1
        rid = _id("ai", self.counters["ai"])
        status = str(r.choice(["accepted", "edited", "rejected"], p=[f["accept"], f["edit"], f["reject"]]))
        latency = int(r.lognormal(math.log(f["latency_ms"]), 0.35))
        decided = t + pd.Timedelta(milliseconds=latency) + pd.Timedelta(minutes=float(r.lognormal(math.log(f["decide_min"]), 0.5)))
        note = status == "rejected" and r.random() < f["note_share"]
        tokens_in, tokens_out = int(r.integers(600, 1600)), int(r.integers(40, 300))
        self.buf["ai_recommendations"].append([rid, feature, subject_type, subject_id, requester, json.dumps(output), "ration-assistant", SERVICE_VERSION, "local", status,
                                               latency, tokens_in, tokens_out, 0.0, actor, decided, bool(note), json.dumps(applied) if applied else None, decided if applied else None, t])
        self._last_rec = (status, decided, len(self.buf["ai_recommendations"]) - 1)
        return status

    # ----------------------------------------------------------------------------------------
    # Nights and mornings: deliveries from suppliers, waste, the reorder suggestions
    # ----------------------------------------------------------------------------------------
    def _receive(self, d: int, day: dt.date) -> None:
        r = self.rng
        keep = []
        for po in self.pending_po:
            if po["arrive"] != d:
                keep.append(po)
                continue
            s = po["store"]
            t = _ts(day, float(r.uniform(420, 600)))
            days_late = po["arrive"] - po["expected"]
            self.counters["rec"] += 1
            self.buf["purchase_receipts"].append((_id("rec", self.counters["rec"]), po["id"], t, int(days_late)))
            for line in po["lines"]:
                p, q = line["p"], line["q"]
                full = r.random() < W.SUPPLIERS[po["sup"]]["fill"]
                got = q if full else int(q * r.uniform(0.5, 0.9))
                line["got"] = got
                self.on_order[s, p] -= q
                self.inv[s, p] += got
                self.counters["move"] += 1
                self.buf["stock_movements"].append((_id("move", self.counters["move"]), self.store_ids[s], self.prod_ids[p], "intake", got, int(self.inv[s, p]),
                                                    line["cost"], po["number"], self.managers[s], t))
                if self.inv[s, p] > 0 and (s, p) in self.out_since:
                    oid_, started = self.out_since.pop((s, p))
                    self.buf["stock_outages"].append((oid_, self.store_ids[s], self.prod_ids[p], started, t))
            for line in po["lines"]:
                self.counters["pol"] += 1
                self.buf["purchase_order_lines"].append((_id("pol", self.counters["pol"]), po["id"], self.prod_ids[line["p"]], line["q"], line["cost"], line["got"], 0))
            self.buf["purchase_orders"].append((po["id"], po["number"], self.sup_ids[po["sup"]], self.store_ids[s], "closed",
                                                (self.start + dt.timedelta(days=po["expected"])).isoformat(), po["created"], po["created"], t))
        self.pending_po = keep

    def _night(self, d: int, day: dt.date, ctx: dict) -> None:
        r = self.rng
        S, P = self.size.stores, len(self.products)
        t_night = _ts(day, 22 * 60 + 30)
        # The reorder rule's demand estimate (a fixed rule, not AI): today's wanted units, smoothed.
        self.ewma = self.ewma * 0.85 + self.wanted * 0.15
        self.wanted[:] = 0
        # Perishable waste.
        for p, prod in enumerate(self.products):
            if prod.waste <= 0:
                continue
            for s in range(S):
                q = int(r.binomial(max(0, int(self.inv[s, p])), prod.waste))
                if q:
                    self.inv[s, p] -= q
                    self.counters["move"] += 1
                    self.buf["stock_movements"].append((_id("move", self.counters["move"]), self.store_ids[s], self.prod_ids[p], "damage", -q, int(self.inv[s, p]),
                                                        int(self.last_cost[p]), "EXPIRED", self.managers[s], t_night))
        # Supplier costs move monthly (oil's planted trend), recorded as price history.
        if day.day == 1 or d == 0:
            months = d / 30.44
            new = np.round(self.base_cost * np.power(1 + self.cost_trend, months) * self.rng.lognormal(0, 0.004, size=P)).astype(np.int64)
            for p in range(P):
                self.counters["sph"] += 1
                self.buf["supplier_price_history"].append((self.counters["sph"], self.sup_ids[self.prod_sup[p]], self.prod_ids[p], int(new[p]), int(self.last_cost[p]),
                                                           None, _ts(day, 360)))
            self.last_cost = new
        # Reorder suggestions per store and supplier (the AI assistant's purchase orders): below the
        # reorder point, suggest up to cover; the store manager accepts, edits or rejects at planted rates.
        for s in range(S):
            by_sup = {}
            for p in range(P):
                lead = W.SUPPLIERS[self.prod_sup[p]]["lead"]
                rate = self.ewma[s, p]
                if self.inv[s, p] + self.on_order[s, p] < rate * (lead + 2) + 1:
                    case = self.products[p].case
                    q = int(math.ceil(max(rate * (lead + 7) - self.inv[s, p] - self.on_order[s, p], case) / case) * case)
                    by_sup.setdefault(self.prod_sup[p], []).append({"p": p, "q": q})
            for sup, lines in by_sup.items():
                # The same shape as production's ReorderPlan (ai-assist/admin_rules.ts planReorder).
                plan_lines = [{"product_id": self.prod_ids[x["p"]], "name": self.products[x["p"]].name, "unit_label": self.products[x["p"]].unit_label,
                               "quantity": x["q"], "unit_price": int(self.list_price[x["p"]]), "cost": int(self.last_cost[x["p"]]) * x["q"], "why": "below the reorder point"}
                              for x in lines]
                output = {"type": "reorder", "orders": [{"supplier_id": self.sup_ids[sup], "supplier": W.SUPPLIERS[sup]["name"], "store_id": self.store_ids[s],
                                                         "store_code": self.store_codes[s], "lines": plan_lines, "total": sum(x["cost"] for x in plan_lines)}],
                          "without_supplier": []}
                status = self._recommend("admin_reorder", "reorder", self.store_ids[s], self.managers[s], output, t_night, None, self.managers[s])
                if status == "rejected":
                    continue
                if status == "edited":
                    for x in lines:
                        case = self.products[x["p"]].case
                        x["q"] = max(case, int(round(x["q"] * r.uniform(0.6, 1.4) / case)) * case)
                self.counters["po"] += 1
                po_id = _id("po", self.counters["po"])
                _, decided, row = self._last_rec
                self.buf["ai_recommendations"][row][17] = json.dumps({"purchase_order_id": po_id})
                self.buf["ai_recommendations"][row][18] = decided
                lead = W.SUPPLIERS[sup]["lead"]
                late = 0 if r.random() < W.SUPPLIERS[sup]["on_time"] else int(r.integers(1, 4))
                for x in lines:
                    self.on_order[s, x["p"]] += x["q"]
                    x["cost"] = int(self.last_cost[x["p"]])
                self.pending_po.append({"id": po_id, "number": f"TWPO{day.year % 100:02d}{self.counters['po']:06d}", "store": s, "sup": sup, "lines": lines,
                                        "expected": d + 1 + lead, "arrive": d + 1 + lead + late, "created": decided})

    # ----------------------------------------------------------------------------------------
    # Running, checkpoints, truths
    # ----------------------------------------------------------------------------------------
    def run(self, out: Path | str, resume: bool = True, progress=None, should_stop=None) -> dict:
        """Simulates every day into `out`; returns a summary. Saves its state every CHUNK_DAYS."""
        out = Path(out)
        state = out / "_state" / "twin.pkl"
        if resume and state.exists():
            with open(state, "rb") as f:
                saved = pickle.load(f)
            if saved.config() != self.config():
                raise SystemExit(f"{out} holds a different twin ({saved.config()}); use another folder or --fresh")
            self.__dict__.update(saved.__dict__)
            T.drop_parts_from(out, self.part)
            self._reset_buffers()
        else:
            if out.exists():
                for p in out.iterdir():
                    if p.is_dir():
                        shutil.rmtree(p)
            out.mkdir(parents=True, exist_ok=True)
            self._write_static(out)
        started = time.time()
        while self.day_index < self.days:
            self.step()
            if self.day_index % self.chunk == 0 or self.day_index == self.days:
                self._flush(out)
                state.parent.mkdir(parents=True, exist_ok=True)
                tmp = state.with_suffix(".tmp")
                with open(tmp, "wb") as f:
                    pickle.dump(self, f)
                tmp.replace(state)
                if progress:
                    progress(self.day_index, self.days, time.time() - started)
                if should_stop and should_stop() and self.day_index < self.days:
                    return {"stopped": True, "day": self.day_index}
        self._finish(out)
        return {"stopped": False, "day": self.day_index, **self.summary(out)}

    def _finish(self, out: Path) -> None:
        end = _ts(self.start + dt.timedelta(days=self.days), 0)
        for (s, p), (oid_, started) in sorted(self.out_since.items()):
            self.buf["stock_outages"].append((oid_, self.store_ids[s], self.prod_ids[p], started, None))
        self.out_since = {}
        for po in self.pending_po:
            self.buf["purchase_orders"].append((po["id"], po["number"], self.sup_ids[po["sup"]], self.store_ids[po["store"]], "sent",
                                                (self.start + dt.timedelta(days=po["expected"])).isoformat(), po["created"], po["created"], None))
            for line in po["lines"]:
                self.counters["pol"] += 1
                self.buf["purchase_order_lines"].append((_id("pol", self.counters["pol"]), po["id"], self.prod_ids[line["p"]], line["q"], line["cost"], 0, 0))
        self._flush(out)
        inv = [(self.store_ids[s], self.prod_ids[p], int(self.inv[s, p]), 0, None, True, end) for s in range(self.size.stores) for p in range(len(self.products))]
        T.write_table(out, "inventory", pd.DataFrame(inv, columns=TABLES["inventory"]))
        from ai.twin import truths

        truths.write(self, out)

    def summary(self, out: Path) -> dict:
        return {"customers": int(self.n), "orders": int(self.counters["order"]), "order_items": int(self.counters["item"]),
                "tickets": int(self.counters["ticket"]), "recommendations": int(self.counters["ai"]), "purchase_orders": int(self.counters["po"])}
