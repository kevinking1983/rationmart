"""Order to cash in Salesforce: one store's delivered orders for one day, from the Snowflake marts.

Each store is an Account (AccountNumber = store code). Each delivered order is an Order on that
account (PO Number = RationMart's order number, Effective Date = the India day), with one order line
for the order's total on the product "RationMart grocery order", and is activated once its line is
in. Cancelled orders are never sent. No customer data goes to Salesforce: no names, phones or
addresses, only order numbers, amounts and how they were paid.

Running it again changes nothing that is already right: orders already in Salesforce are found by
their PO Number and left alone; one left without its line (a run cut short) gets its line and is
activated. An order already in Salesforce that the warehouse now shows as cancelled is reported for
a person to deal with, never deleted by the sync.

Then it checks Salesforce against the warehouse: the count of orders and the total, to the paisa,
must equal the day's delivered orders and revenue in FCT_DAILY_SALES.

Use: python -m integrations.salesforce.sync [--store RC01] [--day 2026-12-17]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass, field
from decimal import Decimal

from integrations.salesforce.client import Salesforce, SalesforceError, q

PRODUCT_CODE = "RM-ORDER"


def paise(x) -> int:
    return int((Decimal(str(x)) * 100).quantize(Decimal(1)))


# ------------------------------------------------------------------------ the warehouse side
class SnowflakeSource:
    """Reads the marts as the read-only app user (the same one the warehouse API uses)."""

    def __init__(self, warehouse=None):
        if warehouse is None:
            from analytics.app.main import Warehouse
            warehouse = Warehouse()
        self.wh = warehouse

    def pick_day(self, store: str | None = None) -> tuple[str, str]:
        """The latest store-day with some delivered and some cancelled orders, small enough for the
        5 MB of a Developer Edition org."""
        rows = self.wh.query(
            "select store_code, to_char(order_date_ist, 'YYYY-MM-DD') as day from RATIONMART.MARTS.FCT_DAILY_SALES "
            "where delivered_orders between 1 and 300 and cancelled_orders > 0"
            + (" and store_code = %s" if store else "") + " order by order_date_ist desc, store_code limit 1",
            (store,) if store else ())
        if not rows:
            raise SystemExit("No store-day with delivered and cancelled orders in FCT_DAILY_SALES.")
        return rows[0]["store_code"], rows[0]["day"]

    def orders(self, store: str, day: str) -> list[dict]:
        return self.wh.query(
            "select order_number, status, total_inr, payment_method, is_b2b from RATIONMART.MARTS.FCT_ORDERS "
            "where store_code = %s and order_date_ist = %s order by order_number", (store, day))

    def daily(self, store: str, day: str) -> dict:
        rows = self.wh.query(
            "select delivered_orders, cancelled_orders, revenue_inr from RATIONMART.MARTS.FCT_DAILY_SALES "
            "where store_code = %s and order_date_ist = %s", (store, day))
        return rows[0] if rows else {"delivered_orders": 0, "cancelled_orders": 0, "revenue_inr": 0}


# ------------------------------------------------------------------------ the Salesforce side
def standard_pricebook(sf: Salesforce) -> str:
    """The org's standard price book, made active if it is not."""
    pb = sf.query("SELECT Id, IsActive FROM Pricebook2 WHERE IsStandard = true")
    if not pb:
        raise SystemExit("This org has no standard price book.")
    if not pb[0]["IsActive"]:
        sf.update("Pricebook2", pb[0]["Id"], {"IsActive": True})
    return pb[0]["Id"]


class SalesforceOrders:
    def __init__(self, sf: Salesforce):
        self.sf = sf

    def prepare(self, store: str) -> dict:
        pricebook = standard_pricebook(self.sf)
        prod = self.sf.query(f"SELECT Id FROM Product2 WHERE ProductCode = {q(PRODUCT_CODE)} LIMIT 1")
        product = prod[0]["Id"] if prod else self.sf.create("Product2", {
            "Name": "RationMart grocery order", "ProductCode": PRODUCT_CODE, "IsActive": True,
            "Description": "One line per RationMart order, for the order's total"})
        pbe = self.sf.query(f"SELECT Id FROM PricebookEntry WHERE Pricebook2Id = {q(pricebook)} "
                            f"AND Product2Id = {q(product)} LIMIT 1")
        entry = pbe[0]["Id"] if pbe else self.sf.create("PricebookEntry", {
            "Pricebook2Id": pricebook, "Product2Id": product, "UnitPrice": 1, "IsActive": True})
        acc = self.sf.query(f"SELECT Id FROM Account WHERE AccountNumber = {q(store)} LIMIT 1")
        account = acc[0]["Id"] if acc else self.sf.create("Account", {
            "Name": f"RationMart store {store}", "AccountNumber": store, "Type": "Customer - Direct"})
        return {"account": account, "pricebook": pricebook, "entry": entry}

    def existing(self, account: str, numbers: list[str]) -> dict[str, dict]:
        found = {}
        for i in range(0, len(numbers), 100):
            part = ",".join(q(n) for n in numbers[i:i + 100])
            for r in self.sf.query(f"SELECT Id, PoNumber, Status, (SELECT Id FROM OrderItems) FROM Order "
                                   f"WHERE AccountId = {q(account)} AND PoNumber IN ({part})"):
                found[r["PoNumber"]] = {"id": r["Id"], "status": r["Status"],
                                        "items": (r.get("OrderItems") or {}).get("totalSize", 0)}
        return found

    def create_orders(self, ctx: dict, day: str, rows: list[dict]) -> list[str]:
        return self.sf.create_many("Order", [{
            "AccountId": ctx["account"], "Pricebook2Id": ctx["pricebook"], "EffectiveDate": day, "Status": "Draft",
            "PoNumber": str(r["order_number"]),
            "Description": f"RationMart order {r['order_number']}; paid by {r.get('payment_method') or 'unknown'}"
                           + ("; business order" if r.get("is_b2b") else "")} for r in rows])

    def add_items(self, ctx: dict, lines: list[tuple[str, Decimal]]) -> None:
        self.sf.create_many("OrderItem", [{
            "OrderId": oid, "PricebookEntryId": ctx["entry"], "Quantity": 1, "UnitPrice": float(amount)}
            for oid, amount in lines])

    def activate(self, ids: list[str]) -> None:
        self.sf.update_many("Order", [{"id": i, "Status": "Activated"} for i in ids])

    def orders_on(self, account: str, day: str) -> list[dict]:
        rows = self.sf.query(f"SELECT PoNumber, TotalAmount, Status FROM Order "
                             f"WHERE AccountId = {q(account)} AND EffectiveDate = {day}")
        return [{"number": r["PoNumber"], "total": r["TotalAmount"] or 0, "status": r["Status"]} for r in rows]


# ------------------------------------------------------------------------ the sync and the check
@dataclass
class Result:
    store: str
    day: str
    delivered_in_warehouse: int = 0
    cancelled_skipped: int = 0
    other_status_skipped: int = 0
    created: int = 0
    already_there: int = 0
    lines_added: int = 0
    activated: int = 0
    cancelled_but_in_salesforce: list = field(default_factory=list)


def sync(source, orders: SalesforceOrders, store: str, day: str) -> tuple[Result, dict]:
    rows = source.orders(store, day)
    res = Result(store, day)
    numberless = [r for r in rows if not r.get("order_number")]
    if numberless:  # nothing to find them by later, so sending them would duplicate on every run
        raise SystemExit(f"{len(numberless)} order(s) on {store} {day} have no order number; not syncing.")
    delivered = [r for r in rows if r["status"] == "delivered"]
    cancelled = [str(r["order_number"]) for r in rows if r["status"] == "cancelled"]
    res.delivered_in_warehouse = len(delivered)
    res.cancelled_skipped = len(cancelled)
    res.other_status_skipped = len(rows) - len(delivered) - len(cancelled)
    ctx = orders.prepare(store)
    have = orders.existing(ctx["account"], [str(r["order_number"]) for r in delivered])
    res.cancelled_but_in_salesforce = sorted(orders.existing(ctx["account"], cancelled)) if cancelled else []
    new = [r for r in delivered if str(r["order_number"]) not in have]
    res.already_there = len(delivered) - len(new)
    new_ids = orders.create_orders(ctx, day, new) if new else []
    res.created = len(new_ids)
    amount = {str(r["order_number"]): Decimal(str(r["total_inr"])) for r in delivered}
    lines = list(zip(new_ids, (amount[str(r["order_number"])] for r in new)))
    lines += [(h["id"], amount[n]) for n, h in have.items() if h["items"] == 0]
    if lines:
        orders.add_items(ctx, lines)
    res.lines_added = len(lines)
    to_activate = [oid for oid, _ in lines] + [h["id"] for h in have.values() if h["items"] > 0 and h["status"] == "Draft"]
    if to_activate:
        orders.activate(to_activate)
    res.activated = len(to_activate)
    return res, ctx


def check(source, orders: SalesforceOrders, account: str, store: str, day: str) -> dict:
    wh = source.daily(store, day)
    in_sf = orders.orders_on(account, day)
    delivered = {str(r["order_number"]): paise(r["total_inr"]) for r in source.orders(store, day) if r["status"] == "delivered"}
    sf_numbers = {r["number"] for r in in_sf}
    out = {
        "warehouse": {"delivered_orders": int(wh["delivered_orders"]), "revenue_paise": paise(wh["revenue_inr"])},
        "salesforce": {"orders": len(in_sf), "total_paise": sum(paise(r["total"]) for r in in_sf),
                       "not_activated": sorted(r["number"] for r in in_sf if r["status"] != "Activated")},
        "missing_in_salesforce": sorted(set(delivered) - sf_numbers),
        "not_delivered_in_warehouse": sorted(sf_numbers - set(delivered)),
        "amount_differs": sorted(r["number"] for r in in_sf
                                 if r["number"] in delivered and paise(r["total"]) != delivered[r["number"]]),
    }
    out["match"] = (out["warehouse"]["delivered_orders"] == out["salesforce"]["orders"]
                    and out["warehouse"]["revenue_paise"] == out["salesforce"]["total_paise"]
                    and not out["missing_in_salesforce"] and not out["not_delivered_in_warehouse"]
                    and not out["amount_differs"] and not out["salesforce"]["not_activated"])
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--store", default=os.environ.get("SF_STORE_CODE"))
    ap.add_argument("--day", default=os.environ.get("SF_DAY"))
    args = ap.parse_args()
    source = SnowflakeSource()
    store, day = (args.store, args.day) if args.store and args.day else source.pick_day(args.store)
    orders = SalesforceOrders(Salesforce.from_env())
    try:
        res, ctx = sync(source, orders, store, day)
    except SalesforceError as e:
        print(f"Salesforce refused the sync: {e}")
        return 1
    result = check(source, orders, ctx["account"], store, day)
    print(json.dumps({"sync": res.__dict__, "check": result}, indent=2))
    return 0 if result["match"] else 1


if __name__ == "__main__":
    sys.exit(main())
