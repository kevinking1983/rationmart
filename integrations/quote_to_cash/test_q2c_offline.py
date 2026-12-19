"""The quote-to-cash rules without the live systems: Chargebee's encoding, the proration sums, which
deals become subscriptions, how documents are booked, and that the reconciliation notices a gap."""
import pytest

from integrations.chargebee.client import ChargebeeError, form
from integrations.quote_to_cash import flow as F


def test_lists_are_encoded_the_way_chargebee_expects():
    got = form({"id": "s1", "auto_collection": "off", "prorate": True,
                "subscription_items": [{"item_price_id": "a", "quantity": 1}, {"item_price_id": "b", "quantity": 2}],
                "transaction": {"amount": 500, "payment_method": "bank_transfer"}, "skip": None})
    assert got == [("id", "s1"), ("auto_collection", "off"), ("prorate", "true"),
                   ("subscription_items[item_price_id][0]", "a"), ("subscription_items[quantity][0]", "1"),
                   ("subscription_items[item_price_id][1]", "b"), ("subscription_items[quantity][1]", "2"),
                   ("transaction[amount]", "500"), ("transaction[payment_method]", "bank_transfer")]


def test_proration_is_the_share_of_the_term_left():
    day = 86_400
    assert F.prorated(300_000, 0, 30 * day, 15 * day) == 150_000           # half a 30-day month left
    assert F.prorated(300_000, 0, 31 * day, 15 * day) == 154_839           # 16/31, rounded half up
    assert F.prorated(100, 0, 3 * day, 1 * day) == 67                      # 66.67 -> 67
    # Chargebee rounds the share to 5 decimals first: the live upgrade on 993456ff, 16 days and some seconds left
    assert F.prorated(1_500_000, 0, 31 * day, 15 * day - 12) == 774_195
    assert F.prorated(1_200_000, 0, 31 * day, 15 * day - 12) == 619_356
    assert F.minor(12000.0) == 1_200_000 and F.minor("0.105") == 11


def test_a_deal_maps_to_a_plan_only_at_an_exact_price():
    assert F.plan_for(1_200_000) == "ration-family-monthly" and F.plan_for(1_500_000) == "ration-family-plus-monthly"
    assert F.plan_for(1_234_500) is None and F.plan_for(0) is None


class FakeCB:
    def __init__(self):
        self.customers, self.subs, self.calls = {}, {}, []

    def call(self, method, path, params=None):
        self.calls.append((method, path, params))
        parts = path.strip("/").split("/")
        if method == "GET" and parts[0] in ("customers", "subscriptions") and len(parts) == 2:
            store = self.customers if parts[0] == "customers" else self.subs
            if parts[1] not in store:
                raise ChargebeeError(404, {"api_error_code": "resource_not_found"})
            return {parts[0][:-1]: store[parts[1]]}
        if method == "POST" and path == "/customers":
            self.customers[params["id"]] = params
            return {"customer": params}
        if method == "POST" and parts[-1] == "subscription_for_items":
            self.subs[params["id"]] = {**params, "customer_id": parts[1]}
            return {"subscription": self.subs[params["id"]]}
        raise AssertionError(path)


class FakeSF:
    def __init__(self, opps, quotes=()):
        self.opps = {o["Id"]: o for o in opps}
        self.quotes = {x["Id"]: x for x in quotes}

    def query(self, soql):
        if "FROM Quote WHERE" in soql:
            return [dict(x) for x in self.quotes.values() if x["Id"] in soql]
        return [dict(o) for o in self.opps.values() if o["Id"] in soql]

    def update(self, sobject, rid, fields):
        self.opps[rid].update(fields)


def opp(i, amount, sub=None, quoted=True):
    return {"Id": i, "Name": i, "Amount": amount, "AccountId": "001A", "Account": {"Name": "Shop"},
            "Chargebee_Subscription__c": sub, "SyncedQuoteId": f"0Q0{i}" if quoted else None}


FAMILY, PLUS = "ration-family-monthly", "ration-family-plus-monthly"


def quote(i, price, code=FAMILY, status="Accepted", quantity=1.0, lines=1):
    return {"Id": f"0Q0{i}", "Status": status, "QuoteLineItems": {"records": [
        {"Product2": {"ProductCode": code}, "Quantity": quantity, "TotalPrice": price}] * lines} if lines else None}


def test_won_deals_become_subscriptions_once_and_odd_prices_wait_for_a_person():
    cb, sf = FakeCB(), FakeSF([opp("006A", 12000.0), opp("006B", 999.0), opp("006C", 15000.0, "sf-006C")],
                           [quote("006A", 12000.0), quote("006B", 999.0), quote("006C", 15000.0, PLUS)])
    res = F.deals_to_subscriptions(sf, cb, only=["006A", "006B", "006C"])
    assert res.created == [("006A", "sf-006A")] and res.already == [("006C", "sf-006C")]
    assert res.refused == [("006B", "no plan at 999.0 a month")]
    assert cb.subs["sf-006A"]["subscription_items"] == [{"item_price_id": "ration-family-monthly", "quantity": 1}]
    assert cb.subs["sf-006A"]["auto_collection"] == "off" and sf.opps["006A"]["Chargebee_Subscription__c"] == "sf-006A"
    again = F.deals_to_subscriptions(sf, cb, only=["006A"])
    assert not again.created and again.already == [("006A", "sf-006A")] and len(cb.subs) == 1


def test_the_plan_comes_from_the_quote_line_not_the_deals_amount():
    cb, sf = FakeCB(), FakeSF([opp("006A", 12000.0)], [quote("006A", 15000.0, PLUS)])
    assert F.deals_to_subscriptions(sf, cb, only=["006A"]).created == [("006A", "sf-006A")]
    assert cb.subs["sf-006A"]["subscription_items"] == [{"item_price_id": PLUS, "quantity": 1}]


@pytest.mark.parametrize("synced, reason", [
    (None, "no accepted, synced quote"),
    (quote("006A", 12000.0, status="Draft"), "no accepted, synced quote (the synced quote is Draft)"),
    (quote("006A", 15000.0), f"{FAMILY} is quoted at 15000.0 a month, its price is 12000.0"),
    (quote("006A", 11999.99), "no plan at 11999.99 a month"),
    (quote("006A", 12000.0, "RM-ORDER"), "RM-ORDER is not a plan"),
    (quote("006A", 24000.0, quantity=2.0), f"the quote is not for one plan: 2 x {FAMILY}"),
    (quote("006A", 12000.0, lines=2), f"the quote is not for one plan: 1 x {FAMILY}, 1 x {FAMILY}"),
    (quote("006A", 0, lines=0), "the quote is not for one plan: no lines")])
def test_a_deal_without_a_sound_quote_waits_for_a_person(synced, reason):
    cb = FakeCB()
    sf = FakeSF([opp("006A", 12000.0, quoted=synced is not None)], [synced] if synced else [])
    res = F.deals_to_subscriptions(sf, cb, only=["006A"])
    assert res.refused == [("006A", reason)] and not res.created
    assert not cb.calls and sf.opps["006A"]["Chargebee_Subscription__c"] is None


class FakeShelf:
    """Salesforce's products and standard price book."""

    def __init__(self):
        self.rows = {"Product2": [], "PricebookEntry": []}

    def query(self, soql):
        if "FROM Pricebook2" in soql:
            return [{"Id": "01sSTD", "IsActive": True}]
        table, key = ("Product2", "ProductCode") if "FROM Product2" in soql else ("PricebookEntry", "Product2Id")
        return [r for r in self.rows[table] if f"{key} = '{r[key]}'" in soql]

    def create(self, sobject, fields):
        self.rows[sobject].append({**fields, "Id": f"{sobject}-{len(self.rows[sobject])}"})
        return self.rows[sobject][-1]["Id"]


def test_each_plan_is_a_product_at_its_price_created_once():
    sf = FakeShelf()
    first = F.ensure_products(sf)
    assert F.ensure_products(sf) == first and set(first) == set(F.PLANS) and len(sf.rows["Product2"]) == 2
    assert [(p["ProductCode"], e["Pricebook2Id"], F.minor(e["UnitPrice"])) for p, e in
            zip(sf.rows["Product2"], sf.rows["PricebookEntry"])] == [(FAMILY, "01sSTD", 1_200_000), (PLUS, "01sSTD", 1_500_000)]
    sf.rows["PricebookEntry"][0]["UnitPrice"] = 11000.0
    with pytest.raises(SystemExit, match="ration-family-monthly is 11000.0"):
        F.ensure_products(sf)


def test_a_run_cut_short_after_creating_the_subscription_only_writes_it_back():
    cb, sf = FakeCB(), FakeSF([opp("006A", 12000.0)], [quote("006A", 12000.0)])
    cb.subs["sf-006A"] = {"id": "sf-006A"}                     # created, but Salesforce never heard
    res = F.deals_to_subscriptions(sf, cb, only=["006A"])
    assert res.created == [("006A", "sf-006A")] and len(cb.subs) == 1
    assert not [c for c in cb.calls if c[0] == "POST"]
    assert sf.opps["006A"]["Chargebee_Subscription__c"] == "sf-006A"


def test_a_document_is_booked_line_by_line_and_must_add_up():
    inv = {"id": "1", "total": 1_179_000, "tax": 0, "line_items": [
        {"description": "Family Plus", "amount": 1_200_000, "discount_amount": 21_000}]}
    assert F.entry_lines(inv) == [("Family Plus", 1_179_000)]
    taxed = {"id": "2", "total": 1_260_000, "tax": 60_000, "line_items": [{"description": "Family", "amount": 1_200_000}]}
    assert F.entry_lines(taxed) == [("Family", 1_200_000), ("Tax (as charged in Chargebee)", 60_000)]
    with pytest.raises(ValueError, match="lines add up to 1200000, total is 1200001"):
        F.entry_lines({"id": "3", "total": 1_200_001, "line_items": [{"amount": 1_200_000}]})


class FakeOdoo:
    """Odoo's accounts in memory: posted moves with totals and what is still owed."""

    def __init__(self):
        self.moves, self.partners, self.registered = {}, {}, []

    def do(self, model, method, *args, context=None, **kw):
        if model == "res.partner" and method == "search":
            return [pid for pid, p in self.partners.items() if p["ref"] == args[0][0][2]]
        if model == "res.partner" and method == "create":
            pid = len(self.partners) + 1
            self.partners[pid] = args[0]
            return pid
        if model == "account.move" and method == "search":
            ref, mt = args[0][0][2], args[0][1][2]
            return [i for i, m in self.moves.items() if m["ref"] == ref and m["move_type"] == mt]
        if model == "account.move" and method == "create":
            v = args[0]
            total = round(sum(l[2]["price_unit"] * l[2]["quantity"] for l in v["invoice_line_ids"]), 2)
            mid = len(self.moves) + 1
            self.moves[mid] = {**v, "id": mid, "amount_total": total, "amount_residual": total, "state": "draft",
                               "payment_state": "not_paid"}
            return mid
        if model == "account.move" and method == "action_post":
            for mid in args[0]:
                self.moves[mid]["state"] = "posted"
            return True
        if model == "account.payment.register" and method == "create":
            self.registered.append((context["active_ids"][0], args[0]["amount"]))
            return len(self.registered)
        if model == "account.payment.register" and method == "action_create_payments":
            mid, amount = self.registered[args[0][0] - 1]
            m = self.moves[mid]
            m["amount_residual"] = round(m["amount_residual"] - amount, 2)
            m["payment_state"] = "paid" if m["amount_residual"] == 0 else "partial"
            return True
        raise AssertionError((model, method, args))

    def search_read(self, model, domain, fields):
        assert model == "account.move"
        rows = list(self.moves.values())
        for f, op, v in domain:
            rows = [r for r in rows if (r[f] in v if op == "in" else r[f] == v)]
        return [{k: r[k] for k in fields + ["id"]} for r in rows]


DOCS = {"invoices": [
    {"id": "INV-1", "customer_id": "sf-001A", "date": 1_767_225_600, "total": 1_200_000, "amount_paid": 1_200_000,
     "line_items": [{"description": "Family", "amount": 1_200_000}]},
    {"id": "INV-2", "customer_id": "sf-001A", "date": 1_768_521_600, "total": 145_161, "amount_paid": 0,
     "line_items": [{"description": "Family Plus (prorated)", "amount": 145_161}]}],
    "credit_notes": [{"id": "CN-1", "customer_id": "sf-001A", "date": 1_770_000_000, "total": 96_774,
                      "line_items": [{"description": "Unused days", "amount": 96_774}]}]}


@pytest.fixture
def docs(monkeypatch):
    monkeypatch.setattr(F, "documents", lambda cb, sub, *a, **kw: DOCS)


def test_booking_mirrors_every_document_and_payment_then_reconciles(docs):
    odoo = FakeOdoo()
    res = F.to_books(None, odoo, "sf-006A", "Shop", 1)
    assert (res.invoices, res.credit_notes, res.payments, res.already) == (2, 1, 1, 0)
    assert {m["ref"]: (m["move_type"], m["amount_total"]) for m in odoo.moves.values()} == {
        "INV-1": ("out_invoice", 12000.0), "INV-2": ("out_invoice", 1451.61), "CN-1": ("out_refund", 967.74)}
    r = F.reconcile(None, odoo, "sf-006A")
    assert r["match"] and r["books"]["paid"] == 1_200_000 and r["books"]["credited"] == 96_774


def test_booking_twice_creates_and_pays_nothing_more(docs):
    odoo = FakeOdoo()
    F.to_books(None, odoo, "sf-006A", "Shop", 1)
    again = F.to_books(None, odoo, "sf-006A", "Shop", 1)
    assert (again.invoices, again.credit_notes, again.payments, again.already) == (0, 0, 0, 3)
    assert len(odoo.moves) == 3 and len(odoo.registered) == 1


def test_an_invoice_settled_partly_by_credit_is_paid_once(monkeypatch):
    """An upgrade: 7,741.95 charged, 6,193.56 of it covered by the credit note, 1,548.39 by transfer."""
    part = {"invoices": [{"id": "7", "customer_id": "sf-001A", "date": 1_768_521_600, "total": 774_195,
                          "amount_paid": 154_839, "line_items": [{"description": "Plus", "amount": 774_195}]}],
            "credit_notes": [{"id": "CN-5", "customer_id": "sf-001A", "date": 1_768_521_600, "total": 619_356,
                              "line_items": [{"description": "Family, unused", "amount": 619_356}]}]}
    monkeypatch.setattr(F, "documents", lambda cb, sub, *a, **kw: part)
    odoo = FakeOdoo()
    assert F.to_books(None, odoo, "s", "Shop", 1).payments == 1
    again = F.to_books(None, odoo, "s", "Shop", 1)
    assert (again.payments, again.already) == (0, 2) and odoo.registered == [(1, 1548.39)]
    r = F.reconcile(None, odoo, "s")
    assert r["match"] and r["books"]["paid"] == 154_839


def test_the_reconciliation_notices_a_missing_document_and_a_wrong_amount(docs):
    odoo = FakeOdoo()
    F.to_books(None, odoo, "sf-006A", "Shop", 1)
    cn = next(m for m in odoo.moves.values() if m["ref"] == "CN-1")
    cn["state"] = "cancel"
    r = F.reconcile(None, odoo, "sf-006A")
    assert not r["match"] and r["missing_in_books"] == ["CN-1"]
    cn["state"] = "posted"
    next(m for m in odoo.moves.values() if m["ref"] == "INV-2")["amount_total"] = 1451.60
    assert not F.reconcile(None, odoo, "sf-006A")["match"]


# ---------------------------------------------------------------- Chargebee's lists lag behind its writes
class LaggingCB:
    """Like Chargebee: retrieving a document is always current, but its list shows a new document only
    some reads later, and a listed document may show an older status (first live run on 7d8d4b1d)."""

    def __init__(self, lag):
        self.docs = {"invoices": {}, "credit_notes": {}}
        self.listed = {"invoices": {}, "credit_notes": {}}   # id -> (stale copy, list reads until visible)
        self.lag, self.paid = lag, []

    def add(self, kind, doc):
        self.docs[kind][doc["id"]] = doc
        self.listed[kind][doc["id"]] = [dict(doc), self.lag]

    def list_all(self, path, key, params):
        kind = "invoices" if key == "invoice" else "credit_notes"
        out = []
        for i, entry in self.listed[kind].items():
            if entry[1] <= 0:
                out.append(entry[0])
            entry[1] -= 1
        return out

    def call(self, method, path, params=None):
        parts = path.strip("/").split("/")
        if method == "GET":
            return {parts[0][:-1]: self.docs[parts[0]][parts[1]]}
        if parts[-1] == "record_payment":
            self.paid.append(parts[1])
            self.docs["invoices"][parts[1]]["status"] = "paid"
            return {}
        raise AssertionError(path)

    def now(self):
        return 1_770_000_000


def test_waiting_for_documents_a_step_made_until_the_list_shows_them(monkeypatch):
    monkeypatch.setattr(F.time, "sleep", lambda s: None)
    cb = LaggingCB(lag=2)
    cb.add("invoices", {"id": "7", "status": "payment_due", "amount_due": 300})
    assert F.documents(cb, "sub")["invoices"] == []                       # a plain list misses it
    docs = F.documents(cb, "sub", expect={"invoices": {"7"}}, wait_s=60)
    assert [d["id"] for d in docs["invoices"]] == ["7"]


def test_a_document_the_list_never_shows_fails_naming_it(monkeypatch):
    monkeypatch.setattr(F.time, "sleep", lambda s: None)
    clock = iter(range(0, 10_000, 10))
    monkeypatch.setattr(F.time, "time", lambda: next(clock))
    cb = LaggingCB(lag=10**6)
    cb.add("credit_notes", {"id": "CN-2"})
    with pytest.raises(RuntimeError, match="CN-2"):
        F.documents(cb, "sub", expect={"credit_notes": {"CN-2"}}, wait_s=30)


def test_documents_are_read_one_by_one_so_a_stale_list_status_is_not_used(monkeypatch):
    cb = LaggingCB(lag=0)
    cb.add("invoices", {"id": "8", "status": "payment_due", "amount_due": 500})
    cb.docs["invoices"]["8"]["status"] = "paid"                            # the list still says payment_due
    assert F.documents(cb, "sub")["invoices"][0]["status"] == "paid"
    assert F.pay_due(cb, "sub") == 0 and cb.paid == []


def test_known_invoices_are_paid_without_waiting_for_the_list():
    cb = LaggingCB(lag=10**6)
    cb.add("invoices", {"id": "7", "status": "payment_due", "amount_due": 300})
    assert F.pay_due(cb, "sub", {"invoices": {"7"}, "credit_notes": set()}) == 1 and cb.paid == ["7"]


def test_a_renewal_is_found_as_the_one_new_document(monkeypatch):
    monkeypatch.setattr(F.time, "sleep", lambda s: None)
    cb = LaggingCB(lag=0)
    cb.add("invoices", {"id": "1", "status": "paid"})
    cb.lag = 3
    cb.add("invoices", {"id": "2", "status": "payment_due", "amount_due": 900})
    new = F.new_documents(cb, "sub", {"invoices": {"1"}}, at_least=1, wait_s=60)
    assert [d["id"] for d in new["invoices"]] == ["2"] and new["credit_notes"] == []


def test_the_documents_a_billing_call_made_come_from_its_response():
    assert F.made_by({"subscription": {}, "invoice": {"id": "9"}, "credit_notes": [{"id": "CN-1"}]}) == {
        "invoices": [{"id": "9"}], "credit_notes": [{"id": "CN-1"}]}
    assert F.made_by({"subscription": {}}) == {"invoices": [], "credit_notes": []}
