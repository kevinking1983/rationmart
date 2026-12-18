"""Turns dbt's run_results.json into JUnit, so dbt models and data tests show on the pipeline's Tests tab
and count in the release report. Each node keeps its file path (from manifest.json) as its class name.

Use: python quality/dbt_junit.py analytics/dbt/target reports/dbt/dbt.xml
"""
import json
import sys
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

PASS = {"pass", "success"}
SKIP = {"skipped"}


def convert(target_dir: Path, out: Path) -> int:
    results = json.loads((target_dir / "run_results.json").read_text())["results"]
    nodes = {}
    manifest = target_dir / "manifest.json"
    if manifest.exists():
        nodes = json.loads(manifest.read_text()).get("nodes", {})
    cases, failures = [], 0
    for r in results:
        uid = r["unique_id"]
        path = nodes.get(uid, {}).get("original_file_path")
        classname = f"analytics/dbt/{path}" if path else uid
        name = uid.split(".")[2] if uid.count(".") >= 2 else uid
        status = r.get("status")
        time = float(r.get("execution_time") or 0)
        attrs = f'classname={quoteattr(classname)} name={quoteattr(name)} file={quoteattr(classname)} time="{time:.3f}"'
        if status in PASS:
            cases.append(f"    <testcase {attrs}/>")
        elif status in SKIP:
            cases.append(f"    <testcase {attrs}>\n      <skipped/>\n    </testcase>")
        else:
            failures += 1
            msg = r.get("message") or f"dbt status {status}"
            cases.append(f"    <testcase {attrs}>\n      <failure message={quoteattr(msg[:300])}>{escape(msg)}</failure>\n    </testcase>")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text('<?xml version="1.0" encoding="utf-8"?>\n'
                   f'<testsuite name="dbt" tests="{len(cases)}" failures="{failures}">\n' + "\n".join(cases) + "\n</testsuite>\n")
    return len(cases)


if __name__ == "__main__":
    target, out = Path(sys.argv[1]), Path(sys.argv[2])
    if not (target / "run_results.json").exists():
        print(f"no run_results.json in {target}: dbt did not get far enough to run anything")
        sys.exit(0)
    print(f"wrote {convert(target, out)} dbt results to {out}")
