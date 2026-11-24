"""The workshop's nightly job: train, backtest, score against the planted truths, decide champions,
check drift, track outcomes and write the service scorecard, then a morning report.

    python3 -m ai.workshop.nightly --source twin:ci            on a twin (built first if missing)
    python3 -m ai.workshop.nightly --source twin:large --until 06:30
    python3 -m ai.workshop.nightly --source analytics          on the latest analytics snapshot (real data)
    python3 -m ai.workshop.nightly --source DIR                any table folder
    python3 -m ai.workshop.nightly --status                    champions and the last decisions

The job resumes: each step's result is saved when it ends (and the model step after each model),
so a run stopped by --until or an error carries on next time with the same data. New data (another
twin, another night's snapshot) starts a new run of the job.

Real data has no planted truths: champions are then decided on the backtest alone. The champion
only serves forecasts and feeds suggestions; people decide (CLAUDE.md).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

from ai.common import tables as T
from ai.service import scorecard
from ai.twin import truths as TR
from ai.workshop import champion, drift, outcomes
from ai.workshop.models import demand, elasticity
from ai.workshop.registry import Registry
from ai.workshop.runner import Job, Runner, Step, deadline_at

# Production's method first: on a fresh workshop it becomes the first champion, then the others challenge it.
TASKS = {
    "demand_forecast": ["ses_dow_v1", "ses_dow_events_v1", "naive_mean7"],
    "price_elasticity": ["before_after_v1", "loglog_v1"],
}


def resolve_source(source: str, home: Path) -> Path:
    if source.startswith("twin:"):
        size = source.split(":", 1)[1]
        seed = 1
        if "-seed" in size:
            size, seed = size.split("-seed")
        out = home / "twin" / f"{size}-seed{seed}"
        if not (out / "truths.json").exists():
            from ai.twin import sim

            print(f"Building the twin {size} (seed {seed}) first...", flush=True)
            sim.Twin(size, int(seed)).run(out)
        return out
    if source == "analytics":
        cur = home / "analytics" / "current"
        if not cur.exists():
            raise SystemExit(f"No analytics snapshot in {cur}: run python3 -m ai.analytics.snapshot first")
        return cur
    return Path(source)


def data_fingerprint(folder: Path) -> str:
    parts = sorted((str(p.relative_to(folder)), p.stat().st_size) for p in folder.rglob("part-*") if "truth" not in p.parts)
    return T.fingerprint(parts)


def _truth_score(truths: dict | None, implied: dict) -> tuple[float | None, dict]:
    if not truths:
        return None, {}
    scored = {tid: TR.score(truths[tid], est) for tid, est in implied.items() if tid in truths}
    if not scored:
        return None, {}
    return round(sum(s["score"] for s in scored.values()) / len(scored), 2), scored


def step_models(task: str):
    def run(ctx):
        folder = Path(ctx.settings["source"])
        reg = Registry(ctx.home, ctx.settings["kind"])
        truths = TR.load(folder) if (folder / "truths.json").exists() else None
        products = T.read_table(folder, "products")
        done = dict(ctx.saved.get("models", {}))
        if task == "demand_forecast":
            data = demand.load_series(folder)
        else:
            data = elasticity.daily_prices(folder)
        # The champion's own method goes first: retrained and re-scored on tonight's data, so every
        # challenger is compared on the same data (a champion is never judged on older scores).
        current = reg.champion(task)
        order = TASKS[task] if current is None else [current["method"]] + [m for m in TASKS[task] if m != current["method"]]
        for method in order:
            if method in done:
                continue
            if ctx.should_stop():
                return ctx.pause()
            if task == "demand_forecast":
                model = demand.MODELS[method]()
                bt = demand.backtest(model, data)
                params = model.fit(data)
                implied = model.implied(params, products)
            else:
                model = elasticity.MODELS[method]()
                bt = elasticity.backtest(model, data)
                params = model.fit(data)
                implied = elasticity.implied(params, products)
            ts, scored = _truth_score(truths, implied)
            metrics = {**{k: v for k, v in bt.items() if k != "windows"}, "truth_score": ts, "truths": scored, "implied": implied}
            meta = reg.register(task, method, params, metrics, {"source": str(folder), "fingerprint": ctx.settings["fingerprint"]})
            if current is not None and method == current["method"]:
                decision = {"replace": True, "challenger": meta["version"], "champion": current["version"],
                            "reasons": ["the champion's method, retrained and re-scored on this data"]}
                reg.log_decision(task, decision)
                reg.set_champion(task, meta["version"], decision)
            else:
                decision = champion.promote(reg, task, meta)
            ctx.log(f"{meta['version']}: backtest {bt.get('backtest_score')}, truth {ts} -> {'CHAMPION' if decision['replace'] else 'kept the champion'}")
            done[method] = {"version": meta["version"], "backtest_score": bt.get("backtest_score"), "truth_score": ts, "decision": decision}
            ctx.save({"models": done})
        champ = reg.champion(task)
        return {"models": done, "champion": champ and champ["version"]}

    return run


def step_drift(ctx):
    folder = Path(ctx.settings["source"])
    checks = drift.check(folder)
    champ = Registry(ctx.home, ctx.settings["kind"]).champion("demand_forecast")
    if champ:
        # The champion's error on the last week against its own backtest.
        bt_wape = champ["metrics"].get("wape")
        series = demand.load_series(folder)
        model = demand.MODELS[champ["method"]]()
        recent = demand.backtest(model, series, origins=1, step=7, horizon=7)
        checks.append(drift.error_drift(recent.get("wape"), bt_wape))
    return {"checks": checks}


def step_outcomes(ctx):
    return outcomes.track(Path(ctx.settings["source"]))


def step_scorecard(ctx):
    rows = scorecard.from_folder(Path(ctx.settings["source"]), days=30)
    return {"rows": rows}


def step_report(ctx):
    r = ctx.results
    day = dt.date.today().isoformat()
    folder = ctx.home / "reports" / day / ctx.settings["kind"]
    report = {"made_at": dt.datetime.now().isoformat(timespec="seconds"), "source": ctx.settings["source"], **r}
    T.write_json(folder / "report.json", report)
    lines = [f"# Workshop report {day}", "", f"Data: `{ctx.settings['source']}`", ""]
    for task in TASKS:
        res = r.get(task, {})
        lines.append(f"## {task}: champion {res.get('champion')}")
        for m, v in res.get("models", {}).items():
            lines.append(f"- {v['version']}: backtest {v['backtest_score']}, planted truth {v['truth_score']}; " + "; ".join(v["decision"]["reasons"]))
        lines.append("")
    lines += ["## Drift (information only)"] + [f"- {c['metric']}: {c.get('psi', c.get('ratio'))} ({c['level']})" for c in r.get("drift", {}).get("checks", [])] + [""]
    lines += ["## Outcomes of decided suggestions"]
    for f, v in r.get("outcomes", {}).get("features", {}).items():
        lines.append(f"- {f}: {v['suggestions']} suggestions, acceptance {v['acceptance']}")
    for s, v in r.get("outcomes", {}).get("reorder", {}).items():
        lines.append(f"- purchase-order suggestions {s}: {v['share_ran_out']:.1%} of items ran out within {v['ran_out_within_days']} days")
    lines += ["", "## Service scorecard (last 30 days)", "", scorecard.to_markdown(r.get("scorecard", {}).get("rows", []))]
    (folder / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return {"report": str(folder / "report.md")}


def job(source: Path) -> Job:
    kind = "twin" if (source / "truths.json").exists() else "real"
    return Job(
        name=f"nightly-{kind}",
        settings={"source": str(source), "fingerprint": data_fingerprint(source), "kind": kind},
        steps=[Step("demand_forecast", step_models("demand_forecast")), Step("price_elasticity", step_models("price_elasticity")),
               Step("drift", step_drift), Step("outcomes", step_outcomes), Step("scorecard", step_scorecard), Step("report", step_report)],
    )


def status(home: Path) -> None:
    for kind in ("twin", "real"):
        _status(Registry(home, kind))


def _status(reg: Registry) -> None:
    for task in TASKS:
        champ = reg.champion(task)
        print(f"{reg.kind} {task}: champion {champ['version'] if champ else '(none)'}")
        path = reg.task_dir(task) / "decisions.jsonl"
        if path.exists():
            for line in path.read_text().splitlines()[-3:]:
                d = json.loads(line)
                print(f"  {d['at']} {d['challenger']}: {'replaced' if d['replace'] else 'kept'} ({'; '.join(d['reasons'])})")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m ai.workshop.nightly", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", default="twin:ci")
    ap.add_argument("--home")
    ap.add_argument("--until", help="stop starting work after this time of day (HH:MM); carries on next run")
    ap.add_argument("--status", action="store_true")
    a = ap.parse_args(argv)
    home = Path(a.home) if a.home else T.ai_home()
    if a.status:
        status(home)
        return 0
    source = resolve_source(a.source, home)
    res = Runner(home).run(job(source), deadline_at(a.until))
    print(f"nightly: {res['status']}" + (f"; left for next time: {', '.join(res['left'])}" if res["left"] else ""))
    if res["status"] == "done":
        print(f"Report: {res['results']['report']['report']}")
    return 0 if res["status"] != "failed" else 1


if __name__ == "__main__":
    sys.exit(main())
