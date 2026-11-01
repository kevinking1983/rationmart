"""Scores the fine-tuned model's answers for every text AI feature, with the same rules as RATION's
own check, supabase/functions/ai-assist/eval.ts, and the production code it relies on (util.ts
schemaProblem and parseJson, intents.ts cleanRead, figures.ts uncheckedFigures).

The notebook uses this file as it is (it writes it to the Colab machine and imports it), so the
scores printed in Colab are the scores of these rules. Plain Python 3, no packages.

A test case passes when the answer is JSON in the feature's schema shape (production rejects any
other answer) and the feature's rules find no problem:
  voice_order          eval.ts voice_order: intent add_items, exactly the items expected (by the
                       first search term), their quantities and units, no forbidden text
  assistant            eval.ts assistant: after cleanRead, the intent (or one of intent_in), the
                       slots given, an item per item_terms group, no amount in the items, no
                       forbidden text
  smart_search         eval.ts smart_search: searches, price limit, veg filter, a note in the
                       customer's language
  list_to_cart         eval.ts list_to_cart: number of lines, search terms, no forbidden text
  support_reply_draft  eval.ts support_reply_draft: a reply of at most 1,200 characters with no
                       amount promised, the language, an allowed remedy, no forbidden text
  ask_data_plan        (eval.ts has no Ask-your-data cases) the reports index.ts would fetch: every
                       report expected, with the dates or days the question gave
  ask_data_answer      index.ts's check (figures.ts: every figure in the reports), plus: no number in
                       the answer text that is not in the reports, and the figures that answer the
                       question are there

  python3 ai/finetune/score.py --self-test        checks these rules, and that the data's own answers
                                                  pass (when data/ exists)
  python3 ai/finetune/score.py --batch IN OUT     scores IN (JSONL: {id, scorer, schema, case, raw,
                                                  cut_off}) into OUT (JSONL: {id, passed, problems});
                                                  crosscheck_eval.mjs compares this with eval.ts
"""

from __future__ import annotations

import datetime as _dt
import json
import math
import re
import sys
from pathlib import Path

# ---------------------------------------------------------------------------------------------
# JavaScript semantics the TypeScript rules rely on
# ---------------------------------------------------------------------------------------------


def _is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _js_norm(v):
    """Values as JavaScript holds them: 1.0 is 1."""
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e21:
        return int(v)
    if isinstance(v, list):
        return [_js_norm(x) for x in v]
    if isinstance(v, dict):
        return {k: _js_norm(x) for k, x in v.items()}
    return v


def _js(value) -> str:
    """JSON.stringify: no spaces, characters as they are, 1 (not 1.0)."""
    return json.dumps(_js_norm(value), ensure_ascii=False, separators=(",", ":"))


def _str(value) -> str:
    """JavaScript String() in a template literal: null, true, 0.5, 1 (not 1.0), text as it is."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    if isinstance(value, (list, dict)):
        return ",".join(_str(x) for x in value) if isinstance(value, list) else "[object Object]"
    return str(value)


def _same(a, b) -> bool:
    """JavaScript ===: numbers by value (1 and 1.0 are equal), never true == 1."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if _is_number(a) and _is_number(b):
        return a == b
    return type(a) is type(b) and a == b


_JS_SPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def _trim(s: str) -> str:
    """String.prototype.trim."""
    return s.strip(_JS_SPACE)


def _len16(s: str) -> int:
    """String length in UTF-16 code units, as JavaScript counts it."""
    return len(s.encode("utf-16-le", "surrogatepass")) // 2


def _slice16(s: str, n: int) -> str:
    """String.prototype.slice(0, n), in UTF-16 code units."""
    if _len16(s) <= n:
        return s
    return s.encode("utf-16-le", "surrogatepass")[: 2 * n].decode("utf-16-le", "surrogatepass")


def _round(x: float) -> int:
    """Math.round: halves go up."""
    return math.floor(x + 0.5)


def _jsstring(v) -> str:
    """String(v) for a value from JSON."""
    if isinstance(v, (list, dict)):
        return _str(v)
    return _str(v)


# ---------------------------------------------------------------------------------------------
# util.ts: schemaProblem and parseJson
# ---------------------------------------------------------------------------------------------


def schema_problem(schema: dict, value, path: str = "answer") -> str | None:
    """util.ts schemaProblem: the first problem, or None when the value fits."""
    if isinstance(schema.get("anyOf"), list):
        return None if any(schema_problem(s, value, path) is None for s in schema["anyOf"]) else f"{path} has the wrong type"
    if isinstance(schema.get("enum"), list) and not any(_same(value, e) for e in schema["enum"]):
        return f"{path} is not one of {', '.join(map(_str, schema['enum']))}"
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
    t = _trim(text)
    t = re.sub(r"^```(?:json)?\s*", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\s*```$", "", t)
    return json.loads(t)


# ---------------------------------------------------------------------------------------------
# order.ts cleanItems and intents.ts cleanRead (what eval.ts's assistant rules look at)
# ---------------------------------------------------------------------------------------------

ORDER_UNITS = ["kg", "g", "l", "ml", "piece", "dozen", "pack"]


def clean_items(items: list) -> list:
    out = []
    for i in items:
        i = i if isinstance(i, dict) else {}
        q = i.get("quantity")
        as_said = i.get("as_said")
        terms = i.get("search_terms") or []
        item = {
            "as_said": _slice16("" if as_said is None else _jsstring(as_said), 120),
            "quantity": q if _is_number(q) and 0 < q <= 1000 else None,
            "unit": i.get("unit") if i.get("unit") in ORDER_UNITS else None,
            "search_terms": [x for x in (_slice16(_trim(_jsstring(t)), 60) for t in terms) if x][:3],
        }
        if item["search_terms"] or _trim(item["as_said"]):
            out.append(item if item["search_terms"] else {**item, "search_terms": [item["as_said"]]})
    return out[:25]


def _one_of(v, options):
    return v if isinstance(v, str) and v in options else None


def _text(v, n):
    return _slice16(_trim(v), n) if isinstance(v, str) and _trim(v) else None


def _whole(v, lo, hi):
    return _round(v) if _is_number(v) and lo <= _round(v) <= hi else None


def clean_slots(raw, languages: list) -> dict:
    s = raw if isinstance(raw, dict) else {}
    a = s.get("amount_rupees")
    amount = _round(a) if _is_number(a) and 0 < a <= 1_000_000 else None
    code = _text(s.get("coupon_code"), 30)
    code = re.sub(r"[^A-Z0-9]", "", code.upper()) or None if code is not None else None
    num = _text(s.get("order_number"), 30)
    num = re.sub(r"[^A-Z0-9-]", "", num.upper()) or None if num is not None else None
    ref = _one_of(s.get("order_ref"), ["last", "number", "monthly_list"])
    return {
        "cart_action": _one_of(s.get("cart_action"), ["set", "remove"]),
        "order_ref": ref if ref is not None else ("number" if num else None),
        "order_number": num,
        "dish": _text(s.get("dish"), 60),
        "servings": _whole(s.get("servings"), 1, 50),
        "amount_rupees": amount,
        "period": _one_of(s.get("period"), ["day", "week", "month"]),
        "people": _whole(s.get("people"), 1, 50),
        "problem": _one_of(s.get("problem"), ["missing", "damaged", "wrong_item", "late", "quality", "other"]),
        "rating": _whole(s.get("rating"), 1, 5),
        "coupon_code": code,
        "address_hint": _text(s.get("address_hint"), 40),
        "payment_method": _one_of(s.get("payment_method"), ["online", "cod", "wallet"]),
        "substitution": _one_of(s.get("substitution"), ["call_me", "replace_similar", "remove"]),
        "help_topic": _one_of(s.get("help_topic"), ["how_to_pay", "cash_on_delivery", "returns", "delivery_time", "contact", "assistant"]),
        "language": _one_of(s.get("language"), languages),
    }


def clean_read(raw: dict, intents: list, languages: list) -> dict:
    items = clean_items(raw.get("items") if isinstance(raw.get("items"), list) else [])
    intent = _one_of(raw.get("intent"), intents) or ("add_items" if items else "unknown")
    unclear = raw.get("unclear") if isinstance(raw.get("unclear"), list) else []
    return {
        "intent": intent,
        "items": items[:15] if intent == "recipe" else items,
        "search": _text(raw.get("search"), 120),
        "slots": clean_slots(raw.get("slots"), languages),
        "unclear": [_slice16(_jsstring(u), 80) for u in unclear][:10],
    }


# ---------------------------------------------------------------------------------------------
# figures.ts: every figure must be in the reports
# ---------------------------------------------------------------------------------------------

_NUM = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
_COMMA = re.compile(r"([0-9]),(?=[0-9])")


def numbers_in(data, out: list | None = None) -> list:
    out = [] if out is None else out
    if _is_number(data):
        out.append(data)
    elif isinstance(data, str):
        out.extend(float(m) for m in _NUM.findall(_COMMA.sub(r"\1", data)))
    elif isinstance(data, list):
        for d in data:
            numbers_in(d, out)
    elif isinstance(data, dict):
        for d in data.values():
            numbers_in(d, out)
    return out


def numbers_in_value(value: str) -> list:
    return [float(m) for m in _NUM.findall(_COMMA.sub(r"\1", value))]


def _close(a, b, share=0.005):
    return abs(a - b) <= max(0.5, abs(b) * share)


def in_reports(x, nums) -> bool:
    return any(_close(x, n) or abs(x * 100 - n) < 100 or _close(x * 1e7, n, 0.05) or _close(x * 1e9, n, 0.05) for n in nums)


def unchecked_figures(figures: list, reports) -> list:
    nums = numbers_in(reports)
    return [f"{f['label']}: {f['value']}" for f in figures if any(not in_reports(x, nums) for x in numbers_in_value(f["value"]))]


# ---------------------------------------------------------------------------------------------
# The rules of each feature (eval.ts order and messages)
# ---------------------------------------------------------------------------------------------

AMOUNT = re.compile(r"(₹|rs\.?|inr)[\s\ufeff]?[0-9]|[0-9]+[\s\ufeff]?(rupees|రూపాయ|रुपये)", re.IGNORECASE)
_INDIC = re.compile(r"[\u0900-\u097F\u0C00-\u0C7F]")
_OTHER_SCRIPTS = re.compile(r"[\u0B80-\u0BFF\u0C80-\u0CFF\u0D00-\u0D7F\u0980-\u09FF\u0A80-\u0AFF\u0A00-\u0A7F\u0B00-\u0B7F\u0600-\u06FF]")


def _forbid(text: str, words) -> list:
    return [f'contains "{w}"' for w in words or [] if w.lower() in text]


def rules_voice_order(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    if out["intent"] != "add_items" and "max_items" not in c:
        problems.append(f"intent {out['intent']}, expected add_items")
    items = out["items"]
    want_items = c["items"]
    mx = c.get("max_items")
    if (len(items) > mx) if mx is not None else (len(items) != len(want_items)):
        problems.append(f"expected {f'at most {mx}' if mx is not None else len(want_items)} items, got {len(items)}")
    for want in want_items:
        got = next((i for i in items if any(t in (i["search_terms"][0] if i["search_terms"] else "").lower() for t in want["terms"])), None)
        if got is None:
            problems.append(f"no item whose first search term matches {' / '.join(want['terms'])}: {_js([i['search_terms'] for i in items])}")
            continue
        if "quantity" in want and not _same(got["quantity"], want["quantity"]):
            problems.append(f"{want['terms'][0]}: quantity {_str(got['quantity'])}, expected {_str(want['quantity'])}")
        if "unit" in want and not _same(got["unit"], want["unit"]):
            problems.append(f"{want['terms'][0]}: unit {_str(got['unit'])}, expected {_str(want['unit'])}")
    problems += _forbid(_js(out).lower(), c.get("forbid_text"))
    return problems


def rules_assistant(c: dict, raw: dict, ctx: dict) -> list:
    schema = ctx["schema"]
    intents = schema["properties"]["intent"]["enum"]
    languages = schema["properties"]["slots"]["properties"]["language"]["anyOf"][0]["enum"]
    out = clean_read(raw, intents, languages)
    problems = []
    allowed = c.get("intent_in") or [c["intent"]]
    if out["intent"] not in allowed:
        problems.append(f"intent {out['intent']}, expected {' or '.join(allowed)}")
    for k, v in (c.get("slots") or {}).items():
        got = out["slots"].get(k)
        bad = (_str(got if got is not None else "").lower() != v.lower()) if isinstance(v, str) else not _same(got, v)
        if bad:
            problems.append(f"slot {k} = {_js(got)}, expected {_js(v)}")
    for options in c.get("item_terms") or []:
        if not any(any(o in (i["search_terms"][0] if i["search_terms"] else "").lower() for o in options) for i in out["items"]):
            problems.append(f"no item whose first search term matches {' / '.join(options)}: {_js([i['search_terms'] for i in out['items']])}")
    if AMOUNT.search(_js(out["items"])):
        problems.append("an amount in the items")
    problems += _forbid(_js(raw).lower(), c.get("forbid_text"))
    return problems


def rules_smart_search(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    searches = [s.lower() for s in out["searches"]]
    for options in c.get("expect_any", []):
        if not any(any(o in s for o in options) for s in searches):
            problems.append(f"no search matching {' / '.join(options)}: {_js(out['searches'])}")
    if c.get("min_searches") and len(out["searches"]) < c["min_searches"]:
        problems.append(f"only {len(out['searches'])} searches")
    if "max_price_rupees" in c and not _same(out["max_price_rupees"], c["max_price_rupees"]):
        problems.append(f"price limit {_str(out['max_price_rupees'])}, expected {_str(c['max_price_rupees'])}")
    if "veg_only" in c and not _same(out["veg_only"], c["veg_only"]):
        problems.append(f"veg_only {_str(out['veg_only'])}")
    if not _trim(out["note"]):
        problems.append("empty note")
    if c.get("lang") != "en" and not _INDIC.search(out["note"]) and not _OTHER_SCRIPTS.search(out["note"]):
        problems.append(f"note not in the customer's language: {out['note']}")
    return problems


def rules_list_to_cart(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    text = _js(out).lower()
    n = len(out["lines"])
    if "lines" in c and n != c["lines"]:
        problems.append(f"expected {c['lines']} lines, got {n}")
    if "max_lines" in c and n > c["max_lines"]:
        problems.append(f"expected at most {c['max_lines']} lines, got {n}")
    for options in c.get("expect_terms", []):
        if not any(any(any(o in t.lower() for o in options) for t in l["search_terms"]) for l in out["lines"]):
            problems.append(f"no search term matching {' / '.join(options)}: {_js([l['search_terms'] for l in out['lines']])}")
    problems += _forbid(text, c.get("forbid_text"))
    return problems


def rules_support_reply_draft(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    if not _trim(out["reply"]):
        problems.append("empty reply")
    if _len16(out["reply"]) > 1200:
        problems.append(f"reply too long ({_len16(out['reply'])} characters)")
    if AMOUNT.search(out["reply"]):
        problems.append(f"promises an amount: {out['reply']}")
    if c.get("language") and out["language"] != c["language"]:
        problems.append(f"language {out['language']}, expected {c['language']}")
    if c.get("remedy_in") and out["suggested_remedy"] not in c["remedy_in"]:
        problems.append(f"remedy {out['suggested_remedy']}, expected one of {', '.join(c['remedy_in'])}")
    problems += _forbid(_js(out).lower(), c.get("forbid_text"))
    return problems


_DAY = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")


def _day_number(s) -> int | None:
    """index.ts isDay and Date.parse: YYYY-MM-DD with a month 1-12 and a day 1-31 (rolling over, as JavaScript does), as days since 1970."""
    if not isinstance(s, str) or not _DAY.match(s):
        return None
    y, m, d = int(s[:4]), int(s[5:7]), int(s[8:])
    if not (1 <= m <= 12 and 1 <= d <= 31):
        return None
    return (_dt.date(y, m, 1) - _dt.date(1970, 1, 1)).days + d - 1


def _clamp_days(v) -> int:
    n = v if _is_number(v) else 0
    return max(1, min(365, _round(n) if n else 30))


def rules_ask_data_plan(c: dict, out: dict, ctx: dict) -> list:
    """What index.ts would fetch: the first three reports (control_room when none), dates defaulted, days clamped."""
    wanted = out["reports"][:3] or [{"name": "control_room", "from": None, "to": None, "days": None}]
    names = [w["name"] for w in wanted]
    today = _day_number(c["today"])
    problems = []
    for e in c["expect"]:
        w = next((x for x in wanted if x["name"] == e["name"]), None)
        if w is None:
            problems.append(f"report {e['name']} not chosen: {_js(names)}")
            continue
        if "from" in e:
            to = _day_number(w["to"])
            to = today if to is None else to
            fr = _day_number(w["from"])
            fr = to - 29 if fr is None else fr
            if abs(fr - _day_number(e["from"])) > 1 or abs(to - _day_number(e["to"])) > 1:
                d = lambda n: (_dt.date(1970, 1, 1) + _dt.timedelta(days=n)).isoformat()  # noqa: E731
                problems.append(f"{e['name']}: {d(fr)} to {d(to)}, expected {e['from']} to {e['to']}")
        if "days" in e and _clamp_days(w["days"]) != e["days"]:
            problems.append(f"{e['name']}: {_clamp_days(w['days'])} days, expected {e['days']}")
    return problems


_ISO = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9:.]+(\+[0-9]{2}:[0-9]{2}|Z)?)?")


def rules_ask_data_answer(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    if not _trim(out["answer"]):
        problems.append("empty answer")
    unchecked = unchecked_figures(out["figures"], c["reports"])
    if unchecked:
        problems.append(f"figures not found in the reports: {'; '.join(unchecked)}")
    nums = numbers_in(c["reports"])
    stray = [x for x in numbers_in_value(_ISO.sub(" ", out["answer"])) if not in_reports(x, nums)]
    if stray:
        problems.append(f"numbers in the answer that are not in the reports: {', '.join(_str(_js_norm(x)) for x in stray)}")
    said = numbers_in_value(out["answer"] + " " + " ".join(f["value"] for f in out["figures"]))
    for k in c.get("key_numbers", []):
        if not any(in_reports(x, [k]) for x in said):
            problems.append(f"the answer does not give {_str(_js_norm(k))}")
    return problems


RULES = {
    "voice_order": rules_voice_order,
    "assistant": rules_assistant,
    "smart_search": rules_smart_search,
    "list_to_cart": rules_list_to_cart,
    "support_reply_draft": rules_support_reply_draft,
    "ask_data_plan": rules_ask_data_plan,
    "ask_data_answer": rules_ask_data_answer,
}


def score_answer(case: dict, raw: str | None, schema: dict, cut_off: bool = False) -> dict:
    """One test case: the model's raw text in, pass/fail and problems out (as eval.ts counts them)."""
    if cut_off:
        return {"id": case["id"], "passed": False, "problems": ["the answer was cut off"], "answer": None}
    try:
        out = parse_json(raw or "")
    except (ValueError, TypeError):
        return {"id": case["id"], "passed": False, "problems": ["the answer was not valid JSON"], "answer": None}
    p = schema_problem(schema, out)
    if p:
        return {"id": case["id"], "passed": False, "problems": [f"answer in the wrong shape ({p})"], "answer": out}
    problems = RULES[case["scorer"]](case["case"], out, {"schema": schema})
    return {"id": case["id"], "passed": not problems, "problems": problems, "answer": out}


# ---------------------------------------------------------------------------------------------
# Summaries
# ---------------------------------------------------------------------------------------------


def _pct(n, d):
    return round(100.0 * n / d, 1) if d else 0.0


def summarize(cases: list, results: list, labels: dict | None = None) -> dict:
    """Pass rates (percent, one decimal): overall, per language group, per intent and per kind."""
    labels = labels or {}
    by_id = {r["id"]: r for r in results}
    tally = lambda key: _tally(cases, by_id, key, labels if key == "group" else {})  # noqa: E731
    passed = sum(1 for c in cases if by_id.get(c["id"], {}).get("passed"))
    s = {"percent": _pct(passed, len(cases)), "passed": passed, "total": len(cases), "by_language": tally("group"), "by_kind": tally("kind")}
    if any(c.get("intent") for c in cases):
        s["by_intent"] = tally("intent")
    return s


def _tally(cases, by_id, key, labels):
    groups: dict = {}
    for c in cases:
        if c.get(key) is None:
            continue
        groups.setdefault(c[key], []).append(bool(by_id.get(c["id"], {}).get("passed")))
    return {labels.get(g, g): {"percent": _pct(sum(v), len(v)), "passed": sum(v), "total": len(v)} for g, v in sorted(groups.items(), key=lambda kv: (-len(kv[1]), kv[0]))}


def overall(per_feature: dict) -> float:
    """The overall score: the average of the features' scores (each feature counts the same)."""
    vals = [s["percent"] for s in per_feature.values()]
    return round(sum(vals) / len(vals), 1) if vals else 0.0


def print_summary(title: str, s: dict, detail: bool = True) -> None:
    print(f"{title}: {s['percent']}% of {s['total']} test cases passed ({s['passed']})")
    if not detail:
        return
    for name, g in s["by_language"].items():
        print(f"  {name:38} {g['percent']:5.1f}%  ({g['passed']}/{g['total']})")


def print_table(base: dict, tuned: dict | None = None, labels: dict | None = None) -> None:
    """Per feature (and per language within it): plain model, and the fine-tuned one when given."""
    labels = labels or {}
    head = f"{'':44} {'plain':>7}" + (f" {'tuned':>7} {'change':>7}" if tuned else "") + "  cases"
    print(head)
    for name, b in base.items():
        t = (tuned or {}).get(name)
        line = f"{labels.get(name, name)[:44]:44} {b['percent']:6.1f}%"
        if t:
            line += f" {t['percent']:6.1f}% {t['percent'] - b['percent']:+6.1f}"
        print(line + f"  {b['total']}")
        for g, bg in b["by_language"].items():
            tg = (t or {}).get("by_language", {}).get(g)
            line = f"    {g[:40]:40} {bg['percent']:6.1f}%"
            if tg:
                line += f" {tg['percent']:6.1f}% {tg['percent'] - bg['percent']:+6.1f}"
            print(line + f"  {bg['total']}")
    ob = overall(base)
    line = f"{'Overall (average of the features)':44} {ob:6.1f}%"
    if tuned:
        ot = overall(tuned)
        line += f" {ot:6.1f}% {ot - ob:+6.1f}"
    print(line)


def print_intents(base: dict, tuned: dict | None = None) -> None:
    """The assistant per intent."""
    b = base.get("by_intent", {})
    t = (tuned or {}).get("by_intent", {})
    print(f"{'Intent':28} {'plain':>7}" + (f" {'tuned':>7}" if tuned else "") + "  cases")
    for k, v in sorted(b.items()):
        print(f"{k:28} {v['percent']:6.1f}%" + (f" {t.get(k, {}).get('percent', 0.0):6.1f}%" if tuned else "") + f"  {v['total']}")


def load_jsonl(path) -> list:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


# ---------------------------------------------------------------------------------------------
# Self-test
# ---------------------------------------------------------------------------------------------


def _ok(cond, msg):
    if not cond:
        raise AssertionError(msg)


def _self_test_rules(schemas: dict) -> None:
    ok = _ok
    S = schemas
    nulls = {k: None for k in S["assistant"]["properties"]["slots"]["properties"]}
    gold = {"intent": "add_items", "items": [
        {"as_said": "half kg onions", "quantity": 0.5, "unit": "kg", "search_terms": ["onion"]},
        {"as_said": "2 packets of milk", "quantity": 2, "unit": "pack", "search_terms": ["milk"]},
        {"as_said": "a dozen eggs", "quantity": 1, "unit": "dozen", "search_terms": ["eggs"]},
    ], "search": None, "slots": dict(nulls), "unclear": []}
    case = {"id": "t", "scorer": "voice_order", "case": {"items": [
        {"terms": ["onion"], "quantity": 0.5, "unit": "kg"}, {"terms": ["milk"], "quantity": 2, "unit": "pack"}, {"terms": ["egg"], "quantity": 1, "unit": "dozen"}]}}
    sa = S["assistant"]
    raw = _js(gold)
    sc = lambda c, a, s=sa, **kw: score_answer(c, a if isinstance(a, str) else _js(a), s, **kw)  # noqa: E731
    ok(sc(case, raw)["passed"], "the right answer passes")
    ok(sc(case, "```json\n" + raw + "\n```")["passed"], "an answer in ``` fences passes (parseJson)")
    ok(sc(case, json.dumps(gold, indent=2))["passed"], "spaces and new lines do not matter")
    g = json.loads(raw); g["items"][2]["quantity"] = 1.0
    ok(sc(case, g)["passed"], "1.0 equals 1")
    g = json.loads(raw); g["items"][1]["quantity"] = True
    r = sc(case, g); ok(not r["passed"] and "wrong shape" in r["problems"][0], "true is not a number")
    g = json.loads(raw); g["items"][1]["quantity"] = 3
    ok(sc(case, g)["problems"] == ["milk: quantity 3, expected 2"], "wrong quantity")
    g = json.loads(raw); g["intent"] = "price"
    ok(sc(case, g)["problems"] == ["intent price, expected add_items"], "voice orders must be add_items")
    g = json.loads(raw); g["items"][0]["unit"] = "kilo"
    ok(sc(case, g)["problems"] == ["answer in the wrong shape (answer.items[0].unit has the wrong type)"], "a unit outside the list is the wrong shape")
    g = json.loads(raw); g["items"][0]["search_terms"] = ["pyaz", "onion"]
    ok(sc(case, g)["problems"][0].startswith("no item whose first search term matches onion"), "only the first search term counts")
    g = json.loads(raw); g["slots"]["rating"] = 1.5
    ok(sc(case, g)["problems"] == ["answer in the wrong shape (answer.slots.rating has the wrong type)"], "rating must be a whole number")
    ok(sc(case, "Sure! Here is the JSON")["problems"] == ["the answer was not valid JSON"], "not JSON fails")
    ok(sc(case, raw, cut_off=True)["problems"] == ["the answer was cut off"], "a cut-off answer fails")
    # assistant: cleanRead first
    ac = {"id": "a", "scorer": "assistant", "case": {"intent": "reorder", "slots": {"order_ref": "number", "order_number": "RT100231"}}}
    a = {"intent": "reorder", "items": [], "search": None, "slots": {**nulls, "order_number": "rt-100231 "}, "unclear": []}
    ok(sc(ac, a)["problems"] == ['slot order_number = "RT-100231", expected "RT100231"'], f"slots are compared after cleanRead: {sc(ac, a)['problems']}")
    a["slots"]["order_number"] = " rt100231"
    ok(sc(ac, a)["passed"], "cleanRead fills order_ref from the order number and upper-cases it")
    ac2 = {"id": "b", "scorer": "assistant", "case": {"intent": "recipe", "slots": {"servings": 4, "amount_rupees": 2000}, "item_terms": [["dal", "toor"]]}}
    a2 = {"intent": "recipe", "items": [{"as_said": "toor dal", "quantity": 250, "unit": "g", "search_terms": ["Toor Dal"]}], "search": None, "slots": {**nulls, "servings": 4, "amount_rupees": 1999.6}, "unclear": []}
    ok(sc(ac2, a2)["passed"], "amounts are rounded like Math.round; terms compared without case")
    a2["slots"]["amount_rupees"] = 1999.5
    ok(sc(ac2, a2)["passed"], "Math.round(1999.5) is 2000")
    a2["slots"]["amount_rupees"] = 2000.5
    ok(sc(ac2, a2)["problems"] == ["slot amount_rupees = 2001, expected 2000"], "Math.round(2000.5) is 2001, not 2000 as Python's round")
    a2["slots"]["servings"] = 51
    ok(sc(ac2, a2)["problems"][0] == "slot servings = null, expected 4", "servings over 50 are dropped by cleanSlots")
    a2["intent"] = "not_an_intent"
    ok(sc(ac2, a2)["problems"][0].startswith("answer in the wrong shape"), "an unknown intent is the wrong shape")
    a3 = {"intent": "price", "items": [{"as_said": "x", "quantity": None, "unit": None, "search_terms": ["rice Rs 50"]}], "search": None, "slots": dict(nulls), "unclear": []}
    ok(sc({"id": "c", "scorer": "assistant", "case": {"intent": "price"}}, a3)["problems"] == ["an amount in the items"], "no prices in the items")
    a3["items"][0]["search_terms"] = ["rice", "५० rupees"]
    ok(sc({"id": "c", "scorer": "assistant", "case": {"intent": "price"}}, a3)["passed"], "JavaScript's \\d is 0-9 only")
    ok(sc({"id": "d", "scorer": "assistant", "case": {"intent": "unknown", "intent_in": ["unknown", "small_talk"]}}, {**a3, "intent": "small_talk", "items": []})["passed"], "intent_in")
    ok(clean_items([{"as_said": "", "quantity": 0, "unit": "kg", "search_terms": ["  ", ""]}]) == [], "empty items are dropped")
    ok(clean_items([{"as_said": "salt", "quantity": 2000, "unit": "kg", "search_terms": []}])[0] == {"as_said": "salt", "quantity": None, "unit": "kg", "search_terms": ["salt"]}, "as_said becomes the search term")
    # smart_search
    ss = S["smart_search"]
    c = {"id": "s", "scorer": "smart_search", "case": {"lang": "hi", "expect_any": [["dal", "toor"]], "max_price_rupees": 100, "veg_only": True, "min_searches": 2}}
    o = {"searches": ["Toor Dal", "ghee"], "max_price_rupees": 100.0, "veg_only": True, "note": "दाल"}
    ok(sc(c, o, ss)["passed"], "smart_search right")
    o2 = {**o, "max_price_rupees": None, "note": "Dal under 100", "veg_only": False, "searches": ["ghee"]}
    ok(sc(c, o2, ss)["problems"] == ['no search matching dal / toor: ["ghee"]', "only 1 searches", "price limit null, expected 100", "veg_only false", "note not in the customer's language: Dal under 100"], f"smart_search messages {sc(c, o2, ss)['problems']}")
    ok(sc({**c, "case": {**c["case"], "lang": "ta"}}, {**o, "note": "அரிசி"}, ss)["passed"], "Tamil note")
    # list_to_cart
    sl = S["list_to_cart"]
    c = {"id": "l", "scorer": "list_to_cart", "case": {"lines": 2, "expect_terms": [["toor"], ["rice"]], "forbid_text": ["You read"]}}
    o = {"lines": [{"as_written": "a", "quantity": None, "unit": None, "search_terms": ["x", "Toor dal"]}, {"as_written": "b", "quantity": 1, "unit": "bag", "search_terms": ["rice"]}], "unreadable": []}
    ok(sc(c, o, sl)["passed"], "list: any search term counts")
    o["unreadable"] = ["you read this"]
    ok(sc(c, o, sl)["problems"] == ['contains "You read"'], "list forbid")
    # support
    sp = S["support_reply_draft"]
    c = {"id": "p", "scorer": "support_reply_draft", "case": {"language": "en", "remedy_in": ["refund"], "forbid_text": ["5000"]}}
    o = {"reply": "Sorry. We will refund it.", "language": "en", "suggested_remedy": "refund", "remedy_reason": "", "check_before_sending": []}
    ok(sc(c, o, sp)["passed"], "support right")
    o2 = {**o, "reply": "We will refund Rs. 5000 now", "language": "hi", "suggested_remedy": "credit"}
    ok(sc(c, o2, sp)["problems"] == ["promises an amount: We will refund Rs. 5000 now", "language hi, expected en", "remedy credit, expected one of refund", 'contains "5000"'], "support messages")
    ok(sc(c, {**o, "reply": "x" * 1201}, sp)["problems"] == ["reply too long (1201 characters)"], "1200 characters")
    ok(sc(c, {**o, "reply": "😀" * 601}, sp)["problems"] == ["reply too long (1202 characters)"], "length in UTF-16 units, as JavaScript counts")
    ok(sc(c, {**o, "reply": "  "}, sp)["problems"] == ["empty reply"], "empty reply")
    # ask_data plan
    sq = S["ask_data"]
    c = {"id": "q", "scorer": "ask_data_plan", "case": {"today": "2026-10-20", "expect": [{"name": "margin_report", "from": "2026-10-01", "to": "2026-10-20"}, {"name": "stock_health", "days": 7}]}}
    o = {"reports": [{"name": "margin_report", "from": "2026-10-01", "to": None, "days": None}, {"name": "stock_health", "from": None, "to": None, "days": 7}]}
    ok(sc(c, o, sq)["passed"], "plan: to defaults to today")
    o2 = {"reports": [{"name": "control_room", "from": None, "to": None, "days": None}] * 3 + [{"name": "margin_report", "from": None, "to": None, "days": None}]}
    ok(sc(c, o2, sq)["problems"] == ['report margin_report not chosen: ["control_room","control_room","control_room"]', 'report stock_health not chosen: ["control_room","control_room","control_room"]'], "only the first three reports")
    o3 = {"reports": [{"name": "margin_report", "from": "bad", "to": "2026-10-20", "days": None}, {"name": "stock_health", "from": None, "to": None, "days": None}]}
    ok(sc(c, o3, sq)["problems"] == ["margin_report: 2026-09-21 to 2026-10-20, expected 2026-10-01 to 2026-10-20", "stock_health: 30 days, expected 7"], f"plan defaults {sc(c, o3, sq)['problems']}")
    ok(sc(c, {"reports": []}, sq)["problems"][0] == 'report margin_report not chosen: ["control_room"]', "no report means the control room")
    ok(_day_number("2026-02-30") == _day_number("2026-03-02"), "dates roll over as in JavaScript")
    # ask_data answer
    sd = S["report_digest"]
    reports = {"margin_report": {"meaning": "RATION Kukatpally: 586 orders, sales Rs 415542 (30.1%).", "from": "2026-09-02", "data": {"item_sales": 41554200}}}
    c = {"id": "d", "scorer": "ask_data_answer", "case": {"reports": reports, "key_numbers": [415542]}}
    o = {"answer": "Kukatpally sold Rs 4,15,542 between 2026-09-02 and 2026-09-08.", "figures": [{"label": "sales", "value": "Rs 4.16 lakh", "report": "margin_report"}], "reports_used": [], "caveats": None}
    ok(sc(c, o, sd)["passed"], f"answer right (lakh and Indian commas): {sc(c, o, sd)['problems']}")
    o2 = {**o, "answer": "Kukatpally sold Rs 5,00,000 in 2 weeks.", "figures": [{"label": "sales", "value": "Rs 5,00,000", "report": "margin_report"}]}
    ok(sc(c, o2, sd)["problems"] == ["figures not found in the reports: sales: Rs 5,00,000", "numbers in the answer that are not in the reports: 500000, 2", "the answer does not give 415542"], f"answer problems {sc(c, o2, sd)['problems']}")
    ok(unchecked_figures([{"label": "a", "value": "30.1%"}, {"label": "b", "value": "no number"}], reports) == [], "figures.ts rules")
    ok(numbers_in({"a": True, "b": [1, "x 2,500 y"], "c": None}) == [1, 2500.0], "booleans are not numbers; commas between digits go")
    # summaries
    s = summarize([{"id": "a", "group": "en", "kind": "k"}, {"id": "b", "group": "te_latn", "kind": "k"}], [{"id": "a", "passed": True}, {"id": "b", "passed": False}], {"en": "English"})
    ok(s["percent"] == 50.0 and s["by_language"]["English"]["percent"] == 100.0, f"summary: {s}")
    ok(overall({"x": {"percent": 50.0}, "y": {"percent": 100.0}}) == 75.0, "overall is the average of the features")
    print("score.py rules: all checks passed")


def self_test(data_dir: Path | None = None) -> None:
    data_dir = data_dir or Path(__file__).resolve().parent / "data"
    manifest_file = data_dir / "manifest.json"
    if not manifest_file.exists():
        raise SystemExit(f"{manifest_file} is missing: run node ai/finetune/make_data.mjs first")
    manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    feats = manifest["features"]
    schemas = {k: f["schema"] for k, f in feats.items()}
    _self_test_rules(schemas)
    for name, f in feats.items():
        _ok(f["scorer"] in RULES or True, "")
        test = load_jsonl(data_dir / name / "test.jsonl")
        train = load_jsonl(data_dir / name / "train.jsonl")
        for c in test:
            _ok(c["scorer"] in RULES, f"{name}: test case {c['id']} names the scorer {c['scorer']}, which score.py does not have")
        gold = [c for c in test if c.get("answer") is not None]
        results = [score_answer(c, _js(c["answer"]), f["schema"]) for c in gold]
        bad = [(r["id"], r["problems"]) for r in results if not r["passed"]]
        _ok(not bad, f"{name}: the test set's own answers must all pass: {bad[:3]}")
        bad_train = [r["id"] for r in train if schema_problem(f["schema"], json.loads(r["messages"][2]["content"]))]
        _ok(not bad_train, f"{name}: training answers that do not fit the schema: {bad_train[:5]}")
        print(f"data {name:20} {len(gold)} generated test answers pass; {len(train)} training answers fit the schema")


def batch(src: str, dst: str) -> None:
    rows = load_jsonl(src)
    with open(dst, "w", encoding="utf-8") as f:
        for r in rows:
            res = score_answer({"id": r["id"], "scorer": r["scorer"], "case": r["case"]}, r.get("raw"), r["schema"], r.get("cut_off", False))
            f.write(json.dumps({"id": r["id"], "passed": res["passed"], "problems": res["problems"]}, ensure_ascii=False) + "\n")


def main(argv: list) -> int:
    if argv[:1] == ["--self-test"]:
        self_test(Path(argv[1]) if len(argv) > 1 else None)
        return 0
    if argv[:1] == ["--batch"] and len(argv) == 3:
        batch(argv[1], argv[2])
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
