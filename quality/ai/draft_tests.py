"""Drafts test cases from a feature's acceptance criteria, then checks the draft before anyone sees it.

The model is asked about one criterion at a time. The checks are what make it usable: a case that
cites a criterion the spec does not have is thrown out (the model made it up), a case with no steps
or no expected result is thrown out, a near-copy of another case for the same criterion is thrown
out, and every criterion must end up with a case, and with a case that checks each error code it
names (LIST_FULL, NOT_YOURS, ...). What is still missing after one more request, told exactly what
is missing, is listed for a person to write by hand.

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

SYSTEM = """You are a careful QA engineer. You write manual test cases for ONE acceptance criterion.
Answer with JSON only, in this shape:
{"cases": [{"title": "...", "covers": ["AC-1"], "kind": "happy|edge|failure",
            "steps": ["...", "..."], "expected": "..."}]}
Rules: write 2 to 4 cases for the criterion you are given and list its id in "covers".
Include the case where it works and the cases where it must refuse or reach a limit; when the
criterion names an error code, the refusal case's "expected" names that code. Test exactly what the
criterion says, nothing else. Steps are short and concrete. "expected" says exactly what must be seen
and must follow from the steps."""

CODE = re.compile(r"\b[A-Z]{2,}(?:_[A-Z]+)+\b")
STOP = set("a an the and or of to in on is are be it its for with as at by from that this then their them they "
           "member members user users person payer cart family list case test tries try check checks if".split())


def read_codes(text: str) -> set[str]:
    """The feature's real error codes: the spec's "Error codes" list, plus any a criterion names."""
    m = re.search(r"^Error codes[^\n]*\n((?:.+\n?)+)", text, re.M)
    listed = set(CODE.findall(m.group(1))) if m else set()
    return listed | set(CODE.findall(" ".join(read_criteria(text).values())))


def flat(x) -> str:
    """Small models sometimes write a step as {"action": ..., "result": ...}: make it one line."""
    if isinstance(x, dict):
        act = x.get("action") or x.get("step") or ""
        res = x.get("expected") or x.get("result") or ""
        return f"{act} (expect: {res})" if act and res else str(act or res or "")
    return str(x)


def read_criteria(text: str) -> dict[str, str]:
    acs = {}
    for line in text.splitlines():
        m = AC_LINE.match(line)
        if m:
            acs[m.group(1)] = m.group(2)
    return acs


REFUSAL_WORDS = re.compile(r"\berror\b|refus|\bfail|denied|not allowed|cannot|can't|forbidden", re.I)
NOT_AN_ERROR = re.compile(r"\b(?:no|without|never|not any)\s+(?:an?\s+)?(?:\w+\s+)?errors?\b(?:\s+messages?)?", re.I)


def expects_refusal(expected: str) -> bool:
    """Does the expected result describe a refusal? ("no error message is shown" does not.)"""
    return bool(CODE.search(expected) or REFUSAL_WORDS.search(NOT_AN_ERROR.sub(" ", expected)))


def check(cases: list, acs: dict[str, str], codes: set[str] | None = None) -> tuple[list[dict], list[str]]:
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
        steps = [flat(s).strip() for s in (c.get("steps") or []) if flat(s).strip()]
        expected = (", ".join(f"{k}: {v}" for k, v in c["expected"].items()) if isinstance(c.get("expected"), dict)
                    else str(c.get("expected", "")).strip())
        if not steps or not expected:
            problems.append(f'"{title}": no steps or no expected result; dropped')
            continue
        said = " ".join([title, *steps, expected])
        invented = sorted(set(CODE.findall(said)) - codes) if codes else []
        if invented:
            problems.append(f'"{title}": uses {", ".join(invented)}, which the feature does not have; dropped')
            continue
        # only for "at most N" criteria: a case that goes past N must expect the refusal
        past = next((ac for ac in covers if re.search(r"\bat most\b", acs[ac])
                     for lim in re.findall(r"default (\d+)", acs[ac])
                     if any(int(n) > int(lim) for n in re.findall(r"\b(\d+)\b", " ".join(steps)))
                     and not expects_refusal(expected)), None)
        if past:
            problems.append(f'"{title}": goes past the limit in {past} but expects no refusal; dropped')
            continue
        kind = str(c.get("kind", "")).lower()
        if kind == "happy" and expects_refusal(expected):
            problems.append(f'"{title}": marked as the case where it works, but expects a refusal; relabelled failure')
            kind = "failure"
        kept.append({"title": title, "covers": sorted(set(covers), key=lambda x: int(x[3:])),
                     "kind": kind if kind in KINDS else "unclassified", "steps": steps, "expected": expected})
    return kept, problems


def coverage(cases: list[dict], acs: dict[str, str]) -> dict[str, list[int]]:
    cov = {ac: [] for ac in acs}
    for n, c in enumerate(cases, 1):
        for ac in c["covers"]:
            cov[ac].append(n)
    return cov


def words(c: dict) -> set[str]:
    text = " ".join([c["title"], *c["steps"], c["expected"]]).lower()
    return {w for w in re.findall(r"[a-z_]+", text) if w not in STOP and len(w) > 2}


def drop_near_duplicates(cases: list[dict], problems: list[str], limit: float = 0.75) -> list[dict]:
    kept = []
    for c in cases:
        w = words(c)
        steps = [re.sub(r"^\d+[.)]\s*", "", s).lower() for s in c["steps"]]
        same = next((k for k in kept if set(k["covers"]) & set(c["covers"])
                     and [re.sub(r"^\d+[.)]\s*", "", s).lower() for s in k["steps"]] == steps), None)
        twin = same or next((k for k in kept if set(k["covers"]) & set(c["covers"])
                             and len(w & words(k)) / max(1, len(w | words(k))) >= limit), None)
        if same and same["expected"].lower() != c["expected"].lower():
            problems.append(f'"{c["title"]}": the same steps as "{same["title"]}" with a different result; '
                            "one of them is wrong; dropped, check the other")
        elif twin:
            problems.append(f'"{c["title"]}": nearly the same as "{twin["title"]}"; dropped')
        else:
            kept.append(c)
    return kept


def gaps(cases: list[dict], acs: dict[str, str]) -> dict[str, list[str]]:
    """What each criterion still lacks: no case at all, or no case checking an error code it names."""
    out = {}
    for ac, text in acs.items():
        mine = [c for c in cases if ac in c["covers"]]
        if not mine:
            out[ac] = ["no case"]
            continue
        said = " ".join(" ".join([*c["steps"], c["expected"]]) for c in mine)
        missing = [code for code in dict.fromkeys(CODE.findall(text)) if code not in said]
        if missing:
            out[ac] = [f"no case checks {code}" for code in missing]
    return out


def ask_for(llm, trace: Trace, spec_text: str, acs: dict, ac: str, note: str = "") -> tuple[list, list]:
    codes = read_codes(spec_text)
    prompt = (f"Criterion {ac}: {acs[ac]}\n"
              + (f"\nThe feature's error codes (use no others): {', '.join(sorted(codes))}\n" if codes else "")
              + (f"\n{note}\n" if note else "") + f"\nWrite the test cases for {ac}.")
    try:
        data, raw = ask_json(llm, SYSTEM, prompt)
    except Exception as e:  # the model failed even after its retries: record it, keep the rest of the run
        problem = f"{ac}: the model failed ({type(e).__name__}: {str(e)[:120]}); nothing drafted"
        trace.record(input_text=spec_text, prompt=prompt, output="", checks={"criterion": ac, "problems": [problem]},
                     result="model failed")
        return [], [problem]
    raw_cases = (data or {}).get("cases")
    for c in raw_cases if isinstance(raw_cases, list) else []:
        if isinstance(c, dict) and not c.get("covers"):
            c["covers"] = [ac]   # asked about this criterion alone, so an unlabelled case is about it
    cases, problems = check(raw_cases, acs, codes)
    if data is None:
        problems.append(f"{ac}: the model's answer was not JSON; nothing kept from it")
    trace.record(input_text=spec_text, prompt=prompt, output=raw,
                 checks={"criterion": ac, "kept": len(cases), "problems": problems}, result="retry" if note else "draft")
    return cases, problems


def draft(spec_text: str, llm, out_dir: Path, name: str) -> dict:
    acs = read_criteria(spec_text)
    if not acs:
        raise SystemExit("No acceptance criteria found (lines like 'AC-1: ...').")
    trace = Trace(out_dir, "draft_tests", llm)
    cases, problems = [], []
    for ac in acs:                                   # one criterion at a time, so each gets attention
        got, p = ask_for(llm, trace, spec_text, acs, ac)
        cases += got
        problems += p
    cases = drop_near_duplicates(cases, problems)
    for ac, lacking in gaps(cases, acs).items():     # one more try, told exactly what is missing
        got, p = ask_for(llm, trace, spec_text, acs, ac, "Still missing: " + "; ".join(lacking) + ".")
        cases = drop_near_duplicates(cases + got, problems)
        problems += p
    left = gaps(cases, acs)
    cov = coverage(cases, acs)
    return {"status": "draft", "label": DRAFT_LABEL, "spec": name, "model": trace.model,
            "criteria": acs, "cases": [{"id": f"TC-{n:02d}", **c} for n, c in enumerate(cases, 1)],
            "coverage": {ac: [f"TC-{n:02d}" for n in ns] for ac, ns in cov.items()},
            "not_covered": [ac for ac, why in left.items() if why == ["no case"]],
            "gaps": left, "problems": problems,
            "kinds": {k: sum(c["kind"] == k for c in cases) for k in sorted(KINDS | {"unclassified"})}}


def to_markdown(r: dict) -> str:
    m = r["model"]
    out = [f"# Test case draft: {r['spec']}", "", f"> {r['label']}", "",
           f"Drafted by {m['model']} ({m['engine']} {m['engine_version']}). "
           f"{len(r['cases'])} cases for {len(r['criteria'])} criteria; "
           f"{len(r['criteria']) - len(r['gaps'])} of {len(r['criteria'])} criteria fully covered. "
           f"Kinds: " + ", ".join(f"{v} {k}" for k, v in r["kinds"].items() if v) + ".", ""]
    if r["gaps"]:
        out += ["**For a person to write:** " + "; ".join(f"{ac}: {', '.join(w)}" for ac, w in r["gaps"].items()), ""]
    out += ["## Coverage", "", "| Criterion | Cases | Still missing |", "|---|---|---|"]
    out += [f"| {ac}: {r['criteria'][ac]} | {', '.join(ids) or '**none**'} | {', '.join(r['gaps'].get(ac, [])) or '-'} |"
            for ac, ids in r["coverage"].items()]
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
    print(f"{len(r['cases'])} cases; gaps: {r['gaps'] or 'none'}; dropped or flagged: {len(r['problems'])}")


if __name__ == "__main__":
    main()
