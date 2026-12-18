"""Writes a short release summary for the team channel from the release report, then checks every word
that matters against the report.

The checks: the summary must give the same decision as the report (ready or not ready); every number
in it must be a number the report contains; every workflow (HR-..), risk (R-..) and defect (#..) it
names must exist in the report. If the summary fails, the model gets one more try with the errors
listed; if it fails again, it is rejected and a plain summary built from the report alone is used
instead, so a wrong AI summary never reaches anyone.

Use: python -m quality.ai.summarize_release reports/release/release-report.json --out reports/ai
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from quality.ai.llm import DRAFT_LABEL, Ollama, Trace, ask_json

SYSTEM = """You write a short release update for an engineering team's chat channel, from facts given as JSON.
Answer with JSON only: {"summary": "3 to 5 plain sentences"}.
Begin with the decision sentence you are given, word for word. Then say how many tests ran and how many
high-risk workflows were tested; name each workflow that failed or was not tested, by id and name; say
how many defects are open (or that they are unknown); name the open risks by id. A workflow with no test
run was not tested: never call it failed. Risks are open, never failed. Use only numbers and ids from the
facts. No praise, no filler, and do not repeat these instructions."""


def facts(r: dict) -> dict:
    return {
        "decision": r["decision"], "reasons": r["reasons"], "totals": r["totals"],
        "failing_workflows": [f"{w['id']} {w['name']}" for w in r["workflows"] if w["status"] == "failed"],
        "untested_workflows": [f"{w['id']} {w['name']}" for w in r["workflows"] if w["status"] == "not tested"],
        "open_defects": [f"#{d['iid']} {d['title']} ({d['severity']})" for d in r["defects"]["items"]]
        if r["defects"]["ok"] else "unknown",
        "open_risks": [f"{k['id']} {k['risk']}" for k in r["risks"]],
    }


def allowed_numbers(r: dict) -> set[str]:
    nums = set(re.findall(r"\d+(?:\.\d+)?", json.dumps(facts(r))))
    return nums


def check(summary: str, r: dict) -> list[str]:
    problems = []
    s = summary.lower()
    ready = r["decision"] == "Ready to release"
    says_not_ready = bool(re.search(r"\bnot\s+(?:yet\s+)?ready\b|\bnot\s+releas|\bdo not release\b|\bblock", s))
    if ready and says_not_ready:
        problems.append("the report says Ready to release; the summary says it is not")
    if not ready and not says_not_ready:
        problems.append("the report says Not ready to release; the summary does not say so")
    # claims about defects must match what the report knows
    no_defects = re.search(r"\bno (?:open |known )?defects?\b|\b(?:0|zero) (?:open )?defects?\b|\bdefect[- ]free\b", s)
    if no_defects and not (r["defects"]["ok"] and not r["defects"]["items"]):
        known = "unknown" if not r["defects"]["ok"] else f"{len(r['defects']['items'])} open"
        problems.append(f'it says "{no_defects.group(0)}"; the report says defects are {known}')
    # nothing failed means nothing may be called failed ("0 failed" and "none failed" are fine)
    if r["totals"].get("failed", 0) == 0 and r["totals"].get("workflows_failing", 0) == 0:
        for m in re.finditer(r"\bfail(?:ed|ing|s|ure)?\b", s):
            before = s[max(0, m.start() - 12):m.start()]
            if not re.search(r"(?:\b0|\bno|\bnone|\bzero|\bnot)\s*(?:tests?\s*)?$", before):
                problems.append(f'it says "{s[max(0, m.start() - 20):m.end()].strip()}"; nothing failed in this report')
                break
    ok_nums = allowed_numbers(r)
    ids = re.findall(r"\b(?:HR|R)-\d+\b|#\d+", summary)
    id_digits = {re.sub(r"\D", "", i) for i in ids}
    known_ids = {w["id"] for w in r["workflows"]} | {k["id"] for k in r["risks"]} | \
                {f"#{d['iid']}" for d in r["defects"]["items"]}
    for i in ids:
        if i not in known_ids:
            problems.append(f"{i} is not in the report")
    no_ids = re.sub(r"\b(?:HR|R)-\d+\b|#\d+", " ", summary)
    for n in re.findall(r"\d+(?:\.\d+)?", no_ids):
        if n not in ok_nums and n not in id_digits:
            problems.append(f"the number {n} is not in the report")
    # it must also say something: the facts a reader needs, not just nothing false
    for w in r["workflows"]:
        if w["status"] in ("failed", "not tested") and w["id"] not in summary:
            problems.append(f"it does not name {w['id']} ({w['status']})")
    if str(r["totals"]["tests"]) not in re.findall(r"\d+", summary.replace(",", "")):
        problems.append(f"it does not say how many tests ran ({r['totals']['tests']})")
    if not re.search(r"defect", s):
        problems.append("it does not say how many defects are open")
    # and it must not hand the instructions back as if they were news
    # (rule-talk is the giveaway: "never call it failed", "risks are open, not failed", "use only ...")
    if re.search(r"\b(?:never|do not|don't) call\b|\b(?:not|never) failed\b|\binstructions?\b|\buse only\b"
                 r"|\bdecision sentence\b|\bword for word\b", s):
        problems.append("it repeats the instructions instead of reporting")
    if not summary.strip():
        problems.append("empty summary")
    return problems


def plain(r: dict) -> str:
    t = r["totals"]
    parts = [f"{r['decision']}.",
             f"{t['workflows_tested']} of {t['workflows_planned']} high-risk workflows were tested; "
             f"{t['workflows_passing']} passed and {t['workflows_failing']} failed, across {t['tests']} tests."]
    parts += [x + "." for x in r["reasons"]]
    d = r["defects"]
    parts.append("Open defects: unknown." if not d["ok"] else f"Open defects: {len(d['items'])}.")
    if r["risks"]:
        parts.append("Open risks: " + ", ".join(k["id"] for k in r["risks"]) + ".")
    return " ".join(parts)


def summarize(r: dict, llm, out_dir: Path) -> dict:
    trace = Trace(out_dir, "summarize_release", llm)
    base = f'Decision sentence: "{r["decision"]}."\nFacts:\n' + json.dumps(facts(r), indent=1)
    prompt, attempts = base, []
    for attempt in (1, 2):
        try:
            data, raw = ask_json(llm, SYSTEM, prompt)
        except Exception as e:
            data, raw = None, f"(the model failed: {type(e).__name__}: {str(e)[:120]})"
        summary = str((data or {}).get("summary", "")).strip()
        problems = check(summary, r) if data else [raw if raw.startswith("(the model failed") else "the model's answer was not JSON"]
        trace.record(input_text=base, prompt=prompt, output=raw, checks={"problems": problems},
                     result="passed checks" if not problems else f"failed checks (try {attempt})")
        attempts.append({"summary": summary, "problems": problems})
        if not problems:
            return {"status": "draft", "label": DRAFT_LABEL, "source": "ai", "summary": summary,
                    "model": trace.model, "attempts": attempts}
        prompt = base + "\n\nYour last summary was wrong:\n- " + "\n- ".join(problems) + \
            "\nWrite it again using only the facts."
    return {"status": "rejected", "label": "AI summary rejected by the checks; this plain summary comes from the report alone.",
            "source": "report", "summary": plain(r), "model": trace.model, "attempts": attempts}


def to_markdown(s: dict) -> str:
    out = ["# Release summary", "", f"> {s['label']}", "", s["summary"], ""]
    if s["source"] == "ai":
        out += [f"Checked against the release report: decision, numbers and ids. Model: {s['model']['model']}."]
    else:
        out += ["What the checks found in the AI's tries:", ""]
        for i, a in enumerate(s["attempts"], 1):
            out += [f"- Try {i}: " + "; ".join(a["problems"])]
    return "\n".join(out) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("report", type=Path)
    ap.add_argument("--out", type=Path, default=Path("reports/ai"))
    args = ap.parse_args()
    r = json.loads(args.report.read_text())
    llm = Ollama()
    llm.ensure_model()
    s = summarize(r, llm, args.out)
    (args.out / "release-summary.json").write_text(json.dumps(s, indent=2))
    (args.out / "release-summary.md").write_text(to_markdown(s))
    print(to_markdown(s))


if __name__ == "__main__":
    main()
