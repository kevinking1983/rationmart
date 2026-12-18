"""Live tests against a real Salesforce org and the real Snowflake marts. They run only when the
Salesforce and Snowflake settings are present (the `salesforce` CI job); otherwise they are skipped.
Every record a test makes for itself is deleted again; the synced orders stay (that is the point)."""
import os
import re
import uuid

import pytest

from integrations.salesforce import sync as S
from integrations.salesforce.client import Salesforce, SalesforceError

pytestmark = pytest.mark.skipif(not (os.environ.get("SF_CLIENT_ID") and os.environ.get("SNOWFLAKE_ACCOUNT")),
                                reason="needs SF_* and Snowflake settings")


@pytest.fixture(scope="module")
def sf():
    return Salesforce.from_env()


@pytest.fixture(scope="module")
def run(sf):
    source = S.SnowflakeSource()
    store, day = (os.environ["SF_STORE_CODE"], os.environ["SF_DAY"]) if os.environ.get("SF_DAY") else source.pick_day(os.environ.get("SF_STORE_CODE"))
    orders = S.SalesforceOrders(sf)
    first, ctx = S.sync(source, orders, store, day)
    return {"source": source, "orders": orders, "store": store, "day": day, "first": first, "ctx": ctx}


def test_login_with_client_credentials_and_latest_api(sf):
    assert float(sf.version) >= 60
    assert sf.query("SELECT Id FROM Organization LIMIT 1")


def test_record_create_read_update_delete(sf):
    name = f"QA temp {uuid.uuid4().hex[:8]}"
    rid = sf.create("Account", {"Name": name, "AccountNumber": "QA-TEMP"})
    try:
        assert sf.get("Account", rid, ["Name"])["Name"] == name
        sf.update("Account", rid, {"Name": name + " edited"})
        assert sf.get("Account", rid, ["Name"])["Name"] == name + " edited"
    finally:
        sf.delete("Account", rid)
    assert sf.query(f"SELECT Id FROM Account WHERE Id = '{rid}'") == []


def test_an_order_without_its_date_is_refused(sf, run):
    # carries its order number, so the only thing missing is the date (the RM_Needs_Ration_Number rule
    # would otherwise answer first: found when that rule was deployed, pipeline on 36ca5c67)
    with pytest.raises(SalesforceError) as e:
        sf.create("Order", {"AccountId": run["ctx"]["account"], "Status": "Draft", "PoNumber": "QA-no-date"})
    assert "REQUIRED_FIELD_MISSING" in e.value.codes


def test_one_bad_record_in_a_batch_creates_nothing(sf):
    tag = f"QA batch {uuid.uuid4().hex[:8]}"
    with pytest.raises(SalesforceError) as e:
        sf.create_many("Account", [{"Name": tag}, {"AccountNumber": "no name"}])
    assert "REQUIRED_FIELD_MISSING" in e.value.codes
    assert sf.query(f"SELECT Id FROM Account WHERE Name = '{tag}'") == []


def test_the_day_in_salesforce_matches_the_warehouse_to_the_paisa(run):
    r = run["first"]
    assert r.delivered_in_warehouse > 0 and r.created + r.already_there == r.delivered_in_warehouse
    chk = S.check(run["source"], run["orders"], run["ctx"]["account"], run["store"], run["day"])
    assert chk["match"], chk


def test_cancelled_orders_are_never_sent(run):
    cancelled = [str(o["order_number"]) for o in run["source"].orders(run["store"], run["day"]) if o["status"] == "cancelled"]
    assert cancelled, "the chosen day has cancelled orders"
    assert run["orders"].existing(run["ctx"]["account"], cancelled) == {}


def test_a_second_run_changes_nothing(run):
    again, _ = S.sync(run["source"], run["orders"], run["store"], run["day"])
    assert (again.created, again.lines_added, again.activated) == (0, 0, 0)
    assert again.already_there == run["first"].delivered_in_warehouse


def test_an_order_left_without_its_line_is_finished_by_the_next_run(sf, run):
    o = sf.query(f"SELECT Id, (SELECT Id FROM OrderItems) FROM Order WHERE AccountId = '{run['ctx']['account']}' "
                 f"AND EffectiveDate = {run['day']} LIMIT 1")[0]
    sf.update("Order", o["Id"], {"Status": "Draft"})
    for item in o["OrderItems"]["records"]:
        sf.delete("OrderItem", item["Id"])
    broken = S.check(run["source"], run["orders"], run["ctx"]["account"], run["store"], run["day"])
    assert not broken["match"]
    fixed, _ = S.sync(run["source"], run["orders"], run["store"], run["day"])
    assert (fixed.created, fixed.lines_added, fixed.activated) == (0, 1, 1)
    assert S.check(run["source"], run["orders"], run["ctx"]["account"], run["store"], run["day"])["match"]


def test_no_personal_data_reached_salesforce(sf, run):
    rows = sf.query(f"SELECT PoNumber, Description FROM Order WHERE AccountId = '{run['ctx']['account']}'")
    text = " ".join(f"{r['PoNumber']} {r['Description']}" for r in rows)
    assert not re.search(r"(?<!\d)[6-9]\d{9}(?!\d)|@", text)
