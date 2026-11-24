"""Build the digital twin.

    python3 -m ai.twin.run --size ci                    seconds (CI), into ~/ration-ai/twin/ci-seed1
    python3 -m ai.twin.run --size large --seed 1        overnight; stopped, it carries on from the last month saved
    python3 -m ai.twin.run --size small --out DIR --fresh
    python3 -m ai.twin.run --check DIR                  recover every planted truth with the simple estimators
    python3 -m ai.twin.run --copy DIR OUT               the twin's tables as COPY text for the test system (export_copy.py)

Options: --start YYYY-MM-DD and --days N move or shorten the window; --until HH:MM stops at that
time of day (India time on the PC's clock) after the month being simulated, to carry on another night.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

from ai.common import tables as T
from ai.twin import estimators, sim


def default_out(size: str, seed: int) -> Path:
    return T.ai_home() / "twin" / f"{size}-seed{seed}"


def stop_at(until: str | None):
    if not until:
        return None
    hh, mm = (int(x) for x in until.split(":"))
    started = dt.datetime.now()
    deadline = started.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if deadline <= started:
        deadline += dt.timedelta(days=1)
    return lambda: dt.datetime.now() >= deadline


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m ai.twin.run", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--size", default="ci", choices=sorted(sim.SIZES))
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--start")
    ap.add_argument("--days", type=int)
    ap.add_argument("--out")
    ap.add_argument("--fresh", action="store_true", help="start again instead of carrying on")
    ap.add_argument("--until", help="stop after the month that passes this time of day (HH:MM)")
    ap.add_argument("--check", metavar="DIR", help="recover the planted truths of a built twin")
    ap.add_argument("--copy", nargs=2, metavar=("DIR", "OUT"))
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args(argv)

    if a.check:
        res = estimators.recover(a.check)
        for tid, r in res.items():
            est = r["estimate"]
            shown = json.dumps(est)[:70] if isinstance(est, dict) else (f"{est:.3f}" if isinstance(est, float) else str(est))
            mark = {True: "ok  ", False: "MISS", None: "--  "}[r["passed"]]
            print(f"{mark} {tid:34} {shown:72} score {r['score']}")
        return 0 if all(r["passed"] is not False for r in res.values()) else 1
    if a.copy:
        from ai.twin import export_copy

        info = export_copy.export(a.copy[0], a.copy[1])
        print(f"{len(info)} tables written to {a.copy[1]}")
        return 0

    out = Path(a.out) if a.out else default_out(a.size, a.seed)
    tw = sim.Twin(a.size, a.seed, a.start, a.days)
    say = (lambda *x: None) if a.quiet else (lambda *x: print(*x, flush=True))
    say(f"Twin {tw.config()} -> {out}")

    def progress(day, days, secs):
        say(f"  day {day}/{days}  ({secs:.0f} s)")

    res = tw.run(out, resume=not a.fresh, progress=progress, should_stop=stop_at(a.until))
    if res.get("stopped"):
        say(f"Stopped at day {res['day']} (--until); run the same command again to carry on.")
        return 0
    say("Done: " + json.dumps({k: v for k, v in res.items() if k != "stopped"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
