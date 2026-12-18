"""The language model behind the AI-assisted testing tools, and the trace every call leaves.

The model runs locally through Ollama (a free, open model; nothing leaves the machine or the CI job).
Every call is written to reports/ai/trace.jsonl: which tool, which model and version, a fingerprint
of the prompt, the input and the output, and what the checks found. So any AI draft can be traced
back to exactly what produced it, and a person decides what happens to it.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_MODEL = os.environ.get("QUALITY_AI_MODEL", "qwen2.5:3b")
DRAFT_LABEL = "AI draft: needs review. A person accepts, edits or rejects it; nothing here is acted on as it stands."


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


# Personal data stays out of prompts (DPDP): phone numbers and emails are masked before a log goes in.
PHONE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


def redact(text: str) -> str:
    return EMAIL.sub("[email]", PHONE.sub("[phone]", text))


class Ollama:
    def __init__(self, model: str = DEFAULT_MODEL, host: str | None = None):
        self.model = model
        self.host = (host or os.environ.get("QUALITY_OLLAMA_URL", "http://localhost:11434")).rstrip("/")
        if not self.host.startswith("http"):
            self.host = "http://" + self.host

    def _post(self, path: str, body: dict, timeout: int = 900) -> dict:
        req = urllib.request.Request(self.host + path, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)

    def ensure_model(self, wait_s: int = 180) -> None:
        """Wait for Ollama to answer (a CI service takes a moment to start), then download the model
        if it is not there yet (the CI job starts empty)."""
        deadline = time.time() + wait_s
        while True:
            try:
                with urllib.request.urlopen(self.host + "/api/tags", timeout=30) as r:
                    names = {m["name"] for m in json.load(r).get("models", [])}
                break
            except OSError:
                if time.time() > deadline:
                    raise SystemExit(f"Ollama is not answering at {self.host}")
                time.sleep(3)
        if self.model not in names:
            self._post("/api/pull", {"model": self.model, "stream": False}, timeout=3600)

    def describe(self) -> dict:
        try:
            with urllib.request.urlopen(self.host + "/api/version", timeout=10) as r:
                version = json.load(r).get("version", "")
            with urllib.request.urlopen(self.host + "/api/tags", timeout=10) as r:
                digest = next((m.get("digest", "")[:12] for m in json.load(r).get("models", [])
                               if m["name"] == self.model), "")
        except OSError:
            version, digest = "", ""
        return {"engine": "ollama", "engine_version": version, "model": self.model, "model_digest": digest}

    def chat(self, system: str, user: str, tries: int = 3, wait_s: float = 15) -> str:
        """One answer. Ollama can fail mid-run (an HTTP 500 after 25 minutes on the GitLab runner, pipeline
        3218669692), so a failed call is tried again after a pause, up to three times in all."""
        body = {"model": self.model, "stream": False, "format": "json",
                "options": {"temperature": 0, "seed": 7, "num_ctx": 8192, "num_predict": 1200},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
        for attempt in range(1, tries + 1):
            try:
                return self._post("/api/chat", body)["message"]["content"]
            except urllib.error.HTTPError as e:
                if e.code < 500 or attempt == tries:
                    raise
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                if attempt == tries:
                    raise
            time.sleep(wait_s)
        raise RuntimeError("unreachable")


class Fake:
    """A stand-in model for tests: returns the prepared answers in order."""

    def __init__(self, *answers):
        self.answers, self.prompts, self.model = list(answers), [], "fake"

    def ensure_model(self):
        pass

    def describe(self):
        return {"engine": "fake", "engine_version": "", "model": "fake", "model_digest": ""}

    def chat(self, system: str, user: str) -> str:
        self.prompts.append(user)
        a = self.answers.pop(0)
        return a if isinstance(a, str) else json.dumps(a)


def ask_json(llm, system: str, user: str) -> tuple[dict | None, str]:
    """One call; returns (parsed JSON or None, raw text)."""
    raw = llm.chat(system, user)
    try:
        data = json.loads(raw)
        return (data if isinstance(data, dict) else None), raw
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", raw, re.S)
        if m:
            try:
                return json.loads(m.group(0)), raw
            except json.JSONDecodeError:
                pass
        return None, raw


class Trace:
    def __init__(self, out_dir: Path, tool: str, llm):
        self.path = Path(out_dir) / "trace.jsonl"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.tool, self.model = tool, llm.describe()
        self.started = time.time()

    def record(self, *, input_text: str, prompt: str, output: str, checks: dict, result: str) -> dict:
        row = {
            "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "tool": self.tool, **self.model,
            "pipeline": os.environ.get("CI_PIPELINE_URL", ""), "commit": os.environ.get("CI_COMMIT_SHORT_SHA", ""),
            "input_sha": sha(input_text), "prompt_sha": sha(prompt), "output_sha": sha(output),
            "checks": checks, "result": result, "seconds": round(time.time() - self.started, 1),
            "decided_by": None,  # filled when a person accepts, edits or rejects the draft
        }
        with self.path.open("a") as f:
            f.write(json.dumps(row) + "\n")
        return row
