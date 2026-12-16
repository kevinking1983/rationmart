"""Unit tests with a fake warehouse (always run), plus live tests against Snowflake (run when
SNOWFLAKE_ACCOUNT is set, as in the GitLab CI job warehouse_app)."""
from __future__ import annotations

import os
import datetime as dt

import pytest
from fastapi.testclient import TestClient

from analytics.app.main import Warehouse, app, get_warehouse, snowflake_connection


class FakeCursor:
    def __init__(self, log):
        self.log, self.description, self._rows = log, [], []

    def execute(self, sql, params=()):
        self.log.append((sql, params))
        s = sql.lower()
        if "current_role" in s:
            self.description, self._rows = [("ROLE",), ("WAREHOUSE",)], [("RATION_APP_READER", "RATION_WH")]
        elif "mart_on_time_delivery" in s:
            self.description, self._rows = [("ON_TIME_PCT",)], [(89.54,)]
        elif "sum(delivered_orders)" in s:
            self.description, self._rows = [("DELIVERED_ORDERS",), ("REVENUE_INR",), ("DAYS",)], [(222182, 180277582.0, 365)]
        elif "where store_code" in s:
            rows = [(dt.date(2026, 5, 31), 150, 2, 121000.5, 806.67)] if params[0] == "TW01" else []
            self.description = [("ORDER_DATE_IST",), ("DELIVERED_ORDERS",), ("CANCELLED_ORDERS",), ("REVENUE_INR",), ("AVG_BASKET_INR",)]
            self._rows = rows[: params[1]]
        elif "mart_top_products_90d" in s:
            self.description = [("PRODUCT_NAME",), ("DEPARTMENT",), ("UNITS",), ("REVENUE_INR",)]
            self._rows = [("Maggi Masala Instant Noodles", "Snacks", 20566, 290000.0)][: params[0]]

    def fetchall(self):
        return self._rows


class FakeConnection:
    def __init__(self, log):
        self.log, self.closed = log, False

    def cursor(self):
        return FakeCursor(self.log)

    def close(self):
        self.closed = True


@pytest.fixture
def client():
    log: list = []
    app.dependency_overrides[get_warehouse] = lambda: Warehouse(lambda: FakeConnection(log))
    yield TestClient(app), log
    app.dependency_overrides.clear()


def test_health_reports_the_read_only_role(client):
    c, _ = client
    assert c.get("/health").json() == {"ok": True, "role": "RATION_APP_READER", "warehouse": "RATION_WH"}


def test_kpis(client):
    c, _ = client
    assert c.get("/kpis").json() == {"delivered_orders": 222182, "revenue_inr": 180277582.0, "days": 365, "on_time_pct": 89.54}


def test_daily_sales_passes_the_store_as_a_parameter_not_in_the_sql(client):
    c, log = client
    r = c.get("/stores/tw01/daily-sales?days=3")
    assert r.status_code == 200 and r.json()["store"] == "TW01"
    sql, params = log[-1]
    assert "TW01" not in sql and params == ("TW01", 3)


def test_daily_sales_rejects_odd_store_codes_and_unknown_stores(client):
    c, _ = client
    assert c.get("/stores/TW01';drop/daily-sales").status_code in (400, 404)
    assert c.get("/stores/ZZ99/daily-sales").status_code == 404
    assert c.get("/stores/TW01/daily-sales?days=500").status_code == 422


def test_top_products_limit(client):
    c, _ = client
    assert c.get("/top-products?limit=1").json()[0]["product_name"] == "Maggi Masala Instant Noodles"
    assert c.get("/top-products?limit=99").status_code == 422


live = pytest.mark.skipif(not os.environ.get("SNOWFLAKE_ACCOUNT"), reason="no Snowflake account in this environment")


@live
def test_live_api_reads_the_marts():
    c = TestClient(app)
    assert c.get("/health").json()["role"] == "RATION_APP_READER"
    k = c.get("/kpis").json()
    assert k["delivered_orders"] > 0 and k["revenue_inr"] > 0 and 0 < k["on_time_pct"] <= 100
    assert c.get("/stores/TW01/daily-sales?days=7").status_code == 200


@live
@pytest.mark.parametrize("table", ["RATIONMART.RAW.ORDERS", "RATIONMART.STAGING.STG_ORDERS"])
def test_live_app_role_cannot_read_raw_or_staging(table):
    """Least privilege, checked for real: the app's role must be refused outside MARTS."""
    import snowflake.connector.errors as sf_errors

    with pytest.raises(sf_errors.ProgrammingError):
        Warehouse(snowflake_connection).query(f"select 1 from {table} limit 1")
