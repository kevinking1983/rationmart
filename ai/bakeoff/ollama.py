"""A small Ollama client (standard library only) for measuring models the way production serves them:
the feature's messages, its JSON answer shape as `format`, temperature 0, no thinking, the
feature's answer limit. Speed and memory come from Ollama's own counts (/api/chat, /api/ps).
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request


def _gateway() -> str | None:
    """The Windows host as seen from WSL (default route), where Windows' Ollama listens when it allows it."""
    try:
        with open("/proc/net/route") as f:
            for line in f.readlines()[1:]:
                parts = line.split()
                if parts[1] == "00000000":
                    h = parts[2]
                    return ".".join(str(int(h[i:i + 2], 16)) for i in (6, 4, 2, 0))
    except (OSError, IndexError, ValueError):
        return None
    return None


class Ollama:
    def __init__(self, host: str | None = None, timeout: float = 900):
        self.timeout = timeout
        self.host = self._find(host or os.environ.get("OLLAMA_URL") or "auto")

    def _find(self, host: str) -> str:
        if host != "auto":
            return host.rstrip("/")
        tries = ["http://127.0.0.1:11434"] + ([f"http://{_gateway()}:11434"] if _gateway() else [])
        for h in tries:
            try:
                urllib.request.urlopen(f"{h}/api/version", timeout=3).read()
                return h
            except (urllib.error.URLError, OSError):
                continue
        raise SystemExit("Ollama is not reachable from here (tried " + ", ".join(tries) + "). See ai/README.md, 'Bake-off', for WSL networking.")

    def _post(self, path: str, body: dict) -> dict:
        req = urllib.request.Request(self.host + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return json.loads(r.read())

    def _get(self, path: str) -> dict:
        with urllib.request.urlopen(self.host + path, timeout=30) as r:
            return json.loads(r.read())

    def models(self) -> set:
        return {m["name"] for m in self._get("/api/tags").get("models", [])}

    def chat(self, model: str, messages: list, schema: dict, max_tokens: int) -> dict:
        """{content, cut_off, eval_count, eval_seconds, total_seconds}."""
        r = self._post("/api/chat", {"model": model, "messages": messages, "format": schema, "stream": False, "think": False,
                                     "options": {"temperature": 0, "num_predict": max_tokens, "num_ctx": 8192}})
        return {"content": r.get("message", {}).get("content", ""), "cut_off": r.get("done_reason") == "length",
                "eval_count": r.get("eval_count", 0), "eval_seconds": r.get("eval_duration", 0) / 1e9, "total_seconds": r.get("total_duration", 0) / 1e9}

    def memory(self, model: str) -> dict:
        """The loaded model's size and how much of it sits on the GPU (GB)."""
        for m in self._get("/api/ps").get("models", []):
            if m.get("name") == model or m.get("model") == model:
                return {"memory_gb": round(m.get("size", 0) / 1e9, 2), "gpu_gb": round(m.get("size_vram", 0) / 1e9, 2)}
        return {"memory_gb": None, "gpu_gb": None}
