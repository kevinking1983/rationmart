"""Measures a model in Ollama on the AI features' test cases, the way production asks it, and prints
the score table: before any fine-tuning ("measure first"), and again after one.

    python -m ai.measure                                   the customer app's features on qwen3.5:4b
    python -m ai.measure --model ration-assistant          another model
    python -m ai.measure --jobs assistant,smart_search     some features only (any of ai/finetune/data)
    python -m ai.measure --limit 40                        a quick look: the first 40 cases of each
    python -m ai.measure --rescore                         score the saved answers again after a rule change
                                                           (nothing asked again)
    python -m ai.measure --wrong                           why the English answers failed (from the saved
                                                           file, nothing asked again; --language all)

Plain Python 3 (standard library only), so it runs on Windows as it is, next to Ollama. Each case is
the feature's real prompt with its JSON answer shape, temperature 0, scored by ai/finetune/score.py
(eval.ts's rules). Results are saved after every 10 answers in <home>/ration-ai/measure/<model>.json:
a stopped run (Ctrl+C, the laptop asleep) carries on where it stopped when run again; --fresh starts
over. The same file lists every case the model got wrong (what was said, what it answered, why it
failed), the material for the next round of training examples.

English decides (the owner's rule of 26 Nov 2026): the first table and its "Overall" line are the English
test cases' scores; the other languages follow, measured but not counted for now.

Results are kept by test case id, so new test cases (the targeted ones of 26 Nov 2026, ids
<feature>-focus-NNNN, and those from the 26 English mistakes of that measurement, 27 Nov 2026, ids
<feature>-mistakes-NNNN) are the only ones asked when the data grows; a case whose request changed (another
prompt, another text) is asked again. The English cases are then also shown apart: the earlier ones,
comparable with earlier measurements, the targeted ones and those from the mistakes.
"""

from __future__ import annotations

import argparse
import hashlib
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
        r["group"] = r.get("group") or r.get("lang") or "other"
    return rows[:limit] if limit else rows


def label(case: dict) -> str:
    """The case's language group in words."""
    return LANG.get(case["group"], "Other languages")


def labels(cases: list) -> dict:
    return {c["group"]: label(c) for c in cases}


def case_key(case: dict) -> str:
    """What the model is asked for a case (its system prompt and request), so a changed case is asked again."""
    return hashlib.sha256(json.dumps(case["messages"][:2], ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:16]


def keep_results(state: dict, model: str, seed) -> dict:
    """The saved results to carry on from. A result is kept by its case id: another model starts over; a result saved
    with its case's key is checked against the case later (case_key); one saved before keys were kept is trusted only
    while the data's seed is the same (as before)."""
    if state.get("model") != model:
        return {}
    if state.get("data") != seed:
        for js in state.get("jobs", {}).values():
            js["results"] = [r for r in js.get("results", []) if r.get("key")]
    return state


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
    state = keep_results(state, model, manifest.get("seed"))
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
        keys = {c["id"]: case_key(c) for c in cases}
        # A case asked before is not asked again, unless what it asks changed since.
        js["results"] = [r for r in js["results"] if not r.get("key") or r["id"] not in keys or r["key"] == keys[r["id"]]]
        done = {r["id"] for r in js["results"]}
        todo = [c for c in cases if c["id"] not in done]
        schema = feats[j]["schema"]
        if not quiet and todo:
            print(f"{LABELS.get(j, j)}: {len(todo)} of {len(cases)} cases to ask {model}", flush=True)
        for i, c in enumerate(todo, 1):
            a = ollama.chat(model, c["messages"][:2], schema, int(feats[j].get("max_tokens", 1200)))
            r = score.score_answer(c, a["content"], schema, a["cut_off"])
            row = {"id": c["id"], "key": keys[c["id"]], "passed": bool(r["passed"])}
            if not r["passed"]:
                row.update({"language": label(c), "intent": c.get("intent"), "said": said(c), "problems": r["problems"][:5],
                            "answer": r["answer"] if r["answer"] is not None else (a["content"] or "")[:600]})
            js["results"].append(row)
            js["seconds"].append(round(a["total_seconds"], 2))
            if i % 10 == 0 or i == len(todo):
                save()
                if not quiet:
                    print(f"  {i}/{len(todo)}", flush=True)
        ids = {c["id"] for c in cases}
        results = [r for r in js["results"] if r["id"] in ids]
        s = score.summarize(cases, results, labels(cases))
        s["parts"] = parts(score, cases, results)
        secs = [t for t in js["seconds"]]
        s["seconds_per_answer"] = round(sum(secs) / len(secs), 1) if secs else None
        summaries[j] = s
    state["summary"] = summaries
    state["measured_at"] = time.strftime("%Y-%m-%d %H:%M")
    save()
    return summaries


# The English test cases apart: the earlier ones (comparable with measurements before 26 Nov 2026), the targeted
# ones of 26 Nov 2026 and those from the 26 English mistakes of that measurement (27 Nov 2026).
PARTS = (("earlier", lambda c: c.get("source") not in ("focus", "mistakes")), ("targeted", lambda c: c.get("source") == "focus"),
         ("mistakes", lambda c: c.get("source") == "mistakes"))


def parts(score, cases: list, results: list) -> dict:
    out = {}
    for name, pick in PARTS:
        sel = [c for c in cases if pick(c) and score.is_english(c)]
        if sel:
            t = score.summarize(sel, results)
            out[name] = {"percent": t["percent"], "passed": t["passed"], "total": t["total"]}
    return out


def rescore(model: str, jobs: list[str], out: Path) -> dict:
    """The saved wrong answers scored again with today's rules (a rule only ever got more lenient or
    production changed how it uses an answer: an answer that passed still passes)."""
    score = load_score()
    feats = json.loads((FT / "data" / "manifest.json").read_text(encoding="utf-8"))["features"]
    state = json.loads(out.read_text(encoding="utf-8"))
    summaries = {}
    for j in jobs:
        js = state["jobs"].get(j)
        if not js:
            continue
        by_id = {c["id"]: c for c in cases_for(j, None)}
        for row in js["results"]:
            c = by_id.get(row["id"])
            if row["passed"] or c is None or not isinstance(row.get("answer"), dict):
                continue
            r = score.score_answer(c, json.dumps(row["answer"], ensure_ascii=False), feats[j]["schema"])
            if r["passed"]:
                for k in ("language", "intent", "said", "problems", "answer"):
                    row.pop(k, None)
                row["passed"] = True
            else:
                row["problems"] = r["problems"][:5]
        ids = {r["id"] for r in js["results"]}
        cases = [c for c in by_id.values() if c["id"] in ids]
        s = score.summarize(cases, js["results"], labels(cases))
        s["parts"] = parts(score, cases, js["results"])
        s["seconds_per_answer"] = round(sum(js["seconds"]) / len(js["seconds"]), 1) if js["seconds"] else None
        summaries[j] = s
    state["summary"] = summaries
    state["rescored_at"] = time.strftime("%Y-%m-%d %H:%M")
    out.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    return summaries


def show(model: str, summaries: dict, out: Path) -> None:
    score = load_score()
    print()
    print(f"Model: {model}")
    score.print_table(summaries, labels=LABELS)
    split = [(j, s["parts"]) for j, s in summaries.items() if len(s.get("parts") or {}) > 1]
    if split:
        print()
        print("English test cases apart: earlier (comparable with measurements before 26 Nov 2026), targeted (26 Nov 2026)")
        print("and from the 26 English mistakes (27 Nov 2026):")
        for j, p in split:
            cols = [f"{name} {p[name]['percent']:5}% of {p[name]['total']:3}" for name, _ in PARTS if name in p]
            print(f"  {LABELS.get(j, j):38} " + "   ".join(cols))
    if "assistant" in summaries:
        print()
        score.print_intents(summaries["assistant"])
    speeds = [f"{LABELS.get(j, j)} {s['seconds_per_answer']} s" for j, s in summaries.items() if s.get("seconds_per_answer") is not None]
    if speeds:
        print()
        print("Seconds per answer: " + "; ".join(speeds))
    print()
    print(f"Every wrong answer, with what was said and why: {out}")


KINDS = [
    (r"^intent (\S+), expected (.+)$", lambda m: f"read as {m[1]} instead of {m[2]}"),
    (r"^no item whose first search term matches", lambda m: "a product missing or named wrong"),
    (r"^.+: amount .+, expected", lambda m: "wrong amount"),
    (r"^expected (at most )?\d+ items, got", lambda m: "wrong number of items"),
    (r"^slot (\S+) = ", lambda m: f"detail {m[1]} wrong"),
    (r"^an amount in the items", lambda m: "an amount in the items"),
    (r"^no search matching", lambda m: "a search missing or named wrong"),
    (r"^only \d+ searches", lambda m: "too few searches"),
    (r"^price limit", lambda m: "wrong price limit"),
    (r"^veg_only", lambda m: "wrong veg filter"),
    (r"^empty note", lambda m: "no note"),
    (r"^note not in English", lambda m: "note not in English"),
    (r"^expected (at most )?\d+ lines, got", lambda m: "wrong number of lines"),
    (r"^no search term matching", lambda m: "a line's product missing or named wrong"),
    (r"^answer in the wrong shape", lambda m: "answer in the wrong shape"),
    (r"^the answer was not valid JSON", lambda m: "not valid JSON"),
    (r"^the answer was cut off", lambda m: "answer cut off"),
    (r"^contains ", lambda m: "says something it must not"),
]


def kind(problem: str) -> str:
    for rx, name in KINDS:
        m = re.match(rx, problem)
        if m:
            return name(m)
    return problem[:60]


def brief(answer) -> str:
    """The answer in one short line: the intent and the products or searches it gave."""
    if not isinstance(answer, dict):
        return str(answer)[:160]
    parts = []
    if answer.get("intent"):
        parts.append(str(answer["intent"]))
    for key in ("items", "lines"):
        if isinstance(answer.get(key), list):
            parts.append("; ".join(" ".join(str(x) for x in [i.get("quantity"), i.get("unit")] if x is not None) + " " + ",".join(i.get("search_terms") or [])
                                   for i in answer[key] if isinstance(i, dict)).strip())
    if isinstance(answer.get("searches"), list):
        parts.append("searches " + ", ".join(str(x) for x in answer["searches"]))
    for key in ("max_price_rupees", "veg_only", "search"):
        if answer.get(key) not in (None, False, ""):
            parts.append(f"{key} {answer[key]}")
    return " | ".join(p for p in parts if p)[:200] or json.dumps(answer, ensure_ascii=False)[:160]


def wrong(out: Path, language: str, most: int) -> int:
    if not out.exists():
        print(f"Nothing measured yet for this model ({out}).", file=sys.stderr)
        return 2
    state = json.loads(out.read_text(encoding="utf-8"))
    for job, js in state.get("jobs", {}).items():
        rows = [r for r in js["results"] if not r["passed"] and (language == "all" or r.get("language") == language)]
        print(f"\n== {LABELS.get(job, job)}: {len(rows)} wrong" + ("" if language == "all" else f" in {language}"))
        if not rows:
            continue
        counts: dict = {}
        for r in rows:
            for k in {kind(p) for p in r.get("problems") or []}:
                counts[k] = counts.get(k, 0) + 1
        for k, n in sorted(counts.items(), key=lambda kv: -kv[1])[:12]:
            print(f"  {n:3}  {k}")
        print("  Examples:")
        for r in rows[:most]:
            print(f"  - said: {r.get('said', '').replace(chr(10), ' / ')[:150]}")
            print(f"    gave: {brief(r.get('answer'))}")
            print(f"    why:  {'; '.join(r.get('problems') or [])[:220]}")
    return 0


def main(argv: list | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m ai.measure", description="Score a model in Ollama on the AI features' test cases.")
    ap.add_argument("--model", default="qwen3.5:4b")
    ap.add_argument("--jobs", default=",".join(CUSTOMER_JOBS), help="features, comma-separated (default: the customer app's)")
    ap.add_argument("--limit", type=int, default=None, help="only the first N cases of each feature")
    ap.add_argument("--ollama", default="auto", help="Ollama's address (default: this computer)")
    ap.add_argument("--fresh", action="store_true", help="start over instead of carrying on")
    ap.add_argument("--wrong", action="store_true", help="show why answers failed (from the saved file)")
    ap.add_argument("--rescore", action="store_true", help="score the saved answers again with today's rules")
    ap.add_argument("--language", default="English", help="with --wrong: English (default), Hindi-English, ... or all")
    ap.add_argument("--examples", type=int, default=12, help="with --wrong: examples per feature")
    a = ap.parse_args(argv)
    jobs = [j.strip() for j in a.jobs.split(",") if j.strip()]
    saved = home() / "measure" / (re.sub(r"[^A-Za-z0-9._-]+", "_", a.model) + ".json")
    if a.rescore:
        if not saved.exists():
            print(f"Nothing measured yet for this model ({saved}).", file=sys.stderr)
            return 2
        show(a.model, rescore(a.model, jobs, saved), saved)
        return 0
    if a.wrong:
        return wrong(home() / "measure" / (re.sub(r"[^A-Za-z0-9._-]+", "_", a.model) + ".json"), a.language, a.examples)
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
