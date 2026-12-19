"""Live tests of RationMart's Salesforce configuration (integrations/salesforce/config, deployed by
integrations/salesforce/deploy.py): the validation rules, the review flow and its Rs 5,000 boundary,
what the read-only support user can and cannot do, and the same rules seen through the Lightning
screens. They run in the `salesforce` CI job; without the Salesforce settings they are skipped.

Every order a test makes is on its own account, "RationMart QA (test data)", never on a store's
account, and is deleted again, so the warehouse match is untouched."""
import os
import re
import secrets
import uuid
from datetime import date, timedelta
from pathlib import Path

import pytest

from integrations.salesforce import deploy as D
from integrations.salesforce import sync as S
from integrations.salesforce.client import Salesforce, SalesforceError, q

pytestmark = pytest.mark.skipif(not os.environ.get("SF_CLIENT_ID"), reason="needs the SF_* settings")
HAS_JWT = bool(os.environ.get("SF_JWT_KEY_B64"))
HAS_SUPPORT = bool(os.environ.get("SF_SUPPORT_CLIENT_ID"))
SHOTS = Path("reports/ui")
PAST = (date.today() - timedelta(days=7)).isoformat()


@pytest.fixture(scope="module")
def sf():
    return Salesforce.from_env()


@pytest.fixture(scope="module")
def ctx(sf):
    """The price book entry the sync uses, and an account just for test orders."""
    base = S.SalesforceOrders(sf).prepare("QA")          # store code QA: the sync's own setup, on a test account
    sf.update("Account", base["account"], {"Name": "RationMart QA (test data)"})
    made = []
    yield {**base, "made": made}
    for oid in made:                                     # activated orders cannot be deleted: back to Draft first
        try:
            sf.update("Order", oid, {"Status": "Draft"})
        except SalesforceError:
            pass
        try:
            sf.delete("Order", oid)
        except SalesforceError:
            pass


def new_order(sf, ctx, amount, *, activate=False, **fields):
    oid = sf.create("Order", {"AccountId": ctx["account"], "Pricebook2Id": ctx["pricebook"], "EffectiveDate": PAST,
                              "Status": "Draft", "PoNumber": f"QA-{uuid.uuid4().hex[:10]}", **fields})
    ctx["made"].append(oid)
    if amount is not None:
        sf.create("OrderItem", {"OrderId": oid, "PricebookEntryId": ctx["entry"], "Quantity": 1, "UnitPrice": amount})
    if activate:
        sf.update("Order", oid, {"Status": "Activated"})
    return oid


def refused(e: SalesforceError) -> str:
    return " ".join(str(x.get("message", "")) for x in e.errors if isinstance(x, dict))


# ---------------------------------------------------------------- validation rules

def test_an_order_without_its_ration_number_is_refused(sf, ctx):
    with pytest.raises(SalesforceError) as e:
        sf.create("Order", {"AccountId": ctx["account"], "EffectiveDate": PAST, "Status": "Draft"})
    assert "FIELD_CUSTOM_VALIDATION_EXCEPTION" in e.value.codes
    assert "RationMart order number" in refused(e.value)


def test_an_order_starting_in_the_future_is_refused_and_today_is_allowed(sf, ctx):
    tomorrow = (date.today() + timedelta(days=2)).isoformat()     # two days: clear of time-zone edges
    with pytest.raises(SalesforceError) as e:
        new_order(sf, ctx, None, EffectiveDate=tomorrow)
    assert "FIELD_CUSTOM_VALIDATION_EXCEPTION" in e.value.codes and "future" in refused(e.value)
    assert new_order(sf, ctx, None, EffectiveDate=(date.today() - timedelta(days=1)).isoformat())


def test_clearing_the_ration_number_on_an_existing_order_is_refused(sf, ctx):
    oid = new_order(sf, ctx, 100)          # a draft, so nothing but the rule can stop the edit
    with pytest.raises(SalesforceError) as e:
        sf.update("Order", oid, {"PoNumber": ""})
    assert "FIELD_CUSTOM_VALIDATION_EXCEPTION" in e.value.codes


# ---------------------------------------------------------------- the review flow

def flag(sf, oid):
    return sf.query(f"SELECT Review_Required__c FROM Order WHERE Id = {q(oid)}")[0]["Review_Required__c"]


@pytest.mark.parametrize("amount,expected", [(4999.99, False), (5000.00, True), (12500.00, True), (450.00, False)])
def test_an_activated_order_is_flagged_for_review_from_5000(sf, ctx, amount, expected):
    oid = new_order(sf, ctx, amount, activate=True)
    assert flag(sf, oid) is expected


def test_a_large_order_is_not_flagged_while_still_a_draft(sf, ctx):
    oid = new_order(sf, ctx, 8000)
    assert flag(sf, oid) is False
    sf.update("Order", oid, {"Status": "Activated"})
    assert flag(sf, oid) is True


def test_the_flow_is_active(sf):
    d = sf.tooling_query("SELECT ActiveVersionId, LatestVersionId FROM FlowDefinition "
                         "WHERE DeveloperName = 'RM_Order_Review_Flag'")[0]
    assert d["ActiveVersionId"] and d["ActiveVersionId"] == d["LatestVersionId"]


# ---------------------------------------------------------------- the read-only support user

support_only = pytest.mark.skipif(not HAS_SUPPORT, reason="needs SF_SUPPORT_CLIENT_ID and SF_SUPPORT_CLIENT_SECRET")


@pytest.fixture(scope="module")
def support():
    return Salesforce.from_env("SF_SUPPORT")


@support_only
def test_the_support_token_is_the_support_user_with_only_its_permission_set(sf, support):
    who = sf.query(f"SELECT Alias, Profile.Name FROM User WHERE Id = {q(support.user_id)}")[0]
    assert who["Alias"] == "rmsupp"
    sets = {r["PermissionSet"]["Name"] for r in sf.query(
        f"SELECT PermissionSet.Name FROM PermissionSetAssignment WHERE AssigneeId = {q(support.user_id)} "
        "AND PermissionSet.IsOwnedByProfile = false")}
    assert sets == {"RM_Support_Read"}


@support_only
def test_support_sees_the_stores_orders_and_the_review_flag(support):
    rows = support.query("SELECT PoNumber, TotalAmount, Status, Review_Required__c FROM Order "
                         "WHERE Account.AccountNumber != 'QA' LIMIT 5")
    assert rows and all(r["Status"] == "Activated" for r in rows)


@support_only
def test_support_cannot_change_a_draft_order_for_lack_of_permission(sf, support, ctx):
    # a draft, so Salesforce's activated-order lock cannot be what stops it: only the permission set
    oid = new_order(sf, ctx, 300)
    before = sf.get("Order", oid, ["Description"])["Description"]
    with pytest.raises(SalesforceError) as e:
        support.update("Order", oid, {"Description": "changed by support"})
    # Salesforce's answer to a user with no Edit permission on Order (live run on 69b9fe03): this code,
    # with this message; the activated-order lock uses the same code with a different message
    assert "CANNOT_INSERT_UPDATE_ACTIVATE_ENTITY" in e.value.codes, e.value
    assert any("entity type cannot be updated: Order" in str(x.get("message", "")) for x in e.value.errors), e.value
    assert sf.get("Order", oid, ["Description"])["Description"] == before


@support_only
def test_support_cannot_change_an_activated_order(sf, support, ctx):
    # refused either by the permission set or by Salesforce's lock on activated orders
    # (CANNOT_INSERT_UPDATE_ACTIVATE_ENTITY, seen on the live run of cd24d06a); what matters is nothing changes
    oid = new_order(sf, ctx, 300, activate=True)
    before = sf.get("Order", oid, ["Description", "Status"])
    with pytest.raises(SalesforceError) as e:
        support.update("Order", oid, {"Description": "changed by support"})
    assert set(e.value.codes) & {"INSUFFICIENT_ACCESS", "INSUFFICIENT_ACCESS_OR_READONLY",
                                 "CANNOT_INSERT_UPDATE_ACTIVATE_ENTITY"}, e.value
    after = sf.get("Order", oid, ["Description", "Status"])
    assert (after["Description"], after["Status"]) == (before["Description"], before["Status"])


@support_only
def test_support_cannot_create_or_delete_orders(sf, support, ctx):
    tag = f"QA-support-{uuid.uuid4().hex[:8]}"
    with pytest.raises(SalesforceError):
        support.create("Order", {"AccountId": ctx["account"], "EffectiveDate": PAST, "Status": "Draft", "PoNumber": tag})
    assert sf.query(f"SELECT Id FROM Order WHERE PoNumber = {q(tag)}") == []
    oid = new_order(sf, ctx, None)
    with pytest.raises(SalesforceError):
        support.delete("Order", oid)
    assert sf.query(f"SELECT Id FROM Order WHERE Id = {q(oid)}")


@support_only
def test_support_cannot_give_itself_more_access(sf, support):
    admin_set = sf.query("SELECT Id FROM PermissionSet WHERE Name = 'RM_CI_Admin'")[0]["Id"]
    with pytest.raises(SalesforceError):
        support.create("PermissionSetAssignment", {"AssigneeId": support.user_id, "PermissionSetId": admin_set})
    assert sf.query(f"SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = {q(support.user_id)} "
                    f"AND PermissionSetId = {q(admin_set)}") == []


# ---------------------------------------------------------------- the Lightning screens (Playwright)

def for_screens(user: Salesforce, username: str) -> Salesforce:
    """The same user logged in with the JWT bearer flow, whose token carries the "web" scope the screens
    need; without SF_JWT_KEY_B64, the user as it is. Everything but the screens keeps using `user`."""
    if not HAS_JWT:
        return user
    web = Salesforce.from_jwt(username, version=user.version)
    assert web.user_id == user.user_id, "the JWT login is a different user"
    return web


@pytest.fixture(scope="module")
def sf_screens(sf):
    return for_screens(sf, sf.query(f"SELECT Username FROM User WHERE Id = {q(sf.user_id)}")[0]["Username"])


@pytest.fixture(scope="module")
def support_screens(sf, support):
    uid, username = D.ensure_support_user(sf)
    if HAS_JWT:
        finish_first_sign_in(sf, uid, lambda: for_screens(support, username))
    return for_screens(support, username)


PASSWORD_PAGE = "Change Your Password"


def finish_first_sign_in(admin: Salesforce, uid: str, login) -> None:
    """Until a new user has chosen a password and a security question, Salesforce shows them only
    "Change Your Password", however they log in (live runs on 16b48583, f56b7766 and 55740958: setting a
    password through the API is not enough). So this completes that page once, as the user would, with
    random answers that are not kept or shown: the user logs in by token. Later runs do not see the page.
    `login()` is a new login each time, as a password being set can end the user's sessions."""
    p, browser, page = browser_page(login(), "/lightning/page/home")
    asked = page.get_by_text(PASSWORD_PAGE).count() > 0
    browser.close()
    p.stop()
    if not asked:
        return
    current, refused = secrets.token_urlsafe(24) + "aA1", None
    try:
        admin.set_password(uid, current)
    except SalesforceError as e:                         # raised anew: its traceback would show the password
        refused = str(e)
    if refused:
        pytest.fail(f"the support user's password could not be set: {refused}", pytrace=False)
    p, browser, page = browser_page(login(), "/lightning/page/home")
    try:
        problem = fill_password_page(page, current)
        if problem:
            page.evaluate("document.querySelectorAll('input').forEach(i => { i.value = '' })")
            shot(page, "support-password-FAILED")
            pytest.fail(f"the support user's first sign-in could not be completed: {problem}", pytrace=False)
    finally:
        browser.close()
        p.stop()


def fill_password_page(page, current: str) -> str | None:
    """Completes the page; returns what went wrong, never an error itself: its traceback would show what
    was typed. The boxes are, in order: current password, new, again, answer (its question is preset)."""
    new, answer = (secrets.token_urlsafe(24) + "aA1" for _ in range(2))
    try:
        boxes = page.locator("input:visible:not([type=submit]):not([type=button])")
        boxes.first.wait_for()
        if boxes.count() not in (3, 4):
            return f"{boxes.count()} boxes on the page, expected 3 or 4"
        for i, value in enumerate((current, new, new, answer)[:boxes.count()]):
            boxes.nth(i).press_sequentially(value)
        page.get_by_role("button", name="Change Password").click()
        page.get_by_text(PASSWORD_PAGE).first.wait_for(state="hidden")
    except Exception as e:
        return type(e).__name__
    return None


def browser_page(user: Salesforce, ret_url: str):
    """Opens the screens as this token's user.

    A client-credentials token is granted only the "api" scope, even when its app also allows "web", and
    both ways into the screens (singleaccess, frontdoor.jsp) need "web" (live run on 69b9fe03). So with
    such a token these tests skip with that reason; with the JWT login (SF_JWT_KEY_B64), being refused is
    a failure. The address that opens the screens is a login: it is never shown in an error."""
    pw = pytest.importorskip("playwright.sync_api")
    import urllib.parse
    try:
        url, way = user.frontdoor_url(ret_url), "singleaccess"
    except (SalesforceError, KeyError) as e:
        refused = str(e)
        # the older way in: frontdoor.jsp with the token itself (never logged or saved)
        url, way = (f"{user.domain}/secur/frontdoor.jsp?sid={urllib.parse.quote(user.token)}"
                    f"&retURL={urllib.parse.quote(ret_url)}"), "frontdoor.jsp"
    p = pw.sync_playwright().start()
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    page.set_default_timeout(60_000)
    problem = None
    try:
        page.goto(url)
    except Exception as e:                               # its message and traceback carry the address
        problem = type(e).__name__
    if problem:
        browser.close()
        p.stop()
        pytest.fail(f"the Salesforce screens did not open by {way} ({problem})", pytrace=False)
    try:
        page.wait_for_load_state("networkidle", timeout=20_000)
    except pw.TimeoutError:
        pass                                             # Lightning may keep a connection busy; each test waits for what it needs
    if way == "frontdoor.jsp" and ("/login" in page.url or "login.salesforce" in page.url
                                   or page.locator("input#username").count()):
        browser.close()
        p.stop()
        reason = (f"this token cannot open the Salesforce screens: singleaccess refused ({refused}); "
                  "frontdoor.jsp landed on the login page")
        pytest.fail(reason, pytrace=False) if HAS_JWT else pytest.skip(reason)
    return p, browser, page


def shot(page, name):
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def offers_edit(page) -> bool:
    """Whether the order's page offers Edit: as a button, or in any "Show more actions" menu (the header's
    is the first, where Edit sits for a user with several actions)."""
    from playwright.sync_api import TimeoutError as Slow
    edit = re.compile(r"^Edit$")
    if page.get_by_role("button", name=edit).count():
        return True
    more = page.get_by_role("button", name="Show more actions")
    for i in range(more.count()):
        if not more.nth(i).is_visible():
            continue
        try:
            more.nth(i).click(timeout=10_000)
        except Slow:                                     # something lies over it, such as a welcome pop-up
            more.nth(i).dispatch_event("click")
        try:
            page.get_by_role("menuitem").first.wait_for(timeout=10_000)
        except Slow:
            continue                                     # (a menu that never opens fails the admin's test)
        if page.get_by_role("menuitem", name=edit).count():
            return True
        page.keyboard.press("Escape")
    return False


def test_ui_an_activated_order_shows_its_number_status_and_review_flag(sf, sf_screens, ctx):
    oid = new_order(sf, ctx, 6200, activate=True)
    po = sf.get("Order", oid, ["PoNumber"])["PoNumber"]
    p, browser, page = browser_page(sf_screens, f"/lightning/r/Order/{oid}/view")
    try:
        page.get_by_role("tab", name="Details").click()
        page.get_by_text(po).first.wait_for()
        assert page.get_by_text("Activated").first.is_visible()
        assert page.get_by_text("Review required").first.is_visible()
        shot(page, "order-activated")
        assert offers_edit(page)                         # so that not finding it for support means something
    except Exception:
        shot(page, "order-activated-FAILED")
        raise
    finally:
        browser.close()
        p.stop()


def test_ui_clearing_the_ration_number_shows_the_rule_and_saves_nothing(sf, sf_screens, ctx):
    oid = new_order(sf, ctx, None)
    po = sf.get("Order", oid, ["PoNumber"])["PoNumber"]
    p, browser, page = browser_page(sf_screens, f"/lightning/r/Order/{oid}/edit")
    try:
        box = page.get_by_label("PO Number")
        box.wait_for()
        box.fill("")
        page.get_by_role("button", name="Save", exact=True).click()
        page.get_by_text("needs its RationMart order number").first.wait_for()
        shot(page, "rule-in-the-screen")
    except Exception:
        shot(page, "rule-in-the-screen-FAILED")
        raise
    finally:
        browser.close()
        p.stop()
    assert sf.get("Order", oid, ["PoNumber"])["PoNumber"] == po


@support_only
def test_ui_support_sees_an_order_without_an_edit_button(sf, support_screens, ctx):
    oid = new_order(sf, ctx, 700, activate=True)
    po = sf.get("Order", oid, ["PoNumber"])["PoNumber"]
    p, browser, page = browser_page(support_screens, f"/lightning/r/Order/{oid}/view")
    try:
        page.get_by_role("tab", name="Details").click()
        page.get_by_text(po).first.wait_for()
        assert page.get_by_role("button", name=re.compile(r"^Edit$")).count() == 0
        shot(page, "support-read-only")
        assert not offers_edit(page)
    except Exception:
        shot(page, "support-read-only-FAILED")
        raise
    finally:
        browser.close()
        p.stop()
