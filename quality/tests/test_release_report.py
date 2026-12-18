"""The release report must tell the truth: failures, untested workflows and blocking defects all
stop a release, and nothing is reported as tested unless a test for it actually ran."""
import json
from pathlib import Path

import yaml

from quality import release_report as rr

MAP = {"workflows": [
    {"id": "HR-01", "name": "Checkout", "why": "sales stop", "tests": ["supabase/tests/checkout.sql", "place-order/"]},
    {"id": "HR-02", "name": "Payments", "why": "paid twice", "tests": ["cashfree-webhook/"]},
    {"id": "HR-03", "name": "Refunds", "why": "money lost", "tests": ["supabase/tests/money-rules.sql"]},
]}
NO_DEFECTS = {"ok": True, "items": [], "error": ""}


def write(tmp: Path, name: str, xml: str) -> None:
    (tmp / name).write_text(xml)


def setup(tmp: Path, *, checkout_fails=False, with_payments=True):
    (tmp / "map.yml").write_text(yaml.safe_dump(MAP))
    (tmp / "risks.yml").write_text(yaml.safe_dump({"risks": [
        {"id": "R-01", "risk": "e2e not here", "impact": "screens", "owner": "Kevin", "status": "open"},
        {"id": "R-02", "risk": "old", "impact": "-", "status": "closed"}]}))
    fail = '<failure message="refund above order total was allowed">boom</failure>' if checkout_fails else ""
    write(tmp, "sql.xml", f'''<testsuite name="supabase/tests/checkout.sql"><testcase classname="supabase/tests/checkout.sql"
        name="checkout" file="supabase/tests/checkout.sql">{fail}</testcase></testsuite>''')
    write(tmp, "deno.xml", '''<testsuites><testsuite name="./place-order/idempotency.test.ts">
        <testcase name="same key twice makes one order" classname="./place-order/idempotency.test.ts"/></testsuite></testsuites>''')
    if with_payments:
        write(tmp, "deno2.xml", '''<testsuites><testsuite name="./cashfree-webhook/handler.test.ts">
            <testcase name="forged signature refused" classname="./cashfree-webhook/handler.test.ts"/>
            <testcase name="skipped one" classname="./cashfree-webhook/handler.test.ts"><skipped/></testcase>
            </testsuite></testsuites>''')


def run(tmp, defects=NO_DEFECTS):
    return rr.build([str(tmp / "*.xml")], tmp / "map.yml", tmp / "risks.yml", defects=defects)


def test_untested_workflow_blocks_release_and_is_named(tmp_path):
    setup(tmp_path)
    r = run(tmp_path)
    by = {w["id"]: w for w in r["workflows"]}
    assert by["HR-01"]["status"] == "passed" and by["HR-01"]["passed"] == 2
    assert by["HR-03"]["status"] == "not tested"
    assert r["decision"] == "Not ready to release"
    assert any("HR-03" in x and "no test run" in x for x in r["reasons"])
    assert r["totals"]["workflows_tested"] == 2 and r["totals"]["workflows_planned"] == 3


def test_skipped_tests_do_not_count_as_tested(tmp_path):
    setup(tmp_path)
    r = run(tmp_path)
    assert r["totals"]["skipped"] == 1
    assert {w["id"]: w for w in r["workflows"]}["HR-02"]["passed"] == 1


def test_a_failure_is_reported_with_its_message(tmp_path):
    setup(tmp_path, checkout_fails=True)
    r = run(tmp_path)
    hr1 = {w["id"]: w for w in r["workflows"]}["HR-01"]
    assert hr1["status"] == "failed" and "refund above order total" in hr1["failures"][0]["message"]
    assert "**Failed**" in rr.to_markdown(r)


def test_blocking_defects_and_unknown_defects_stop_a_release(tmp_path):
    MAP["workflows"][2]["tests"].append("place-order/")   # make every workflow tested
    try:
        setup(tmp_path)
        ok = run(tmp_path)
        assert ok["decision"] == "Ready to release" and ok["reasons"] == []
        bad = run(tmp_path, {"ok": True, "error": "", "items": [
            {"iid": 7, "title": "Refund twice", "url": "u", "severity": "high", "workflows": ["HR-03"]}]})
        assert bad["decision"] == "Not ready to release" and "#7" in bad["reasons"][0]
        unknown = run(tmp_path, {"ok": False, "items": [], "error": "403"})
        assert unknown["decision"] == "Not ready to release"
        assert unknown["totals"]["defects_open"] is None
        assert "Unknown: 403" in rr.to_markdown(unknown)
    finally:
        MAP["workflows"][2]["tests"].remove("place-order/")


def test_only_open_risks_are_listed(tmp_path):
    setup(tmp_path)
    r = run(tmp_path)
    assert [k["id"] for k in r["risks"]] == ["R-01"]


def test_unreadable_junit_counts_as_a_failure_not_a_pass(tmp_path):
    setup(tmp_path)
    write(tmp_path, "broken.xml", "<testsuite><testcase")
    r = run(tmp_path)
    assert r["totals"]["failed"] == 1


def test_real_workflow_map_is_well_formed():
    wfs = yaml.safe_load((Path(rr.__file__).parent / "high-risk-workflows.yml").read_text())["workflows"]
    ids = [w["id"] for w in wfs]
    assert len(ids) == len(set(ids)) and all(w["tests"] and w["why"] and w["name"] for w in wfs)


def test_report_json_round_trips(tmp_path):
    setup(tmp_path)
    json.dumps(run(tmp_path))
