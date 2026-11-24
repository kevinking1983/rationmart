"""The role-by-role service map (service_map.json) as a table, checked against the AI feature register.

    python3 -m ai.service.servicemap            the map as Markdown
    python3 -m ai.service.servicemap --check    every feature on the map is registered, and every registered feature is on it
    python3 -m ai.service.servicemap --write    writes the table into ai/service/README.md (between its markers)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent


def load() -> dict:
    return json.loads((HERE / "service_map.json").read_text(encoding="utf-8"))


def registered_features(repo: Path = REPO) -> dict:
    """{key: name} from every `insert into public.ai_features` in the migrations."""
    out = {}
    for f in sorted((repo / "supabase" / "migrations").glob("*.sql")):
        text = f.read_text(encoding="utf-8")
        for stmt in re.finditer(r"insert into public\.ai_features\s*\(key[^)]*\)\s*values(.*?)on conflict", text, re.S | re.I):
            for m in re.finditer(r"^\s*\(\s*'([a-z_]+)',\s*'((?:[^']|'')*)'", stmt.group(1), re.M):
                out[m.group(1)] = m.group(2).replace("''", "'")
    return out


def problems(m: dict | None = None, register: dict | None = None) -> list[str]:
    m = m or load()
    register = register if register is not None else registered_features()
    used = {k for r in m["roles"] for mo in r["moments"] for k in mo["serves"]}
    out = [f"{k} is on the map but not in ai_features" for k in sorted(used - set(register))]
    out += [f"{k} ({register[k]}) is registered but on no role's moment" for k in sorted(set(register) - used)]
    for r in m["roles"]:
        for mo in r["moments"]:
            if mo["gaps"] and not mo["batch"]:
                out.append(f"{r['role']} / {mo['moment']}: gaps without a batch")
    return out


def to_markdown(m: dict | None = None, register: dict | None = None) -> str:
    m = m or load()
    register = register if register is not None else registered_features()
    lines = ["| Role | Moment | AI serves today | Gaps | Batch |", "|---|---|---|---|---|"]
    for r in m["roles"]:
        for mo in r["moments"]:
            serves = ", ".join(register.get(k, k) for k in mo["serves"]) or "nothing yet"
            lines.append(f"| {r['label']} | {mo['moment']} | {serves} | {'; '.join(mo['gaps']) or '-'} | {', '.join(mo['batch']) or '-'} |")
    return "\n".join(lines) + "\n"


START, END = "<!-- service map: made by servicemap.py --write -->", "<!-- end of the service map -->"


def readme_with_map(text: str) -> str:
    a, b = text.index(START) + len(START), text.index(END)
    return text[:a] + "\n" + to_markdown() + text[b:]


def main(argv: list[str]) -> int:
    if argv[:1] == ["--write"]:
        path = HERE / "README.md"
        path.write_text(readme_with_map(path.read_text(encoding="utf-8")), encoding="utf-8")
        print(f"wrote {path}")
        return 0
    if argv[:1] == ["--check"]:
        p = problems()
        print("\n".join(p) if p else f"service map ok: {len(registered_features())} registered features, all on the map")
        return 1 if p else 0
    print(to_markdown(), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
