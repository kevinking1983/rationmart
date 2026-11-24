"""Champion and challenger: a challenger replaces the champion only when it is better on BOTH the
planted-truth score and the backtest score (by at least the margins), and passes the guard.

Scores are 0 to 100, higher is better:
  truth_score     how well the model recovers the twin's planted truths for its task (ai/twin/truths.py)
  backtest_score  how well it forecast held-back periods (100 x (1 - WAPE) for demand)
A task with no planted truth (truth_score None for both) is decided on the backtest alone. A model
with no backtest is never promoted. The decision only changes which version serves forecasts and
recommendations; people still decide every recommendation (CLAUDE.md).
"""

from __future__ import annotations

MARGINS = {"truth": 1.0, "backtest": 0.1}


def decide(champion: dict | None, challenger: dict, margins: dict | None = None) -> dict:
    m = {**MARGINS, **(margins or {})}
    ch = challenger.get("metrics", {})
    reasons = []
    if ch.get("backtest_score") is None:
        return {"replace": False, "challenger": challenger.get("version"), "champion": champion and champion.get("version"),
                "reasons": ["the challenger has no backtest score"]}
    if ch.get("guard_failed"):
        return {"replace": False, "challenger": challenger.get("version"), "champion": champion and champion.get("version"),
                "reasons": [f"the challenger failed a guard: {ch['guard_failed']}"]}
    if champion is None:
        return {"replace": True, "challenger": challenger.get("version"), "champion": None, "reasons": ["no champion yet"]}
    cm = champion.get("metrics", {})
    ok = True
    for key, label in (("truth_score", "truth"), ("backtest_score", "backtest")):
        a, b = cm.get(key), ch.get(key)
        if a is None and b is None:
            reasons.append(f"{label}: no score for either (not used)")
            continue
        if b is None:
            ok = False
            reasons.append(f"{label}: the challenger has none, the champion {a}")
            continue
        if a is None:
            reasons.append(f"{label}: the champion has none, the challenger {b}")
            continue
        better = b >= a + m[label]
        ok &= better
        reasons.append(f"{label}: {b:.2f} vs {a:.2f} ({'better' if better else 'not better'} by the margin {m[label]})")
    return {"replace": bool(ok), "challenger": challenger.get("version"), "champion": champion.get("version"), "reasons": reasons}


def promote(registry, task: str, challenger: dict, margins: dict | None = None) -> dict:
    """Decides, records the decision, and makes the challenger the champion when it wins."""
    decision = decide(registry.champion(task), challenger, margins)
    registry.log_decision(task, decision)
    if decision["replace"]:
        registry.set_champion(task, challenger["version"], decision)
    return decision
