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


def test_made_up_criteria_and_empty_cases_are_dropped_and_named(tmp_path):
    first = {"cases": [case(["AC-1", "AC-2", "AC-3", "AC-4", "AC-5", "AC-6"]), case(["AC-99"], "ghost"),
                       case([], "nothing"), case(["AC-7"], "no expected", expected="")]}
    follow = {"cases": [case([f"AC-{i}"], f"c{i}") for i in range(7, 13)]}
    r = dt.draft(SPEC, Fake(first, follow), tmp_path, "family-cart")
    assert r["not_covered"] == []
    assert any("AC-99" in p for p in r["problems"]) and any('"nothing"' in p for p in r["problems"])
    assert any('"no expected"' in p for p in r["problems"])
    assert all(c["id"].startswith("TC-") for c in r["cases"]) and len(r["cases"]) == 7
    assert r["status"] == "draft" and "needs review" in dt.to_markdown(r)
    trace = [json.loads(l) for l in (tmp_path / "trace.jsonl").read_text().splitlines()]
    assert [t["result"] for t in trace] == ["first pass", "follow-up"] and trace[0]["decided_by"] is None


def test_follow_up_asks_only_for_what_is_missing_and_gaps_are_listed(tmp_path):
    llm = Fake({"cases": [case([f"AC-{i}"]) for i in range(1, 11)]}, "not json at all")
    r = dt.draft(SPEC, llm, tmp_path, "family-cart")
    assert "AC-11" in llm.prompts[1] and "AC-3:" not in llm.prompts[1]
    assert r["not_covered"] == ["AC-11", "AC-12"]
    assert "Not covered, write by hand:** AC-11, AC-12" in dt.to_markdown(r)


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
