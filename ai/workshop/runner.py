"""Batch jobs that carry on across nights.

A job is a list of named steps. The runner records each finished step's result in the job's state
file (<home>/jobs/<job>/state.json) as soon as it finishes, so a stopped run (the morning deadline,
a closed laptop, an error) starts again at the first unfinished step. A long step saves its own
progress with ctx.save({...}) and reads it back from ctx.saved; it checks ctx.should_stop() between
pieces of work and returns ctx.pause() to stop cleanly before the deadline.

The job's settings make its fingerprint: different settings start the job afresh (the old state is
kept as state-<time>.json). One runner at a time per home (a lock file with the process id).
"""

from __future__ import annotations

import datetime as dt
import os
import time
import traceback
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from ai.common import tables as T


class Paused(Exception):
    """A step stopped on purpose (deadline); it carries on next run."""


PAUSE = object()


@dataclass
class Step:
    name: str
    fn: Callable
    # A step that may run again each night even when done before (e.g. "check drift"): false.
    once: bool = True


@dataclass
class Job:
    name: str
    steps: list
    settings: dict = field(default_factory=dict)


class Context:
    def __init__(self, runner: "Runner", job: Job, state: dict, step: str, deadline):
        self.runner, self.job, self._state, self.step, self._deadline = runner, job, state, step, deadline
        self.home = runner.home
        self.settings = job.settings
        self.results = {k: v["result"] for k, v in state["done"].items()}
        self.saved = state["progress"].get(step) or {}

    def save(self, progress: dict) -> None:
        """Keep a long step's progress (written at once)."""
        self.saved = progress
        self._state["progress"][self.step] = progress
        self.runner._write(self.job, self._state)

    def should_stop(self) -> bool:
        return self._deadline is not None and self._deadline()

    def pause(self):
        return PAUSE

    def log(self, *msg) -> None:
        self.runner.log(f"[{self.job.name}/{self.step}]", *msg)


class Runner:
    def __init__(self, home: Path | str | None = None, quiet: bool = False):
        self.home = Path(home) if home else T.ai_home()
        self.quiet = quiet
        self.lines: list[str] = []

    def log(self, *msg) -> None:
        line = " ".join(str(m) for m in msg)
        self.lines.append(line)
        if not self.quiet:
            print(line, flush=True)

    def _dir(self, job: Job) -> Path:
        return self.home / "jobs" / job.name

    def _write(self, job: Job, state: dict) -> None:
        state["updated_at"] = dt.datetime.now().isoformat(timespec="seconds")
        T.write_json(self._dir(job) / "state.json", state)

    def state(self, job: Job) -> dict:
        fp = T.fingerprint(job.name, job.settings, [s.name for s in job.steps])
        st = T.read_json(self._dir(job) / "state.json")
        if st and st.get("fingerprint") != fp:
            old = self._dir(job) / "state.json"
            old.rename(old.with_name(f"state-{dt.datetime.now():%Y%m%d-%H%M%S}.json"))
            st = None
        return st or {"job": job.name, "fingerprint": fp, "settings": job.settings, "done": {}, "progress": {}, "runs": []}

    # One runner at a time: a lock file naming the process; a lock left by a dead process is taken over.
    def _lock(self) -> Path:
        lock = self.home / "jobs" / ".lock"
        lock.parent.mkdir(parents=True, exist_ok=True)
        if lock.exists():
            try:
                pid = int(lock.read_text().strip() or 0)
                os.kill(pid, 0)
                if pid != os.getpid():
                    raise SystemExit(f"Another workshop run is going (process {pid}); {lock} is its lock.")
            except (ValueError, ProcessLookupError, PermissionError):
                pass
        lock.write_text(str(os.getpid()))
        return lock

    def run(self, job: Job, deadline: Callable[[], bool] | None = None) -> dict:
        """Runs the unfinished steps. Returns {status: done|paused|failed, done: [...], left: [...]}."""
        lock = self._lock()
        try:
            return self._run(job, deadline)
        finally:
            lock.unlink(missing_ok=True)

    def _run(self, job: Job, deadline) -> dict:
        state = self.state(job)
        run = {"started_at": dt.datetime.now().isoformat(timespec="seconds"), "steps": []}
        state["runs"].append(run)
        status = "done"
        for step in job.steps:
            if step.once and step.name in state["done"]:
                continue
            if deadline is not None and deadline():
                status = "paused"
                self.log(f"[{job.name}] deadline reached before {step.name}: carries on next run")
                break
            ctx = Context(self, job, state, step.name, deadline)
            t0 = time.time()
            self.log(f"[{job.name}] {step.name} ...")
            try:
                result = step.fn(ctx)
            except Paused:
                result = PAUSE
            except Exception as e:  # noqa: BLE001 - a failed step is recorded and the job stops; the next run tries it again
                run["steps"].append({"step": step.name, "status": "failed", "error": f"{type(e).__name__}: {e}", "seconds": round(time.time() - t0, 1)})
                state["last_error"] = traceback.format_exc()[-4000:]
                self._write(job, state)
                self.log(f"[{job.name}] {step.name} FAILED: {type(e).__name__}: {e}")
                status = "failed"
                break
            if result is PAUSE:
                run["steps"].append({"step": step.name, "status": "paused", "seconds": round(time.time() - t0, 1)})
                self._write(job, state)
                status = "paused"
                self.log(f"[{job.name}] {step.name} paused (saved; carries on next run)")
                break
            state["done"][step.name] = {"result": result, "finished_at": dt.datetime.now().isoformat(timespec="seconds"), "seconds": round(time.time() - t0, 1)}
            state["progress"].pop(step.name, None)
            run["steps"].append({"step": step.name, "status": "done", "seconds": round(time.time() - t0, 1)})
            self._write(job, state)
        run["status"] = status
        self._write(job, state)
        left = [s.name for s in job.steps if s.name not in state["done"] or not s.once]
        return {"status": status, "done": list(state["done"]), "left": left if status != "done" else [], "results": {k: v["result"] for k, v in state["done"].items()}}


def deadline_at(hhmm: str | None, now: Callable[[], dt.datetime] = dt.datetime.now):
    """A deadline check for a time of day (the next one after now), or None."""
    if not hhmm:
        return None
    hh, mm = (int(x) for x in hhmm.split(":"))
    start = now()
    end = start.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if end <= start:
        end += dt.timedelta(days=1)
    return lambda: now() >= end
