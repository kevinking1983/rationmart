"""Checks on the n8n workflow file, run in CI (analytics_unit): it is wired up and it only reads and reports."""
import json
from pathlib import Path

WF = json.loads((Path(__file__).parent / "workflows" / "morning-summary.json").read_text(encoding="utf-8"))
NODES = {n["name"]: n for n in WF["nodes"]}
ALLOWED = {"n8n-nodes-base.scheduleTrigger", "n8n-nodes-base.manualTrigger", "n8n-nodes-base.httpRequest",
           "n8n-nodes-base.if", "n8n-nodes-base.code", "n8n-nodes-base.emailSend"}


def test_every_connection_points_at_a_node():
    for source, outputs in WF["connections"].items():
        assert source in NODES
        for branch in outputs["main"]:
            for link in branch:
                assert link["node"] in NODES


def test_only_reads_and_reports():
    assert {n["type"] for n in NODES.values()} <= ALLOWED
    for n in NODES.values():
        if n["type"] == "n8n-nodes-base.httpRequest":
            assert n["parameters"].get("method", "GET") == "GET"
            assert n["parameters"]["url"].startswith("={{ $env.WAREHOUSE_API_URL }}/")


def test_no_secrets_in_the_file():
    text = json.dumps(WF).lower()
    assert "password" not in text and "private_key" not in text
    assert all(set(n.get("credentials", {})) <= {"smtp"} for n in NODES.values())


def test_runs_every_morning_india_time():
    assert WF["settings"]["timezone"] == "Asia/Kolkata"
    assert NODES["Every morning at 8"]["parameters"]["rule"]["interval"][0]["expression"] == "0 8 * * *"
