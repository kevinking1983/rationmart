"""The bake-off's decision: per job, the smallest model that reaches the job's target.

Cost is (size in billions of parameters, then memory in GB, then seconds per answer): of the models
that reach a job's target, the cheapest wins. A job no model reaches gets the best scorer, marked
"below target" with its gap. One model for everything: the smallest that reaches every target, else
the one reaching the most targets (then the best average). The result is a recommendation for the
owner, who sets the models on the AI feature cards (CLAUDE.md: people decide).

English decides (the owner's rule of 26 Nov 2026): every score here is a job's English test cases' score
(english_percent); a job with no English test case counts with all its cases. The score over all
languages is shown beside it in the report, not counted for now.
"""

from __future__ import annotations

import math


def _cost(c: dict, r: dict) -> tuple:
    inf = math.inf
    return (c.get("params_b", inf), r.get("memory_gb") if r.get("memory_gb") is not None else inf,
            r.get("sec_per_case") if r.get("sec_per_case") is not None else inf, c["name"])


def score_of(jr: dict) -> float:
    """A job's score as the selection counts it: English, or all its cases when it has no English one."""
    return jr["english_percent"] if jr.get("english_percent") is not None else jr["percent"]


def target_of(jobs: dict, job: str) -> float:
    return float(jobs["jobs"].get(job, {}).get("target", jobs.get("default_target", 98.0)))


def select(results: dict, candidates: list[dict], jobs: dict) -> dict:
    """results: {candidate name: {"jobs": {job: {"percent", "passed", "total"}}, "memory_gb", "sec_per_case", "tokens_per_s"}}."""
    by_name = {c["name"]: c for c in candidates}
    measured = [n for n in results if n in by_name and results[n].get("jobs")]
    per_job = {}
    for job in jobs["jobs"]:
        target = target_of(jobs, job)
        rows = [(by_name[n], results[n]) for n in measured if job in results[n]["jobs"]]
        if not rows:
            per_job[job] = {"target": target, "winner": None, "status": "not measured", "scores": {}}
            continue
        scores = {c["name"]: score_of(r["jobs"][job]) for c, r in rows}
        meets = [(c, r) for c, r in rows if score_of(r["jobs"][job]) >= target]
        if meets:
            c, r = min(meets, key=lambda cr: _cost(*cr))
            per_job[job] = {"target": target, "winner": c["name"], "status": "meets target", "percent": score_of(r["jobs"][job]),
                            "all_languages": r["jobs"][job]["percent"],
                            "params_b": c.get("params_b"), "memory_gb": r.get("memory_gb"), "sec_per_case": r.get("sec_per_case"), "scores": scores}
        else:
            c, r = max(rows, key=lambda cr: (score_of(cr[1]["jobs"][job]), [-x for x in _cost(*cr)[:3]]))
            per_job[job] = {"target": target, "winner": c["name"], "status": "below target", "percent": score_of(r["jobs"][job]),
                            "all_languages": r["jobs"][job]["percent"],
                            "gap": round(target - score_of(r["jobs"][job]), 1), "params_b": c.get("params_b"), "memory_gb": r.get("memory_gb"),
                            "sec_per_case": r.get("sec_per_case"), "scores": scores}
    overall = None
    if measured:
        def reach(n):
            js = results[n]["jobs"]
            return sum(1 for j in jobs["jobs"] if j in js and score_of(js[j]) >= target_of(jobs, j))

        def avg(n):
            v = [score_of(x) for x in results[n]["jobs"].values()]
            return sum(v) / len(v) if v else 0.0

        complete = [n for n in measured if all(j in results[n]["jobs"] for j in jobs["jobs"])]
        all_met = [n for n in complete if reach(n) == len(jobs["jobs"])]
        if all_met:
            n = min(all_met, key=lambda n: _cost(by_name[n], results[n]))
            overall = {"model": n, "status": "meets every target", "targets_met": reach(n), "jobs": len(jobs["jobs"])}
        else:
            pool = complete or measured
            n = max(pool, key=lambda n: (reach(n), avg(n), [-x for x in _cost(by_name[n], results[n])[:3]]))
            overall = {"model": n, "status": "no model meets every target", "targets_met": reach(n), "jobs": len(jobs["jobs"]), "average": round(avg(n), 1)}
    return {"per_job": per_job, "one_model": overall}


def to_markdown(sel: dict, candidates: list[dict], results: dict) -> str:
    by_name = {c["name"]: c for c in candidates}
    lines = ["# Base-model bake-off", "", "English decides, for now: the scores are the English test cases'; all languages are shown beside them, not counted for now.", "",
             "| Job | Target | Smallest model reaching it | English score | All languages (not counted) | Size | Memory | Seconds per answer |",
             "|---|---:|---|---:|---:|---:|---:|---:|"]
    for job, r in sel["per_job"].items():
        if not r["winner"]:
            lines.append(f"| {job} | {r['target']}% | not measured | | | | | |")
            continue
        label = by_name[r["winner"]]["label"] + ("" if r["status"] == "meets target" else f" (below target by {r['gap']})")
        mem = "-" if r.get("memory_gb") is None else f"{r['memory_gb']:.1f} GB"
        sec = "-" if r.get("sec_per_case") is None else f"{r['sec_per_case']:.1f}"
        lines.append(f"| {job} | {r['target']}% | {label} | {r['percent']}% | {r['all_languages']}% | {r['params_b']}B | {mem} | {sec} |")
    o = sel.get("one_model")
    if o:
        lines += ["", f"One model for every job: **{by_name[o['model']]['label']}** ({o['status']}; {o['targets_met']} of {o['jobs']} targets)."]
    lines += ["", "## Every candidate", "", "| Model | Jobs measured | English average | All languages (not counted) | Memory | Tokens per second | Seconds per answer | Notes |",
              "|---|---:|---:|---:|---:|---:|---:|---|"]
    for c in candidates:
        r = results.get(c["name"], {})
        js = r.get("jobs", {})
        avg = f"{sum(score_of(x) for x in js.values()) / len(js):.1f}%" if js else "-"
        avg_all = f"{sum(x['percent'] for x in js.values()) / len(js):.1f}%" if js else "-"
        mem = "-" if r.get("memory_gb") is None else f"{r['memory_gb']:.1f} GB"
        tps = "-" if r.get("tokens_per_s") is None else f"{r['tokens_per_s']:.0f}"
        sec = "-" if r.get("sec_per_case") is None else f"{r['sec_per_case']:.1f}"
        note = r.get("note") or ("" if c.get("pc", True) else "not on the PC: " + c.get("why", ""))
        lines.append(f"| {c['label']} | {len(js)} | {avg} | {avg_all} | {mem} | {tps} | {sec} | {note} |")
    return "\n".join(lines) + "\n"
