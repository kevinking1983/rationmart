"""python -m ai.measure: scores a model on the features' test cases, records every wrong answer, and
carries on after a stop without asking again."""

import json
import tempfile
import unittest
from pathlib import Path

from ai import measure as M


class Fake:
    """Right answers (the generated cases carry them) for every second case; '{}' otherwise."""

    def __init__(self, stop_after=None):
        self.calls, self.stop_after = 0, stop_after
        self.gold = {}
        for job in M.CUSTOMER_JOBS:
            for c in M.cases_for(job, None):
                if c.get("answer") is not None:
                    self.gold[c["messages"][1]["content"]] = c["answer"]

    def chat(self, model, messages, schema, max_tokens):
        self.calls += 1
        if self.stop_after and self.calls > self.stop_after:
            raise KeyboardInterrupt
        gold = self.gold.get(messages[1]["content"])
        ok = gold is not None and self.calls % 2 == 0
        return {"content": json.dumps(gold, ensure_ascii=False) if ok else "{}", "cut_off": False, "eval_count": 10, "eval_seconds": 0.1, "total_seconds": 1.5}


class Measure(unittest.TestCase):
    def test_scores_records_and_carries_on(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "m.json"
            with self.assertRaises(KeyboardInterrupt):
                M.run("qwen3.5:4b", M.CUSTOMER_JOBS, 12, Fake(stop_after=15), out, quiet=True)
            saved = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(len(saved["jobs"]["assistant"]["results"]), 12)  # saved before the stop
            f = Fake()
            s = M.run("qwen3.5:4b", M.CUSTOMER_JOBS, 12, f, out, quiet=True)
            self.assertEqual(f.calls, 24)  # only the cases not asked yet
            for job in M.CUSTOMER_JOBS:
                self.assertEqual(s[job]["total"], 12)
                self.assertLess(s[job]["percent"], 100)
                self.assertEqual(s[job]["seconds_per_answer"], 1.5)
            self.assertIn("English", s["assistant"]["by_language"])
            wrong = [r for r in json.loads(out.read_text(encoding="utf-8"))["jobs"]["assistant"]["results"] if not r["passed"]]
            self.assertTrue(wrong and all(r["said"] and r["problems"] and r["language"] for r in wrong))
            # Another model or --fresh starts over.
            f2 = Fake()
            M.run("qwen3.5:4b", ["smart_search"], 5, f2, out, fresh=True, quiet=True)
            self.assertEqual(f2.calls, 5)

    def test_wrong_explains_the_failures(self):
        import contextlib
        import io

        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "m.json"
            M.run("qwen3.5:4b", M.CUSTOMER_JOBS, 8, Fake(), out, quiet=True)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                self.assertEqual(M.wrong(out, "English", 2), 0)
            text = buf.getvalue()
            self.assertIn("Shopping assistant (voice ordering):", text)
            self.assertIn("answer in the wrong shape", text)
            self.assertIn("said:", text)
            self.assertNotIn("\n    Atta", text)  # a typed list stays on one line
        self.assertEqual(M.kind("intent help, expected add_items"), "read as help instead of add_items")
        self.assertEqual(M.kind("tomato: amount 2 kg, expected 1 kg"), "wrong amount")
        self.assertEqual(M.wrong(Path(tempfile.mkdtemp()) / "none.json", "English", 2), 2)

    def test_rescore_uses_todays_rules(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "m.json"
            M.run("qwen3.5:4b", ["assistant"], 3, Fake(), out, quiet=True)
            state = json.loads(out.read_text(encoding="utf-8"))
            case = M.cases_for("assistant", 1)[0]  # "add 1 tomato and 1 aloo"
            ans = {"intent": "add_items", "items": [{"as_said": "1 tomato", "quantity": 1, "unit": "piece", "search_terms": ["tomato"]},
                                                    {"as_said": "1 aloo", "quantity": 1, "unit": "piece", "search_terms": ["potato"]}],
                   "search": None, "slots": {k: None for k in json.loads((M.FT / "data" / "manifest.json").read_text(encoding="utf-8"))["features"]["assistant"]["schema"]["properties"]["slots"]["properties"]},
                   "unclear": []}
            row = next(r for r in state["jobs"]["assistant"]["results"] if r["id"] == case["id"])
            row.update(passed=False, answer=ans, problems=["tomato: unit piece, expected null"], said=case["case"]["text"], language="English")
            out.write_text(json.dumps(state), encoding="utf-8")
            before = sum(r["passed"] for r in state["jobs"]["assistant"]["results"])
            s = M.rescore("qwen3.5:4b", ["assistant"], out)
            self.assertEqual(s["assistant"]["passed"], before + 1)  # 1 piece is the count asked for
            self.assertTrue(next(r for r in json.loads(out.read_text(encoding="utf-8"))["jobs"]["assistant"]["results"] if r["id"] == case["id"])["passed"])

    def test_keeps_earlier_results_by_case_id_and_asks_only_new_cases(self):
        """A file saved before the targeted cases were added (no case keys): only the new cases are asked."""
        seed = json.loads((M.FT / "data" / "manifest.json").read_text(encoding="utf-8"))["seed"]
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "m.json"
            jobs, earlier, new = {}, 0, 0
            for job in M.CUSTOMER_JOBS:
                cases = M.cases_for(job, None)
                old = [c for c in cases if c.get("source") not in ("focus", "mistakes")]
                earlier += len(old)
                new += len(cases) - len(old)
                jobs[job] = {"results": [{"id": c["id"], "passed": i % 3 == 0} for i, c in enumerate(old)], "seconds": [2.0] * len(old)}
            self.assertGreater(new, 0)
            out.write_text(json.dumps({"model": "qwen3.5:4b", "data": seed, "jobs": jobs}), encoding="utf-8")
            f = Fake()
            s = M.run("qwen3.5:4b", M.CUSTOMER_JOBS, None, f, out, quiet=True)
            self.assertEqual(f.calls, new)  # the owner's earlier answers are kept
            for job in M.CUSTOMER_JOBS:
                # The English cases apart: earlier, targeted (26 Nov 2026) and from the mistakes (27 Nov 2026).
                self.assertEqual(sum(p["total"] for p in s[job]["parts"].values()), s[job]["english"]["total"])
                self.assertEqual(set(s[job]["parts"]), {"earlier", "targeted", "mistakes"})
                kept = [r for r in json.loads(out.read_text(encoding="utf-8"))["jobs"][job]["results"] if r["id"].startswith(f"{job}-test-")]
                self.assertTrue(kept and not any("key" in r for r in kept))
            # Run again: nothing to ask.
            f2 = Fake()
            M.run("qwen3.5:4b", M.CUSTOMER_JOBS, None, f2, out, quiet=True)
            self.assertEqual(f2.calls, 0)
            # A case whose request changed is asked again; another seed drops only the results saved without a key.
            state = json.loads(out.read_text(encoding="utf-8"))
            row = next(r for r in state["jobs"]["smart_search"]["results"] if r.get("key"))
            row["key"] = "changed"
            state["data"] = seed + 1
            out.write_text(json.dumps(state), encoding="utf-8")
            f3 = Fake()
            M.run("qwen3.5:4b", ["smart_search"], None, f3, out, quiet=True)
            no_key = len([c for c in M.cases_for("smart_search", None) if c.get("source") not in ("focus", "mistakes")])
            self.assertEqual(f3.calls, no_key + 1)

    def test_english_decides_the_table(self):
        """The first table and its Overall line are English; the other languages follow, not counted for now."""
        import contextlib
        import io

        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "m.json"
            s = M.run("qwen3.5:4b", M.CUSTOMER_JOBS, None, Fake(), out, quiet=True)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                M.show("qwen3.5:4b", s, out)
            text = buf.getvalue()
        first, rest = text.split("Other languages (not counted for now)")
        self.assertIn("English (what decides, for now)", first)
        score = M.load_score()
        overall = next(x for x in first.splitlines() if x.startswith("Overall (English, average of the features)"))
        self.assertEqual(overall.split()[-1], f"{score.overall_english(s):.1f}%")
        self.assertNotIn("Hindi", first)
        self.assertIn("Hindi-English", rest)
        self.assertIn("All languages (average of the features)", rest)
        for job in M.CUSTOMER_JOBS:
            en = [c for c in M.cases_for(job, None) if c["group"] == "en"]
            self.assertEqual(s[job]["english"]["total"], len(en))

    def test_the_round_from_the_mistakes_is_english_and_kept(self):
        """The 27 Nov 2026 round: English test cases with their own ids, kept in frozen/ like the earlier ones."""
        want = {"assistant": 34, "smart_search": 10, "list_to_cart": 18}
        for job in M.CUSTOMER_JOBS:
            new = [c for c in M.cases_for(job, None) if c.get("source") == "mistakes"]
            self.assertEqual(len(new), want[job])
            self.assertTrue(all(c["group"] == "en" and c["id"].startswith(f"{job}-mistakes-") for c in new))
            frozen = {json.loads(x)["id"] for x in (M.FT / "frozen" / f"{job}.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()}
            self.assertTrue({c["id"] for c in M.cases_for(job, None) if c.get("source") != "eval"} <= frozen)

    def test_default_is_the_customer_app(self):
        self.assertEqual(M.CUSTOMER_JOBS, ["assistant", "smart_search", "list_to_cart"])
        with self.assertRaises(SystemExit):
            M.run("x", ["no_such_feature"], 1, Fake(), Path(tempfile.mkdtemp()) / "m.json", quiet=True)


if __name__ == "__main__":
    unittest.main()
