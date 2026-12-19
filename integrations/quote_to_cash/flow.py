"""Quote to cash across three systems, the chain GitLab's business systems run (Salesforce -> Zuora ->
NetSuite), built here with free stand-ins for the last two:

  Salesforce (CRM)          a quote for RationMart's monthly ration plan is accepted and the B2B deal won
  Chargebee (billing)       it becomes a subscription: invoices, prorated upgrades, renewals, credits
  Odoo Community (books)    every invoice, credit note and payment is booked in the accounts

Every step is safe to run again: records are keyed by the other system's id (the subscription id is
the deal's id; an Odoo entry carries the Chargebee document id in its reference) and nothing is
created twice. reconcile() then compares the three systems to the paisa.

Amounts in Chargebee are in the currency's minor unit (paise for INR, cents for USD).
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

from integrations.chargebee.client import Chargebee, ChargebeeError
from integrations.salesforce.client import Salesforce, q
from integrations.salesforce.sync import standard_pricebook

FAMILY = "rationmart-monthly-ration"
PLANS = {  # item price id -> (plan name, monthly price in the test site's currency, minor units)
    "ration-family-monthly": ("Monthly ration: Family", 1_200_000),
    "ration-family-plus-monthly": ("Monthly ration: Family Plus", 1_500_000),
}


def minor(x) -> int:
    return int((Decimal(str(x)) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def unused_share(start: int, end: int, at: int) -> Decimal:
    """The part of a term [start, end) left from `at` on, rounded to 5 decimals as Chargebee does
    (not in its docs; worked out from a live run, see test_q2c_live.py)."""
    return (Decimal(end - at) / Decimal(end - start)).quantize(Decimal("0.00001"), rounding=ROUND_HALF_UP)


def prorated(amount: int, start: int, end: int, at: int) -> int:
    """The share of `amount` for the rest of a term [start, end) from `at` on, in minor units."""
    return int((Decimal(amount) * unused_share(start, end, at)).quantize(Decimal(1), rounding=ROUND_HALF_UP))


# ------------------------------------------------------------------------ Chargebee: the plans
def ensure_catalog(cb: Chargebee) -> str:
    """Creates the plan family, plans and monthly prices if they are missing; returns the currency."""
    def get_or_create(get_path, create_path, params):
        try:
            return cb.call("GET", get_path)
        except ChargebeeError as e:
            if e.status != 404:
                raise
            return cb.call("POST", create_path, params)

    get_or_create(f"/item_families/{FAMILY}", "/item_families", {"id": FAMILY, "name": "RationMart monthly ration"})
    currency = None
    for price_id, (name, amount) in PLANS.items():
        item_id = price_id.removesuffix("-monthly")
        get_or_create(f"/items/{item_id}", "/items", {"id": item_id, "name": name, "type": "plan",
                                                     "item_family_id": FAMILY})
        p = get_or_create(f"/item_prices/{price_id}", "/item_prices", {
            "id": price_id, "item_id": item_id, "name": f"{name} (monthly)", "pricing_model": "flat_fee",
            "price": amount, "period": 1, "period_unit": "month"})["item_price"]
        if p["price"] != amount:
            raise SystemExit(f"{price_id} is priced {p['price']} in Chargebee, expected {amount}")
        currency = p["currency_code"]
    return currency


def plan_for(amount_minor: int) -> str | None:
    return next((pid for pid, (_, price) in PLANS.items() if price == amount_minor), None)


# ------------------------------------------------------------------------ Salesforce: the same plans, to quote
def ensure_products(sf: Salesforce) -> dict[str, str]:
    """One product per plan, its ProductCode the Chargebee item price id, in the standard price book at
    the plan's price. Creates what is missing; returns item price id -> price book entry id."""
    pricebook, entries = standard_pricebook(sf), {}
    for price_id, (name, amount) in PLANS.items():
        prod = sf.query(f"SELECT Id FROM Product2 WHERE ProductCode = {q(price_id)} AND IsActive = true LIMIT 1")
        product = prod[0]["Id"] if prod else sf.create("Product2", {
            "Name": name, "ProductCode": price_id, "IsActive": True,
            "Description": "Monthly plan; the product code is its Chargebee item price id"})
        pbe = sf.query(f"SELECT Id, UnitPrice, IsActive FROM PricebookEntry WHERE Pricebook2Id = {q(pricebook)} "
                       f"AND Product2Id = {q(product)} LIMIT 1")
        if pbe and (minor(pbe[0]["UnitPrice"]) != amount or not pbe[0]["IsActive"]):
            raise SystemExit(f"{price_id} is {pbe[0]['UnitPrice']} (active: {pbe[0]['IsActive']}) in Salesforce's "
                             f"standard price book, expected {amount / 100} and active")
        entries[price_id] = pbe[0]["Id"] if pbe else sf.create("PricebookEntry", {
            "Pricebook2Id": pricebook, "Product2Id": product, "UnitPrice": amount / 100, "IsActive": True})
    return entries


# ------------------------------------------------------------------------ Salesforce -> Chargebee
@dataclass
class DealSync:
    created: list = field(default_factory=list)       # (opportunity id, subscription id)
    already: list = field(default_factory=list)
    refused: list = field(default_factory=list)       # (opportunity id, reason): a person decides


def won_deals(sf: Salesforce, only: list[str] | None = None) -> list[dict]:
    where = "StageName = 'Closed Won'" + (f" AND Id IN ({','.join(q(i) for i in only)})" if only else "")
    return sf.query(f"SELECT Id, Name, AccountId, Account.Name, Chargebee_Subscription__c, SyncedQuoteId "
                    f"FROM Opportunity WHERE {where}")


def synced_quotes(sf: Salesforce, deals: list[dict]) -> dict[str, dict]:
    """The quote synced to each deal, with its lines, by quote id."""
    ids = [d["SyncedQuoteId"] for d in deals if d.get("SyncedQuoteId")]
    found = {}
    for i in range(0, len(ids), 100):
        for quote in sf.query("SELECT Id, Status, (SELECT Product2.ProductCode, Quantity, TotalPrice FROM QuoteLineItems) "
                              f"FROM Quote WHERE Id IN ({','.join(q(x) for x in ids[i:i + 100])})"):
            found[quote["Id"]] = quote
    return found


def quoted_plan(quote: dict | None) -> tuple[str | None, str]:
    """The plan a deal's synced quote sells, as (item price id, ""), or (None, why a person must look).
    The plan is the line's product; the price agreed (after any discount) must be that plan's price."""
    if not quote:
        return None, "no accepted, synced quote"
    if quote["Status"] != "Accepted":
        return None, f"no accepted, synced quote (the synced quote is {quote['Status']})"
    lines = (quote.get("QuoteLineItems") or {}).get("records", [])
    if len(lines) != 1 or lines[0]["Quantity"] != 1:
        return None, "the quote is not for one plan: " + (", ".join(
            f"{li['Quantity']:g} x {li['Product2']['ProductCode']}" for li in lines) or "no lines")
    code, price = lines[0]["Product2"]["ProductCode"], lines[0]["TotalPrice"]
    if plan_for(minor(price)) is None:
        return None, f"no plan at {price} a month"
    if code not in PLANS:
        return None, f"{code} is not a plan"
    if minor(price) != PLANS[code][1]:
        return None, f"{code} is quoted at {price} a month, its price is {PLANS[code][1] / 100}"
    return code, ""


def deals_to_subscriptions(sf: Salesforce, cb: Chargebee, only: list[str] | None = None) -> DealSync:
    """Each won deal becomes a subscription on the plan its accepted, synced quote sells."""
    out = DealSync()
    deals = won_deals(sf, only)
    quotes = synced_quotes(sf, deals)
    for opp in deals:
        sub_id = f"sf-{opp['Id']}"
        if opp.get("Chargebee_Subscription__c"):
            out.already.append((opp["Id"], opp["Chargebee_Subscription__c"]))
            continue
        price, reason = quoted_plan(quotes.get(opp.get("SyncedQuoteId")))
        if not price:
            out.refused.append((opp["Id"], reason))
            continue
        try:                                   # created before but not written back (a run cut short)
            cb.call("GET", f"/subscriptions/{sub_id}")
        except ChargebeeError as e:
            if e.status != 404:
                raise
            cust_id = f"sf-{opp['AccountId']}"
            try:
                cb.call("GET", f"/customers/{cust_id}")
            except ChargebeeError as e2:
                if e2.status != 404:
                    raise
                cb.call("POST", "/customers", {"id": cust_id, "company": opp["Account"]["Name"],
                                               "first_name": "Accounts", "last_name": "Team", "auto_collection": "off"})
            cb.call("POST", f"/customers/{cust_id}/subscription_for_items", {
                "id": sub_id, "auto_collection": "off",
                "subscription_items": [{"item_price_id": price, "quantity": 1}]})
        sf.update("Opportunity", opp["Id"], {"Chargebee_Subscription__c": sub_id})
        out.created.append((opp["Id"], sub_id))
    return out


# ------------------------------------------------------------------------ Chargebee: billing events
KINDS = {"invoices": ("/invoices", "invoice"), "credit_notes": ("/credit_notes", "credit_note")}
# How long to wait for Chargebee's lists to show a new document. Its docs give no limit; on the live
# run of 993456ff an invoice was still not listed more than 9 minutes after it was made.
LIST_WAIT_S, LIST_POLL_S = 1200, 10


def listed_ids(cb: Chargebee, sub_id: str) -> dict[str, list[str]]:
    return {k: [d["id"] for d in cb.list_all(path, key, {"subscription_id[is]": sub_id})]
            for k, (path, key) in KINDS.items()}


def read_documents(cb: Chargebee, ids: dict) -> dict[str, list[dict]]:
    """Documents read one by one by id (kind -> ids): always current, and no list is needed."""
    return {k: [cb.call("GET", f"{path}/{i}")[key] for i in ids.get(k, ())] for k, (path, key) in KINDS.items()}


def documents(cb: Chargebee, sub_id: str, expect: dict | None = None, wait_s: int = 0) -> dict[str, list[dict]]:
    """The subscription's invoices and credit notes, each as it is now.

    Chargebee's list calls are eventually consistent ("Read consistency" in its API docs): a document
    made a moment ago may not be listed yet, and a listed one may show an older state. So the list is
    used only to find the ids, every document is then read on its own (always current), and a caller
    that knows which documents exist (`expect`: kind -> ids) waits up to `wait_s` for the list to
    catch up, then fails naming what is still missing."""
    deadline = time.time() + wait_s
    while True:
        ids = listed_ids(cb, sub_id)
        missing = {k: sorted(set((expect or {}).get(k, ())) - set(v)) for k, v in ids.items()}
        if not any(missing.values()):
            break
        if time.time() >= deadline:
            raise RuntimeError(f"Chargebee has not listed {missing} for {sub_id} after {wait_s}s")
        time.sleep(LIST_POLL_S)
    return read_documents(cb, ids)


def new_documents(cb: Chargebee, sub_id: str, known: dict, at_least: int,
                  wait_s: int = LIST_WAIT_S) -> dict[str, list[dict]]:
    """Documents not in `known` (kind -> ids), waiting until at least `at_least` of them are listed:
    for documents Chargebee makes on its own, such as a renewal, where no call hands back their ids."""
    deadline = time.time() + wait_s
    while True:
        new = {k: [i for i in v if i not in known.get(k, ())] for k, v in listed_ids(cb, sub_id).items()}
        if sum(len(v) for v in new.values()) >= at_least or time.time() >= deadline:
            return read_documents(cb, new)
        time.sleep(LIST_POLL_S)


def made_by(resp: dict) -> dict[str, list[dict]]:
    """The documents a billing call made, from its own response (current, unlike a list)."""
    return {"invoices": [resp["invoice"]] if resp.get("invoice") else [],
            "credit_notes": list(resp.get("credit_notes") or [])}


def pay_due(cb: Chargebee, sub_id: str, known: dict | None = None) -> int:
    """Records a bank transfer for every invoice still due (customers pay by transfer, as B2B does).
    With `known` (kind -> ids) those invoices are read by id, without waiting for the list."""
    paid = 0
    for inv in (read_documents(cb, known) if known else documents(cb, sub_id))["invoices"]:
        if inv["status"] == "payment_due":
            cb.call("POST", f"/invoices/{inv['id']}/record_payment", {
                "transaction": {"amount": inv["amount_due"], "payment_method": "bank_transfer", "date": cb.now()}})
            paid += 1
    return paid


def change_plan(cb: Chargebee, sub_id: str, price_id: str) -> dict:
    return cb.call("POST", f"/subscriptions/{sub_id}/update_for_items", {
        "subscription_items": [{"item_price_id": price_id, "quantity": 1}], "replace_items_list": True,
        "prorate": True, "invoice_immediately": True})          # subscription, invoice, credit_notes


def cancel_now(cb: Chargebee, sub_id: str) -> dict:
    return cb.call("POST", f"/subscriptions/{sub_id}/cancel_for_items", {
        "cancel_option": "immediately", "credit_option_for_current_term_charges": "prorate",
        "unbilled_charges_option": "invoice", "refundable_credits_handling": "no_action"})  # subscription, invoice, credit_notes


# ------------------------------------------------------------------------ Chargebee -> Odoo (the books)
def setup_books(odoo, currency: str) -> int:
    """The fresh company keeps its books in the billing currency, on Odoo's generic chart of accounts."""
    if not odoo.do("account.journal", "search", [("type", "=", "sale")]):
        company_id = odoo.search_read("res.company", [], ["id"])[0]["id"]
        odoo.do("account.chart.template", "try_loading", "generic_coa", company_id)
    cur = odoo.do("res.currency", "search", [("name", "=", currency)], context={"active_test": False})
    if not cur:
        raise SystemExit(f"Odoo has no currency {currency}")
    odoo.do("res.currency", "write", cur, {"active": True})
    company = odoo.search_read("res.company", [], ["currency_id"])[0]
    if company["currency_id"][0] != cur[0]:
        odoo.do("res.company", "write", [company["id"]], {"currency_id": cur[0]})
    return cur[0]


def partner(odoo, cust_id: str, name: str) -> int:
    found = odoo.do("res.partner", "search", [("ref", "=", cust_id)])
    return found[0] if found else odoo.do("res.partner", "create", {"name": name, "ref": cust_id, "is_company": True})


def entry_lines(doc: dict) -> list[tuple[str, int]]:
    """A Chargebee document as lines that add up to its total exactly: each line after its discount,
    then the tax, if any. Refuses a document whose parts do not add up."""
    lines = [(li.get("description") or li.get("entity_id") or "Charge", li["amount"] - li.get("discount_amount", 0))
             for li in doc.get("line_items", [])]
    if doc.get("tax"):
        lines.append(("Tax (as charged in Chargebee)", doc["tax"]))
    if sum(a for _, a in lines) != doc["total"]:
        raise ValueError(f"{doc['id']}: lines add up to {sum(a for _, a in lines)}, total is {doc['total']}")
    return lines


@dataclass
class BooksSync:
    invoices: int = 0
    credit_notes: int = 0
    payments: int = 0
    already: int = 0


def to_books(cb: Chargebee, odoo, sub_id: str, company: str, currency_id: int,
             expect: dict | None = None) -> BooksSync:
    """Books every document of the subscription; `expect` (kind -> ids) waits for Chargebee's list to show them."""
    out = BooksSync()
    docs = documents(cb, sub_id, expect, wait_s=LIST_WAIT_S if expect else 0)
    if not (docs["invoices"] or docs["credit_notes"]):
        return out
    cust = (docs["invoices"] or docs["credit_notes"])[0]["customer_id"]
    pid = partner(odoo, cust, company)
    for kind, move_type in (("invoices", "out_invoice"), ("credit_notes", "out_refund")):
        for doc in docs[kind]:
            found = odoo.do("account.move", "search", [("ref", "=", doc["id"]), ("move_type", "=", move_type)])
            if found:
                out.already += 1
                move_id = found[0]
            else:
                move_id = odoo.do("account.move", "create", {
                    "move_type": move_type, "partner_id": pid, "ref": doc["id"], "currency_id": currency_id,
                    "invoice_date": _date(doc["date"]),
                    "invoice_line_ids": [(0, 0, {"name": n, "quantity": 1, "price_unit": a / 100, "tax_ids": [(6, 0, [])]})
                                         for n, a in entry_lines(doc)]})
                odoo.do("account.move", "action_post", [move_id])
                setattr(out, kind, getattr(out, kind) + 1)
            if kind == "invoices" and doc.get("amount_paid"):
                # Only what the books do not have yet: an invoice settled partly by credit stays partly
                # paid in Odoo, so "not fully paid" does not mean the transfer is missing.
                move = odoo.search_read("account.move", [("id", "=", move_id)], ["amount_total", "amount_residual"])[0]
                owed = doc["amount_paid"] - (minor(move["amount_total"]) - minor(move["amount_residual"]))
                if owed > 0:
                    ctx = {"active_model": "account.move", "active_ids": [move_id]}
                    wiz = odoo.do("account.payment.register", "create",
                                  {"amount": owed / 100, "payment_date": _date(doc.get("paid_at") or doc["date"]),
                                   "communication": f"{doc['id']} paid in Chargebee"}, context=ctx)
                    odoo.do("account.payment.register", "action_create_payments", [wiz], context=ctx)
                    out.payments += 1
    return out


def _date(epoch: int) -> str:
    from datetime import datetime, timezone
    return datetime.fromtimestamp(int(epoch), timezone.utc).strftime("%Y-%m-%d")


# ------------------------------------------------------------------------ all three, side by side
def reconcile(cb: Chargebee, odoo, sub_id: str, expect: dict | None = None) -> dict:
    docs = documents(cb, sub_id, expect, wait_s=LIST_WAIT_S if expect else 0)
    cb_side = {"invoiced": sum(i["total"] for i in docs["invoices"]),
               "credited": sum(c["total"] for c in docs["credit_notes"]),
               "paid": sum(i.get("amount_paid", 0) for i in docs["invoices"]),
               "documents": sorted([i["id"] for i in docs["invoices"]] + [c["id"] for c in docs["credit_notes"]])}
    refs = cb_side["documents"]
    moves = odoo.search_read("account.move", [("ref", "in", refs), ("state", "=", "posted")],
                             ["ref", "move_type", "amount_total", "amount_residual"]) if refs else []
    books = {"invoiced": sum(minor(m["amount_total"]) for m in moves if m["move_type"] == "out_invoice"),
             "credited": sum(minor(m["amount_total"]) for m in moves if m["move_type"] == "out_refund"),
             "paid": sum(minor(m["amount_total"]) - minor(m["amount_residual"]) for m in moves if m["move_type"] == "out_invoice"),
             "documents": sorted(m["ref"] for m in moves)}
    return {"chargebee": cb_side, "books": books,
            "missing_in_books": sorted(set(cb_side["documents"]) - set(books["documents"])),
            "match": all(cb_side[k] == books[k] for k in ("invoiced", "credited", "paid", "documents"))}
