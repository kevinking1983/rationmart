"""The sync's rules, without a Salesforce org: an in-memory Salesforce for the logic, and a recording
client for the exact queries and records the real adapter sends."""
from decimal import Decimal

import pytest

from integrations.salesforce import sync as S
from integrations.salesforce.client import q

ROWS = [
    {"order_number": "RC01-0001", "status": "delivered", "total_inr": Decimal("412.50"), "payment_method": "upi", "is_b2b": False},
    {"order_number": "RC01-0002", "status": "cancelled", "total_inr": Decimal("99.00"), "payment_method": "cash", "is_b2b": False},
    {"order_number": "RC01-0003", "status": "delivered", "total_inr": Decimal("1250.00"), "payment_method": "cash", "is_b2b": True},
    {"order_number": "RC01-0004", "status": "out_for_delivery", "total_inr": Decimal("80.00"), "payment_method": "upi", "is_b2b": False},
    {"order_number": "RC01-0005", "status": "delivered", "total_inr": Decimal("0.10"), "payment_method": "wallet", "is_b2b": False},
]


class Source:
    def __init__(self, rows=ROWS):
        self.rows = [dict(r) for r in rows]

    def orders(self, store, day):
        return self.rows

    def daily(self, store, day):
        d = [r for r in self.rows if r["status"] == "delivered"]
        return {"delivered_orders": len(d), "cancelled_orders": sum(r["status"] == "cancelled" for r in self.rows),
                "revenue_inr": sum(r["total_inr"] for r in d)}


class MemoryOrders:
    """Salesforce's orders in memory, with its rules: lines only on draft orders, activation needs a line."""

    def __init__(self):
        self.orders, self.calls = {}, []

    def prepare(self, store):
        return {"account": "001A", "pricebook": "01sP", "entry": "01uE"}

    def existing(self, account, numbers):
        return {n: {"id": o["id"], "status": o["status"], "items": len(o["items"])}
                for n, o in self.orders.items() if n in numbers}

    def create_orders(self, ctx, day, rows):
        self.calls.append(("create", len(rows)))
        ids = []
        for r in rows:
            oid = f"801{len(self.orders):03d}"
            self.orders[str(r["order_number"])] = {"id": oid, "status": "Draft", "items": [], "day": day}
            ids.append(oid)
        return ids

    def _by_id(self, oid):
        return next(o for o in self.orders.values() if o["id"] == oid)

    def add_items(self, ctx, lines):
        for oid, amount in lines:
            o = self._by_id(oid)
            assert o["status"] == "Draft", "Salesforce refuses new lines on an activated order"
            o["items"].append(amount)

    def activate(self, ids):
        for oid in ids:
            o = self._by_id(oid)
            assert o["items"], "Salesforce refuses to activate an order with no lines"
            o["status"] = "Activated"

    def orders_on(self, account, day):
        return [{"number": n, "total": float(sum(o["items"])), "status": o["status"]}
                for n, o in self.orders.items() if o["day"] == day]


def test_only_delivered_orders_go_and_the_totals_match_to_the_paisa():
    src, sf = Source(), MemoryOrders()
    res, ctx = S.sync(src, sf, "RC01", "2026-12-17")
    assert (res.delivered_in_warehouse, res.created, res.cancelled_skipped, res.other_status_skipped) == (3, 3, 1, 1)
    assert set(sf.orders) == {"RC01-0001", "RC01-0003", "RC01-0005"}
    chk = S.check(src, sf, ctx["account"], "RC01", "2026-12-17")
    assert chk["match"] and chk["salesforce"]["total_paise"] == 166260 == chk["warehouse"]["revenue_paise"]


def test_a_second_run_changes_nothing():
    src, sf = Source(), MemoryOrders()
    S.sync(src, sf, "RC01", "2026-12-17")
    res, _ = S.sync(src, sf, "RC01", "2026-12-17")
    assert (res.created, res.already_there, res.lines_added, res.activated) == (0, 3, 0, 0)
    assert sf.calls == [("create", 3)]


def test_an_order_left_without_its_line_is_finished_on_the_next_run():
    src, sf = Source(), MemoryOrders()
    S.sync(src, sf, "RC01", "2026-12-17")
    cut = sf.orders["RC01-0003"]
    cut["items"], cut["status"] = [], "Draft"          # a run that stopped after creating the order
    assert not S.check(src, sf, "001A", "RC01", "2026-12-17")["match"]
    res, _ = S.sync(src, sf, "RC01", "2026-12-17")
    assert (res.created, res.lines_added, res.activated) == (0, 1, 1)
    assert S.check(src, sf, "001A", "RC01", "2026-12-17")["match"]


def test_an_order_cancelled_after_it_was_sent_is_reported_not_deleted():
    src, sf = Source(), MemoryOrders()
    S.sync(src, sf, "RC01", "2026-12-17")
    src.rows[0]["status"] = "cancelled"
    res, _ = S.sync(src, sf, "RC01", "2026-12-17")
    assert res.cancelled_but_in_salesforce == ["RC01-0001"] and "RC01-0001" in sf.orders
    chk = S.check(src, sf, "001A", "RC01", "2026-12-17")
    assert not chk["match"] and chk["not_delivered_in_warehouse"] == ["RC01-0001"]


def test_the_check_catches_a_wrong_amount():
    src, sf = Source(), MemoryOrders()
    S.sync(src, sf, "RC01", "2026-12-17")
    sf.orders["RC01-0005"]["items"] = [Decimal("0.11")]
    chk = S.check(src, sf, "001A", "RC01", "2026-12-17")
    assert not chk["match"] and chk["amount_differs"] == ["RC01-0005"]


def test_paise_never_float_rounding():
    assert S.paise(Decimal("0.10")) == 10 and S.paise(0.1 + 0.2) == 30 and S.paise("1250") == 125000


# ---------- the real adapter: what it actually sends ----------

class Recorder:
    def __init__(self, answers):
        self.answers, self.sent = answers, []

    def query(self, soql):
        self.sent.append(("query", soql))
        for key, rows in self.answers.items():
            if key in soql:
                return rows
        return []

    def create(self, sobject, fields):
        self.sent.append(("create", sobject, fields))
        return {"Product2": "01tP", "PricebookEntry": "01uE", "Account": "001A"}[sobject]

    def update(self, sobject, rid, fields):
        self.sent.append(("update", sobject, rid, fields))

    def create_many(self, sobject, records):
        self.sent.append(("create_many", sobject, records))
        return [f"x{i}" for i in range(len(records))]

    def update_many(self, sobject, records):
        self.sent.append(("update_many", sobject, records))


def test_prepare_activates_the_price_book_and_creates_what_is_missing_once():
    rec = Recorder({"FROM Pricebook2": [{"Id": "01sP", "IsActive": False}]})
    ctx = S.SalesforceOrders(rec).prepare("RC01")
    assert ctx == {"account": "001A", "pricebook": "01sP", "entry": "01uE"}
    assert ("update", "Pricebook2", "01sP", {"IsActive": True}) in rec.sent
    acc = [s for s in rec.sent if s[0] == "create" and s[1] == "Account"][0][2]
    assert acc["AccountNumber"] == "RC01" and "phone" not in str(acc).lower()
    rec2 = Recorder({"FROM Pricebook2": [{"Id": "01sP", "IsActive": True}], "FROM Product2": [{"Id": "01tP"}],
                     "FROM PricebookEntry": [{"Id": "01uE"}], "FROM Account": [{"Id": "001A"}]})
    S.SalesforceOrders(rec2).prepare("RC01")
    assert not [s for s in rec2.sent if s[0] in ("create", "update")]


def test_orders_sent_carry_no_customer_data_and_queries_are_quoted():
    rec = Recorder({})
    o = S.SalesforceOrders(rec)
    ctx = {"account": "001A", "pricebook": "01sP", "entry": "01uE"}
    o.create_orders(ctx, "2026-12-17", [r for r in ROWS if r["status"] == "delivered"])
    recs = rec.sent[-1][2]
    assert set(recs[0]) == {"AccountId", "Pricebook2Id", "EffectiveDate", "Status", "PoNumber", "Description"}
    assert recs[1]["Description"].endswith("business order") and recs[0]["Status"] == "Draft"
    o.existing("001A", ["RC01-0001", "it's"])
    assert "PoNumber IN ('RC01-0001','it\\'s')" in rec.sent[-1][1]
    assert q("a'b\\c") == "'a\\'b\\\\c'"


def test_orders_without_a_number_stop_the_sync_instead_of_duplicating():
    with pytest.raises(SystemExit):
        S.sync(Source(ROWS + [{"order_number": None, "status": "delivered", "total_inr": 5}]), MemoryOrders(), "RC01", "d")
