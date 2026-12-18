"""qTest upload: the right body, a stable id per test, and an honest exit code, against a fake qTest."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
import yaml

from quality import qtest_sync as qs

JUNIT = '''<testsuites><testsuite name="./cashfree-webhook/handler.test.ts">
<testcase classname="./cashfree-webhook/handler.test.ts" name="forged signature refused" time="0.01"/>
<testcase classname="./cashfree-webhook/handler.test.ts" name="replay refused" time="0.02"><failure message="paid twice">x</failure></testcase>
<testcase classname="./cashfree-webhook/handler.test.ts" name="later" ><skipped/></testcase>
</testsuite><testsuite name="misc"><testcase classname="scripts/other.test.mjs" name="other" file="scripts/other.test.mjs"/></testsuite></testsuites>'''


@pytest.fixture
def files(tmp_path):
    (tmp_path / "r.xml").write_text(JUNIT)
    (tmp_path / "map.yml").write_text(yaml.safe_dump({"workflows": [
        {"id": "HR-02", "name": "Payments", "why": "-", "tests": ["cashfree-webhook/"]}]}))
    return tmp_path


def test_logs_carry_status_module_and_stable_id(files):
    logs = qs.build_logs([str(files / "*.xml")], files / "map.yml")
    by = {l["name"]: l for l in logs}
    assert by["forged signature refused"]["status"] == "PASSED"
    assert by["replay refused"]["status"] == "FAILED" and by["replay refused"]["note"].startswith("paid twice")
    assert by["later"]["status"] == "SKIPPED"
    assert by["forged signature refused"]["module_names"] == ["RationMart", "High-risk workflows", "HR-02 Payments"]
    assert by["other"]["module_names"] == ["RationMart", "Other tests", "scripts"]
    again = qs.build_logs([str(files / "*.xml")], files / "map.yml")
    assert [l["automation_content"] for l in logs] == [l["automation_content"] for l in again]
    assert len({l["automation_content"] for l in logs}) == len(logs)
    for l in logs:
        assert l["exe_start_date"] <= l["exe_end_date"]


def test_long_names_stay_unique_and_short():
    a, b = qs.fingerprint("f.ts", "x" * 300 + "a"), qs.fingerprint("f.ts", "x" * 300 + "b")
    assert a != b and len(a) < 200


class Fake(BaseHTTPRequestHandler):
    calls, final = [], "SUCCESS"

    def log_message(self, *a):
        pass

    def _send(self, body):
        data = json.dumps(body).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Fake.calls.append(("POST", self.path, self.headers["Authorization"], body))
        self._send({"id": 11254, "type": "AUTOMATION_TEST_LOG", "state": "IN_WAITING"})

    def do_GET(self):
        Fake.calls.append(("GET", self.path, self.headers["Authorization"], None))
        polls = sum(1 for c in Fake.calls if c[0] == "GET")
        self._send({"id": 11254, "state": "IN_PROCESSING" if polls < 2 else Fake.final})


@pytest.mark.parametrize("final,code", [("SUCCESS", 0), ("FAILED", 1)])
def test_submit_and_wait_against_a_fake_qtest(files, monkeypatch, final, code):
    Fake.calls, Fake.final = [], final
    srv = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setattr(qs.time, "sleep", lambda s: None)
    monkeypatch.setenv("QTEST_URL", f"http://127.0.0.1:{srv.server_port}/")
    monkeypatch.setenv("QTEST_TOKEN", "t0k")
    monkeypatch.setenv("QTEST_PROJECT_ID", "42")
    monkeypatch.setenv("QTEST_TEST_CYCLE", "CL-1")
    monkeypatch.setattr("sys.argv", ["x", "--junit", str(files / "*.xml"), "--map", str(files / "map.yml")])
    try:
        assert qs.main() == code
    finally:
        srv.shutdown()
    post = Fake.calls[0]
    assert post[1] == "/api/v3/projects/42/auto-test-logs?type=automation"
    assert post[2] == "bearer t0k"
    assert post[3]["test_cycle"] == "CL-1" and len(post[3]["test_logs"]) == 4
    assert all(c[1] == "/api/v3/projects/queue-processing/11254" for c in Fake.calls[1:])


def test_without_settings_it_sends_nothing_and_passes(files, monkeypatch, capsys):
    for v in ["QTEST_URL", "QTEST_TOKEN", "QTEST_PROJECT_ID", "QTEST_TEST_CYCLE"]:
        monkeypatch.delenv(v, raising=False)
    monkeypatch.setattr("sys.argv", ["x", "--junit", str(files / "*.xml"), "--map", str(files / "map.yml")])
    assert qs.main() == 0
    assert "missing: QTEST_URL" in capsys.readouterr().out
