"""The base-model bake-off with tiny fakes (no GPU, no Ollama, no downloads): the selection logic
with made-up scores, and a whole run (fine-tune, measure, report) that stops and carries on."""

from __future__ import annotations

import json
import random
import shutil
import unittest
from pathlib import Path

from ai.bakeoff import run as R
from ai.bakeoff import select as S
from ai.tests.fixtures import tmpdir
from ai.workshop.runner import Runner

FT_DATA = Path(__file__).resolve().parents[1] / "finetune" / "data"
CANDS = [
    {"name": "tiny", "label": "Tiny 0.8B", "params_b": 0.8},
    {"name": "small", "label": "Small 2B", "params_b": 2},
    {"name": "mid", "label": "Mid 4B", "params_b": 4},
    {"name": "big", "label": "Big 9B", "params_b": 9},
]
JOBS = {"default_target": 98.0, "jobs": {"triage": {}, "drafts": {}, "rider": {"target": 99.0}}}


def res(scores: dict, mem=None, sec=None) -> dict:
    return {"jobs": {j: {"percent": p, "passed": 0, "total": 100} for j, p in scores.items()}, "memory_gb": mem, "sec_per_case": sec}


class Selection(unittest.TestCase):
    def test_smallest_model_reaching_each_target(self):
        results = {
            "tiny": res({"triage": 98.5, "drafts": 80.0, "rider": 98.9}, 1.0, 0.3),
            "small": res({"triage": 99.0, "drafts": 92.0, "rider": 99.2}, 2.0, 0.5),
            "mid": res({"triage": 99.5, "drafts": 98.2, "rider": 99.5}, 3.5, 0.9),
            "big": res({"triage": 99.9, "drafts": 99.0, "rider": 99.9}, 6.5, 2.0),
        }
        sel = S.select(results, CANDS, JOBS)
        self.assertEqual(sel["per_job"]["triage"]["winner"], "tiny")
        self.assertEqual(sel["per_job"]["rider"]["winner"], "small")  # tiny misses 99
        self.assertEqual(sel["per_job"]["drafts"]["winner"], "mid")
        self.assertEqual(sel["one_model"], {"model": "mid", "status": "meets every target", "targets_met": 3, "jobs": 3})

    def test_no_model_reaches_a_target(self):
        results = {"tiny": res({"triage": 90, "drafts": 70, "rider": 95}), "big": res({"triage": 97, "drafts": 96, "rider": 97.5})}
        sel = S.select(results, CANDS, JOBS)
        r = sel["per_job"]["drafts"]
        self.assertEqual((r["winner"], r["status"], r["gap"]), ("big", "below target", 2.0))
        self.assertEqual(sel["one_model"]["status"], "no model meets every target")
        self.assertEqual(sel["one_model"]["model"], "big")

    def test_same_size_cheaper_memory_then_speed_wins(self):
        cands = [{"name": "a", "label": "A", "params_b": 4}, {"name": "b", "label": "B", "params_b": 4}]
        results = {"a": res({"triage": 99}, 5.0, 1.0), "b": res({"triage": 99}, 4.0, 2.0)}
        self.assertEqual(S.select(results, cands, {"jobs": {"triage": {}}})["per_job"]["triage"]["winner"], "b")
        results = {"a": res({"triage": 99}, 4.0, 1.0), "b": res({"triage": 99}, 4.0, 2.0)}
        self.assertEqual(S.select(results, cands, {"jobs": {"triage": {}}})["per_job"]["triage"]["winner"], "a")

    def test_english_decides(self):
        """The owner's rule of 26 Nov 2026: a job's winner is picked on its English test cases; all languages are shown, not counted."""
        def en(scores_en, scores_all):
            return {"jobs": {j: {"percent": scores_all[j], "english_percent": p, "passed": 0, "total": 100} for j, p in scores_en.items()}}
        results = {"tiny": en({"triage": 99.0}, {"triage": 80.0}), "small": en({"triage": 97.0}, {"triage": 99.5})}
        sel = S.select(results, CANDS, {"jobs": {"triage": {}}})
        r = sel["per_job"]["triage"]
        self.assertEqual((r["winner"], r["percent"], r["all_languages"]), ("tiny", 99.0, 80.0))
        self.assertEqual(r["scores"], {"tiny": 99.0, "small": 97.0})
        md = S.to_markdown(sel, CANDS, results)
        self.assertIn("| triage | 98.0% | Tiny 0.8B | 99.0% | 80.0% |", md)
        self.assertIn("not counted", md)
        # A job with no English test case counts with all its cases.
        self.assertEqual(S.score_of({"percent": 91.0, "english_percent": None}), 91.0)

    def test_unmeasured_jobs_and_candidates(self):
        sel = S.select({"tiny": res({"triage": 99})}, CANDS, JOBS)
        self.assertEqual(sel["per_job"]["drafts"]["status"], "not measured")
        md = S.to_markdown(sel, CANDS, {"tiny": res({"triage": 99})})
        self.assertIn("Tiny 0.8B", md)

    def test_real_config_files_are_consistent(self):
        cands = R.load_candidates()
        jobs = R.load_jobs()
        manifest = json.loads((FT_DATA / "manifest.json").read_text())
        self.assertEqual(set(jobs["jobs"]), set(manifest["features"]))  # every kit feature is a bake-off job
        names = [c["name"] for c in cands["candidates"]]
        self.assertEqual(len(names), len(set(names)))
        for label in ("Qwen3.5-0.8B", "Qwen3.5-2B", "Qwen3.5-4B", "Qwen3.5-9B", "Gemma 4 E4B", "Qwen3.6-27B"):
            self.assertIn(label, [c["label"] for c in cands["candidates"]])
        four = next(c for c in cands["candidates"] if c["name"] == "qwen3.5-4b")
        self.assertEqual(four["hf_model"], "unsloth/Qwen3.5-4B")  # the notebook's own MODEL_ID
        # Every candidate the PC fine-tunes has a chat format in the kit; Gemma 4 E4B is fine-tuned in Gemma's.
        b = R.BakeOff(tmpdir("bakeoff-formats"), candidates=cands, quiet=True)
        for c in cands["candidates"]:
            if c.get("tune"):
                self.assertIsNotNone(b.chat_format(c), c["name"])
        gemma = next(c for c in cands["candidates"] if c["name"] == "gemma4-e4b")
        self.assertTrue(gemma["tune"])
        self.assertEqual(b.chat_format(gemma), "gemma")
        self.assertEqual(b.chat_format(four), "qwen")


class FakeOllama:
    """Answers with the right answer at each model's planted accuracy; counts time and memory."""

    def __init__(self, accuracy: dict, installed: set):
        self.accuracy, self.installed, self.calls = accuracy, installed, 0
        self.rng = random.Random(1)
        self._gold = {}

    def models(self):
        return self.installed

    def chat(self, model, messages, schema, max_tokens):
        self.calls += 1
        gold = self._gold[messages[1]["content"]]
        ok = self.rng.random() < self.accuracy[model]
        return {"content": json.dumps(gold, ensure_ascii=False) if ok else "{}", "cut_off": False, "eval_count": 40, "eval_seconds": 0.4, "total_seconds": 0.5}

    def memory(self, model):
        return {"memory_gb": {"bakeoff-tiny": 1.0, "bakeoff-mid": 3.0, "big:plain": 7.0}.get(model), "gpu_gb": 1.0}


def tiny_data(root: Path) -> tuple[Path, dict]:
    """Two real kit jobs, 12 generated test cases each (with their right answers), and their manifest."""
    manifest = json.loads((FT_DATA / "manifest.json").read_text())
    gold = {}
    for job in ("support_triage", "rider_command"):
        rows = [json.loads(x) for x in (FT_DATA / job / "test.jsonl").read_text().splitlines() if x.strip()]
        rows = [r for r in rows if r.get("answer") is not None][:12]
        (root / job).mkdir(parents=True)
        (root / job / "test.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
        for r in rows:
            gold[r["messages"][1]["content"]] = r["answer"]
    (root / "manifest.json").write_text(json.dumps({"seed": manifest["seed"], "features": {k: manifest["features"][k] for k in ("support_triage", "rider_command")}}))
    return root, gold


class WholeRun(unittest.TestCase):
    def setUp(self):
        self.home = tmpdir("bakeoff")
        self.data, self.gold = tiny_data(tmpdir("bakeoff-data"))
        self.gguf = tmpdir("bakeoff-gguf")
        self.cands = {"pc_settings": {"LOAD_IN_4BIT": True}, "candidates": [
            {"name": "tiny", "label": "Tiny 0.8B", "params_b": 0.8, "hf_model": "x/Qwen-tiny", "ollama_base": "tiny:plain", "tune": True, "pc": True},
            {"name": "mid", "label": "Mid 4B", "params_b": 4, "hf_model": "x/Qwen-mid", "ollama_base": "mid:plain", "tune": True, "pc": True},
            {"name": "big", "label": "Big 27B", "params_b": 27, "hf_model": "x/Qwen-big", "ollama_base": "big:plain", "tune": False, "pc": True},
            {"name": "moe", "label": "MoE", "params_b": 35, "hf_model": "x/moe", "ollama_base": "moe:plain", "tune": False, "pc": False},
        ]}
        self.jobs = {"default_target": 90.0, "jobs": {"support_triage": {}, "rider_command": {}}}
        self.commands = []

    def fake_exec(self, cmd, env, log):
        """Stands in for local/run.sh: writes the notebook's comparison and, for 'tiny' and 'mid', a model file."""
        self.commands.append((cmd, json.loads(env["RATION_FT_SETTINGS"])))
        work = Path(env["RATION_FT_WORK"])
        work.mkdir(parents=True, exist_ok=True)
        name = json.loads(env["RATION_FT_SETTINGS"])["OUTPUT_NAME"]
        (work / "comparison.json").write_text(json.dumps({"decision": {"export": True, "overall_base": 80.0, "overall_tuned": 90.0}}))
        (Path(env["RATION_GGUF_DIR"]) / f"{name}-q4_k_m.gguf").write_text("gguf")
        return 0

    def bake(self):
        return R.BakeOff(self.home, self.data, self.cands, self.jobs, execute=self.fake_exec, gguf_dir=self.gguf, ft_home=self.home / "ft", quiet=True)

    def test_tune_measure_report(self):
        b = self.bake()
        self.assertEqual(b.model_name(self.cands["candidates"][0]), None)  # waits for its fine-tune
        out = b.tune()
        self.assertEqual(out, {"tiny": "done", "mid": "done", "big": "done"})
        self.assertEqual([c[1]["MODEL_ID"] for c in self.commands], ["x/Qwen-tiny", "x/Qwen-mid"])  # big is measured untuned; moe is not on the PC
        self.assertEqual(self.commands[0][1]["OUTPUT_NAME"], "bakeoff-tiny")
        self.assertTrue(self.commands[0][1]["LOAD_IN_4BIT"])
        plan = b.install_plan()
        self.assertEqual([p.split("\t")[3] for p in plan], ["bakeoff-tiny", "bakeoff-mid", "big:plain"])
        fake = FakeOllama({"bakeoff-tiny": 0.6, "bakeoff-mid": 1.0, "big:plain": 1.0}, {"bakeoff-tiny", "bakeoff-mid", "big:plain"})
        fake._gold = self.gold
        self.assertEqual(b.measure(ollama=fake), {"tiny": "done", "mid": "done", "big": "done"})
        rep = b.report()
        sel = rep["selection"]
        # mid reaches 90 % on both jobs and is smaller than big; tiny (60 %) does not.
        self.assertEqual(sel["per_job"]["support_triage"]["winner"], "mid")
        self.assertEqual(sel["one_model"]["model"], "mid")
        res = json.loads((self.home / "bakeoff" / "report.json").read_text())["results"]
        self.assertEqual(res["mid"]["jobs"]["support_triage"]["total"], 12)
        # Each job's English cases are counted apart (what the selection uses).
        en_cases = sum(1 for x in (self.data / "support_triage" / "test.jsonl").read_text().splitlines() if json.loads(x)["group"] == "en")
        self.assertEqual(res["mid"]["jobs"]["support_triage"]["english_total"], en_cases)
        self.assertEqual(res["mid"]["jobs"]["support_triage"]["english_percent"], 100.0)
        self.assertEqual(res["mid"]["memory_gb"], 3.0)
        self.assertEqual(res["mid"]["tokens_per_s"], 100.0)
        self.assertTrue((self.home / "bakeoff" / "report.md").exists())

    def test_gemma_is_fine_tuned_in_its_own_format_and_an_unknown_model_is_measured_plain(self):
        self.cands["candidates"] = [
            {"name": "gem", "label": "Gem 4B", "params_b": 4, "hf_model": "unsloth/gemma-4-E4B-it", "ollama_base": "gem:plain", "tune": True, "pc": True},
            {"name": "odd", "label": "Odd 3B", "params_b": 3, "hf_model": "x/odd-3b", "ollama_base": "odd:plain", "tune": True, "pc": True},
            {"name": "forced", "label": "Forced 3B", "params_b": 3, "hf_model": "x/odd-3b-chat", "ollama_base": "forced:plain", "tune": True, "pc": True, "chat_format": "qwen"},
        ]
        b = self.bake()
        self.assertEqual(b.tune(), {"gem": "done", "odd": "done", "forced": "done"})
        # The notebook gets Gemma's MODEL_ID (it picks Gemma's format from it); the unknown model is not run;
        # a candidate that names its format passes it on.
        self.assertEqual([c[1]["MODEL_ID"] for c in self.commands], ["unsloth/gemma-4-E4B-it", "x/odd-3b-chat"])
        self.assertNotIn("CHAT_FORMAT", self.commands[0][1])
        self.assertEqual(self.commands[1][1]["CHAT_FORMAT"], "qwen")
        self.assertEqual(b.tune_result(self.cands["candidates"][0])["chat_format"], "gemma")
        self.assertIn("no chat format", b.tune_result(self.cands["candidates"][1])["skipped"])
        self.assertEqual([p.split("\t")[3] for p in b.install_plan()], ["bakeoff-gem", "odd:plain", "bakeoff-forced"])
        self.assertEqual(b.model_name(self.cands["candidates"][1]), "odd:plain")

    def test_a_stopped_measurement_carries_on_without_asking_twice(self):
        b = self.bake()
        b.tune(only="mid")
        fake = FakeOllama({"bakeoff-mid": 1.0}, {"bakeoff-mid"})
        fake._gold = self.gold
        ticks = {"n": 0}

        def deadline():
            ticks["n"] += 1
            return ticks["n"] > 8

        self.assertEqual(b.measure(deadline, only="mid", ollama=fake), {"mid": "paused"})
        asked = fake.calls
        self.assertGreater(asked, 0)
        self.assertEqual(b.measure(None, only="mid", ollama=fake), {"mid": "done"})
        # 24 cases in all: those answered before the stop (saved every 10) are not asked again.
        self.assertLessEqual(fake.calls, 24 + (asked % 10))
        self.assertEqual(sum(v["total"] for v in b.results()["mid"]["jobs"].values()), 24)

    def test_a_failed_fine_tune_stops_the_queue_and_retries_next_night(self):
        b = self.bake()
        b.execute = lambda cmd, env, log: 1
        self.assertEqual(b.tune(), {"tiny": "failed"})
        b.execute = self.fake_exec
        self.assertEqual(b.tune(), {"tiny": "done", "mid": "done", "big": "done"})

    def test_a_missing_model_in_ollama_is_reported_not_measured(self):
        b = self.bake()
        b.tune()
        fake = FakeOllama({}, set())
        out = b.measure(ollama=fake)
        self.assertIn("not in Ollama", out["tiny"])
        self.assertEqual(fake.calls, 0)

    def test_scores_with_the_kits_score_py(self):
        sc = R.load_score()
        cases = R.test_cases(self.data, "support_triage", None)
        schema = json.loads((self.data / "manifest.json").read_text())["features"]["support_triage"]["schema"]
        self.assertTrue(sc.score_answer(cases[0], json.dumps(cases[0]["answer"]), schema)["passed"])
        self.assertFalse(sc.score_answer(cases[0], "{}", schema)["passed"])

    def tearDown(self):
        shutil.rmtree(self.home, ignore_errors=True)


class Plan(unittest.TestCase):
    def test_plan_lists_every_candidate(self):
        b = R.BakeOff(tmpdir("bakeoff-plan"), quiet=True)
        text = b.plan()
        for c in b.cand["candidates"]:
            self.assertIn(c["label"], text)
        self.assertIn("not on the PC", text)
        self.assertEqual(Runner(tmpdir("x"), quiet=True).home.name, "x")


if __name__ == "__main__":
    unittest.main()
