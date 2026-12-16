"""RationMart warehouse app: a small read-only API over the Snowflake marts.

It logs in as SVC_APP with a key pair (no password exists) and the RATION_APP_READER role, which can read
the MARTS schema and nothing else, so the app cannot see raw orders or customer ids even if asked to.

    SNOWFLAKE_ACCOUNT=<org-account> SNOWFLAKE_APP_KEY_PATH=/path/app_key.p8 uvicorn analytics.app.main:app

Endpoints:
    GET /health                       the warehouse answers, as which role
    GET /kpis                         delivered orders, revenue, on-time %, days covered
    GET /stores/{code}/daily-sales    the last N India days for one store (?days=7, at most 90)
    GET /top-products                 best sellers of the last 90 days (?limit=10, at most 50)
"""
from __future__ import annotations

import os
import re
from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException, Query

MARTS = "RATIONMART.MARTS"


def snowflake_connection():
    """A connection as the read-only app user. Imported lazily so the unit tests need no Snowflake."""
    import snowflake.connector

    return snowflake.connector.connect(
        account=os.environ["SNOWFLAKE_ACCOUNT"],
        user=os.environ.get("SNOWFLAKE_APP_USER", "SVC_APP"),
        authenticator="SNOWFLAKE_JWT",
        private_key_file=os.environ.get("SNOWFLAKE_APP_KEY_PATH", "/tmp/app_key.p8"),
        role="RATION_APP_READER",
        warehouse="RATION_WH",
        database="RATIONMART",
        schema="MARTS",
    )


class Warehouse:
    """Runs parameterised queries and returns rows as dicts with lower-case keys."""

    def __init__(self, connect: Callable[[], Any] = snowflake_connection):
        self._connect = connect

    def query(self, sql: str, params: tuple = ()) -> list[dict]:
        conn = self._connect()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            cols = [c[0].lower() for c in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]
        finally:
            conn.close()


def get_warehouse() -> Warehouse:
    return Warehouse()


app = FastAPI(title="RationMart warehouse app", version="1.0.0")
STORE_CODE = re.compile(r"^[A-Z0-9]{2,10}$")


@app.get("/health")
def health(wh: Warehouse = Depends(get_warehouse)):
    row = wh.query("select current_role() as role, current_warehouse() as warehouse")[0]
    return {"ok": True, **row}


@app.get("/kpis")
def kpis(wh: Warehouse = Depends(get_warehouse)):
    sales = wh.query(
        f"select sum(delivered_orders) as delivered_orders, sum(revenue_inr) as revenue_inr, "
        f"count(distinct order_date_ist) as days from {MARTS}.FCT_DAILY_SALES"
    )[0]
    on_time = wh.query(
        f"select round(sum(on_time_pct * delivered_orders) / nullif(sum(delivered_orders), 0), 2) as on_time_pct "
        f"from {MARTS}.MART_ON_TIME_DELIVERY"
    )[0]
    return {
        "delivered_orders": int(sales["delivered_orders"] or 0),
        "revenue_inr": float(sales["revenue_inr"] or 0),
        "days": int(sales["days"] or 0),
        "on_time_pct": float(on_time["on_time_pct"] or 0),
    }


@app.get("/stores/{code}/daily-sales")
def daily_sales(code: str, days: int = Query(7, ge=1, le=90), wh: Warehouse = Depends(get_warehouse)):
    code = code.upper()
    if not STORE_CODE.match(code):
        raise HTTPException(status_code=400, detail="store code: letters and digits only")
    rows = wh.query(
        f"select order_date_ist, delivered_orders, cancelled_orders, revenue_inr, avg_basket_inr "
        f"from {MARTS}.FCT_DAILY_SALES where store_code = %s order by order_date_ist desc limit %s",
        (code, days),
    )
    if not rows:
        raise HTTPException(status_code=404, detail=f"no sales for store {code}")
    return {"store": code, "days": [{**r, "order_date_ist": str(r["order_date_ist"])} for r in rows]}


@app.get("/top-products")
def top_products(limit: int = Query(10, ge=1, le=50), wh: Warehouse = Depends(get_warehouse)):
    return wh.query(
        f"select product_name, department, units, revenue_inr from {MARTS}.MART_TOP_PRODUCTS_90D "
        f"order by units desc limit %s",
        (limit,),
    )
