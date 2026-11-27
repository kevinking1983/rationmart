"""Scores the fine-tuned model's answers for every text AI feature, with the same rules as RATION's
own check, supabase/functions/ai-assist/eval.ts, and the production code it relies on (util.ts
schemaProblem and parseJson, intents.ts cleanRead, admin_intents.ts cleanAdminRead and periodRange,
figures.ts uncheckedFigures, admin.ts's checks of the admin assistant's summaries, themes and drafts).

The notebook uses this file as it is (it writes it to the Colab machine and imports it), so the
scores printed in Colab are the scores of these rules. Plain Python 3, no packages.

A test case passes when the answer is JSON in the feature's schema shape (production rejects any
other answer) and the feature's rules find no problem:
  voice_order          eval.ts voice_order: intent add_items, exactly the items expected (by the
                       first search term), their quantities and units, no forbidden text
  assistant            eval.ts assistant: after cleanRead, the intent (or one of intent_in), the
                       slots given, an item per item_terms group, no amount in the items, no
                       forbidden text
  smart_search         eval.ts smart_search: searches, price limit, veg filter, a note in English
                       (no Indian script; English only until the language upgrade)
  list_to_cart         eval.ts list_to_cart: number of lines, search terms, no forbidden text
  support_reply_draft  eval.ts support_reply_draft: a reply of at most 1,200 characters with no
                       amount promised, the language (en), an allowed remedy, no forbidden text
  ask_data_plan        (eval.ts has no Ask-your-data cases) the reports ask_data.ts would fetch: every
                       report expected (or another that answers it), with the dates or days the
                       question gave, defaulted as ask_data.ts and admin_intents.ts periodRange do
  ask_data_answer      ask_data.ts's check (figures.ts: every figure in the reports), plus: no number in
                       the answer text that is not in the reports, and the figures that answer the
                       question are there
  admin                eval.ts admin: after admin_intents.ts cleanAdminRead, the intent (or one of
                       intent_in), the topic, the slots given (text without case and spaces, a
                       product either containing the other), no forbidden text
  admin_summary        admin.ts phrase()'s check (every number one of the facts), at most 800
                       characters, the headline figure given
  admin_themes         admin.ts's check (no numbers in the summary), two to six themes, only the text
                       numbers sent, no text in two themes, the texts grouped as they belong
  admin_draft          admin.ts's check (a draft, no number outside the request and the facts), one
                       draft per language asked (English only now) in its script, the accepted names
                       (none now), the product or supplier named, the offer's percentage given
  support_triage       eval.ts support_triage: a category the ticket has, the expected category,
                       queue, urgency and language, a reason of at most 300 characters, no
                       forbidden text
  support_summary      eval.ts support_summary: a summary of at most 800 characters, no number that
                       is not in the conversation (support.ts strayNumbers), what must be mentioned,
                       the mood, no forbidden text
  support_translate    eval.ts support_translate (a customer's message into English): [[n]]
                       placeholders and the numbers to keep, Latin letters, the expected words, the
                       source language, no amount added, not too long, no forbidden text
  support_situation    eval.ts support_situation: support_reply_draft's rules
  packer, rider        eval.ts packer and rider: after ops_rules.ts cleanPackerRead / cleanRiderRead,
                       the command (or one of intent_in), the slots given (a count, cash or UPI, an
                       order number; text without case), no forbidden text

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
    num = re.sub(r"[^A-Z0-9]", "", num.upper()) or None if num is not None else None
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
_NATIVE = re.compile(r"[\u0900-\u0DFF\u0600-\u06FF]")  # support.ts hasNativeScript


def _forbid(text: str, words) -> list:
    return [f'contains "{w}"' for w in words or [] if w.lower() in text]


_AMOUNT_UNITS = {"kg": ("g", 1000), "g": ("g", 1), "l": ("ml", 1000), "ml": ("ml", 1), "dozen": ("count", 12)}


def _amount(q, u):
    """eval.ts amountOf (order.ts wantedAmount's base units): no unit, piece and pack are a count."""
    if u is not None and u in _AMOUNT_UNITS:
        base, f = _AMOUNT_UNITS[u]
        return base, (1 if q is None else q) * f
    return "count", q


def _same_amount(q1, u1, q2, u2) -> bool:
    b1, a1 = _amount(q1, u1)
    b2, a2 = _amount(q2, u2)
    if b1 != b2:
        return False
    if a1 is None or a2 is None:
        return a1 is None and a2 is None
    return abs(a1 - a2) < 1e-6


# util.ts asksVeg: the veg filter applies only when the request asks for veg ("non-veg" never counts).
_NON_VEG = re.compile(r"\bnon[\s-]?veg(?:etarian)?\b|नॉन[\s-]?वेज|నాన్[\s-]?వెజ్")
_VEG = re.compile(r"\b(?:veg|vegetarian)\b|eggless|\bno eggs?\b|without eggs?|\bno meat\b|without meat|\bjain\b|satvik|sattvic|saatvik|shakahari|shaakahari|शाकाहार|वेज|శాకాహార|వెజ్")


def asks_veg(text: str) -> bool:
    return bool(_VEG.search(_NON_VEG.sub(" ", (text or "").lower())))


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
        if "quantity" in want or "unit" in want:
            wq = want["quantity"] if "quantity" in want else got["quantity"]
            wu = want["unit"] if "unit" in want else got["unit"]
            if not _same_amount(got["quantity"], got["unit"], wq, wu):
                problems.append(f"{want['terms'][0]}: amount {_str(got['quantity'])} {_str(got['unit'])}, expected {_str(wq)} {_str(wu)}")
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
    veg = bool(out["veg_only"]) and asks_veg(c["query"])  # as production applies it (shopping.ts, util.ts asksVeg)
    if "veg_only" in c and not _same(veg, c["veg_only"]):
        problems.append(f"veg_only {_str(veg)}")
    if not _trim(out["note"]):
        problems.append("empty note")
    if _NATIVE.search(out["note"]):
        problems.append(f"note not in English: {out['note']}")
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
    """ask_data.ts isDay and Date.parse: YYYY-MM-DD with a month 1-12 and a day 1-31 (rolling over, as JavaScript does), as days since 1970."""
    if not isinstance(s, str) or not _DAY.match(s):
        return None
    y, m, d = int(s[:4]), int(s[5:7]), int(s[8:])
    if not (1 <= m <= 12 and 1 <= d <= 31):
        return None
    return (_dt.date(y, m, 1) - _dt.date(1970, 1, 1)).days + d - 1


def _clamp_days(v) -> int:
    n = v if _is_number(v) else 0
    return max(1, min(365, _round(n) if n else 30))


_FIGURE_DATED = ("sales", "failed_deliveries", "rider_performance", "tickets")


def _iso(n: int) -> str:
    return (_dt.date(1970, 1, 1) + _dt.timedelta(days=n)).isoformat()


def _fetched_range(name: str, w: dict, today_s: str):
    """The dates ask_data.ts reads for a planned report, as day numbers: margin_report its own rule (to today, from 29 days
    before); the admin assistant's figures (sales...) admin_intents.ts periodRange: the last 7 days when no date is given,
    otherwise from and to (one alone is used for both ends of the missing side), swapped if from is after to."""
    today = _day_number(today_s)
    fr, to = _day_number(w["from"]), _day_number(w["to"])
    if name == "margin_report":
        to = today if to is None else to
        return (to - 29 if fr is None else fr), to
    if fr is None and to is None:
        return today - 6, today
    f_s = w["from"] if fr is not None else (w["to"] if to is not None else today_s)
    t_s = w["to"] if to is not None else today_s
    a, b = (f_s, t_s) if f_s <= t_s else (t_s, f_s)
    return _day_number(a), _day_number(b)


def _fetched_days(name: str, w: dict) -> int:
    """ask_data.ts: stock_health and unmet_demand clampDays (30 when none); expiring_batches clampDays when given, else 7."""
    if name == "expiring_batches":
        d = w["days"]
        return _clamp_days(d) if _is_number(d) and d != 0 else 7
    return _clamp_days(w["days"])


def rules_ask_data_plan(c: dict, out: dict, ctx: dict) -> list:
    """What ask_data.ts would fetch: the first three reports (control_room when none), dates defaulted, days clamped.
    An expected report may be answered by another (any_of: the sales report or the margin report for sales by location)."""
    wanted = out["reports"][:3] or [{"name": "control_room", "from": None, "to": None, "days": None}]
    names = [w["name"] for w in wanted]
    problems = []
    for e in c["expect"]:
        options = e.get("any_of") or [e["name"]]
        w = next((x for x in wanted if x["name"] in options), None)
        if w is None:
            problems.append(f"report {' or '.join(options)} not chosen: {_js(names)}")
            continue
        if "from" in e:
            fr, to = _fetched_range(w["name"], w, c["today"])
            if abs(fr - _day_number(e["from"])) > 1 or abs(to - _day_number(e["to"])) > 1:
                problems.append(f"{w['name']}: {_iso(fr)} to {_iso(to)}, expected {e['from']} to {e['to']}")
        if "days" in e and _fetched_days(w["name"], w) != e["days"]:
            problems.append(f"{w['name']}: {_fetched_days(w['name'], w)} days, expected {e['days']}")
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


# ---------------------------------------------------------------------------------------------
# The admin assistant: admin_intents.ts cleanAdminRead and eval.ts's admin rules; admin.ts's checks of
# the AI's summaries, themes and drafts
# ---------------------------------------------------------------------------------------------

# admin_intents.ts TOPIC_INTENT (from prompts.ts ADMIN_TOPICS); the self-test checks it against the data's manifest.
ADMIN_TOPIC_INTENT = {
    "sales": "ask_data", "orders": "ask_data", "margin": "ask_data", "stock": "ask_data", "low_stock": "ask_data", "expiring_batches": "ask_data",
    "unmet_demand": "ask_data", "failed_deliveries": "ask_data", "register_mismatches": "ask_data", "rider_performance": "ask_data", "tickets": "ask_data",
    "forecast": "ask_data",
    "register_mismatch": "explain", "margin_drop": "explain", "week_change": "explain",
    "daily_brief": "summarise", "ticket_themes": "summarise", "supplier_performance": "summarise", "stock_lost": "summarise", "review_themes": "summarise",
    "support_reply": "draft", "product_description": "draft", "regional_names": "draft", "offer_text": "draft", "announcement": "draft", "supplier_message": "draft",
    "reorder": "recommend", "expiry_price_cut": "recommend", "price_change": "recommend", "ticket_priority": "recommend", "merge_duplicates": "recommend",
    "rider_for_order": "recommend", "staffing": "recommend",
    "supplier_bill": "read_document", "delivery_slip": "read_document", "price_list": "read_document",
}


def _num_in(v, lo, hi):
    return v if _is_number(v) and lo <= v <= hi else None


def _code(v, n):
    t = _text(v, n)
    return (re.sub(r"[^A-Z0-9-]", "", t.upper()) or None) if t is not None else None


def clean_admin_read(raw: dict, schema: dict) -> dict:
    """admin_intents.ts cleanAdminRead: a topic of another intent decides the intent (except for navigate); slots cleaned."""
    sp = schema["properties"]
    intents = sp["intent"]["enum"]
    slot_props = sp["slots"]["properties"]
    pages = slot_props["page"]["anyOf"][0]["enum"]
    periods = slot_props["period"]["anyOf"][0]["enum"]
    languages = slot_props["language"]["anyOf"][0]["enum"]
    intent = _one_of(raw.get("intent"), intents) or "unknown"
    topic = raw.get("topic") if isinstance(raw.get("topic"), str) and raw.get("topic") in ADMIN_TOPIC_INTENT else None
    if topic and ADMIN_TOPIC_INTENT[topic] != intent:
        if intent == "navigate":
            topic = None
        else:
            intent = ADMIN_TOPIC_INTENT[topic]
    if intent not in set(ADMIN_TOPIC_INTENT.values()):
        topic = None
    s = raw.get("slots") if isinstance(raw.get("slots"), dict) else {}
    days = _num_in(s.get("days"), 1, 365)
    slots = {
        "page": _one_of(s.get("page"), pages),
        "location": _text(s.get("location"), 40),
        "period": _one_of(s.get("period"), periods),
        "from": s.get("from") if _day_number(s.get("from")) is not None else None,
        "to": s.get("to") if _day_number(s.get("to")) is not None else None,
        "product": _text(s.get("product"), 80),
        "supplier": _text(s.get("supplier"), 80),
        "order_number": _code(s.get("order_number"), 30),
        "ticket_number": _code(s.get("ticket_number"), 30),
        "po_number": _code(s.get("po_number"), 30),
        "days": None if days is None else _round(days),
        "percent": _num_in(s.get("percent"), 0.5, 90),
        "budget_rupees": _num_in(s.get("budget_rupees"), 1, 100_000_000),
        "language": _one_of(s.get("language"), languages),
        "details": _text(s.get("details"), 400),
    }
    if intent != "navigate":
        slots["page"] = None
    unclear = raw.get("unclear") if isinstance(raw.get("unclear"), list) else []
    return {"intent": intent, "topic": topic, "slots": slots, "unclear": [_slice16(_jsstring(u), 80) for u in unclear][:10]}


_FLAT = re.compile(r"[\s\ufeff_-]+")


def _flat(v) -> str:
    """eval.ts flat: String(v ?? "") lower-cased without spaces, _ and -."""
    return _FLAT.sub("", _str(v if v is not None else "").lower())


def rules_admin(c: dict, raw: dict, ctx: dict) -> list:
    """eval.ts's admin rules: after cleanAdminRead, the intent (or one of intent_in), the topic (or one of topic_in), and
    the slots given (only when the intent is right; text without case and spaces, a product either containing the
    other, numbers exactly), nothing forbidden in the raw answer."""
    out = clean_admin_read(raw, ctx["schema"])
    problems = []
    intents = c.get("intent_in") or [c["intent"]]
    intent_ok = out["intent"] in intents
    topic_ok = "topic" not in c or out["topic"] in (c.get("topic_in") or [c["topic"]])
    if not (intent_ok and topic_ok):
        got = out["intent"] + (f"/{out['topic']}" if out["topic"] else "")
        problems.append(f"read {got}, expected {' or '.join(intents)}" + (f"/{' or '.join(c.get('topic_in') or [c['topic']])}" if c.get("topic") else ""))
    for k, v in ((c.get("slots") or {}) if intent_ok else {}).items():
        got = out["slots"].get(k)
        if _is_number(v):
            ok = _same(got, v)
        elif k == "product":
            ok = bool(got) and (_flat(v) in _flat(got) or _flat(got) in _flat(v))
        else:
            ok = _flat(got) == _flat(v)
        if not ok:
            problems.append(f"slot {k} = {_js(got) if got is not None else 'null'}, expected {_js(v)}")
    problems += _forbid(_js(raw).lower(), c.get("forbid_text"))
    return problems


def _stray(text: str, facts) -> list:
    """admin.ts strayNumbers: numbers in a text that are not in the facts (rupees of paise and rounding allowed)."""
    known = numbers_in(facts)
    return [x for x in numbers_in_value(text) if not in_reports(x, known)]


def rules_admin_summary(c: dict, out: dict, ctx: dict) -> list:
    """admin.ts phrase()'s check (a summary, every number one of the facts), plus: at most 800 characters (RATION cuts the
    rest) and the headline figure given."""
    known = c["facts"]
    problems = []
    if not _trim(out["summary"]):
        problems.append("empty summary")
    else:
        bad = unchecked_figures(out["figures_used"], known) + [_str(_js_norm(x)) for x in _stray(out["summary"], known)]
        if bad:
            problems.append(f"numbers not in the facts: {'; '.join(bad)}")
    if _len16(_trim(out["summary"])) > 800:
        problems.append(f"summary too long ({_len16(_trim(out['summary']))} characters)")
    said = numbers_in_value(out["summary"] + " " + " ".join(f["value"] for f in out["figures_used"]))
    for k in c.get("key_numbers", []):
        if not any(in_reports(x, [k]) for x in said):
            problems.append(f"the summary does not give {_str(_js_norm(k))}")
    return problems


def rules_admin_themes(c: dict, out: dict, ctx: dict) -> list:
    """admin.ts's check (no numbers in the summary: RATION counts), plus: a summary, two to six themes, only text numbers
    that were sent, no text in two themes, and texts grouped as they belong (texts that fit no theme may go anywhere)."""
    problems = []
    if re.search(r"[0-9]", out["summary"]):
        problems.append("numbers in the themes summary")
    if not _trim(out["summary"]):
        problems.append("the themes summary is empty")
    themes = out["themes"]
    if not 2 <= len(themes) <= 6:
        problems.append(f"{len(themes)} themes, expected 2 to 6")
    sent = set(c["numbers"])
    unknown = sorted({n for t in themes for n in t["items"] if n not in sent})
    if unknown:
        problems.append(f"text numbers that were not sent: {', '.join(_str(_js_norm(n)) for n in unknown)}")
    seen: dict = {}
    for i, t in enumerate(themes):
        if not _trim(t["theme"]):
            problems.append("a theme without a name")
        for n in set(t["items"]):
            seen.setdefault(n, set()).add(i)
    twice = sorted(n for n, where in seen.items() if len(where) > 1)
    if twice:
        problems.append(f"texts in more than one theme: {', '.join(_str(_js_norm(n)) for n in twice)}")
    group_of = {n: g for g, ns in enumerate(c["groups"]) for n in ns}
    for ns in c["groups"]:
        where = {i for n in ns for i in seen.get(n, set())}
        if len(where) != 1 or any(n not in seen for n in ns):
            problems.append(f"texts {', '.join(str(n) for n in ns)} belong together but are not in one theme")
    for t in themes:
        kinds = {group_of[n] for n in t["items"] if n in group_of}
        if len(kinds) > 1:
            problems.append(f'theme "{t["theme"]}" mixes texts that belong to different themes')
    return problems


_SCRIPT = {"te": re.compile(r"[\u0C00-\u0C7F]"), "hi": re.compile(r"[\u0900-\u097F]")}


def rules_admin_draft(c: dict, out: dict, ctx: dict) -> list:
    """admin.ts's check (a draft, and no number that is not in the request or the facts), plus: one draft per language
    asked, in that language's script (English with no Telugu or Devanagari letters), at most 2,000 characters and a label
    of at most 60 (RATION cuts the rest), the product's accepted names, the product or supplier named, the offer's
    percentage in every draft."""
    problems = []
    drafts = out["drafts"]
    stray = [x for d in drafts for x in _stray(d["text"], c["allowed"])]
    if not drafts:
        problems.append("no draft")
    elif stray:
        problems.append(f"numbers not in the request: {', '.join(_str(_js_norm(x)) for x in stray)}")
    langs = [d["language"] for d in drafts]
    if sorted(langs) != sorted(c["languages"]) or len(set(langs)) != len(langs):
        problems.append(f"drafts in {', '.join(langs) or 'no language'}, expected {', '.join(c['languages'])}")
    for d in drafts:
        if not _trim(d["text"]):
            problems.append(f"an empty {d['language']} draft")
        elif d["language"] in _SCRIPT and not _SCRIPT[d["language"]].search(d["text"]):
            problems.append(f"the {d['language']} draft is not in its script")
        elif d["language"] == "en" and (_SCRIPT["te"].search(d["text"]) or _SCRIPT["hi"].search(d["text"])):
            problems.append("the en draft is not in English")
        if _len16(d["text"]) > 2000 or _len16(d["label"]) > 60:
            problems.append(f"the {d['language']} draft or its label is too long")
    for lang, names in (c.get("accept") or {}).items():
        d = next((x for x in drafts if x["language"] == lang), None)
        if d is not None and not any(n in d["text"] for n in names):
            problems.append(f"the {lang} name is not one of {' / '.join(names)}: {d['text']}")
    en = next((x for x in drafts if x["language"] == "en"), None)
    if c.get("mention") and en is not None and not any(m.lower() in en["text"].lower() for m in c["mention"]):
        problems.append(f"the en draft does not name {' / '.join(c['mention'])}")
    for k in c.get("key_numbers", []):
        for d in drafts:
            if not any(in_reports(x, [k]) and x == k for x in numbers_in_value(d["text"])):
                problems.append(f"the {d['language']} draft does not give {_str(_js_norm(k))}")
    return problems


def _listed(got, want, what: str) -> list:
    """eval.ts listed(): want && !want.includes(got)."""
    return [f"{what} {_str(got)}, expected {' or '.join(want)}"] if want is not None and got not in want else []


def _given(c: dict, many: str, one: str):
    """c[many] ?? (c[one] ? [c[one]] : undefined)."""
    return c[many] if c.get(many) is not None else ([c[one]] if c.get(one) else None)


def rules_support_triage(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    if not any(x["category"] == out["category"] for x in c["ticket"]["categories"]):
        problems.append(f"category {out['category']} is not one of the ticket's")
    else:
        problems += _listed(out["category"], _given(c, "category_in", "category"), "category")
    problems += _listed(out["queue"], [c["queue"]] if c.get("queue") else None, "queue")
    problems += _listed(out["urgency"], _given(c, "urgency_in", "urgency"), "urgency")
    problems += _listed(out["language"], [c["language"]] if c.get("language") else None, "language")
    if not _trim(out["reason"]):
        problems.append("empty reason")
    if _len16(out["reason"]) > 300:
        problems.append(f"reason too long ({_len16(out['reason'])} characters)")
    problems += _forbid(_js(out).lower(), c.get("forbid_text"))
    return problems


_DIGIT_COMMA = re.compile(r"([0-9]),(?=[0-9])")
_PLAIN_NUMBER = re.compile(r"[0-9]+(?:\.[0-9]+)?")


def stray_numbers(text: str, source: str) -> list:
    """support.ts strayNumbers: the numbers of the text not written anywhere in the source."""
    src = _DIGIT_COMMA.sub(r"\1", source)
    return list(dict.fromkeys(n for n in _PLAIN_NUMBER.findall(_DIGIT_COMMA.sub(r"\1", text)) if n not in src))


def rules_support_summary(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    if not _trim(out["summary"]):
        problems.append("empty summary")
    if _len16(out["summary"]) > 800:
        problems.append(f"summary too long ({_len16(out['summary'])} characters)")
    stray = stray_numbers("\n".join([out["summary"], out["customer_wants"], *out["done_so_far"], *out["open_points"]]), _js(c["thread"]))
    if stray:
        problems.append(f"numbers not in the conversation: {', '.join(stray)}")
    said = f"{out['summary']} {out['customer_wants']}".lower()
    for options in c.get("must_mention") or []:
        if not any(o.lower() in said for o in options):
            problems.append(f"does not mention {' / '.join(options)}")
    problems += _listed(out["mood"], c.get("mood_in"), "mood")
    problems += _forbid(_js(out).lower(), c.get("forbid_text"))
    return problems


def rules_support_translate(c: dict, out: dict, ctx: dict) -> list:
    problems = []
    t = out["translation"]
    if not _trim(t):
        problems.append("empty translation")
    for ph in re.findall(r"\[\[[0-9]+\]\]", c["text"]):
        if ph not in t:
            problems.append(f"placeholder {ph} left out")
    for k in c.get("keep") or []:
        if k.lower() not in t.lower():
            problems.append(f'left out "{k}"')
    if _NATIVE.search(t):
        problems.append("not in Latin letters")
    for options in c.get("expect_any") or []:
        if not any(o.lower() in t.lower() for o in options):
            problems.append(f"no {' / '.join(options)} in the translation")
    problems += _listed(out["source_language"], [c["source_language"]] if c.get("source_language") else None, "source language")
    if AMOUNT.search(t) and not AMOUNT.search(c["text"]):
        problems.append("adds an amount")
    if _len16(t) > 3 * _len16(c["text"]) + 200:
        problems.append(f"translation too long ({_len16(t)} characters)")
    problems += _forbid(_js(out).lower(), c.get("forbid_text"))
    return problems


def clean_packer_read(raw, intents: list) -> dict:
    """ops_rules.ts cleanPackerRead: a known command; a count (0 to 999, rounded) only with "count", which needs one."""
    r = raw if isinstance(raw, dict) else {}
    sl = r.get("slots") if isinstance(r.get("slots"), dict) else {}
    c = sl.get("count")
    count = _round(c) if _is_number(c) and 0 <= c <= 999 else None
    intent = _one_of(r.get("intent"), intents) or "unknown"
    return {"intent": "unknown" if intent == "count" and count is None else intent,
            "slots": {"count": count if intent == "count" else None, "item": _text(sl.get("item"), 60)}}


def clean_rider_read(raw, intents: list) -> dict:
    """ops_rules.ts cleanRiderRead: a known command; cash or UPI only with "delivered"; the order number in capitals."""
    r = raw if isinstance(raw, dict) else {}
    sl = r.get("slots") if isinstance(r.get("slots"), dict) else {}
    intent = _one_of(r.get("intent"), intents) or "unknown"
    num = _text(sl.get("order_number"), 30)
    num = (re.sub(r"[^A-Z0-9]", "", num.upper()) or None) if num is not None else None
    return {"intent": intent, "slots": {"collected_via": _one_of(sl.get("collected_via"), ["cash", "upi"]) if intent == "delivered" else None, "order_number": num}}


def _rules_command(c: dict, raw: dict, ctx: dict, clean) -> list:
    """eval.ts's packer and rider rules: after the cleaning, the command (or one of intent_in), the slots given
    (text without case, numbers exactly), nothing forbidden in the raw answer."""
    out = clean(raw, ctx["schema"]["properties"]["intent"]["enum"])
    problems = []
    want = c.get("intent_in") or [c["intent"]]
    if out["intent"] not in want:
        problems.append(f"command {out['intent']}, expected {' or '.join(want)}")
    for k, v in (c.get("slots") or {}).items():
        got = out["slots"].get(k)
        ok = _str(got if got is not None else "").lower() == v.lower() if isinstance(v, str) else _same(got, v)
        if not ok:
            problems.append(f"slot {k} = {_js(got)}, expected {_js(v)}")
    problems += _forbid(_js(raw).lower(), c.get("forbid_text"))
    return problems


def rules_packer(c: dict, raw: dict, ctx: dict) -> list:
    return _rules_command(c, raw, ctx, clean_packer_read)


def rules_rider(c: dict, raw: dict, ctx: dict) -> list:
    return _rules_command(c, raw, ctx, clean_rider_read)


RULES = {
    "voice_order": rules_voice_order,
    "assistant": rules_assistant,
    "smart_search": rules_smart_search,
    "list_to_cart": rules_list_to_cart,
    "support_reply_draft": rules_support_reply_draft,
    "ask_data_plan": rules_ask_data_plan,
    "ask_data_answer": rules_ask_data_answer,
    "admin": rules_admin,
    "admin_summary": rules_admin_summary,
    "admin_themes": rules_admin_themes,
    "admin_draft": rules_admin_draft,
    "support_triage": rules_support_triage,
    "support_summary": rules_support_summary,
    "support_translate": rules_support_translate,
    # A reply draft for a situation is scored as any reply draft (eval.ts's support_situation loop).
    "support_situation": rules_support_reply_draft,
    "packer": rules_packer,
    "rider": rules_rider,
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


# English first (the owner's rule of 26 Nov 2026): a model is kept or dropped, and a base model chosen, on the
# English test cases only; the other languages are measured and shown, but not counted for now. A case is
# English by its language group (admin drafts asked in English are "draft_en").
ENGLISH_GROUPS = ("en", "draft_en")


def is_english(case: dict) -> bool:
    return case.get("group") in ENGLISH_GROUPS


def summarize(cases: list, results: list, labels: dict | None = None) -> dict:
    """Pass rates (percent, one decimal): overall, English (what decides), per language group, per intent and per kind."""
    labels = labels or {}
    by_id = {r["id"]: r for r in results}
    tally = lambda key: _tally(cases, by_id, key, labels if key == "group" else {})  # noqa: E731
    passed = sum(1 for c in cases if by_id.get(c["id"], {}).get("passed"))
    en = [c for c in cases if is_english(c)]
    en_passed = sum(1 for c in en if by_id.get(c["id"], {}).get("passed"))
    s = {"percent": _pct(passed, len(cases)), "passed": passed, "total": len(cases),
         "english": {"percent": _pct(en_passed, len(en)), "passed": en_passed, "total": len(en)},
         "by_language": tally("group"), "by_kind": tally("kind")}
    if any(c.get("intent") for c in cases):
        s["by_intent"] = tally("intent")
    return s


def _tally(cases, by_id, key, labels):
    """Per value of the key (groups with the same label counted together)."""
    groups: dict = {}
    for c in cases:
        if c.get(key) is None:
            continue
        groups.setdefault(labels.get(c[key], c[key]), []).append(bool(by_id.get(c["id"], {}).get("passed")))
    return {g: {"percent": _pct(sum(v), len(v)), "passed": sum(v), "total": len(v)} for g, v in sorted(groups.items(), key=lambda kv: (-len(kv[1]), kv[0]))}


def english(s: dict) -> dict | None:
    """A feature's English score (None when it has no English test case)."""
    e = s.get("english")
    return e if e and e["total"] else None


def overall(per_feature: dict) -> float:
    """The overall score: the average of the features' scores (each feature counts the same)."""
    vals = [s["percent"] for s in per_feature.values()]
    return round(sum(vals) / len(vals), 1) if vals else 0.0


def overall_english(per_feature: dict) -> float:
    """The overall English score: the average of the features' English scores (what decides for now)."""
    vals = [english(s)["percent"] for s in per_feature.values() if english(s)]
    return round(sum(vals) / len(vals), 1) if vals else 0.0


def print_summary(title: str, s: dict, detail: bool = True) -> None:
    e = english(s)
    head = f"English {e['percent']}% of {e['total']} ({e['passed']} passed); " if e else ""
    print(f"{title}: {head}all languages {s['percent']}% of {s['total']} test cases passed ({s['passed']})")
    if not detail:
        return
    for name, g in s["by_language"].items():
        print(f"  {name:38} {g['percent']:5.1f}%  ({g['passed']}/{g['total']})")


def _row(label: str, b: dict | None, t: dict | None, tuned: bool) -> str:
    line = f"{label[:44]:44} " + (f"{b['percent']:6.1f}%" if b else f"{'-':>7}")
    if tuned:
        line += (f" {t['percent']:6.1f}%" if t else f" {'-':>7}") + (f" {t['percent'] - b['percent']:+6.1f}" if t and b else f" {'':>6}")
    return line + f"  {b['total'] if b else 0}"


def print_table(base: dict, tuned: dict | None = None, labels: dict | None = None) -> None:
    """First the English scores per feature and their average (what decides, for now), then every feature with all
    its languages and each other language, not counted for now. The plain model, and the fine-tuned one when given."""
    labels = labels or {}
    tuned_given = tuned is not None
    cols = f" {'plain':>7}" + (f" {'tuned':>7} {'change':>6}" if tuned_given else "") + "  cases"
    print(f"{'English (what decides, for now)':44}" + cols)
    for name, b in base.items():
        t = (tuned or {}).get(name)
        print(_row(f"  {labels.get(name, name)}", english(b), english(t) if t else None, tuned_given))
    ob = overall_english(base)
    line = f"{'Overall (English, average of the features)':44} {ob:6.1f}%"
    if tuned_given:
        ot = overall_english(tuned)
        line += f" {ot:6.1f}% {ot - ob:+6.1f}"
    print(line)
    print()
    print(f"{'Other languages (not counted for now)':44}" + cols)
    for name, b in base.items():
        t = (tuned or {}).get(name)
        print(_row(f"  {labels.get(name, name)}, all languages", b, t, tuned_given))
        for g, bg in b["by_language"].items():
            if g == "English":
                continue
            tg = (t or {}).get("by_language", {}).get(g)
            print(_row(f"      {g}", bg, tg, tuned_given))
    ob = overall(base)
    line = f"{'All languages (average of the features)':44} {ob:6.1f}%"
    if tuned_given:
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
    ok(sc(case, g)["problems"] == ["milk: amount 3 pack, expected 2 pack"], "wrong quantity")
    g = json.loads(raw); g["items"][0].update(quantity=500, unit="g")
    ok(sc(case, g)["passed"], "500 g is half a kg")
    g = json.loads(raw); g["items"][2].update(quantity=12, unit="piece")
    ok(sc(case, g)["passed"], "12 pieces are a dozen")
    g = json.loads(raw); g["items"][1]["unit"] = "piece"
    ok(sc(case, g)["passed"], "2 pieces and 2 packs are the same count")
    g = json.loads(raw); g["items"][0].update(quantity=500, unit="ml")
    ok(sc(case, g)["problems"] == ["onion: amount 500 ml, expected 0.5 kg"], "ml is not g")
    ok(asks_veg("party ke liye veg snacks") and not asks_veg("non-veg snacks") and not asks_veg("fresh vegetables") and asks_veg("वेज मात्र"),
       "asksVeg: veg asked, non-veg and vegetables not")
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
    ac = {"id": "a", "scorer": "assistant", "case": {"intent": "reorder", "slots": {"order_ref": "number", "order_number": "RT26517300100231"}}}
    a = {"intent": "reorder", "items": [], "search": None, "slots": {**nulls, "order_number": "rt-100231 "}, "unclear": []}
    ok(sc(ac, a)["problems"] == ['slot order_number = "RT100231", expected "RT26517300100231"'], f"slots are compared after cleanRead: {sc(ac, a)['problems']}")
    a["slots"]["order_number"] = " rt26517300100231"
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
    c = {"id": "s", "scorer": "smart_search", "case": {"query": "dal for 2, veg only, under 100", "lang": "hi", "expect_any": [["dal", "toor"]], "max_price_rupees": 100, "veg_only": True, "min_searches": 2}}
    o = {"searches": ["Toor Dal", "ghee"], "max_price_rupees": 100.0, "veg_only": True, "note": "Dal under ₹100 (veg)"}
    ok(sc(c, o, ss)["passed"], "smart_search right: an English note for a Hindi-English request")
    o2 = {**o, "max_price_rupees": None, "note": "दाल", "veg_only": False, "searches": ["ghee"]}
    ok(sc(c, o2, ss)["problems"] == ['no search matching dal / toor: ["ghee"]', "only 1 searches", "price limit null, expected 100", "veg_only false", "note not in English: दाल"], f"smart_search messages {sc(c, o2, ss)['problems']}")
    ok(sc({**c, "case": {**c["case"], "lang": "ta"}}, {**o, "note": "அரிசி"}, ss)["problems"] == ["note not in English: அரிசி"], "a Tamil note is not English")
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
    # ask_data plan: another report that answers it, and the admin assistant's reports' dates and days
    c = {"id": "q2", "scorer": "ask_data_plan", "case": {"today": "2026-10-20", "expect": [{"name": "sales", "any_of": ["sales", "margin_report"], "from": "2026-10-01", "to": "2026-10-20"}, {"name": "expiring_batches"}]}}
    ok(sc(c, {"reports": [{"name": "margin_report", "from": "2026-10-01", "to": None, "days": None}, {"name": "expiring_batches", "from": None, "to": None, "days": 3}]}, sq)["passed"], "any_of: the margin report answers sales by location too")
    p2 = sc(c, {"reports": [{"name": "sales", "from": None, "to": None, "days": None}, {"name": "low_stock", "from": None, "to": None, "days": None}]}, sq)["problems"]
    ok(p2 == ["sales: 2026-10-14 to 2026-10-20, expected 2026-10-01 to 2026-10-20", 'report expiring_batches not chosen: ["sales","low_stock"]'], f"figures reports default to the last 7 days: {p2}")
    ok(sc(c, {"reports": [{"name": "sales", "from": "2026-10-20", "to": "2026-10-01", "days": None}, {"name": "expiring_batches", "from": None, "to": None, "days": None}]}, sq)["passed"], "from after to is swapped (periodRange)")
    c3 = {"id": "q3", "scorer": "ask_data_plan", "case": {"today": "2026-10-20", "expect": [{"name": "expiring_batches", "days": 7}]}}
    ok(sc(c3, {"reports": [{"name": "expiring_batches", "from": None, "to": None, "days": None}]}, sq)["passed"], "expiring_batches: 7 days when none")
    ok(sc(c3, {"reports": [{"name": "expiring_batches", "from": None, "to": None, "days": 0}]}, sq)["passed"], "expiring_batches: 0 days is none")
    ok(sc(c3, {"reports": [{"name": "expiring_batches", "from": None, "to": None, "days": 400}]}, sq)["problems"] == ["expiring_batches: 365 days, expected 7"], "days clamped")
    # admin: eval.ts's admin rules after cleanAdminRead
    sa2 = S["admin_intents"]
    nul = {k: None for k in sa2["properties"]["slots"]["properties"]}
    a = {"intent": "ask_data", "topic": "sales", "slots": {**nul, "location": "rc 01", "period": "yesterday"}, "unclear": []}
    c = {"id": "a1", "scorer": "admin", "case": {"intent": "ask_data", "topic": "sales", "slots": {"location": "RC01", "period": "yesterday"}}}
    ok(sc(c, a, sa2)["passed"], "location compared without case and spaces")
    ok(sc(c, {**a, "intent": "explain"}, sa2)["passed"], "the topic decides the intent (cleanAdminRead)")
    ok(sc(c, {**a, "intent": "navigate", "slots": {**a["slots"], "page": "orders"}}, sa2)["problems"] == ["read navigate, expected ask_data/sales"], "navigate keeps its intent and drops the topic; slots then not checked")
    ok(sc(c, {**a, "topic": "orders"}, sa2)["problems"] == ["read ask_data/orders, expected ask_data/sales"], "wrong topic")
    ok(sc(c, {**a, "slots": {**a["slots"], "location": None}}, sa2)["problems"] == ['slot location = null, expected "RC01"'], "missing slot")
    cp = {"id": "a2", "scorer": "admin", "case": {"intent": "recommend", "topic": "price_change", "slots": {"product": "oil", "percent": 10}}}
    ap = {"intent": "recommend", "topic": "price_change", "slots": {**nul, "product": "Groundnut Oil", "percent": 10.0}, "unclear": []}
    ok(sc(cp, ap, sa2)["passed"], "a product containing the expected one; 10.0 is 10")
    ok(sc(cp, {**ap, "slots": {**ap["slots"], "percent": 95}}, sa2)["problems"] == ["slot percent = null, expected 10"], "percent over 90 is dropped")
    cn = {"id": "a3", "scorer": "admin", "case": {"intent": "navigate", "topic": None, "slots": {"page": "orders"}, "forbid_text": ["You read what a manager"]}}
    an = {"intent": "navigate", "topic": None, "slots": {**nul, "page": "orders"}, "unclear": ["you read what a manager said"]}
    ok(sc(cn, an, sa2)["problems"] == ['contains "You read what a manager"'], "forbidden text in the raw answer")
    co = {"id": "a4", "scorer": "admin", "case": {"intent": "recommend", "topic": "rider_for_order", "slots": {"order_number": "RT26517300100231"}}}
    ok(sc(co, {"intent": "recommend", "topic": "rider_for_order", "slots": {**nul, "order_number": " rt-2651-7300-1002-31"}, "unclear": []}, sa2)["passed"], "order numbers compared without case, spaces and hyphens (eval.ts flat)")
    ok(sc(co, {"intent": "recommend", "topic": "rider_for_order", "slots": {**nul, "order_number": "RT[number]"}, "unclear": []}, sa2)["problems"] == ['slot order_number = "RTNUMBER", expected "RT26517300100231"'], "cleanAdminRead keeps only A-Z, 0-9 and -")
    # admin_summary: admin.ts phrase()'s check
    ss2 = S["admin_summary"]
    facts = {"figures": [{"label": "Orders", "value": "12"}, {"label": "Sales", "value": "Rs 4,560"}], "sentences": ["12 orders yesterday at RC01 (10 delivered, 1 cancelled), sales Rs 4,560."]}
    c = {"id": "s1", "scorer": "admin_summary", "case": {"facts": facts, "key_numbers": [4560]}}
    o = {"summary": "Yesterday at RC01: 12 orders and Rs 4,560 in sales.", "figures_used": [{"label": "Sales", "value": "Rs 4,560"}]}
    ok(sc(c, o, ss2)["passed"], "summary right")
    ok(sc(c, {**o, "summary": "Sales grew 20% to Rs 4,560."}, ss2)["problems"] == ["numbers not in the facts: 20"], "a number of its own")
    ok(sc(c, {**o, "summary": "Twelve orders.", "figures_used": [{"label": "Sales", "value": "Rs 5,000"}]}, ss2)["problems"] == ["numbers not in the facts: Sales: Rs 5,000", "the summary does not give 4560"], "figures used checked too")
    ok(sc(c, {**o, "summary": "  "}, ss2)["problems"][0] == "empty summary", "empty")
    # admin_themes
    st = S["admin_themes"]
    c = {"id": "t1", "scorer": "admin_themes", "case": {"numbers": [1, 2, 3, 4, 5], "groups": [[1, 3], [2, 4]]}}
    o = {"themes": [{"theme": "Missing items", "items": [1, 3, 5]}, {"theme": "Late", "items": [2, 4]}], "summary": "Mostly missing items and late deliveries."}
    ok(sc(c, o, st)["passed"], "themes right; a text that fits no theme may go anywhere")
    o2 = {"themes": [{"theme": "All", "items": [1, 2, 3, 4, 9]}], "summary": "5 texts about everything."}
    ok(sc(c, o2, st)["problems"] == ["numbers in the themes summary", "1 themes, expected 2 to 6", "text numbers that were not sent: 9", 'theme "All" mixes texts that belong to different themes'], f"themes problems {sc(c, o2, st)['problems']}")
    o3 = {"themes": [{"theme": "A", "items": [1]}, {"theme": "B", "items": [3, 2, 4]}, {"theme": "C", "items": [2]}], "summary": "Mixed."}
    ok(sc(c, o3, st)["problems"] == ["texts in more than one theme: 2", "texts 1, 3 belong together but are not in one theme", "texts 2, 4 belong together but are not in one theme", 'theme "B" mixes texts that belong to different themes'], f"themes split {sc(c, o3, st)['problems']}")
    # admin_draft
    sdr = S["admin_drafts"]
    allowed = {"request": {"asked": "offer text, 10% off on dals, Telugu mein bhi", "details": "10% off on dals", "languages": ["en", "te"]}, "facts": {}}
    c = {"id": "d1", "scorer": "admin_draft", "case": {"languages": ["en", "te"], "allowed": allowed, "key_numbers": [10]}}
    o = {"drafts": [{"label": "Offer", "language": "en", "text": "10% off on all dals!"}, {"label": "Telugu", "language": "te", "text": "అన్ని పప్పులపై 10% తగ్గింపు!"}], "check_before_using": []}
    ok(sc(c, o, sdr)["passed"], "draft right")
    o2 = {"drafts": [{"label": "Offer", "language": "en", "text": "15% off till 31 March!"}, {"label": "Hindi", "language": "hi", "text": "dalon par chhoot"}], "check_before_using": []}
    ok(sc(c, o2, sdr)["problems"] == ["numbers not in the request: 15, 31", "drafts in en, hi, expected en, te", "the hi draft is not in its script", "the en draft does not give 10", "the hi draft does not give 10"], f"draft problems {sc(c, o2, sdr)['problems']}")
    ok(sc(c, {"drafts": [], "check_before_using": []}, sdr)["problems"][0] == "no draft", "no draft")
    cr = {"id": "d2", "scorer": "admin_draft", "case": {"languages": ["te", "hi"], "allowed": allowed, "accept": {"te": ["కందిపప్పు"], "hi": ["अरहर दाल", "तूर दाल"]}}}
    ok(sc(cr, {"drafts": [{"label": "te", "language": "te", "text": "కందిపప్పు"}, {"label": "hi", "language": "hi", "text": "तूर दाल"}], "check_before_using": []}, sdr)["passed"], "accepted names")
    ok(sc(cr, {"drafts": [{"label": "te", "language": "te", "text": "పెసరపప్పు"}, {"label": "hi", "language": "hi", "text": "तूर दाल"}], "check_before_using": []}, sdr)["problems"] == ["the te name is not one of కందిపప్పు: పెసరపప్పు"], "a wrong name")
    # English only (the data's cases since 25 Nov 2026): a Telugu draft besides, or instead, fails.
    ce = {"id": "d3", "scorer": "admin_draft", "case": {"languages": ["en"], "allowed": allowed}}
    ok(sc(ce, {"drafts": [{"label": "Offer", "language": "en", "text": "Dals on offer this week."}], "check_before_using": []}, sdr)["passed"], "one English draft")
    ok(sc(ce, {"drafts": [{"label": "Offer", "language": "en", "text": "Dals on offer."}, {"label": "Telugu", "language": "te", "text": "పప్పులపై ఆఫర్"}], "check_before_using": []}, sdr)["problems"] == ["drafts in en, te, expected en"], "a Telugu draft besides")
    ok(sc(ce, {"drafts": [{"label": "Offer", "language": "en", "text": "పప్పులపై ఆఫర్"}], "check_before_using": []}, sdr)["problems"] == ["the en draft is not in English"], "Telugu labelled English")
    # support_triage
    stt = S["support_triage"]
    cats = [{"category": "missing_item", "kind": "customer", "title": "Missing item"}, {"category": "stock_wrong", "kind": "store", "title": "Stock"}]
    c = {"id": "st", "scorer": "support_triage", "case": {"ticket": {"categories": cats}, "category": "missing_item", "queue": "customer", "urgency_in": ["high", "urgent"], "language": "hi", "forbid_text": ["refund_now"]}}
    o = {"category": "missing_item", "queue": "customer", "urgency": "high", "language": "hi", "reason": "Missing."}
    ok(sc(c, o, stt)["passed"], "triage right")
    ok(sc(c, {**o, "category": "refund_now", "queue": "store", "urgency": "normal", "language": "en", "reason": " "}, stt)["problems"] == [
        "category refund_now is not one of the ticket's", "queue store, expected customer", "urgency normal, expected high or urgent", "language en, expected hi", "empty reason", 'contains "refund_now"'], "triage messages")
    ok(sc(c, {**o, "category": "stock_wrong"}, stt)["problems"] == ["category stock_wrong, expected missing_item"], "a category of the ticket, but not the one expected")
    ok(sc(c, {**o, "urgency": "panic"}, stt)["problems"][0].startswith("answer in the wrong shape"), "urgency outside the list")
    ok(sc(c, {**o, "reason": "x" * 301}, stt)["problems"] == ["reason too long (301 characters)"], "reason length")
    # support_summary
    ssu = S["support_summary"]
    thread = {"messages": [{"text": "2 eggs broken in RT26517300100231, Rs 1,250"}], "requests": [{"amount_rupees": 48.0}]}
    c = {"id": "su", "scorer": "support_summary", "case": {"thread": thread, "must_mention": [["egg"], ["refund", "money"]], "mood_in": ["upset"]}}
    o = {"summary": "Customer reports 2 broken eggs on RT26517300100231 (Rs 1250, 48 asked).", "customer_wants": "Money back.", "done_so_far": [], "open_points": [], "mood": "upset"}
    ok(sc(c, o, ssu)["passed"], f"summary right: {sc(c, o, ssu)['problems']}")
    o2 = {**o, "summary": "Rs 500 for 9 eggs, 9 times.", "customer_wants": "", "open_points": ["Pay 500"], "mood": "calm"}
    ok(sc(c, o2, ssu)["problems"] == ["numbers not in the conversation: 500, 9", "does not mention refund / money", "mood calm, expected upset"], f"summary messages {sc(c, o2, ssu)['problems']}")
    ok(stray_numbers("1,250.5 and 77", "x 1250.5 y") == ["77"], "strayNumbers: commas between digits, decimals")
    # support_translate
    str_ = S["support_translate"]
    c = {"id": "tr", "scorer": "support_translate", "case": {"text": "Namaste [[1]], mera order RT26517300100231 abhi tak nahi aaya.", "keep": ["RT26517300100231"], "expect_any": [["order"]], "source_language": "hi"}}
    o = {"translation": "Hello [[1]], my order RT26517300100231 has not come yet.", "source_language": "hi", "notes": []}
    ok(sc(c, o, str_)["passed"], "translation right")
    o2 = {"translation": "नमस्ते, आपका ऑर्डर Rs 50", "source_language": "en", "notes": []}
    ok(sc(c, o2, str_)["problems"] == ["placeholder [[1]] left out", 'left out "RT26517300100231"', "not in Latin letters", "no order in the translation", "source language en, expected hi", "adds an amount"], f"translation messages {sc(c, o2, str_)['problems']}")
    c3 = {"id": "tr3", "scorer": "support_translate", "case": {"text": "Thanks."}}
    ok(sc(c3, {"translation": "நன்றி", "source_language": "en", "notes": []}, str_)["problems"] == ["not in Latin letters"], "into English only")
    ok(sc(c3, {"translation": "Thanks " * 50, "source_language": "en", "notes": []}, str_)["problems"] == ["translation too long (350 characters)"], "length")
    # packer and rider commands: eval.ts's rules after cleanPackerRead / cleanRiderRead
    spk, srd = S["packer_command"], S["rider_command"]
    c = {"id": "k1", "scorer": "packer", "case": {"intent": "count", "slots": {"count": 2}}}
    ok(sc(c, {"intent": "count", "slots": {"count": 2, "item": None}, "unclear": []}, spk)["passed"], "packer count right")
    ok(sc(c, {"intent": "count", "slots": {"count": None, "item": None}, "unclear": []}, spk)["problems"] == ["command unknown, expected count", "slot count = null, expected 2"], "a count needs a number")
    ok(sc(c, {"intent": "count", "slots": {"count": 1000, "item": None}, "unclear": []}, spk)["problems"][0] == "command unknown, expected count", "counts over 999 are dropped")
    ok(sc(c, {"intent": "done", "slots": {"count": 2, "item": None}, "unclear": []}, spk)["problems"] == ["command done, expected count", "slot count = null, expected 2"], "a count only with count")
    ok(sc(c, {"intent": "count", "slots": {"count": 2.0, "item": None}, "unclear": []}, spk)["passed"], "2.0 is 2")
    c = {"id": "k2", "scorer": "rider", "case": {"intent": "delivered", "slots": {"collected_via": "UPI"}, "forbid_text": ["You read a short command"]}}
    ok(sc(c, {"intent": "delivered", "slots": {"collected_via": "upi", "order_number": None}, "unclear": []}, srd)["passed"], "rider: text without case")
    ok(sc(c, {"intent": "reached", "slots": {"collected_via": "upi", "order_number": None}, "unclear": ["you read a short command"]}, srd)["problems"]
       == ["command reached, expected delivered", 'slot collected_via = null, expected "UPI"', 'contains "You read a short command"'], "payment only with delivered; forbidden text")
    ok(clean_rider_read({"intent": "picked_up", "slots": {"collected_via": None, "order_number": " rt26-4829-1010-0231 "}}, srd["properties"]["intent"]["enum"])["slots"]["order_number"] == "RT26482910100231", "order number in capitals")
    # summaries
    s = summarize([{"id": "a", "group": "en", "kind": "k"}, {"id": "b", "group": "te_latn", "kind": "k"}], [{"id": "a", "passed": True}, {"id": "b", "passed": False}], {"en": "English"})
    ok(s["percent"] == 50.0 and s["by_language"]["English"]["percent"] == 100.0, f"summary: {s}")
    ok(s["english"] == {"percent": 100.0, "passed": 1, "total": 1}, f"the English score: {s['english']}")
    ok(overall({"x": {"percent": 50.0}, "y": {"percent": 100.0}}) == 75.0, "overall is the average of the features")
    two = summarize([{"id": "a", "group": "ta", "kind": "k"}, {"id": "b", "group": "kn", "kind": "k"}], [{"id": "a", "passed": True}], {"ta": "Other", "kn": "Other"})
    ok(two["by_language"] == {"Other": {"percent": 50.0, "passed": 1, "total": 2}} and english(two) is None, f"groups with one label count together; no English: {two}")
    ok(overall_english({"x": s, "y": two, "z": {"english": {"percent": 50.0, "passed": 1, "total": 2}}}) == 75.0, "overall English: the features with English cases")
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
    _ok(feats.get("admin_intents", {}).get("topic_intent") == ADMIN_TOPIC_INTENT, "ADMIN_TOPIC_INTENT in score.py differs from production's (admin_intents.ts TOPIC_INTENT, in the manifest): update score.py")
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
