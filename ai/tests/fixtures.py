"""Shared test data: the CI twin, built once per test run (about 15 seconds)."""

from __future__ import annotations

import atexit
import shutil
import tempfile
from pathlib import Path

_TWIN: Path | None = None
_TMP = Path(tempfile.mkdtemp(prefix="ration-ai-test-"))
atexit.register(shutil.rmtree, _TMP, True)


def tmpdir(name: str) -> Path:
    d = _TMP / name
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    return d


def ci_twin() -> Path:
    global _TWIN
    if _TWIN is None:
        from ai.twin import sim

        out = _TMP / "twin-ci"
        sim.Twin("ci", 1).run(out)
        _TWIN = out
    return _TWIN
