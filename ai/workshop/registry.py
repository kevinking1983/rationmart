"""Model versions with their metadata, and each task's champion.

    <home>/models/<kind>/<task>/<version>/meta.json    what it is, what it was trained on, its scores
    <home>/models/<kind>/<task>/<version>/model.json   its fitted parameters (plain JSON, readable)
    <home>/models/<kind>/<task>/champion.json          the version that serves now, and since when
    <home>/models/<kind>/<task>/decisions.jsonl        every champion/challenger decision, with reasons

kind: "twin" for models learned on the digital twin (scored on its planted truths too), "real" for
models learned on the analytics store (backtests only). The two never compete with each other.

A version is never changed after it is written. The champion serves forecasts and feeds
recommendations; it never applies anything (CLAUDE.md): what it produces goes to people as a
recommendation, as before.
"""

from __future__ import annotations

import datetime as dt
import json
import subprocess
from pathlib import Path

from ai.common import tables as T


def code_version() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, cwd=Path(__file__).parent, timeout=5).stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


class Registry:
    """kind keeps models learned on the twin apart from models learned on real data ("twin" / "real")."""

    def __init__(self, home: Path | str | None = None, kind: str = "twin"):
        self.kind = kind
        self.root = (Path(home) if home else T.ai_home()) / "models" / kind

    def task_dir(self, task: str) -> Path:
        return self.root / task

    def versions(self, task: str) -> list[dict]:
        d = self.task_dir(task)
        if not d.is_dir():
            return []
        out = [T.read_json(p / "meta.json") for p in sorted(d.iterdir()) if (p / "meta.json").exists()]
        return [m for m in out if m]

    def get(self, task: str, version: str) -> dict | None:
        return T.read_json(self.task_dir(task) / version / "meta.json")

    def params(self, task: str, version: str) -> dict | None:
        return T.read_json(self.task_dir(task) / version / "model.json")

    def register(self, task: str, method: str, params: dict, metrics: dict, trained_on: dict, notes: str = "") -> dict:
        """Writes a new version (v0001, v0002, ...) and returns its metadata."""
        n = len(self.versions(task)) + 1
        version = f"v{n:04d}-{method}"
        meta = {
            "task": task, "version": version, "method": method, "created_at": dt.datetime.now().isoformat(timespec="seconds"),
            "trained_on": trained_on, "metrics": metrics, "code": code_version(), "notes": notes,
            "fingerprint": T.fingerprint(task, method, params, trained_on),
        }
        T.write_json(self.task_dir(task) / version / "model.json", params)
        T.write_json(self.task_dir(task) / version / "meta.json", meta)
        return meta

    def champion(self, task: str) -> dict | None:
        c = T.read_json(self.task_dir(task) / "champion.json")
        return self.get(task, c["version"]) if c else None

    def set_champion(self, task: str, version: str, decision: dict) -> None:
        prev = T.read_json(self.task_dir(task) / "champion.json") or {"history": []}
        hist = prev.get("history", [])
        if prev.get("version"):
            hist.append({"version": prev["version"], "since": prev.get("since"), "until": dt.datetime.now().isoformat(timespec="seconds")})
        T.write_json(self.task_dir(task) / "champion.json", {"version": version, "since": dt.datetime.now().isoformat(timespec="seconds"),
                                                              "decision": decision, "history": hist})

    def log_decision(self, task: str, decision: dict) -> None:
        path = self.task_dir(task) / "decisions.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps({"at": dt.datetime.now().isoformat(timespec="seconds"), **decision}, default=str) + "\n")
