"""Quote to cash, live, across Salesforce, Chargebee's test site and a throwaway Odoo: a B2B customer's
monthly ration plan from accepted quote to cancellation, months compressed with Chargebee's time machine.

The scenario (each step is a test, in order):
  day 0      a quote for the 12,000 a month plan is accepted and synced to its deal in Salesforce, and
             only then is the deal won; the sync makes it a subscription on the quoted plan
  day 15     the customer upgrades to 15,000 a month: billed for the rest of the month only
  renewals   two monthly renewals at the new price
  +10 days   the customer cancels: credited for the unused days
  books      every invoice, credit note and payment is booked in Odoo; all three systems agree

Expected amounts are worked out here from the term dates, not read from Chargebee, so a billing rule
that changes shows up as a failure. Chargebee rounds the unused share of a term to 5 decimals before
multiplying, which its docs do not say. The evidence is the live run on 993456ff (pipeline #22, an
upgrade with 16 of 31 days left): at a share of 0.51613 both the 6,193.56 credit (12,000 x 0.51613)
and the 7,741.95 charge (15,000 x 0.51613) match exactly; the exact share at Chargebee's own time of
the change gives neither. The time a change took effect is Chargebee's timestamp, because the test
site's clock runs on for a few seconds after a time travel. Runs in the `quote_to_cash` CI job; skipped without the settings.
The Chargebee test site is reset (its time machine starts afresh) at the start of every run; amounts
are in the test site's own currency.
"""
import os
import uuid
from datetime import datetime, timezone

import pytest

from integrations.chargebee.client import Chargebee, ChargebeeError
from integrations.quote_to_cash import flow as F
from integrations.salesforce.client import Salesforce
from integrations.salesforce.sync import standard_pricebook

pytestmark = pytest.mark.skipif(not (os.environ.get("CHARGEBEE_API_KEY") and os.environ.get("SF_CLIENT_ID")),
                                reason="needs the CHARGEBEE_* and SF_* settings")
DAY = 86_400
BASIC, PLUS = "ration-family-monthly", "ration-family-plus-monthly"
P1, P2 = F.PLANS[BASIC][1], F.PLANS[PLUS][1]


def new_deal(sf, name: str, account: str, close: str, **fields) -> str:
    """A deal still being negotiated."""
    return sf.create("Opportunity", {"Name": name, "AccountId": account, "CloseDate": close,
                                     "StageName": "Proposal/Price Quote", **fields})


def quote_deal(sf, deal: str, entry: str, price: float, status: str = "Accepted") -> str:
    """Quotes one plan at `price` a month, then marks the quote `status` and syncs it to the deal."""
    quote = sf.create("Quote", {"OpportunityId": deal, "Name": "QA quote", "Pricebook2Id": standard_pricebook(sf)})
    sf.create("QuoteLineItem", {"QuoteId": quote, "PricebookEntryId": entry, "Quantity": 1, "UnitPrice": price})
    sf.update("Quote", quote, {"Status": status})
    sf.update("Opportunity", deal, {"SyncedQuoteId": quote})
    return quote


def win(sf, deal: str) -> None:
    sf.update("Opportunity", deal, {"StageName": "Closed Won"})


@pytest.fixture(scope="module")
def world():
    sf, cb = Salesforce.from_env(), Chargebee.from_env()
    # Chargebee's time machine cannot travel past the real present ("Destination time cannot be later
    # than the current time", first live run on 2274560b), so the scenario starts four months ago,
    # at 00:00 UTC, and is lived through up to today (it needs about three months).
    midnight = int(datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    today = midnight - 120 * DAY
    cb.start_afresh(today)                     # a clean test site whose clock starts at that day's 00:00 UTC
    currency = F.ensure_catalog(cb)
    entries = F.ensure_products(sf)
    acc = sf.query("SELECT Id FROM Account WHERE AccountNumber = 'QA-B2B' LIMIT 1")
    account = acc[0]["Id"] if acc else sf.create("Account", {"Name": "RationMart QA B2B (test data)",
                                                             "AccountNumber": "QA-B2B"})
    run = uuid.uuid4().hex[:6]
    close = datetime.fromtimestamp(today, timezone.utc).strftime("%Y-%m-%d")
    made = []                                  # every deal of this run, deleted at the end

    def deal_for(name, **fields):
        made.append(new_deal(sf, f"QA {name} {run}", account, close, **fields))
        return made[-1]

    def clean_up():
        for oid in made:
            try:
                sf.delete("Opportunity", oid)
            except Exception as e:
                print(f"could not delete test deal {oid}: {e}")

    try:
        deal, odd = deal_for("monthly ration"), deal_for("odd price")
        quote = quote_deal(sf, deal, entries[BASIC], P1 / 100)
        quote_deal(sf, odd, entries[BASIC], 12345)
        before_win = sf.get("Opportunity", deal, ["StageName", "SyncedQuoteId"])
        win(sf, deal)
        win(sf, odd)
    except Exception:
        clean_up()
        raise
    w = {"entries": entries, "quote": quote, "before_win": before_win, "deal_for": deal_for,
         "sf": sf, "cb": cb, "genesis": today, "currency": currency, "account": account,
         "deal": deal, "odd": odd, "steps": {},
         "known": {"invoices": set(), "credit_notes": set()}}
    yield w
    clean_up()


def note(world, made: dict) -> dict:
    """Remembers the documents a step made: later steps wait for Chargebee's list to show all of them
    (its lists are eventually consistent; a document made a moment ago may not be listed yet)."""
    for k, docs in made.items():
        world["known"][k].update(d["id"] for d in docs)
    return made


def changed_at(world, stamp: int, start: int, end: int, what: str) -> int:
    """Chargebee's timestamp of a change, checked to be just after the moment travelled to."""
    target = world["cb"].now()
    print(f"{what}: term {start}..{end}, travelled to {target}, took effect at {stamp}, "
          f"unused share {F.unused_share(start, end, stamp)} (exact {(end - stamp) / (end - start):.8f})")
    assert 0 <= stamp - target <= 120, (stamp, target)
    return stamp


def total(made: dict) -> tuple[int, int]:
    return sum(i["sub_total"] for i in made["invoices"]), sum(c["sub_total"] for c in made["credit_notes"])


# ---------------------------------------------------------------- day 0: the quote
def test_the_quote_is_accepted_and_synced_before_the_deal_is_won(world):
    sf = world["sf"]
    assert world["before_win"]["StageName"] == "Proposal/Price Quote"
    assert world["before_win"]["SyncedQuoteId"] == world["quote"]
    quote = sf.query(f"SELECT Status, IsSyncing, OpportunityId, (SELECT Product2.ProductCode, Quantity, UnitPrice "
                     f"FROM QuoteLineItems) FROM Quote WHERE Id = '{world['quote']}'")[0]
    assert (quote["Status"], quote["IsSyncing"], quote["OpportunityId"]) == ("Accepted", True, world["deal"])
    lines = [(li["Product2"]["ProductCode"], li["Quantity"], F.minor(li["UnitPrice"])) for li in quote["QuoteLineItems"]["records"]]
    assert lines == [(BASIC, 1, P1)]
    opp = sf.get("Opportunity", world["deal"], ["StageName", "Amount"])      # the sync set the deal's amount
    assert opp["StageName"] == "Closed Won" and F.minor(opp["Amount"]) == P1


# ---------------------------------------------------------------- day 0: the won deal
def test_a_won_deal_becomes_a_subscription_on_its_plan(world):
    sf, cb = world["sf"], world["cb"]
    res = F.deals_to_subscriptions(sf, cb, only=[world["deal"], world["odd"]])
    world["sub"] = sub_id = f"sf-{world['deal']}"
    assert res.created == [(world["deal"], sub_id)]
    sub = cb.call("GET", f"/subscriptions/{sub_id}")["subscription"]
    assert [i["item_price_id"] for i in sub["subscription_items"]] == [BASIC] and sub["status"] == "active"
    assert sf.get("Opportunity", world["deal"], ["Chargebee_Subscription__c"])["Chargebee_Subscription__c"] == sub_id
    first = note(world, F.new_documents(cb, sub_id, world["known"], at_least=1))["invoices"]
    assert len(first) == 1 and first[0]["sub_total"] == P1, first
    world["steps"]["start"] = {"invoiced": first[0]["sub_total"], "credited": 0}
    F.pay_due(cb, sub_id, world["known"])


def test_a_deal_at_a_price_with_no_plan_is_refused_and_left_for_a_person(world):
    res = F.deals_to_subscriptions(world["sf"], world["cb"], only=[world["odd"]])
    assert res.refused == [(world["odd"], "no plan at 12345.0 a month")] and not res.created
    assert not world["sf"].get("Opportunity", world["odd"], ["Chargebee_Subscription__c"])["Chargebee_Subscription__c"]


def refused_untouched(world, deal: str, reason: str) -> None:
    """The sync refuses the deal for `reason`, and neither system has anything new for it."""
    res = F.deals_to_subscriptions(world["sf"], world["cb"], only=[deal])
    assert res.refused == [(deal, reason)] and not res.created and not res.already
    assert not world["sf"].get("Opportunity", deal, ["Chargebee_Subscription__c"])["Chargebee_Subscription__c"]
    with pytest.raises(ChargebeeError) as e:
        world["cb"].call("GET", f"/subscriptions/sf-{deal}")
    assert e.value.status == 404


def test_a_won_deal_with_no_accepted_synced_quote_is_refused_and_left_for_a_person(world):
    sf = world["sf"]
    bare = world["deal_for"]("no quote", Amount=P1 / 100)          # a plan's exact price, but no quote
    win(sf, bare)
    refused_untouched(world, bare, "no accepted, synced quote")
    draft = world["deal_for"]("draft quote")
    quote_deal(sf, draft, world["entries"][BASIC], P1 / 100, status="Draft")
    win(sf, draft)
    refused_untouched(world, draft, "no accepted, synced quote (the synced quote is Draft)")


def test_a_quote_line_not_at_its_plans_price_is_refused(world):
    """The Family plan quoted at Family Plus's price: the amount alone would have picked the wrong plan."""
    wrong = world["deal_for"]("wrong price")
    quote_deal(world["sf"], wrong, world["entries"][BASIC], P2 / 100)
    win(world["sf"], wrong)
    refused_untouched(world, wrong, f"{BASIC} is quoted at {P2 / 100} a month, its price is {P1 / 100}")


def test_running_the_deal_sync_again_creates_nothing(world):
    res = F.deals_to_subscriptions(world["sf"], world["cb"], only=[world["deal"]])
    assert res.already == [(world["deal"], world["sub"])] and not res.created
    subs = [s["id"] for s in world["cb"].list_all("/subscriptions", "subscription",
                                                   {"customer_id[is]": f"sf-{world['account']}"})]
    assert subs.count(world["sub"]) == 1 and f"sf-{world['odd']}" not in subs


# ---------------------------------------------------------------- day 15: the upgrade
def test_an_upgrade_mid_month_is_billed_for_the_rest_of_the_month_only(world):
    cb, sub_id = world["cb"], world["sub"]
    cb.travel_to(world["genesis"] + 15 * DAY)
    sub = cb.call("GET", f"/subscriptions/{sub_id}")["subscription"]
    start, end = sub["current_term_start"], sub["current_term_end"]
    resp = F.change_plan(cb, sub_id, PLUS)
    made = note(world, F.made_by(resp))
    invoiced, credited = total(made)
    at = changed_at(world, resp["invoice"]["date"], start, end, "upgrade")
    charge, credit = F.prorated(P2, start, end, at), F.prorated(P1, start, end, at)
    expected = charge - credit                              # the difference, for the days left
    print(f"upgrade: charged {invoiced} (expected {charge}), credited {credited} (expected {credit})")
    assert [i["item_price_id"] for i in resp["subscription"]["subscription_items"]] == [PLUS]
    assert abs((invoiced - credited) - expected) <= 1, (invoiced, credited, expected, made)
    assert abs(invoiced - charge) <= 1 and abs(credited - credit) <= 1, (invoiced, charge, credited, credit)
    assert 0 < expected < P2 - P1
    world["steps"]["upgrade"] = {"invoiced": invoiced, "credited": credited, "expected": expected}
    F.pay_due(cb, sub_id, world["known"])


# ---------------------------------------------------------------- the renewals
@pytest.mark.parametrize("n", [1, 2])
def test_each_renewal_bills_one_month_at_the_new_price(world, n):
    cb, sub_id = world["cb"], world["sub"]
    sub = cb.call("GET", f"/subscriptions/{sub_id}")["subscription"]
    cb.travel_to(sub["next_billing_at"] + DAY)
    made = note(world, F.new_documents(cb, sub_id, world["known"], at_least=1))
    assert [i["sub_total"] for i in made["invoices"]] == [P2] and not made["credit_notes"], made
    world["steps"][f"renewal{n}"] = {"invoiced": P2, "credited": 0}
    F.pay_due(cb, sub_id, world["known"])


# ---------------------------------------------------------------- the cancellation
def test_cancelling_credits_the_unused_days(world):
    cb, sub_id = world["cb"], world["sub"]
    sub = cb.call("GET", f"/subscriptions/{sub_id}")["subscription"]
    cb.travel_to(sub["current_term_start"] + 10 * DAY)
    start, end = sub["current_term_start"], sub["current_term_end"]
    resp = F.cancel_now(cb, sub_id)
    made = note(world, F.made_by(resp))
    invoiced, credited = total(made)
    at = changed_at(world, resp["subscription"]["cancelled_at"], start, end, "cancellation")
    expected = F.prorated(P2, start, end, at)
    print(f"cancellation: charged {invoiced}, credited {credited} (expected {expected} net)")
    assert resp["subscription"]["status"] == "cancelled"
    assert abs((credited - invoiced) - expected) <= 1, (invoiced, credited, expected, made)
    world["steps"]["cancel"] = {"invoiced": invoiced, "credited": credited, "expected": expected}


def test_the_whole_life_of_the_subscription_adds_up(world):
    docs = F.documents(world["cb"], world["sub"], world["known"], wait_s=F.LIST_WAIT_S)
    billed = sum(i["sub_total"] for i in docs["invoices"]) - sum(c["sub_total"] for c in docs["credit_notes"])
    assert {k: {d["id"] for d in v} for k, v in docs.items()} == world["known"], "a document no step made"
    s = world["steps"]
    expected = P1 + s["upgrade"]["expected"] + 2 * P2 - s["cancel"]["expected"]
    assert abs(billed - expected) <= 2, (billed, expected, s)


# ---------------------------------------------------------------- the books
@pytest.fixture(scope="module")
def books(world):
    from integrations.odoo.client import Odoo
    odoo = Odoo.from_env().connect()
    cur = F.setup_books(odoo, world["currency"])
    return {"odoo": odoo, "currency_id": cur}


def test_every_document_and_payment_is_booked_in_odoo(world, books):
    res = F.to_books(world["cb"], books["odoo"], world["sub"], "RationMart QA B2B (test data)", books["currency_id"],
                     expect=world["known"])
    docs = F.documents(world["cb"], world["sub"], world["known"], wait_s=F.LIST_WAIT_S)
    assert (res.invoices, res.credit_notes) == (len(docs["invoices"]), len(docs["credit_notes"])) and res.already == 0
    assert res.payments == sum(1 for i in docs["invoices"] if i.get("amount_paid"))


def test_billing_and_the_books_agree_to_the_paisa(world, books):
    r = F.reconcile(world["cb"], books["odoo"], world["sub"], world["known"])
    assert r["match"], r
    assert r["chargebee"]["invoiced"] > 0 and r["chargebee"]["credited"] > 0 and r["chargebee"]["paid"] > 0


def test_booking_again_creates_nothing(world, books):
    res = F.to_books(world["cb"], books["odoo"], world["sub"], "RationMart QA B2B (test data)", books["currency_id"],
                     expect=world["known"])
    assert (res.invoices, res.credit_notes, res.payments) == (0, 0, 0) and res.already > 0
    assert F.reconcile(world["cb"], books["odoo"], world["sub"], world["known"])["match"]


def test_salesforce_still_points_at_the_subscription_that_was_billed(world):
    sub_id = world["sf"].get("Opportunity", world["deal"], ["Chargebee_Subscription__c"])["Chargebee_Subscription__c"]
    assert world["cb"].call("GET", f"/subscriptions/{sub_id}")["subscription"]["status"] == "cancelled"
