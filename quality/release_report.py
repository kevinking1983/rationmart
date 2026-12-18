"""Release readiness report: what the tests say about the workflows that matter, in one page.

Reads every JUnit file a pipeline produced, ties each result to the high-risk workflows in
quality/high-risk-workflows.yml, reads the open defects (GitLab issues labelled `defect`) and the
open risks (quality/risks.yml), and writes:

  reports/release/release-report.md    for people: the answer first, then the detail
  reports/release/release-report.json  for tools: the AI release summary and the qTest upload

The point is that nobody has to be in a meeting to decide whether to release: the report says how
many of the high-risk workflows were tested, which failed, which had no test run, how many defects
are open and what risks are left.

Use (in CI, after the test jobs):
  python -m quality.release_report --junit 'reports/**/*.xml' --out reports/release
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
SEVERITIES = ["critical", "high", "medium", "low"]


@dataclass
class Case:
    source: str          # the JUnit file it came from
    where: str           # file, class or suite: what the workflow paths match against
    name: str
    status: str          # passed | failed | skipped
    message: str = ""
    time: float = 0.0


@dataclass
class WorkflowResult:
    id: str
    name: str
    why: str
    status: str          # passed | failed | not tested
    passed: int = 0
    failed: int = 0
    failures: list = field(default_factory=list)


def read_junit(paths: list[str]) -> list[Case]:
    cases: list[Case] = []
    for path in paths:
        try:
            root = ET.parse(path).getroot()
        except ET.ParseError as e:
            cases.append(Case(path, path, "unreadable JUnit file", "failed", f"could not parse: {e}"))
            continue
        suites = [root] if root.tag == "testsuite" else root.iter("testsuite")
        seen = set()
        for suite in suites:
            for tc in suite.iter("testcase"):
                if id(tc) in seen:
                    continue
                seen.add(id(tc))
                where = " ".join(filter(None, [tc.get("file"), tc.get("classname"), suite.get("name")]))
                fail = tc.find("failure")
                if fail is None:
                    fail = tc.find("error")
                if fail is not None:
                    # the one-line message first, then the output (the defect drafter reads both)
                    head, body = (fail.get("message") or "").strip(), (fail.text or "").strip()
                    status, msg = "failed", (head + ("\n" + body if body and body != head else "")).strip()
                elif tc.find("skipped") is not None:
                    status, msg = "skipped", ""
                else:
                    status, msg = "passed", ""
                cases.append(Case(path, where, tc.get("name", ""), status, msg[:6000], float(tc.get("time") or 0)))
        # a testcase written directly under <testsuites> (Node's built-in reporter does this)
        for tc in root.findall("testcase"):
            if id(tc) not in seen:
                seen.add(id(tc))
                fail = tc.find("failure")
                cases.append(Case(path, tc.get("classname", path), tc.get("name", ""),
                                  "failed" if fail is not None else "passed",
                                  (fail.get("message") if fail is not None else "") or ""))
    return cases


def match(cases: list[Case], workflows: list[dict]) -> list[WorkflowResult]:
    results = []
    for wf in workflows:
        hits = [c for c in cases if c.status != "skipped" and any(p in c.where for p in wf["tests"])]
        failed = [c for c in hits if c.status == "failed"]
        status = "not tested" if not hits else ("failed" if failed else "passed")
        results.append(WorkflowResult(
            wf["id"], wf["name"], wf["why"], status,
            passed=sum(c.status == "passed" for c in hits), failed=len(failed),
            failures=[{"test": f"{c.where.split()[0]} :: {c.name}", "message": c.message} for c in failed[:10]]))
    return results


def read_defects() -> dict:
    """Open GitLab issues labelled `defect`. Returns {"ok": bool, "items": [...], "error": str}."""
    api, project = os.environ.get("CI_API_V4_URL"), os.environ.get("CI_PROJECT_ID")
    if not (api and project):
        return {"ok": False, "items": [], "error": "not running in GitLab CI, so defects were not read"}
    url = f"{api}/projects/{project}/issues?" + urllib.parse.urlencode(
        {"labels": "defect", "state": "opened", "per_page": 100})
    req = urllib.request.Request(url)
    token = os.environ.get("QUALITY_API_TOKEN")
    if token:
        req.add_header("PRIVATE-TOKEN", token)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            issues = json.load(r)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
        return {"ok": False, "items": [], "error": f"could not read GitLab issues: {e}"}
    items = []
    for i in issues:
        labels = [l.lower() for l in i.get("labels", [])]
        sev = next((s for s in SEVERITIES if f"severity::{s}" in labels), "unrated")
        wfs = sorted({l.upper() for l in labels if l.startswith("hr-")})
        items.append({"iid": i["iid"], "title": i["title"], "url": i.get("web_url"), "severity": sev, "workflows": wfs})
    return {"ok": True, "items": items, "error": ""}


def read_risks(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [r for r in yaml.safe_load(path.read_text()).get("risks", []) if r.get("status", "open") == "open"]


def decide(workflows: list[WorkflowResult], defects: dict) -> tuple[str, list[str]]:
    reasons = []
    failed = [w for w in workflows if w.status == "failed"]
    untested = [w for w in workflows if w.status == "not tested"]
    blocking = [d for d in defects["items"] if d["severity"] in ("critical", "high")]
    if failed:
        reasons.append(f"{len(failed)} high-risk workflow(s) have failing tests: " + ", ".join(w.id for w in failed))
    if untested:
        reasons.append(f"{len(untested)} high-risk workflow(s) had no test run in this pipeline: " + ", ".join(w.id for w in untested))
    if blocking:
        reasons.append(f"{len(blocking)} open critical or high defect(s): " + ", ".join(f"#{d['iid']}" for d in blocking))
    if not defects["ok"]:
        reasons.append("open defects could not be read, so they are unknown")
    return ("Ready to release" if not reasons else "Not ready to release"), reasons


def build(junit_globs: list[str], map_path: Path, risks_path: Path, defects: dict | None = None) -> dict:
    paths = sorted({p for g in junit_globs for p in glob.glob(g, recursive=True)})
    cases = read_junit(paths)
    workflows = yaml.safe_load(map_path.read_text())["workflows"]
    results = match(cases, workflows)
    defects = defects if defects is not None else read_defects()
    risks = read_risks(risks_path)
    decision, reasons = decide(results, defects)
    tested = [w for w in results if w.status != "not tested"]
    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "pipeline": {"url": os.environ.get("CI_PIPELINE_URL", ""), "commit": os.environ.get("CI_COMMIT_SHORT_SHA", ""),
                     "branch": os.environ.get("CI_COMMIT_REF_NAME", "")},
        "decision": decision,
        "reasons": reasons,
        "totals": {
            "junit_files": len(paths),
            "tests": sum(c.status != "skipped" for c in cases),
            "passed": sum(c.status == "passed" for c in cases),
            "failed": sum(c.status == "failed" for c in cases),
            "skipped": sum(c.status == "skipped" for c in cases),
            "workflows_planned": len(results),
            "workflows_tested": len(tested),
            "workflows_passing": sum(w.status == "passed" for w in results),
            "workflows_failing": sum(w.status == "failed" for w in results),
            "workflows_not_tested": sum(w.status == "not tested" for w in results),
            "defects_open": len(defects["items"]) if defects["ok"] else None,
            "defects_blocking": sum(d["severity"] in ("critical", "high") for d in defects["items"]) if defects["ok"] else None,
            "risks_open": len(risks),
        },
        "workflows": [w.__dict__ for w in results],
        "defects": defects,
        "risks": risks,
    }


ICON = {"passed": "Passed", "failed": "**Failed**", "not tested": "Not tested"}


def to_markdown(r: dict) -> str:
    t = r["totals"]
    out = [f"# Release readiness: {r['decision']}", ""]
    p = r["pipeline"]
    if p["commit"]:
        out += [f"Commit `{p['commit']}` on `{p['branch']}`, {r['generated_at']}. [Pipeline]({p['url']})", ""]
    else:
        out += [f"Generated {r['generated_at']}.", ""]
    if r["reasons"]:
        out += ["Why:", ""] + [f"- {x}" for x in r["reasons"]] + [""]
    defects = "unknown" if t["defects_open"] is None else f"{t['defects_open']} ({t['defects_blocking']} critical or high)"
    out += ["| | |", "|---|---|",
            f"| High-risk workflows tested | {t['workflows_tested']} of {t['workflows_planned']} |",
            f"| Passing / failing | {t['workflows_passing']} / {t['workflows_failing']} |",
            f"| Tests run | {t['tests']} ({t['passed']} passed, {t['failed']} failed, {t['skipped']} skipped) |",
            f"| Open defects | {defects} |",
            f"| Open risks | {t['risks_open']} |", "",
            "## High-risk workflows", "",
            "| | Workflow | Result | Tests | Why it matters |", "|---|---|---|---|---|"]
    for w in r["workflows"]:
        out.append(f"| {w['id']} | {w['name']} | {ICON[w['status']]} | {w['passed']} passed, {w['failed']} failed | {w['why']} |")
    failing = [w for w in r["workflows"] if w["failures"]]
    if failing:
        out += ["", "## Failures", ""]
        for w in failing:
            out.append(f"**{w['id']} {w['name']}**")
            out += [f"- `{f['test']}`: {f['message'].splitlines()[0][:200] if f['message'] else 'failed'}" for f in w["failures"]]
            out.append("")
    out += ["", "## Open defects", ""]
    d = r["defects"]
    if not d["ok"]:
        out.append(f"Unknown: {d['error']}.")
    elif not d["items"]:
        out.append("None open.")
    else:
        out += ["| | Defect | Severity | Workflows |", "|---|---|---|---|"]
        for i in sorted(d["items"], key=lambda i: SEVERITIES.index(i["severity"]) if i["severity"] in SEVERITIES else 9):
            out.append(f"| [#{i['iid']}]({i['url']}) | {i['title']} | {i['severity']} | {', '.join(i['workflows']) or '-'} |")
    out += ["", "## Risks left", ""]
    if not r["risks"]:
        out.append("None open.")
    for k in r["risks"]:
        out.append(f"- **{k['id']}** {k['risk']} *Impact:* {k['impact']} *Owner:* {k.get('owner', '-')}")
    return "\n".join(out) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--junit", action="append", default=[], help="glob of JUnit files (repeatable)")
    ap.add_argument("--map", type=Path, default=HERE / "high-risk-workflows.yml")
    ap.add_argument("--risks", type=Path, default=HERE / "risks.yml")
    ap.add_argument("--out", type=Path, default=Path("reports/release"))
    args = ap.parse_args()
    report = build(args.junit or ["reports/**/*.xml"], args.map, args.risks)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "release-report.json").write_text(json.dumps(report, indent=2))
    md = to_markdown(report)
    (args.out / "release-report.md").write_text(md)
    print(md)


if __name__ == "__main__":
    main()
