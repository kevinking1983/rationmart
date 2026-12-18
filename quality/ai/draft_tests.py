"""Drafts test cases from a feature's acceptance criteria, then checks the draft before anyone sees it.

The checks are what make it usable: every case must name the criteria it covers, a case that cites a
criterion that does not exist is thrown out (the model made it up), a case with no expected result
is thrown out, and every criterion must end up with at least one case. Criteria still uncovered
after one follow-up request are listed for a person to write by hand.

Use: python -m quality.ai.draft_tests quality/ai/specs/family-cart.md --out reports/ai
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from quality.ai.llm import DRAFT_LABEL, Ollama, Trace, ask_json

AC_LINE = re.compile(r"^\s*[-*]?\s*\**(AC-\d+)\**\s*[:.]\s*(.+?)\s*$")
KINDS = {"happy", "edge", "failure"}

SYSTEM = """You are a careful QA engineer. You write manual test cases from acceptance criteria.
Answer with JSON only, in this shape:
{"cases": [{"title": "...", "covers": ["AC-1"], "kind": "happy|edge|failure",
            "steps": ["...", "..."], "expected": "..."}]}
Rules: every case lists the criteria ids it covers, using only ids given to you. Cover every
criterion with at least one case, and include edge and failure cases (limits, refusals, wrong user),
not only the happy path. Steps are short and concrete. "expected" says exactly what must be seen."""


def read_criteria(text: str) -> dict[str, str]:
    acs = {}
    for line in text.splitlines():
        m = AC_LINE.match(line)
        if m:
            acs[m.group(1)] = m.group(2)
    return acs


def check(cases: list, acs: dict[str, str]) -> tuple[list[dict], list[str]]:
    """Returns (cases kept, problems found). Never trusts the model's ids or shape."""
    kept, problems = [], []
    for i, c in enumerate(cases if isinstance(cases, list) else []):
        if not isinstance(c, dict):
            problems.append(f"case {i + 1}: not a test case, dropped")
            continue
        title = str(c.get("title", "")).strip() or f"case {i + 1}"
        covers = [str(x).strip().upper() for x in (c.get("covers") or [])]
        made_up = [x for x in covers if x not in acs]
        if made_up:
            problems.append(f'"{title}": cites {", ".join(made_up)}, which the spec does not have; dropped')
            continue
        if not covers:
            problems.append(f'"{title}": covers no criterion; dropped')
            continue
        steps = [str(s).strip() for s in (c.get("steps") or []) if str(s).strip()]
        expected = str(c.get("expected", "")).strip()
        if not steps or not expected:
            problems.append(f'"{title}": no steps or no expected result; dropped')
            continue
        kind = str(c.get("kind", "")).lower()
        kept.append({"title": title, "covers": sorted(set(covers), key=lambda x: int(x[3:])),
                     "kind": kind if kind in KINDS else "unclassified", "steps": steps, "expected": expected})
    return kept, problems


def coverage(cases: list[dict], acs: dict[str, str]) -> dict[str, list[int]]:
    cov = {ac: [] for ac in acs}
    for n, c in enumerate(cases, 1):
        for ac in c["covers"]:
            cov[ac].append(n)
    return cov


def draft(spec_text: str, llm, out_dir: Path, name: str) -> dict:
    acs = read_criteria(spec_text)
    if not acs:
        raise SystemExit("No acceptance criteria found (lines like 'AC-1: ...').")
    trace = Trace(out_dir, "draft_tests", llm)
    criteria = "\n".join(f"{k}: {v}" for k, v in acs.items())
    prompt = f"Acceptance criteria:\n{criteria}\n\nWrite the test cases."
    data, raw = ask_json(llm, SYSTEM, prompt)
    cases, problems = check((data or {}).get("cases"), acs)
    if data is None:
        problems.append("the model's answer was not JSON; nothing kept from it")
    missing = [ac for ac, n in coverage(cases, acs).items() if not n]
    trace.record(input_text=spec_text, prompt=prompt, output=raw,
                 checks={"kept": len(cases), "problems": problems, "uncovered": missing}, result="first pass")
    if missing:  # one follow-up, only for what is still uncovered
        follow = "Acceptance criteria not covered yet:\n" + "\n".join(f"{k}: {acs[k]}" for k in missing) + \
                 "\n\nWrite test cases for these only."
        data2, raw2 = ask_json(llm, SYSTEM, follow)
        more, problems2 = check((data2 or {}).get("cases"), acs)
        cases += more
        problems += problems2
        missing = [ac for ac, n in coverage(cases, acs).items() if not n]
        trace.record(input_text=spec_text, prompt=follow, output=raw2,
                     checks={"kept": len(more), "problems": problems2, "uncovered": missing}, result="follow-up")
    cov = coverage(cases, acs)
    result = {"status": "draft", "label": DRAFT_LABEL, "spec": name, "model": trace.model,
              "criteria": acs, "cases": [{"id": f"TC-{n:02d}", **c} for n, c in enumerate(cases, 1)],
              "coverage": {ac: [f"TC-{n:02d}" for n in ns] for ac, ns in cov.items()},
              "not_covered": missing, "problems": problems,
              "kinds": {k: sum(c["kind"] == k for c in cases) for k in sorted(KINDS | {"unclassified"})}}
    return result


def to_markdown(r: dict) -> str:
    m = r["model"]
    out = [f"# Test case draft: {r['spec']}", "", f"> {r['label']}", "",
           f"Drafted by {m['model']} ({m['engine']} {m['engine_version']}). "
           f"{len(r['cases'])} cases for {len(r['criteria'])} criteria; "
           f"{sum(1 for v in r['coverage'].values() if v)} of {len(r['criteria'])} criteria covered. "
           f"Kinds: " + ", ".join(f"{v} {k}" for k, v in r["kinds"].items() if v) + ".", ""]
    if r["not_covered"]:
        out += ["**Not covered, write by hand:** " + ", ".join(r["not_covered"]), ""]
    out += ["## Coverage", "", "| Criterion | Cases |", "|---|---|"]
    out += [f"| {ac}: {r['criteria'][ac]} | {', '.join(ids) or '**none**'} |" for ac, ids in r["coverage"].items()]
    out += ["", "## Cases", ""]
    for c in r["cases"]:
        out += [f"### {c['id']} {c['title']}", "", f"Covers {', '.join(c['covers'])} ({c['kind']})", ""]
        out += [f"{i}. {s}" for i, s in enumerate(c["steps"], 1)]
        out += ["", f"**Expected:** {c['expected']}", "", "Review: [ ] Accept  [ ] Edit  [ ] Reject", ""]
    if r["problems"]:
        out += ["## Dropped by the checks", ""] + [f"- {p}" for p in r["problems"]]
    return "\n".join(out) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("spec", type=Path)
    ap.add_argument("--out", type=Path, default=Path("reports/ai"))
    args = ap.parse_args()
    llm = Ollama()
    llm.ensure_model()
    r = draft(args.spec.read_text(), llm, args.out, args.spec.stem)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / f"tests-{args.spec.stem}.json").write_text(json.dumps(r, indent=2))
    (args.out / f"tests-{args.spec.stem}.md").write_text(to_markdown(r))
    print(f"{len(r['cases'])} cases; not covered: {r['not_covered'] or 'none'}; dropped: {len(r['problems'])}")


if __name__ == "__main__":
    main()
