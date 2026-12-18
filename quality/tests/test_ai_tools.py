"""The checks around the AI tools, tested with a stand-in model that gives known-bad answers.
Each wrong answer below is one the checks must catch: that is what makes an AI draft safe to read."""
import json
from pathlib import Path

import pytest

from quality.ai import draft_defect as dd, draft_tests as dt, summarize_release as sr
from quality.ai.llm import Fake, redact

SPEC = (Path(dt.__file__).parent / "specs" / "family-cart.md").read_text()


def case(covers, title="t", kind="edge", expected="refused with LIST_FULL"):
    return {"title": title, "covers": covers, "kind": kind, "steps": ["do it"], "expected": expected}


# ---------- test case drafter ----------

def test_spec_has_twelve_criteria():
    assert list(dt.read_criteria(SPEC)) == [f"AC-{i}" for i in range(1, 13)]


class ByPrompt(Fake):
    """A stand-in model that answers from what it is asked about."""

    def __init__(self, fn):
        super().__init__()
        self.fn = fn

    def chat(self, system, user):
        self.prompts.append(user)
        a = self.fn(user)
        return a if isinstance(a, str) else json.dumps(a)


def which(prompt):
    import re
    return re.search(r"Criterion (AC-\d+)", prompt).group(1)


def good(ac):
    code = {"AC-3": "ALREADY_IN_HOUSEHOLD", "AC-4": "HOUSEHOLD_FULL", "AC-6": "LIST_FULL", "AC-7": "NOT_YOURS",
            "AC-8": "PAYER_ONLY and BEING_ORDERED"}.get(ac, "the refusal")
    return [case([ac], f"{ac} works", "happy", f"{ac} succeeds and the list shows it"),
            {**case([ac], f"{ac} refused", "failure", f"refused with {code}"), "steps": [f"break the rule of {ac}"]}]


def test_one_request_per_criterion_and_every_gap_named(tmp_path):
    def answer(prompt):
        ac = which(prompt)
        if ac == "AC-1":   # what a small model does: a made-up criterion, an empty case, no expected result
            return {"cases": good(ac) + [case(["AC-99"], "ghost"), case(["AC-1"], "nothing", expected=""),
                                         {"title": "no covers", "kind": "happy", "steps": ["s"], "expected": "invite works"}]}
        if ac == "AC-6" and "Still missing" not in prompt:   # no case checks LIST_FULL
            return {"cases": [case([ac], "add items", "happy", "items are added")]}
        if ac == "AC-7":   # the "wrong user" copies seen on the real run
            return {"cases": good(ac) + [{**good(ac)[1], "title": "AC-7 refused - wrong user"}]}
        if ac == "AC-11":
            return "not json at all"
        return {"cases": good(ac)}
    llm = ByPrompt(answer)
    r = dt.draft(SPEC, llm, tmp_path, "family-cart")
    first = [p for p in llm.prompts if "Still missing" not in p]
    assert [which(p) for p in first] == [f"AC-{i}" for i in range(1, 13)]
    retried = {which(p): p for p in llm.prompts if "Still missing" in p}
    assert set(retried) == {"AC-6", "AC-11"} and "no case checks LIST_FULL" in retried["AC-6"]
    assert r["gaps"] == {"AC-11": ["no case"]} and r["not_covered"] == ["AC-11"]
    assert any("AC-99" in p for p in r["problems"]) and any('"nothing"' in p for p in r["problems"])
    assert any("nearly the same" in p and "wrong user" in p for p in r["problems"])
    assert any(c["title"] == "no covers" and c["covers"] == ["AC-1"] for c in r["cases"])
    md = dt.to_markdown(r)
    assert "11 of 12 criteria fully covered" in md and "For a person to write:** AC-11: no case" in md
    trace = [json.loads(l) for l in (tmp_path / "trace.jsonl").read_text().splitlines()]
    assert len(trace) == 14 and all(t["decided_by"] is None for t in trace)


def test_gaps_need_the_error_code_not_just_a_case():
    acs = dt.read_criteria(SPEC)
    cases = [dict(case(["AC-8"], "only one code", expected="refused with PAYER_ONLY"))]
    assert dt.gaps(cases, {"AC-8": acs["AC-8"]}) == {"AC-8": ["no case checks BEING_ORDERED"]}


# ---------- defect drafter ----------

LOG = """not ok 3 - refund above the order total is refused
Error: refund_order: expected REFUND_TOO_LARGE, got success
    at supabase/tests/money-rules.sql:212
customer +91 98480 22334 wrote to ravi@example.com"""
FAIL = {"workflow": "HR-03", "workflow_name": "Refunds", "why": "money", "test": "supabase/tests/money-rules.sql :: money-rules",
        "message": LOG}


def test_personal_data_is_masked_before_the_model_sees_it(tmp_path):
    llm = Fake({"title": "x", "evidence": []})
    trace = dd.Trace(tmp_path, "draft_defect", llm)
    dd.draft_one(FAIL, "", llm, trace, {})
    assert "98480" not in llm.prompts[0] and "ravi@example.com" not in llm.prompts[0]
    assert "[phone]" in llm.prompts[0] and "[email]" in llm.prompts[0]
    assert redact("call 9848022334 or +91-98480-22334") == "call [phone] or [phone]"


def test_invented_evidence_is_removed_and_real_evidence_kept(tmp_path):
    answer = {"title": "Refund larger than the order total is accepted", "summary": "s", "steps_to_reproduce": ["a"],
              "expected": "refused", "actual": "accepted",
              "evidence": ["Error: refund_order: expected REFUND_TOO_LARGE, got success",
                           "ERROR: wallet balance went negative"],
              "suspected_area": "supabase/tests/money-rules.sql", "severity": "high", "severity_reason": "money"}
    llm = Fake(answer)
    d = dd.draft_one(FAIL, "", llm, dd.Trace(tmp_path, "draft_defect", llm), {"commit": "abc"})
    assert d["status"] == "draft" and d["evidence"] == [answer["evidence"][0]]
    assert any("wallet balance" in p for p in d["problems"])
    md = dd.to_markdown(d)
    assert '/label ~defect ~hr-03 ~"severity::high"' in md and "needs review" in md


def test_a_draft_with_no_real_evidence_is_marked_do_not_file(tmp_path):
    llm = Fake({"title": "Payments broken", "evidence": ["it crashed"], "severity": "urgent", "suspected_area": "pay.ts"})
    d = dd.draft_one(FAIL, "", llm, dd.Trace(tmp_path, "draft_defect", llm), {})
    assert d["status"] == "do not file" and d["severity"] == "unrated" and d["suspected_area"] == "unknown"
    assert "Do not file as is" in dd.to_markdown(d)


# ---------- release summary ----------

REPORT = {"decision": "Not ready to release", "reasons": ["1 high-risk workflow(s) had no test run in this pipeline: HR-15"],
          "totals": {"tests": 984, "passed": 984, "failed": 0, "workflows_planned": 15, "workflows_tested": 14,
                     "workflows_passing": 14, "workflows_failing": 0, "workflows_not_tested": 1, "risks_open": 5},
          "workflows": [{"id": "HR-01", "name": "Checkout", "status": "passed"},
                        {"id": "HR-15", "name": "Salesforce", "status": "not tested"}],
          "defects": {"ok": True, "items": [{"iid": 7, "title": "Refund twice", "severity": "high"}]},
          "risks": [{"id": "R-01", "risk": "no e2e"}]}
GOOD = "Not ready to release. 14 of 15 high-risk workflows were tested and all 984 tests passed. HR-15 Salesforce was not tested. Defect #7 is open; risk R-01 remains."


@pytest.mark.parametrize("bad,why", [
    ("Ready to release. 14 of 15 workflows passed.", "does not say so"),
    ("Not ready. 13 of 15 high-risk workflows were tested.", "number 13"),
    ("Not ready. HR-16 failed.", "HR-16 is not in the report"),
    ("Not ready. Defect #9 is open.", "#9 is not in the report"),
])
def test_each_kind_of_wrong_summary_is_caught(bad, why):
    assert any(why in p for p in sr.check(bad, REPORT)), sr.check(bad, REPORT)


def test_a_correct_summary_passes_first_time(tmp_path):
    s = sr.summarize(REPORT, Fake({"summary": GOOD}), tmp_path)
    assert s["status"] == "draft" and s["source"] == "ai" and s["summary"] == GOOD


def test_a_summary_fixed_on_the_second_try_is_used(tmp_path):
    llm = Fake({"summary": "Ready to release, 999 tests."}, {"summary": GOOD})
    s = sr.summarize(REPORT, llm, tmp_path)
    assert s["source"] == "ai" and "999" in llm.prompts[1]


def test_a_summary_wrong_twice_is_rejected_and_replaced_by_the_report(tmp_path):
    s = sr.summarize(REPORT, Fake({"summary": "All good, ship it."}, {"summary": "Ready to release."}), tmp_path)
    assert s["status"] == "rejected" and s["source"] == "report"
    assert s["summary"].startswith("Not ready to release.") and sr.check(s["summary"], REPORT) == []


# ---------- the Ollama client, against a fake Ollama ----------

import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from quality.ai.llm import Ollama


class FakeOllama(BaseHTTPRequestHandler):
    seen, models = [], []

    def log_message(self, *a):
        pass

    def _send(self, body):
        data = json.dumps(body).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        FakeOllama.seen.append(("GET", self.path, None))
        if self.path == "/api/tags":
            self._send({"models": [{"name": m, "digest": "abcdef1234567890"} for m in FakeOllama.models]})
        else:
            self._send({"version": "0.0.test"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeOllama.seen.append(("POST", self.path, body))
        if self.path == "/api/pull":
            FakeOllama.models.append(body["model"]); self._send({"status": "success"})
        else:
            self._send({"message": {"role": "assistant", "content": '{"summary": "ok"}'}})


def test_ollama_client_pulls_once_and_asks_for_json_deterministically():
    FakeOllama.seen, FakeOllama.models = [], []
    srv = HTTPServer(("127.0.0.1", 0), FakeOllama)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        llm = Ollama("qwen2.5:1.5b", f"127.0.0.1:{srv.server_port}")
        llm.ensure_model(); llm.ensure_model()
        assert [s for s in FakeOllama.seen if s[1] == "/api/pull"][0][2]["model"] == "qwen2.5:1.5b"
        assert sum(s[1] == "/api/pull" for s in FakeOllama.seen) == 1
        assert llm.chat("sys", "user") == '{"summary": "ok"}'
        chat = [s for s in FakeOllama.seen if s[1] == "/api/chat"][0][2]
        assert chat["format"] == "json" and chat["stream"] is False and chat["options"]["temperature"] == 0
        assert llm.describe() == {"engine": "ollama", "engine_version": "0.0.test", "model": "qwen2.5:1.5b", "model_digest": "abcdef123456"}
    finally:
        srv.shutdown()


# ---------- the two wrong claims qwen2.5:3b made on the first real run (pipeline 3218458011) ----------

UNKNOWN = {**REPORT, "defects": {"ok": False, "items": [], "error": "404"}, "totals": {**REPORT["totals"], "failed": 0}}


@pytest.mark.parametrize("bad,why", [
    ("Not ready to release. HR-15 failed to run in this pipeline. No open defects found.", "defects are unknown"),
    ("Not ready to release. HR-15, R-01 failed/not tested.", "nothing failed"),
])
def test_claims_from_the_real_run_are_caught(bad, why):
    assert any(why in p for p in sr.check(bad, UNKNOWN)), sr.check(bad, UNKNOWN)


def test_honest_wording_about_failures_and_defects_passes():
    ok = "Not ready to release. 984 tests ran; 14 of 15 high-risk workflows were tested; 0 failed. HR-15 was not tested. Open defects are unknown."
    assert sr.check(ok, UNKNOWN) == []
    clean = {**UNKNOWN, "defects": {"ok": True, "items": [], "error": ""}}
    assert sr.check("Not ready to release. 984 tests ran. No open defects. HR-15 was not tested.", clean) == []


# ---------- what the defect draft got wrong on the first real run ----------

SEEDED = json.loads((Path(dd.__file__).parent / "examples" / "seeded-refund-bug" / "release-report.json").read_text())


def test_real_run_defect_problems_are_fixed(tmp_path):
    f = dd.failures(SEEDED)[0]
    line = "psql:supabase/tests/money-rules.sql:246: ERROR:  REFUND_EXCEEDS_PAYMENT"
    answer = {"title": "ERROR: REFUND_EXCEEDS_PAYMENT during refund process", "summary": "s",
              "steps_to_reproduce": ["None provided in the log"], "expected": "e", "actual": "a",
              "evidence": [line, line], "suspected_area": "money-rules.sql", "severity": "high", "severity_reason": "r"}
    llm = Fake(answer)
    d = dd.draft_one(f, "", llm, dd.Trace(tmp_path, "draft_defect", llm), {})
    assert d["evidence"] == [line] and "a repeated evidence line was removed" in d["problems"]
    assert d["suspected_area"].startswith("unknown") and any("refund_whole" in p for p in d["problems"])
    assert d["call_chain"][1].startswith("PL/pgSQL function refund_order_difference")
    assert "refund_order_difference" in llm.prompts[0]
    md = dd.to_markdown(d)
    assert "`quality/bin/sqltest supabase/tests/money-rules.sql`" in md and "None provided" not in md
    assert "Where it failed (read from the log, not by the AI)" in md


# ---------- what got through on the second real run (pipeline 3218669692) ----------

REAL2 = json.loads((Path(__file__).parent / "data" / "release-report-3218669692.json").read_text())


def test_a_summary_that_says_nothing_is_rejected():
    empty = ("Not ready to release. Workflows that had no test run were not tested; Risks are open, not failed. "
             "Risks include R-01, R-02, R-03, R-04, and R-05.")
    problems = sr.check(empty, REAL2)
    assert "it does not name HR-15 (not tested)" in problems
    assert any("how many tests ran (1498)" in p for p in problems)
    assert "it does not say how many defects are open" in problems


def test_a_summary_that_hands_back_the_instructions_is_rejected():
    echo = ("Not ready to release. 1498 tests ran. HR-15 was not tested. 0 open defects. "
            "A workflow with no test run was not tested: never call it failed.")
    assert "it repeats the instructions instead of reporting" in sr.check(echo, REAL2)


def test_a_useful_summary_passes_and_the_plain_one_always_does():
    good = ("Not ready to release. 1498 tests ran and 14 of 15 high-risk workflows were tested; "
            "HR-15 Order to cash in Salesforce was not tested. There are 0 open defects. "
            "Open risks: R-01, R-02, R-03, R-04 and R-05.")
    assert sr.check(good, REAL2) == []
    assert sr.check(sr.plain(REAL2), REAL2) == []
    assert sr.check(sr.plain(REPORT), REPORT) == []


def test_the_defect_draft_gets_the_test_code_at_the_failing_line(tmp_path, monkeypatch):
    monkeypatch.chdir(Path(dd.__file__).parents[2])
    f = dd.failures(SEEDED)[0]
    llm = Fake({"title": "t", "evidence": [], "suspected_area": "core.refund_whole(uuid,bigint,text), refund_order_difference(uuid,text,text)"})
    d = dd.draft_one(f, "", llm, dd.Trace(tmp_path, "draft_defect", llm), {})
    assert ">>   92    v_res := public.staff_short_pick(v_dal_line, 2);" in llm.prompts[0]
    assert "staff_short_pick" in d["test_excerpt"] and d["suspected_area"].startswith("core.refund_whole")


# ---------- a model that fails mid-run (Ollama's HTTP 500 on pipeline 3218669692) ----------

import urllib.error


class Broken(Fake):
    def __init__(self, fail_on, *answers):
        super().__init__(*answers)
        self.fail_on = fail_on

    def chat(self, system, user):
        if self.fail_on in user:
            raise urllib.error.HTTPError("http://ollama/api/chat", 500, "Internal Server Error", {}, None)
        return super().chat(system, user)


def test_a_model_failure_on_one_criterion_keeps_the_rest(tmp_path):
    answers = [{"cases": good(f"AC-{i}")} for i in range(1, 12)]
    llm = Broken("Criterion AC-12", *answers)
    r = dt.draft(SPEC, llm, tmp_path, "family-cart")
    assert r["gaps"] == {"AC-12": ["no case"]} and len(r["cases"]) == 22
    assert sum("AC-12: the model failed (HTTPError" in p for p in r["problems"]) == 2   # first try and the retry


def test_a_model_failure_falls_back_to_the_plain_summary_and_a_bare_defect(tmp_path, monkeypatch):
    s = sr.summarize(REPORT, Broken("Decision"), tmp_path)
    assert s["source"] == "report" and "the model failed" in s["attempts"][0]["problems"][0]
    monkeypatch.chdir(Path(dd.__file__).parents[2])
    llm = Broken("Failing test")
    d = dd.draft_one(dd.failures(SEEDED)[0], "", llm, dd.Trace(tmp_path, "draft_defect", llm), {})
    assert d["status"] == "do not file" and d["call_chain"] and d["test_excerpt"]
    assert d["problems"][0].startswith("(the model failed")


def test_the_ollama_client_retries_a_server_error(monkeypatch):
    from quality.ai import llm as L
    calls = []

    def post(self, path, body, timeout=900):
        calls.append(path)
        if len(calls) < 3:
            raise urllib.error.HTTPError("u", 500, "boom", {}, None)
        return {"message": {"content": "{}"}}
    monkeypatch.setattr(L.Ollama, "_post", post)
    assert L.Ollama("m", "h").chat("s", "u", wait_s=0) == "{}" and len(calls) == 3


# ---------- the third real run's 33 cases (qwen2.5:3b), replayed through the checks ----------

RUN3 = json.loads((Path(__file__).parent / "data" / "ai-tests-run3.json").read_text())


def replay():
    acs, codes = dt.read_criteria(SPEC), dt.read_codes(SPEC)
    raw = [{k: v for k, v in c.items() if k != "id"} for c in RUN3["cases"]]
    kept, problems = dt.check(raw, acs, codes)
    return dt.drop_near_duplicates(kept, problems), problems


def test_the_real_codes_come_from_the_migration_list():
    codes = dt.read_codes(SPEC)
    assert {"PAYER_HAND_OVER", "INVITE_EXPIRED", "LIST_FULL"} <= codes and "ORDER_PAYMENT_IN_PROGRESS" not in codes


def test_real_run_cases_with_invented_codes_are_dropped():
    _, problems = replay()
    assert sum("which the feature does not have" in p for p in problems) == 2
    assert any("ORDER_PAYMENT_IN_PROGRESS" in p for p in problems) and any("ERR_ONLY_PAYER_CAN_MOVE" in p for p in problems)


def test_real_run_case_adding_61_items_without_a_refusal_is_dropped():
    _, problems = replay()
    assert '"Add one more item than the default limit": goes past the limit in AC-6 but expects no refusal; dropped' in problems


def test_real_run_same_steps_with_opposite_results_are_flagged():
    _, problems = replay()
    assert sum("the same steps as" in p and "one of them is wrong" in p for p in problems) == 2


def test_real_run_mislabelled_cases_are_relabelled_and_nothing_else_is_touched():
    kept, problems = replay()
    assert sum("relabelled failure" in p for p in problems) == 4 and len(kept) == 28 and len(problems) == 9
    paid = next(c for c in kept if c["title"] == "Order placement with paid status")
    assert paid["kind"] == "happy"                                   # "order_status: Paid" is not an error code
    assert not any("Storage as Hash" in p for p in problems)        # a 10-day setting is not past a limit


def test_a_step_written_as_a_dict_becomes_one_line():
    assert dt.flat({"action": "Add 61 items", "result": "added"}) == "Add 61 items (expect: added)"
    assert dt.expects_refusal("refused with LIST_FULL") and not dt.expects_refusal("no error message is shown")
