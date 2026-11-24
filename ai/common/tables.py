"""Tables on disk, the one format shared by the twin, the analytics store and the workshop.

A "table folder" holds one sub-folder per table with numbered parts:

    <dir>/<table>/part-00000.parquet   (or part-00000.csv.gz when pyarrow is not installed)

Parts let a long run (the twin's overnight build, a nightly snapshot) write as it goes and resume
after a stop: a resumed run deletes the parts after its last checkpoint and writes them again.
Readers concatenate the parts. Parquet is used when pyarrow is installed (ai/requirements.txt);
gzip CSV otherwise, so the small CI runs need only numpy and pandas. Both read back the same.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import warnings
from pathlib import Path

import pandas as pd

try:  # Parquet when available; the CSV fallback keeps the CI runs light.
    import pyarrow  # noqa: F401

    HAVE_PARQUET = True
except ImportError:  # pragma: no cover - depends on the machine
    HAVE_PARQUET = False


def _fmt(fmt: str | None) -> str:
    fmt = fmt or os.environ.get("RATION_AI_FORMAT") or ("parquet" if HAVE_PARQUET else "csv")
    if fmt == "parquet" and not HAVE_PARQUET:
        fmt = "csv"
    return fmt


def write_part(root: Path | str, table: str, df: pd.DataFrame, part: int, fmt: str | None = None) -> Path:
    """Writes one part of a table. Timestamps are kept as UTC; ids as text."""
    folder = Path(root) / table
    folder.mkdir(parents=True, exist_ok=True)
    fmt = _fmt(fmt)
    path = folder / (f"part-{part:05d}.parquet" if fmt == "parquet" else f"part-{part:05d}.csv.gz")
    tmp = path.with_name(path.name + ".tmp")
    if fmt == "parquet":
        df.to_parquet(tmp, index=False)
    else:
        df.to_csv(tmp, index=False, compression={"method": "gzip", "compresslevel": 1})
    os.replace(tmp, path)  # a part is either whole or absent
    return path


def write_table(root: Path | str, table: str, df: pd.DataFrame, fmt: str | None = None) -> Path:
    """Replaces a table with a single part."""
    folder = Path(root) / table
    if folder.exists():
        shutil.rmtree(folder)
    return write_part(root, table, df, 0, fmt)


def parts(root: Path | str, table: str) -> list[Path]:
    folder = Path(root) / table
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.iterdir() if p.name.startswith("part-") and not p.name.endswith(".tmp"))


def drop_parts_from(root: Path | str, part: int) -> None:
    """Deletes every table's parts numbered `part` or more (a resumed run writes them again)."""
    for folder in Path(root).iterdir() if Path(root).is_dir() else []:
        if not folder.is_dir():
            continue
        for p in folder.iterdir():
            if p.name.startswith("part-") and int(p.name[5:10]) >= part:
                p.unlink()


DATE_COLUMNS = ("created_at", "updated_at", "promised_at", "delivered_at", "cancelled_at", "decided_at", "applied_at",
                "started_at", "ended_at", "recorded_at", "received_at", "sent_at", "closed_at", "first_response_at",
                "first_response_due", "resolved_at", "failed_at", "made_at", "price_updated_at")


def read_table(root: Path | str, table: str, columns: list[str] | None = None) -> pd.DataFrame:
    """The whole table (all parts). Missing table: an empty frame."""
    frames = []
    for p in parts(root, table):
        if p.suffix == ".parquet":
            frames.append(pd.read_parquet(p, columns=columns))
        else:
            frames.append(pd.read_csv(p, usecols=columns, low_memory=False))
    if not frames:
        return pd.DataFrame(columns=columns or [])
    if len(frames) > 1:
        # A part whose column is all empty (no deliveries closed yet) must not decide the column's type:
        # either way normalize() makes time columns datetimes again.
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", FutureWarning)
            df = pd.concat(frames, ignore_index=True)
    else:
        df = frames[0]
    return normalize(df)


def is_time_column(name: str) -> bool:
    return name in DATE_COLUMNS or name.endswith("_at")


def normalize(df: pd.DataFrame) -> pd.DataFrame:
    """Timestamps as UTC datetimes, whichever format they were stored in (CSV text, Parquet)."""
    for c in df.columns:
        if is_time_column(c) and not pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = pd.to_datetime(df[c], utc=True, errors="coerce", format="mixed")
    return df


def has_table(root: Path | str, table: str) -> bool:
    return bool(parts(root, table))


def write_json(path: Path | str, value) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=1, sort_keys=False, default=str) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def read_json(path: Path | str, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def fingerprint(*parts_) -> str:
    """A short stable hash of settings (what a result was made from)."""
    return hashlib.sha256(json.dumps(parts_, sort_keys=True, default=str).encode()).hexdigest()[:16]


def ai_home() -> Path:
    """Where the workshop keeps its work on the PC (outside the repository): RATION_AI_HOME or ~/ration-ai."""
    return Path(os.environ.get("RATION_AI_HOME") or Path.home() / "ration-ai")
