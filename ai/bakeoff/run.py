"""The base-model bake-off: fine-tune each candidate with the kit's data on the PC, measure every job
the way production serves it, and report the smallest model that reaches each job's target.

    python3 -m ai.bakeoff.run plan                          the candidates, what each needs, rough hours
    python3 -m ai.bakeoff.run tune [--until 04:30]          fine-tune the next candidates (Ollama stopped: it holds the GPU)
    python3 -m ai.bakeoff.run install-plan                  lines for bakeoff.ps1 to install the new files in Ollama
    python3 -m ai.bakeoff.run measure [--until 07:00] [--limit 60] [--ollama URL]
    python3 -m ai.bakeoff.run report                        ~/ration-ai/bakeoff/report.md and report.json
    (--only NAME for one candidate; ai/bakeoff/bakeoff.ps1 runs a whole night from Windows)

Fine-tuning: ai/finetune/local/run.sh (the kit's notebook) with the candidate's model and the PC's
settings, its own work folder and output name (bakeoff-<name>); the notebook keeps its own checkpoints,
so a stopped candidate carries on. Measuring: every test case of every job (ai/finetune/data/<job>/
test.jsonl, eval.ts's cases included) through Ollama with the job's JSON shape, scored by
ai/finetune/score.py, with the seconds per answer, tokens per second and memory as cost. English decides
(the owner's rule of 26 Nov 2026): each job's winner is picked on its English test cases (select.py); the
score over all languages is kept and shown beside it, not counted for now. Each job's
result is saved as it ends (and every 10 answers), so a stopped measurement carries on too.

The report recommends; the owner sets the models on the AI feature cards.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from ai.bakeoff import select as SEL
from ai.common import tables as T
from ai.workshop.runner import Job, Runner, Step, deadline_at

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
FT = REPO / "ai" / "finetune"


def load_score():
    spec = importlib.util.spec_from_file_location("ration_finetune_score", FT / "score.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_chat_format():
    """The kit's chat formats (ai/finetune/chat_format.py): which models the notebook can fine-tune."""
    spec = importlib.util.spec_from_file_location("ration_finetune_chat_format", FT / "chat_format.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_candidates(path: Path | None = None) -> dict:
    return json.loads((path or HERE / "candidates.json").read_text(encoding="utf-8"))


def load_jobs(path: Path | None = None) -> dict:
    return json.loads((path or HERE / "jobs.json").read_text(encoding="utf-8"))


def test_cases(data_dir: Path, job: str, limit: int | None) -> list[dict]:
    """eval.ts's cases first, then the generated ones (as the notebook's TEST_LIMIT takes them)."""
    rows = [json.loads(x) for x in (data_dir / job / "test.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    rows = [r for r in rows if r.get("source") == "eval"] + [r for r in rows if r.get("source") != "eval"]
    return rows[:limit] if limit else rows


def subprocess_exec(cmd: list, env: dict, log_path: Path) -> int:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "a", encoding="utf-8") as log:
        return subprocess.run(cmd, env={**os.environ, **env}, stdout=log, stderr=subprocess.STDOUT).returncode


class BakeOff:
    def __init__(self, home: Path | None = None, data_dir: Path | None = None, candidates: dict | None = None, jobs: dict | None = None,
                 execute=subprocess_exec, ollama_factory=None, gguf_dir: Path | None = None, ft_home: Path | None = None, quiet: bool = False):
        self.home = Path(home) if home else T.ai_home()
        self.root = self.home / "bakeoff"
        self.data_dir = Path(data_dir) if data_dir else FT / "data"
        self.cand = candidates or load_candidates()
        self.jobs = jobs or load_jobs()
        self.execute = execute
        self.ollama_factory = ollama_factory
        self.gguf_dir = Path(gguf_dir) if gguf_dir else Path(os.environ.get("RATION_GGUF_DIR", "/mnt/d/ollama-models/bakeoff"))
        self.ft_home = Path(ft_home) if ft_home else Path.home() / "ration-ft" / "bakeoff"
        self.runner = Runner(self.home, quiet=quiet)
        self.manifest = json.loads((self.data_dir / "manifest.json").read_text(encoding="utf-8"))

    def candidates(self, only: str | None = None, include_all: bool = False) -> list[dict]:
        out = [c for c in self.cand["candidates"] if (include_all or c.get("pc", True))]
        return [c for c in out if not only or c["name"] == only]

    # ------------------------------------------------------------------------------------------
    # Fine-tuning
    # ------------------------------------------------------------------------------------------
    def settings_for(self, c: dict) -> dict:
        extra = {"CHAT_FORMAT": c["chat_format"]} if c.get("chat_format") else {}
        return {**self.cand.get("pc_settings", {}), **c.get("settings", {}), "MODEL_ID": c["hf_model"], "OUTPUT_NAME": f"bakeoff-{c['name']}", **extra}

    def chat_format(self, c: dict) -> str | None:
        """The chat format the kit trains this candidate in (chosen by its model, as the notebook does), or None."""
        try:
            return load_chat_format().pick(c["hf_model"], c.get("chat_format") or "auto")["name"]
        except ValueError:
            return None

    def tune_job(self, c: dict) -> Job:
        def fine_tune(ctx):
            if not c.get("tune"):
                return {"skipped": "measured untuned: " + c.get("why", "")}
            fmt = self.chat_format(c)
            if fmt is None:
                # Training in another model's format would teach it a prompt it never sees in use: measured plain instead.
                return {"skipped": f"measured untuned: the kit has no chat format for {c['hf_model']} (ai/finetune/chat_format.py)"}
            work = self.ft_home / c["name"] / "ration_finetune"
            env = {"RATION_FT_SETTINGS": json.dumps(self.settings_for(c)), "RATION_FT_WORK": str(work), "RATION_GGUF_DIR": str(self.gguf_dir)}
            log = self.root / "logs" / f"tune-{c['name']}.log"
            code = self.execute(["bash", str(FT / "local" / "run.sh")], env, log)
            if code != 0:
                raise RuntimeError(f"the fine-tuning run stopped with an error (log: {log}); run tune again to carry on")
            comp = T.read_json(work / "comparison.json") or {}
            gguf = self.gguf_dir / f"bakeoff-{c['name']}-q4_k_m.gguf"
            return {"gguf": str(gguf) if gguf.exists() else None, "decision": comp.get("decision"), "chat_format": fmt,
                    "plain_overall": (comp.get("decision") or {}).get("overall_base"), "tuned_overall": (comp.get("decision") or {}).get("overall_tuned")}

        return Job(f"bakeoff-tune-{c['name']}", [Step("fine_tune", fine_tune)], {"settings": self.settings_for(c), "tune": bool(c.get("tune"))})

    def tune_result(self, c: dict) -> dict | None:
        st = self.runner.state(self.tune_job(c))
        done = st["done"].get("fine_tune")
        return done["result"] if done else None

    def tune(self, deadline=None, only: str | None = None) -> dict:
        out = {}
        for c in self.candidates(only):
            if deadline and deadline():
                out[c["name"]] = "left for the next night"
                continue
            res = self.runner.run(self.tune_job(c), deadline)
            out[c["name"]] = res["status"]
            if res["status"] == "failed":
                break  # the GPU run failed: do not start the next model on top of it
        return out

    def install_plan(self) -> list[str]:
        """name, the file's Windows path, the base model, the name to install as (tab separated)."""
        lines = []
        for c in self.candidates():
            r = self.tune_result(c)
            if r and r.get("gguf"):
                p = r["gguf"]
                if p.startswith("/mnt/") and len(p) > 6:
                    p = p[5].upper() + ":\\" + p[7:].replace("/", "\\")
                lines.append("\t".join([c["name"], p, c["ollama_base"], f"bakeoff-{c['name']}"]))
            elif r is not None or not c.get("tune"):
                lines.append("\t".join([c["name"], "", c["ollama_base"], c["ollama_base"]]))
        return lines

    # ------------------------------------------------------------------------------------------
    # Measuring
    # ------------------------------------------------------------------------------------------
    def model_name(self, c: dict) -> str | None:
        r = self.tune_result(c)
        if c.get("tune") and r is None:
            return None  # waits for its fine-tune
        return f"bakeoff-{c['name']}" if r and r.get("gguf") else c["ollama_base"]

    def measure_job(self, c: dict, model: str, limit: int | None, ollama) -> Job:
        score = load_score()
        feats = self.manifest["features"]

        def one(job):
            def run(ctx):
                cases = test_cases(self.data_dir, job, limit)
                schema = feats[job]["schema"]
                saved = ctx.saved
                results = saved.get("results", [])
                timing = saved.get("timing", [])
                for case in cases[len(results):]:
                    if ctx.should_stop():
                        return ctx.pause()
                    a = ollama.chat(model, case["messages"][:2], schema, int(feats[job].get("max_tokens", 1200)))
                    r = score.score_answer(case, a["content"], schema, a["cut_off"])
                    results.append({"id": case["id"], "passed": bool(r["passed"]), "eval": case.get("source") == "eval", "english": score.is_english(case)})
                    timing.append([a["total_seconds"], a["eval_count"], a["eval_seconds"]])
                    if len(results) % 10 == 0:
                        ctx.save({"results": results, "timing": timing})
                n = len(results)
                ev = [r for r in results if r["eval"]]
                # English decides the winner, for now (select.py); the score over all languages is kept beside it.
                en = [r for r in results if r.get("english")]
                toks = sum(t[1] for t in timing)
                secs = sum(t[2] for t in timing)
                return {"percent": round(100 * sum(r["passed"] for r in results) / n, 1) if n else 0.0, "passed": sum(r["passed"] for r in results), "total": n,
                        "english_percent": round(100 * sum(r["passed"] for r in en) / len(en), 1) if en else None,
                        "english_passed": sum(r["passed"] for r in en), "english_total": len(en),
                        "eval_percent": round(100 * sum(r["passed"] for r in ev) / len(ev), 1) if ev else None, "eval_total": len(ev),
                        "sec_per_case": round(sum(t[0] for t in timing) / n, 2) if n else None, "tokens_per_s": round(toks / secs, 1) if secs else None}

            return run

        def memory(ctx):
            return ollama.memory(model)

        steps = [Step(f"job:{j}", one(j)) for j in self.jobs["jobs"] if j in feats] + [Step("memory", memory)]
        return Job(f"bakeoff-measure-{c['name']}", steps, {"model": model, "limit": limit, "data": self.manifest.get("seed")})

    def measure(self, deadline=None, only: str | None = None, limit: int | None = None, ollama=None) -> dict:
        out = {}
        for c in self.candidates(only):
            model = self.model_name(c)
            if model is None:
                out[c["name"]] = "waits for its fine-tune"
                continue
            if deadline and deadline():
                out[c["name"]] = "left for the next night"
                continue
            ol = ollama or (self.ollama_factory() if self.ollama_factory else None)
            if ol is None:
                from ai.bakeoff.ollama import Ollama

                ol = Ollama()
            if hasattr(ol, "models") and model not in ol.models() and f"{model}:latest" not in ol.models():
                out[c["name"]] = f"{model} is not in Ollama: run bakeoff.ps1 (it installs and pulls), or ollama pull {model}"
                continue
            res = self.runner.run(self.measure_job(c, model, limit, ol), deadline)
            out[c["name"]] = res["status"]
        return out

    # ------------------------------------------------------------------------------------------
    # Report
    # ------------------------------------------------------------------------------------------
    def results(self, limit: int | None = None) -> dict:
        out = {}
        for c in self.cand["candidates"]:
            model = self.model_name(c) if c.get("pc", True) else None
            if model is None:
                continue
            st = T.read_json(self.home / "jobs" / f"bakeoff-measure-{c['name']}" / "state.json")
            if not st:
                continue
            done = {k: v["result"] for k, v in st["done"].items()}
            jobs = {k.split(":", 1)[1]: v for k, v in done.items() if k.startswith("job:")}
            if not jobs:
                continue
            secs = [v["sec_per_case"] for v in jobs.values() if v.get("sec_per_case") is not None]
            tps = [v["tokens_per_s"] for v in jobs.values() if v.get("tokens_per_s")]
            tune = self.tune_result(c) or {}
            out[c["name"]] = {"model": st["settings"]["model"], "jobs": jobs, "memory_gb": (done.get("memory") or {}).get("memory_gb"),
                              "gpu_gb": (done.get("memory") or {}).get("gpu_gb"), "sec_per_case": round(sum(secs) / len(secs), 2) if secs else None,
                              "tokens_per_s": round(sum(tps) / len(tps), 1) if tps else None,
                              "note": ("fine-tuned" if tune.get("gguf") else ("plain (fine-tuning did not beat it)" if tune.get("decision") else "plain"))
                              + ("" if len(jobs) == len(self.jobs["jobs"]) else f"; {len(jobs)} of {len(self.jobs['jobs'])} jobs measured so far")}
        return out

    def report(self) -> dict:
        res = self.results()
        sel = SEL.select(res, self.cand["candidates"], self.jobs)
        T.write_json(self.root / "report.json", {"made_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "selection": sel, "results": res})
        md = SEL.to_markdown(sel, self.cand["candidates"], res)
        (self.root / "report.md").parent.mkdir(parents=True, exist_ok=True)
        (self.root / "report.md").write_text(md, encoding="utf-8")
        return {"selection": sel, "markdown": md}

    def plan(self) -> str:
        lines = ["Candidate               fine-tune  measure as             rough hours on the PC"]
        for c in self.cand["candidates"]:
            if not c.get("pc", True):
                lines.append(f"{c['label']:24} -          not on the PC          {c.get('why', '')}")
                continue
            s = self.settings_for(c)
            tune_h = (s.get("MAX_TRAINING_MINUTES", 300) / 60 + 1.5) if c.get("tune") else 0
            measure_h = 1 + 0.15 * c.get("params_b", 4)
            done = self.tune_result(c)
            state = "done" if done else ("yes" if c.get("tune") else "no")
            lines.append(f"{c['label']:24} {state:10} {(self.model_name(c) or 'after tuning'):22} {tune_h + measure_h:.0f}")
        return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m ai.bakeoff.run", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["plan", "tune", "install-plan", "measure", "report"])
    ap.add_argument("--until")
    ap.add_argument("--only")
    ap.add_argument("--limit", type=int, help="test cases per job (eval.ts's first); all when left out")
    ap.add_argument("--ollama", help="Ollama's address; 'auto' tries this machine, then the Windows host from WSL")
    ap.add_argument("--home")
    a = ap.parse_args(argv)
    b = BakeOff(Path(a.home) if a.home else None)
    if a.command == "plan":
        print(b.plan())
    elif a.command == "tune":
        print(json.dumps(b.tune(deadline_at(a.until), a.only), indent=1))
    elif a.command == "install-plan":
        print("\n".join(b.install_plan()))
    elif a.command == "measure":
        from ai.bakeoff.ollama import Ollama

        print(json.dumps(b.measure(deadline_at(a.until), a.only, a.limit, Ollama(a.ollama)), indent=1))
    else:
        r = b.report()
        print(r["markdown"])
        print(f"Saved: {b.root / 'report.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
