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


CHAIN = re.compile(r"^\s*(?:CONTEXT:\s*)?(PL/pgSQL function [^\n]+?|SQL function [^\n]+?)\s*$|^\s+at (?:[^\s(]+ )?\(?((?:file://)?[^\s()]+:\d+(?::\d+)?)\)?\s*$", re.M)


def call_chain(log: str) -> list[str]:
    """Where the failure happened, innermost first, read straight from the log (database CONTEXT
    lines or a stack trace). Test-runner internals are left out."""
    out = []
    for m in CHAIN.finditer(log):
        frame = (m.group(1) or m.group(2) or "").strip()
        if frame and "node:internal" not in frame and "node_modules" not in frame and frame not in out:
            out.append(frame)
    return out[:12]


def rerun_command(test_id: str) -> str:
    f = test_id.split(" :: ")[0].strip()
    if f.endswith(".sql"):
        return f"quality/bin/sqltest {f}"
    if f.endswith((".mjs", ".js")):
        return f"node --test {f}"
    if f.endswith(".ts"):
        return f"cd supabase/functions && deno test --allow-env {f.lstrip('./')}"
    if f.endswith(".py") or "." in f and "/" not in f:
        return f"python -m pytest -v {f}"
    return f"(rerun the job that ran {f})"


def failure_line(log: str, test_file: str) -> int | None:
    """The line of the test file where the failure happened, read from the log."""
    name = Path(test_file).name
    if test_file.endswith(".sql"):
        stmt = re.search(r"psql:[^:\n]*" + re.escape(name) + r":(\d+):", log)
        inner = re.search(r"inline_code_block line (\d+)", log)
        if not stmt:
            return None
        end = int(stmt.group(1))
        if not inner:
            return end
        try:
            lines = Path(test_file).read_text(errors="replace").splitlines()
        except OSError:
            return end
        # psql gives the end of the statement; PL/pgSQL counts lines from the start of the DO block
        start = max((i + 1 for i, l in enumerate(lines[:end]) if re.match(r"\s*do\s+\$", l, re.I)), default=None)
        return start + int(inner.group(1)) - 1 if start else end
    m = re.search(re.escape(name) + r"\D{0,3}?:(\d+)", log) or re.search(r'File "[^"]*' + re.escape(name) + r'", line (\d+)', log)
    return int(m.group(1)) if m else None


def test_excerpt(log: str, test_file: str, around: int = 4) -> str:
    """The test's own code around the failing line, numbered, the line itself marked >>."""
    n = failure_line(log, test_file)
    try:
        lines = Path(test_file).read_text(errors="replace").splitlines()
    except OSError:
        return ""
    if not n or n > len(lines):
        return ""
    lo, hi = max(1, n - around), min(len(lines), n + around)
    return "\n".join(f"{'>>' if i == n else '  '} {i:4d}  {lines[i - 1][:200]}" for i in range(lo, hi + 1))


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def check(d: dict | None, log: str, test_file: str = "") -> tuple[dict, list[str]]:
    problems = []
    if not isinstance(d, dict):
        return {"title": "", "evidence": [], "severity": "unrated", "suspected_area": "unknown",
                "steps_to_reproduce": []}, ["the model's answer was not JSON"]
    log_n = norm(log)
    kept = []
    for q in d.get("evidence") or []:
        qn = norm(str(q))
        if any(norm(k) == qn for k in kept):
            problems.append("a repeated evidence line was removed")
        elif len(qn) >= 8 and qn in log_n:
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
    d["suspected_area"] = area or "unknown"
    parts = [norm(x) for x in re.sub(r"\([^)]*\)", "", area).split(",") if x.strip()]
    if area and area.lower() != "unknown" and norm(area) not in log_n and not (parts and all(x in log_n for x in parts)):
        problems.append(f'suspected area "{area}" is not named in the log; marked unknown')
        d["suspected_area"] = "unknown"
    chain = call_chain(log)
    if chain and test_file and d["suspected_area"] != "unknown" and \
            norm(d["suspected_area"]).split("/")[-1] in norm(test_file).split("/")[-1]:
        problems.append(f'suspected area "{d["suspected_area"]}" is the test itself; the log points at {chain[0]}')
        d["suspected_area"] = "unknown (see where it failed)"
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
    chain = call_chain(log)
    test_file = f["test"].split(" :: ")[0]
    excerpt = redact(test_excerpt(log, test_file))
    prompt = (f"Failing test: {f['test']}\nWorkflow: {f['workflow']} {f['workflow_name']} ({f['why']})\n"
              + ("Where it failed, innermost first (the test only reports it; the cause is in this code):\n"
                 + "\n".join(f"- {c}" for c in chain) + "\n" if chain else "")
              + (f"\nThe test's code at the failure (>> marks the line that failed). Read what the test expected "
                 f"to happen there; the error means the code under test did something else:\n{excerpt}\n" if excerpt else "")
              + f"\nLog:\n{log}\n\nWrite the defect report. The suspected area is the code under test, not the test file.")
    try:
        data, raw = ask_json(llm, SYSTEM, prompt)
    except Exception as e:  # the model failed: the parts read from the log and the repo still stand
        data, raw = None, f"(the model failed: {type(e).__name__}: {str(e)[:120]})"
    d, problems = check(data, log, test_file)
    if raw.startswith("(the model failed"):
        problems = [raw] + problems[1:]
    d["call_chain"], d["rerun"], d["test_excerpt"] = chain, rerun_command(f["test"]), excerpt
    if not d["title"]:
        first = next((l.strip() for l in (f.get("message") or "").splitlines() if l.strip()), "test failed")
        d["title"] = f"{f['workflow']}: {first[:120]} (title from the log)"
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
            "## Summary", "", d.get("summary", ""), "", "## Steps to reproduce", "",
            f"Rerun the failing test (from the report): `{d.get('rerun', '')}`", ""]
    out += [f"{i}. {s}" for i, s in enumerate(d["steps_to_reproduce"], 1)
            if not re.search(r"\bnone\b|not provided|no steps", s, re.I)]
    out += ["", f"**Expected:** {d.get('expected', '')}", "", f"**Actual:** {d.get('actual', '')}", "",
            "## Where it failed (read from the log, not by the AI)", ""]
    out += [f"{i}. `{c}`" for i, c in enumerate(d.get("call_chain") or [], 1)] or ["(the log has no call chain)"]
    if d.get("test_excerpt"):
        out += ["", "The test's code at the failure (from the repo):", "", "```", d["test_excerpt"], "```"]
    out += ["", "## Evidence (checked: each line is in the log)", "", "```"] + d["evidence"] + ["```", "",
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
