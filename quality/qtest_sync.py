"""Sends a pipeline's test results to qTest Manager, filed under the high-risk workflow each one proves.

Every JUnit result becomes a qTest test log through qTest's batch API. qTest creates the test case
the first time it sees a result and adds a new run to it each pipeline after that, keyed on
`automation_content` (a stable id built from the test's file and name). Results are grouped into
modules by workflow ("HR-02 Online payments", ...), so qTest shows the same picture as the release
report, and anyone can follow a workflow's history there without opening GitLab.

Needs (GitLab CI/CD variables; the token masked and protected):
  QTEST_URL         e.g. https://yourname.qtestnet.com
  QTEST_TOKEN       the bearer token from qTest: Resources > API & SDK
  QTEST_PROJECT_ID  the qTest project's id
  QTEST_TEST_CYCLE  the test cycle's id or PID (e.g. CL-1) where runs are filed
In qTest, turn on Automation Integration for the project and map the statuses PASSED, FAILED and
SKIPPED to Passed, Failed and Unexecuted (Project Settings > Automation Settings).

Use: python -m quality.qtest_sync --junit 'reports/**/*.xml' --report reports/release/release-report.json
"""
from __future__ import annotations

import argparse
import glob
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml

from quality.release_report import HERE, read_junit

STATUS = {"passed": "PASSED", "failed": "FAILED", "skipped": "SKIPPED"}
BATCH = 400


def fingerprint(where: str, name: str) -> str:
    """A stable id for a test, short enough for qTest, the same on every pipeline."""
    key = f"{where.split()[0]}::{name}"
    if len(key) <= 200:
        return "rationmart:" + key
    return "rationmart:" + key[:160] + "#" + hashlib.sha1(key.encode()).hexdigest()[:12]


def module_for(where: str, workflows: list[dict]) -> list[str]:
    for wf in workflows:
        if any(p in where for p in wf["tests"]):
            return ["RationMart", "High-risk workflows", f"{wf['id']} {wf['name']}"]
    top = where.split()[0].strip("./").split("/")[0] or "other"
    return ["RationMart", "Other tests", top]


def build_logs(junit_globs: list[str], map_path: Path, now: datetime | None = None) -> list[dict]:
    now = now or datetime.now(timezone.utc)
    workflows = yaml.safe_load(map_path.read_text())["workflows"]
    paths = sorted({p for g in junit_globs for p in glob.glob(g, recursive=True)})
    logs, seen = [], set()
    for c in read_junit(paths):
        fp = fingerprint(c.where, c.name)
        if fp in seen:            # the same test reported twice (e.g. a retried job): keep the first
            continue
        seen.add(fp)
        end = now
        start = end - timedelta(seconds=max(c.time, 0.001))
        logs.append({
            "name": c.name[:250] or fp,
            "status": STATUS[c.status],
            "exe_start_date": start.strftime("%Y-%m-%dT%H:%M:%S+00:00"),
            "exe_end_date": end.strftime("%Y-%m-%dT%H:%M:%S+00:00"),
            "automation_content": fp,
            "module_names": module_for(c.where, workflows),
            "note": (c.message[:1000] if c.status == "failed" else f"From {c.where.split()[0]}"),
        })
    return logs


class QTest:
    def __init__(self, url: str, token: str, project: str):
        self.url, self.token, self.project = url.rstrip("/"), token, project

    def _call(self, method: str, path: str, body: dict | None = None) -> dict:
        req = urllib.request.Request(self.url + path, method=method,
                                     data=json.dumps(body).encode() if body is not None else None)
        req.add_header("Authorization", f"bearer {self.token}")
        req.add_header("Content-Type", "application/json")
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)

    def submit(self, cycle: str, logs: list[dict]) -> dict:
        return self._call("POST", f"/api/v3/projects/{self.project}/auto-test-logs?type=automation",
                          {"test_cycle": cycle, "test_logs": logs})

    def job(self, job_id) -> dict:
        return self._call("GET", f"/api/v3/projects/queue-processing/{job_id}")


def wait(q: QTest, job_id, timeout_s: int = 600, poll_s: float = 5) -> dict:
    deadline = time.time() + timeout_s
    while True:
        state = q.job(job_id)
        if state.get("state") in ("SUCCESS", "FAILED"):
            return state
        if time.time() > deadline:
            return {"state": "TIMEOUT", "id": job_id}
        time.sleep(poll_s)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--junit", action="append", default=[])
    ap.add_argument("--map", type=Path, default=HERE / "high-risk-workflows.yml")
    ap.add_argument("--dry-run", action="store_true", help="print what would be sent, send nothing")
    args = ap.parse_args()
    logs = build_logs(args.junit or ["reports/**/*.xml"], args.map)
    counts = {s: sum(l["status"] == s for l in logs) for s in STATUS.values()}
    print(f"{len(logs)} results to send: {counts}")
    if args.dry_run:
        print(json.dumps(logs[:3], indent=2))
        return 0
    need = ["QTEST_URL", "QTEST_TOKEN", "QTEST_PROJECT_ID", "QTEST_TEST_CYCLE"]
    missing = [v for v in need if not os.environ.get(v)]
    if missing:
        print("qTest is not set up for this project, missing: " + ", ".join(missing))
        return 0
    q = QTest(os.environ["QTEST_URL"], os.environ["QTEST_TOKEN"], os.environ["QTEST_PROJECT_ID"])
    ok = True
    for i in range(0, len(logs), BATCH):
        part = logs[i:i + BATCH]
        try:
            job = q.submit(os.environ["QTEST_TEST_CYCLE"], part)
        except urllib.error.HTTPError as e:
            print(f"qTest refused batch {i // BATCH + 1}: HTTP {e.code} {e.read()[:300]!r}")
            return 1
        state = wait(q, job["id"])
        print(f"batch {i // BATCH + 1}: {len(part)} results, qTest job {job['id']}: {state.get('state')}")
        ok &= state.get("state") == "SUCCESS"
        if state.get("state") != "SUCCESS":
            print(json.dumps(state)[:1000])
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
