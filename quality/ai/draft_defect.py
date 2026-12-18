"""Drafts a defect report for each failing test of a high-risk workflow, from its log, then checks it.

The model reads the failure (the test's message and output, with phone numbers and emails masked)
and drafts a report in the team's defect format. The checks: every line the draft quotes as evidence
must appear word for word in the log (made-up evidence is removed and named); a draft left with no
real evidence is marked "do not file"; the severity is only a suggestion, from a fixed list. The
test, the workflow, the commit and the pipeline are filled in from the report itself, not by the
model, so each draft traces back to the exact failure.

A person reads the draft and files it as a GitLab issue (the quick actions at the end label it), or
throws it away. Nothing is filed automatically.

Use: python -m quality.ai.draft_defect reports/release/release-report.json --out reports/ai [--log job.log]
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from quality.ai.llm import DRAFT_LABEL, Ollama, Trace, ask_json, redact

SEVERITIES = ["critical", "high", "medium", "low"]

SYSTEM = """You are a QA engineer writing a defect report from a failing automated test.
Use only what the log shows; do not guess causes the log does not support.
Answer with JSON only:
{"title": "short, says what is wrong", "summary": "one or two sentences",
 "steps_to_reproduce": ["..."], "expected": "...", "actual": "...",
 "evidence": ["exact lines copied from the log"], "suspected_area": "file or function named in the log, or unknown",
 "severity": "critical|high|medium|low", "severity_reason": "..."}
Evidence lines must be copied exactly, character for character, from the log."""


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def check(d: dict | None, log: str) -> tuple[dict, list[str]]:
    problems = []
    if not isinstance(d, dict):
        return {"title": "", "evidence": []}, ["the model's answer was not JSON"]
    log_n = norm(log)
    kept = []
    for q in d.get("evidence") or []:
        qn = norm(str(q))
        if len(qn) >= 8 and qn in log_n:
            kept.append(str(q).strip())
        else:
            problems.append(f'evidence not found in the log, removed: "{str(q)[:120]}"')
    d["evidence"] = kept
    sev = str(d.get("severity", "")).lower()
    if sev not in SEVERITIES:
        problems.append(f'severity "{sev}" is not one of {SEVERITIES}; left for the reviewer')
        sev = "unrated"
    d["severity"] = sev
    area = str(d.get("suspected_area", "")).strip()
    if area and area.lower() != "unknown" and norm(area) not in log_n:
        problems.append(f'suspected area "{area}" is not named in the log; marked unknown')
        d["suspected_area"] = "unknown"
    for k in ("title", "summary", "expected", "actual"):
        d[k] = str(d.get(k, "")).strip()
    d["steps_to_reproduce"] = [str(s) for s in d.get("steps_to_reproduce") or [] if str(s).strip()]
    if not d["title"]:
        problems.append("no title")
    return d, problems


def failures(report: dict) -> list[dict]:
    out = []
    for w in report["workflows"]:
        for f in w.get("failures", []):
            out.append({"workflow": w["id"], "workflow_name": w["name"], "why": w["why"], **f})
    return out


def draft_one(f: dict, extra_log: str, llm, trace: Trace, pipeline: dict) -> dict:
    log = redact((f.get("message") or "") + ("\n" + extra_log if extra_log else ""))[-12000:]
    prompt = (f"Failing test: {f['test']}\nWorkflow: {f['workflow']} {f['workflow_name']} ({f['why']})\n\n"
              f"Log:\n{log}\n\nWrite the defect report.")
    data, raw = ask_json(llm, SYSTEM, prompt)
    d, problems = check(data, log)
    usable = bool(d["evidence"]) and bool(d["title"])
    trace.record(input_text=log, prompt=prompt, output=raw,
                 checks={"evidence_kept": len(d["evidence"]), "problems": problems}, result="usable" if usable else "do not file")
    return {"status": "draft" if usable else "do not file", "label": DRAFT_LABEL, "test": f["test"],
            "workflow": f["workflow"], "workflow_name": f["workflow_name"], "pipeline": pipeline,
            "model": trace.model, "problems": problems, **d}


def to_markdown(d: dict) -> str:
    p = d["pipeline"]
    out = [f"# {d['title'] or '(no title)'}", "", f"> {d['label']}", ""]
    if d["status"] == "do not file":
        out += ["**Do not file as is: the checks found no evidence from the log in this draft.**", ""]
    out += [f"**Workflow:** {d['workflow']} {d['workflow_name']}  ",
            f"**Failing test:** `{d['test']}`  ",
            f"**Commit / pipeline:** {p.get('commit') or '-'} {p.get('url') or ''}  ",
            f"**Suggested severity (AI):** {d['severity']}. {d.get('severity_reason', '')}", "",
            "## Summary", "", d.get("summary", ""), "", "## Steps to reproduce", ""]
    out += [f"{i}. {s}" for i, s in enumerate(d["steps_to_reproduce"], 1)] or ["(none given)"]
    out += ["", f"**Expected:** {d.get('expected', '')}", "", f"**Actual:** {d.get('actual', '')}", "",
            "## Evidence (checked: each line is in the log)", "", "```"] + d["evidence"] + ["```", "",
            f"**Suspected area:** {d.get('suspected_area', 'unknown')}", ""]
    if d["problems"]:
        out += ["## Removed or flagged by the checks", ""] + [f"- {x}" for x in d["problems"]] + [""]
    sev = f' ~"severity::{d["severity"]}"' if d["severity"] in SEVERITIES else ""
    out += ["## To file (a person decides)", "", "Paste into a new issue after review:", "", "```",
            f"/label ~defect ~{d['workflow'].lower()}{sev}", "```"]
    return "\n".join(out) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("report", type=Path)
    ap.add_argument("--log", type=Path, action="append", default=[])
    ap.add_argument("--out", type=Path, default=Path("reports/ai"))
    ap.add_argument("--max", type=int, default=5, help="most drafts in one run")
    args = ap.parse_args()
    report = json.loads(args.report.read_text())
    fails = failures(report)[: args.max]
    if not fails:
        print("No failing tests in the high-risk workflows: no defect drafts.")
        return
    llm = Ollama()
    llm.ensure_model()
    trace = Trace(args.out, "draft_defect", llm)
    extra = "\n".join(p.read_text(errors="replace")[-8000:] for p in args.log)
    (args.out / "defects").mkdir(parents=True, exist_ok=True)
    for n, f in enumerate(fails, 1):
        d = draft_one(f, extra, llm, trace, report.get("pipeline", {}))
        (args.out / "defects" / f"defect-{n:02d}.json").write_text(json.dumps(d, indent=2))
        (args.out / "defects" / f"defect-{n:02d}.md").write_text(to_markdown(d))
        print(f"defect-{n:02d}: {d['status']}, {len(d['evidence'])} evidence line(s), {len(d['problems'])} flag(s)")


if __name__ == "__main__":
    main()
