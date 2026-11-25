"""Measures a model in Ollama on the AI features' test cases, the way production asks it, and prints
the score table: before any fine-tuning ("measure first"), and again after one.

    python -m ai.measure                                   the customer app's features on qwen3.5:4b
    python -m ai.measure --model ration-assistant          another model
    python -m ai.measure --jobs assistant,smart_search     some features only (any of ai/finetune/data)
    python -m ai.measure --limit 40                        a quick look: the first 40 cases of each

Plain Python 3 (standard library only), so it runs on Windows as it is, next to Ollama. Each case is
the feature's real prompt with its JSON answer shape, temperature 0, scored by ai/finetune/score.py
(eval.ts's rules). Results are saved after every 10 answers in <home>/ration-ai/measure/<model>.json:
a stopped run (Ctrl+C, the laptop asleep) carries on where it stopped when run again; --fresh starts
over. The same file lists every case the model got wrong (what was said, what it answered, why it
failed), the material for the next round of training examples.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import sys
import time
from pathlib import Path

from ai.bakeoff.ollama import Ollama

FT = Path(__file__).resolve().parent / "finetune"
CUSTOMER_JOBS = ["assistant", "smart_search", "list_to_cart"]
LABELS = {"assistant": "Shopping assistant (voice ordering)", "smart_search": "AI search", "list_to_cart": "Shopping list to cart"}
# The language groups of the test cases, in words (English first: the owner's decision of 25 Nov 2026).
LANG = {"en": "English", "hi": "Hindi-English / Hindi", "te": "Telugu-English / Telugu", "hi_latn": "Hindi-English",
        "te_latn": "Telugu-English", "hi_deva": "Hindi script", "te_telu": "Telugu script"}


def load_score():
    spec = importlib.util.spec_from_file_location("ration_finetune_score", FT / "score.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def cases_for(job: str, limit: int | None) -> list[dict]:
    """eval.ts's own cases first, then the generated ones (as the bake-off and the notebook take them)."""
    rows = [json.loads(x) for x in (FT / "data" / job / "test.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    rows = [r for r in rows if r.get("source") == "eval"] + [r for r in rows if r.get("source") != "eval"]
    for r in rows:
        g = r.get("group") or r.get("lang") or "other"
        r["group"] = LANG.get(g, "Other languages")
    return rows[:limit] if limit else rows


def home() -> Path:
    return Path(os.environ.get("RATION_AI_HOME") or (Path.home() / "ration-ai"))


def said(case: dict) -> str:
    c = case.get("case") or {}
    return str(c.get("text") or c.get("query") or c.get("name") or case.get("name") or "")[:300]


def run(model: str, jobs: list[str], limit: int | None, ollama, out: Path, fresh: bool = False, quiet: bool = False) -> dict:
    score = load_score()
    manifest = json.loads((FT / "data" / "manifest.json").read_text(encoding="utf-8"))
    feats = manifest["features"]
    for j in jobs:
        if j not in feats:
            raise SystemExit(f"unknown feature {j}: one of {', '.join(sorted(feats))}")
    state = {} if fresh or not out.exists() else json.loads(out.read_text(encoding="utf-8"))
    if state.get("model") != model or state.get("data") != manifest.get("seed"):
        state = {}
    state.update({"model": model, "data": manifest.get("seed")})
    state.setdefault("jobs", {})

    def save():
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(out)

    summaries = {}
    for j in jobs:
        cases = cases_for(j, limit)
        js = state["jobs"].setdefault(j, {"results": [], "seconds": []})
        done = {r["id"] for r in js["results"]}
        todo = [c for c in cases if c["id"] not in done]
        schema = feats[j]["schema"]
        if not quiet and todo:
            print(f"{LABELS.get(j, j)}: {len(todo)} of {len(cases)} cases to ask {model}", flush=True)
        for i, c in enumerate(todo, 1):
            a = ollama.chat(model, c["messages"][:2], schema, int(feats[j].get("max_tokens", 1200)))
            r = score.score_answer(c, a["content"], schema, a["cut_off"])
            row = {"id": c["id"], "passed": bool(r["passed"])}
            if not r["passed"]:
                row.update({"language": c["group"], "intent": c.get("intent"), "said": said(c), "problems": r["problems"][:5],
                            "answer": r["answer"] if r["answer"] is not None else (a["content"] or "")[:600]})
            js["results"].append(row)
            js["seconds"].append(round(a["total_seconds"], 2))
            if i % 10 == 0 or i == len(todo):
                save()
                if not quiet:
                    print(f"  {i}/{len(todo)}", flush=True)
        ids = {c["id"] for c in cases}
        results = [r for r in js["results"] if r["id"] in ids]
        s = score.summarize(cases, results)
        secs = [t for t in js["seconds"]]
        s["seconds_per_answer"] = round(sum(secs) / len(secs), 1) if secs else None
        summaries[j] = s
    state["summary"] = summaries
    state["measured_at"] = time.strftime("%Y-%m-%d %H:%M")
    save()
    return summaries


def show(model: str, summaries: dict, out: Path) -> None:
    score = load_score()
    print()
    print(f"Model: {model}")
    score.print_table(summaries, labels=LABELS)
    if "assistant" in summaries:
        print()
        score.print_intents(summaries["assistant"])
    speeds = [f"{LABELS.get(j, j)} {s['seconds_per_answer']} s" for j, s in summaries.items() if s.get("seconds_per_answer") is not None]
    if speeds:
        print()
        print("Seconds per answer: " + "; ".join(speeds))
    print()
    print(f"Every wrong answer, with what was said and why: {out}")


def main(argv: list | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m ai.measure", description="Score a model in Ollama on the AI features' test cases.")
    ap.add_argument("--model", default="qwen3.5:4b")
    ap.add_argument("--jobs", default=",".join(CUSTOMER_JOBS), help="features, comma-separated (default: the customer app's)")
    ap.add_argument("--limit", type=int, default=None, help="only the first N cases of each feature")
    ap.add_argument("--ollama", default="auto", help="Ollama's address (default: this computer)")
    ap.add_argument("--fresh", action="store_true", help="start over instead of carrying on")
    a = ap.parse_args(argv)
    jobs = [j.strip() for j in a.jobs.split(",") if j.strip()]
    ol = Ollama(a.ollama)
    names = ol.models()
    if a.model not in names and f"{a.model}:latest" not in names:
        print(f"{a.model} is not in Ollama. Pull it first: ollama pull {a.model}", file=sys.stderr)
        return 2
    out = home() / "measure" / (re.sub(r"[^A-Za-z0-9._-]+", "_", a.model) + ".json")
    try:
        summaries = run(a.model, jobs, a.limit, ol, out, a.fresh)
    except KeyboardInterrupt:
        print(f"\nStopped. Run the same command again to carry on ({out}).")
        return 130
    show(a.model, summaries, out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
