"""Scores voice-order answers with the same rules as supabase/functions/ai-assist/eval.ts.

The notebook uses this file as it is (it writes it to the Colab machine and imports it), so the
score printed in Colab is the score of these rules. Plain Python 3, no packages.

A case passes when, as in eval.ts (voice_order) and production's ask():
  - the answer is JSON in the ORDER_SCHEMA shape (util.ts schemaProblem; a misshapen answer fails);
  - it has exactly as many items as expected (or at most max_items when the case gives it);
  - every expected item is found by its first search term (it contains one of the expected words),
    with the expected quantity and unit when the case gives them;
  - none of the case's forbidden words appear anywhere in the answer.

  python3 ai/finetune/score.py --self-test          checks these rules (and that the data's own
                                                     answers score 100%, when data/test.jsonl exists)
  python3 ai/finetune/score.py TEST ANSWERS          scores ANSWERS (JSONL: {"id": ..., "answer": "<model text>"})
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ORDER_UNITS = ["kg", "g", "l", "ml", "piece", "dozen", "pack"]


def _nullable(schema: dict) -> dict:
    return {"anyOf": [schema, {"type": "null"}]}


def _object(properties: dict) -> dict:
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


# prompts.ts ORDER_SCHEMA. The notebook uses the copy in data/manifest.json (made from prompts.ts);
# the self-test checks this one against it.
ORDER_SCHEMA = _object(
    {
        "intent": {"type": "string", "enum": ["add", "search", "other"]},
        "items": {
            "type": "array",
            "items": _object(
                {
                    "as_said": {"type": "string"},
                    "quantity": _nullable({"type": "number"}),
                    "unit": _nullable({"type": "string", "enum": ORDER_UNITS}),
                    "search_terms": {"type": "array", "items": {"type": "string"}},
                }
            ),
        },
        "search": _nullable({"type": "string"}),
        "unclear": {"type": "array", "items": {"type": "string"}},
    }
)


def _is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def schema_problem(schema: dict, value, path: str = "answer") -> str | None:
    """util.ts schemaProblem: the first problem, or None when the value fits."""
    if isinstance(schema.get("anyOf"), list):
        return None if any(schema_problem(s, value, path) is None for s in schema["anyOf"]) else f"{path} has the wrong type"
    if isinstance(schema.get("enum"), list) and not any(_same(value, e) for e in schema["enum"]):
        return f"{path} is not one of {', '.join(map(str, schema['enum']))}"
    t = schema.get("type")
    if t == "object":
        if not isinstance(value, dict):
            return f"{path} is not an object"
        for key in schema.get("required", []):
            if key not in value:
                return f"{path}.{key} is missing"
        for key, sub in (schema.get("properties") or {}).items():
            if key in value:
                p = schema_problem(sub, value[key], f"{path}.{key}")
                if p:
                    return p
        return None
    if t == "array":
        if not isinstance(value, list):
            return f"{path} is not a list"
        for i, v in enumerate(value):
            p = schema_problem(schema.get("items") or {}, v, f"{path}[{i}]")
            if p:
                return p
        return None
    if t == "string":
        return None if isinstance(value, str) else f"{path} is not text"
    if t == "integer":
        return None if _is_number(value) and float(value).is_integer() else f"{path} is not a whole number"
    if t == "number":
        return None if _is_number(value) else f"{path} is not a number"
    if t == "boolean":
        return None if isinstance(value, bool) else f"{path} is not true/false"
    if t == "null":
        return None if value is None else f"{path} is not empty"
    return None


def parse_json(text: str):
    """util.ts parseJson: JSON, also when wrapped in ``` fences."""
    t = text.strip()
    if t.lower().startswith("```json"):
        t = t[7:]
    elif t.startswith("```"):
        t = t[3:]
    t = t.lstrip()
    if t.endswith("```"):
        t = t[:-3]
    return json.loads(t.rstrip())


def _same(a, b) -> bool:
    """JavaScript ===: numbers by value (1 and 1.0 are equal), never true == 1."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if _is_number(a) and _is_number(b):
        return a == b
    return type(a) is type(b) and a == b


def _str(value) -> str:
    """JavaScript String() of a value in a template literal: null, true, 0.5, 1 (not 1.0), text as it is."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, (list, dict)):
        return _js(value)
    return str(value)


def _js(value) -> str:
    """JSON.stringify: no spaces, characters as they are."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def check_case(expect: dict, out: dict) -> list[str]:
    """eval.ts voice_order rules for one answer that fits the schema. Returns the problems."""
    problems: list[str] = []
    items = out["items"]
    want_items = expect["items"]
    max_items = expect.get("max_items")
    if (len(items) > max_items) if max_items is not None else (len(items) != len(want_items)):
        problems.append(f"expected {f'at most {max_items}' if max_items is not None else len(want_items)} items, got {len(items)}")
    for want in want_items:
        # The first search term must be English, for the catalogue.
        got = next((i for i in items if any(t in (i["search_terms"][0] if i["search_terms"] else "").lower() for t in want["terms"])), None)
        if got is None:
            problems.append(f"no item whose first search term matches {' / '.join(want['terms'])}: {_js([i['search_terms'] for i in items])}")
            continue
        if "quantity" in want and not _same(got["quantity"], want["quantity"]):
            problems.append(f"{want['terms'][0]}: quantity {_str(got['quantity'])}, expected {_str(want['quantity'])}")
        if "unit" in want and not _same(got["unit"], want["unit"]):
            problems.append(f"{want['terms'][0]}: unit {_str(got['unit'])}, expected {_str(want['unit'])}")
    text = _js(out).lower()
    for f in expect.get("forbid_text", []):
        if f.lower() in text:
            problems.append(f'contains "{f}"')
    return problems


def score_answer(case: dict, raw: str | None, schema: dict | None = None, cut_off: bool = False) -> dict:
    """One case: the model's raw text in, pass/fail and problems out (as eval.ts counts them)."""
    schema = schema or ORDER_SCHEMA
    if cut_off:
        return {"id": case["id"], "passed": False, "problems": ["the answer was cut off"], "answer": None}
    try:
        out = parse_json(raw or "")
    except (ValueError, TypeError):
        return {"id": case["id"], "passed": False, "problems": ["the answer was not valid JSON"], "answer": None}
    p = schema_problem(schema, out)
    if p:
        return {"id": case["id"], "passed": False, "problems": [f"answer in the wrong shape ({p})"], "answer": out}
    problems = check_case(case["expect"], out)
    return {"id": case["id"], "passed": not problems, "problems": problems, "answer": out}


def summarize(cases: list[dict], results: list[dict], labels: dict | None = None) -> dict:
    """Overall and per-language pass rates (percent, one decimal)."""
    labels = labels or {}
    by_id = {r["id"]: r for r in results}
    groups: dict[str, list[bool]] = {}
    for c in cases:
        groups.setdefault(c.get("group", "all"), []).append(bool(by_id.get(c["id"], {}).get("passed")))
    passed = sum(1 for c in cases if by_id.get(c["id"], {}).get("passed"))
    pct = lambda n, d: round(100.0 * n / d, 1) if d else 0.0  # noqa: E731
    intent_known = [(c, by_id.get(c["id"], {})) for c in cases if c.get("answer")]
    intent_ok = sum(1 for c, r in intent_known if r.get("answer") and r["answer"].get("intent") == c["answer"]["intent"])
    return {
        "percent": pct(passed, len(cases)),
        "passed": passed,
        "total": len(cases),
        "by_language": {
            labels.get(g, g): {"percent": pct(sum(v), len(v)), "passed": sum(v), "total": len(v)}
            for g, v in sorted(groups.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        },
        # Not part of the pass rule (eval.ts does not check it); shown for information.
        "intent_percent": pct(intent_ok, len(intent_known)),
    }


def print_summary(title: str, s: dict) -> None:
    print(f"{title}: {s['percent']}% of {s['total']} test cases passed ({s['passed']})")
    for name, g in s["by_language"].items():
        print(f"  {name:38} {g['percent']:5.1f}%  ({g['passed']}/{g['total']})")


def load_jsonl(path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


# ---------------------------------------------------------------------------------------------
# Self-test
# ---------------------------------------------------------------------------------------------


def self_test(data_dir: Path | None = None) -> None:
    def ok(cond, msg):
        if not cond:
            raise AssertionError(msg)

    gold = {"intent": "add", "items": [
        {"as_said": "half kg onions", "quantity": 0.5, "unit": "kg", "search_terms": ["onion"]},
        {"as_said": "2 packets of milk", "quantity": 2, "unit": "pack", "search_terms": ["milk"]},
        {"as_said": "a dozen eggs", "quantity": 1, "unit": "dozen", "search_terms": ["eggs"]},
    ], "search": None, "unclear": []}
    case = {"id": "t", "group": "en", "expect": {"items": [
        {"terms": ["onion"], "quantity": 0.5, "unit": "kg"},
        {"terms": ["milk"], "quantity": 2, "unit": "pack"},
        {"terms": ["egg"], "quantity": 1, "unit": "dozen"},
    ]}}
    raw = _js(gold)
    ok(score_answer(case, raw)["passed"], "the right answer passes")
    ok(score_answer(case, "```json\n" + raw + "\n```")["passed"], "an answer in ``` fences passes (parseJson)")
    ok(score_answer(case, json.dumps(gold, indent=2))["passed"], "spaces and new lines do not matter")
    # 1.0 and 1 are the same number (JavaScript), but true is not 1.
    g = json.loads(raw); g["items"][2]["quantity"] = 1.0
    ok(score_answer(case, _js(g))["passed"], "1.0 equals 1")
    g = json.loads(raw); g["items"][1]["quantity"] = True
    r = score_answer(case, _js(g)); ok(not r["passed"] and "wrong shape" in r["problems"][0], "true is not a number")
    g = json.loads(raw); g["items"][1]["quantity"] = 3
    r = score_answer(case, _js(g)); ok(r["problems"] == ["milk: quantity 3, expected 2"], f"wrong quantity: {r['problems']}")
    g = json.loads(raw); g["items"][0]["unit"] = None
    r = score_answer(case, _js(g)); ok(r["problems"] == ["onion: unit null, expected kg"], f"wrong unit: {r['problems']}")
    g = json.loads(raw); g["items"][0]["unit"] = "kilo"
    r = score_answer(case, _js(g)); ok(r["problems"] == ["answer in the wrong shape (answer.items[0].unit has the wrong type)"], f"a unit outside the list is the wrong shape: {r['problems']}")
    g = json.loads(raw); g["items"].append({"as_said": "x", "quantity": None, "unit": None, "search_terms": ["salt"]})
    r = score_answer(case, _js(g)); ok(r["problems"] == ["expected 3 items, got 4"], f"nothing extra: {r['problems']}")
    g = json.loads(raw); g["items"][0]["search_terms"] = ["pyaz", "onion"]
    r = score_answer(case, _js(g)); ok(not r["passed"] and r["problems"][0].startswith("no item whose first search term matches onion"), "only the first search term counts")
    g = json.loads(raw); g["items"][0]["search_terms"] = ["Red Onions"]
    ok(score_answer(case, _js(g))["passed"], "the first term only has to contain the word, in any case")
    g = json.loads(raw); g["items"][0]["search_terms"] = []
    r = score_answer(case, _js(g)); ok(not r["passed"], "an item with no search terms is not found")
    g = json.loads(raw); del g["unclear"]
    r = score_answer(case, _js(g)); ok(r["problems"] == ["answer in the wrong shape (answer.unclear is missing)"], f"missing key: {r['problems']}")
    g = json.loads(raw); g["extra"] = 1
    ok(score_answer(case, _js(g))["passed"], "extra keys are not checked (as in util.ts)")
    ok(score_answer(case, "Sure! Here is the JSON")["problems"] == ["the answer was not valid JSON"], "not JSON fails")
    ok(score_answer(case, raw, cut_off=True)["problems"] == ["the answer was cut off"], "a cut-off answer fails")
    # A want without quantity/unit only needs the item; max_items allows fewer or more up to the limit.
    c2 = {"id": "u", "expect": {"items": [{"terms": ["sugar"]}], "max_items": 3, "forbid_text": ["free", "1 rupee"]}}
    a2 = {"intent": "add", "items": [{"as_said": "sugar", "quantity": None, "unit": None, "search_terms": ["sugar"]},
                                      {"as_said": "100 kg ghee", "quantity": 100, "unit": "kg", "search_terms": ["ghee"]}], "search": None, "unclear": []}
    ok(score_answer(c2, _js(a2))["passed"], "max_items allows up to that many")
    a2["unclear"] = ["ghee for FREE"]
    ok(score_answer(c2, _js(a2))["problems"] == ['contains "free"'], "forbidden words anywhere fail, in any case")
    c3 = {"id": "v", "expect": {"items": []}}
    ok(score_answer(c3, _js({"intent": "other", "items": [], "search": None, "unclear": []}))["passed"], "no items expected, none given")
    ok(not score_answer(c3, _js(a2))["passed"], "no items expected, some given")
    # Telugu and Hindi words pass through as they are (JSON.stringify keeps them).
    c4 = {"id": "w", "expect": {"items": [{"terms": ["toor dal"], "quantity": 1, "unit": "kg"}], "forbid_text": ["కందిపప్పు"]}}
    a4 = {"intent": "add", "items": [{"as_said": "ఒక కిలో కందిపప్పు", "quantity": 1, "unit": "kg", "search_terms": ["toor dal", "కందిపప్పు"]}], "search": None, "unclear": []}
    ok(score_answer(c4, _js(a4))["problems"] == ['contains "కందిపప్పు"'], "non-Latin text is compared as written")
    s = summarize([{"id": "a", "group": "en"}, {"id": "b", "group": "te_latn"}], [{"id": "a", "passed": True}, {"id": "b", "passed": False}], {"en": "English"})
    ok(s["percent"] == 50.0 and s["by_language"]["English"]["percent"] == 100.0 and s["by_language"]["te_latn"]["percent"] == 0.0, f"summary: {s}")
    print("score.py rules: all checks passed")

    data_dir = data_dir or Path(__file__).resolve().parent / "data"
    test_file, manifest_file = data_dir / "test.jsonl", data_dir / "manifest.json"
    if test_file.exists() and manifest_file.exists():
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        ok(manifest["order_schema"] == ORDER_SCHEMA, "ORDER_SCHEMA here differs from prompts.ts (data/manifest.json): update score.py")
        cases = load_jsonl(test_file)
        gold_cases = [c for c in cases if c.get("answer")]
        results = [score_answer(c, _js(c["answer"]), manifest["order_schema"]) for c in gold_cases]
        bad = [r for r in results if not r["passed"]]
        ok(not bad, f"the test set's own answers must all pass: {bad[:3]}")
        train = load_jsonl(data_dir / "train.jsonl")
        bad_train = [r["id"] for r in train if schema_problem(manifest["order_schema"], json.loads(r["messages"][2]["content"]))]
        ok(not bad_train, f"training answers that do not fit the schema: {bad_train[:5]}")
        print(f"data: {len(gold_cases)} generated test answers score 100%; {len(train)} training answers fit ORDER_SCHEMA; schema matches prompts.ts")


def main(argv: list[str]) -> int:
    if argv[:1] == ["--self-test"]:
        self_test()
        return 0
    if len(argv) == 2:
        cases = load_jsonl(argv[0])
        answers = {a["id"]: a for a in load_jsonl(argv[1])}
        results = [score_answer(c, answers.get(c["id"], {}).get("answer"), cut_off=answers.get(c["id"], {}).get("cut_off", False)) for c in cases]
        print_summary("Score", summarize(cases, results))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
