"""Builds ai/finetune/ration_assistant_finetune.ipynb: one Colab notebook with RATION's data and
scoring rules inside it (the repository is private, so nothing is downloaded from it).

  python3 ai/finetune/build_notebook.py           build the notebook from data/ and score.py
  python3 ai/finetune/build_notebook.py --check   check the notebook: valid JSON, every code cell
                                                  compiles, the data inside matches data/, and the
                                                  cells that need no GPU run here (data, scoring,
                                                  prompt format)

Run node ai/finetune/make_data.mjs first when the data should change. Plain Python 3, no packages.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import json
import os
import sys
import tempfile
import textwrap
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
NOTEBOOK = HERE / "ration_assistant_finetune.ipynb"
DATA_FILES = ["train.jsonl", "test.jsonl", "manifest.json"]


def md(text: str) -> tuple[str, str, dict]:
    return ("markdown", textwrap.dedent(text).strip("\n"), {})


def code(text: str, blob: bool = False, **meta) -> tuple[str, str, dict]:
    src = textwrap.dedent(text).strip("\n")
    return ("code", src.replace("@@BLOB@@", data_blob()) if blob else src, meta)


def data_blob() -> str:
    files = {name: (DATA / name).read_text(encoding="utf-8") for name in DATA_FILES}
    raw = json.dumps(files, ensure_ascii=False, sort_keys=True).encode("utf-8")
    b64 = base64.b64encode(gzip.compress(raw, 9, mtime=0)).decode("ascii")
    return "\n".join(b64[i : i + 4000] for i in range(0, len(b64), 4000))


def cells() -> list[tuple[str, str, dict]]:
    score_src = (HERE / "score.py").read_text(encoding="utf-8")
    manifest = json.loads((DATA / "manifest.json").read_text(encoding="utf-8"))
    n_train, n_test = manifest["counts"]["train"], manifest["counts"]["test"]
    return [
        md(f"""
        # RATION shopping assistant: fine-tune the local model for voice ordering

        This notebook teaches **Qwen 3.5 4B** (the model your PC runs in Ollama as `qwen3.5:4b`) to read
        spoken grocery orders the way RATION's voice ordering asks: English, Hindi-English and
        Telugu-English in Latin letters, and Hindi and Telugu in their own scripts.

        **How to use it:** Runtime → Change runtime type → **T4 GPU** → Save. Then **Runtime → Run all**.
        When it asks, allow Google Drive (it keeps your progress if Colab disconnects). Keep this tab open.

        What happens, in order:
        1. It measures the plain model on {n_test} test orders, with the same settings as RATION's server
           (temperature 0, no thinking, the answer forced into RATION's JSON shape), and scores them with the
           same rules as `ai-assist/eval.ts`.
        2. If the plain model already scores **95% or more**, it stops: no fine-tuning needed.
        3. Otherwise it fine-tunes the model (LoRA) on up to {n_train} example orders, about 1 to 2 hours on a free T4.
        4. It measures the fine-tuned model on the same test orders.
        5. Only if the fine-tuned model scores better, it makes one file, `ration-assistant-q4_k_m.gguf`
           (about 2.7 GB), offers it as a download and copies it to your Google Drive.

        The data contains no personal details: the orders are made up from RATION's product words.
        The fine-tuned model still only suggests: customers see what it understood and confirm it, as before.
        """),
        md("""
        ## 1. Settings
        Change only these, if at all. The defaults suit a free T4.
        """),
        code(
            """
            MODEL_ID = "unsloth/Qwen3.5-4B"    # Qwen 3.5 4B (the model behind Ollama's qwen3.5:4b), as Unsloth trains it
            GOOD_ENOUGH_PERCENT = 95.0          # the plain model at or above this score: no fine-tuning needed
            EPOCHS = 1                          # passes over the training examples (1 or 2)
            TRAIN_EXAMPLES = "auto"             # "auto": 1500 on a free T4 (it trains slowly there), all on faster GPUs; or a number
            MAX_TRAINING_MINUTES = 120          # training stops after this long and keeps what it learned
            LOAD_IN_4BIT = False                # Unsloth advises 16-bit LoRA for Qwen 3.5; True only if the GPU runs out of memory
            LORA_RANK = 16
            LEARNING_RATE = 2e-4
            MAX_LENGTH = 1024                   # tokens per training example (prompt + answer); longer ones are left out
            EVAL_BATCH = 8                      # test orders answered at once
            TEST_LIMIT = None                   # e.g. 40 for a quick trial run; None = all test orders
            SAVE_TO_DRIVE = True                # keep measurements, training progress and the file in Google Drive
            DRIVE_FOLDER = "/content/drive/MyDrive/ration_finetune"
            OUTPUT_NAME = "ration-assistant"    # the file is called ration-assistant-q4_k_m.gguf
            FINE_TUNE_ANYWAY = False            # True: fine-tune even when the plain model is good enough (testing)
            """,
            tags=["no-gpu"],
        ),
        md("## 2. Check the GPU"),
        code(
            """
            import shutil, subprocess
            _smi = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True) if shutil.which("nvidia-smi") else None
            if not _smi or _smi.returncode != 0 or not _smi.stdout.strip():
                raise RuntimeError("This Colab session has no GPU. In the menu: Runtime > Change runtime type > T4 GPU > Save, then Runtime > Run all.")
            GPU_NAME = _smi.stdout.strip().splitlines()[0]
            print("GPU:", GPU_NAME)
            """
        ),
        md("""
        ## 3. Install Unsloth (5 to 10 minutes)
        Versions are pinned to ones that support Qwen 3.5 (Unsloth 2026.10.11, transformers 5.2.0, TRL 0.22.2,
        as in Unsloth's own Qwen 3.5 notebooks), plus `lm-format-enforcer`, which keeps answers in RATION's
        JSON shape the way Ollama's `format` does on your server.
        """),
        code(
            """
            import os, importlib.util
            !pip install --upgrade -qqq uv
            if importlib.util.find_spec("torch") is None or "COLAB_" in "".join(os.environ.keys()):
                try:
                    import numpy, PIL; _numpy = f"numpy=={numpy.__version__}"; _pil = f"pillow=={PIL.__version__}"
                except Exception:
                    _numpy, _pil = "numpy", "pillow"
                !uv pip install -qqq "torch==2.8.0" "triton>=3.3.0" {_numpy} {_pil} torchvision "torchaudio==2.8.0" bitsandbytes xformers==0.0.32.post2 "unsloth_zoo[base]==2026.10.11" "unsloth[base]==2026.10.11"
                !uv pip install -qqq --no-deps "torchcodec==0.7.0"
            !uv pip install -qqq --upgrade --no-deps "tokenizers>=0.22.0,<=0.23.0" trl==0.22.2 unsloth==2026.10.11 unsloth_zoo==2026.10.11
            !uv pip install -qqq transformers==5.2.0
            !unsloth install-kernels
            !uv pip install -qqq --no-deps --upgrade "torchao>=0.16.0"
            !uv pip install -qqq lm-format-enforcer==0.11.3 interegular
            import importlib.metadata as _md
            for _p in ["unsloth", "unsloth_zoo", "transformers", "trl", "peft", "torch", "lm-format-enforcer"]:
                try:
                    print(f"{_p:20} {_md.version(_p)}")
                except _md.PackageNotFoundError:
                    print(f"{_p:20} NOT INSTALLED: run this cell again; if it stays, see the README (If something goes wrong)")
            """
        ),
        md("""
        ## 4. Connect Google Drive (keeps your work if Colab disconnects)
        Click **Connect to Google Drive** and choose your account when asked. If Colab disconnects later,
        reconnect and **Run all** again: it picks up the saved measurement and training where they stopped.
        """),
        code(
            """
            import os
            WORK = os.environ.get("RATION_WORK", "/content/ration_finetune")
            os.makedirs(WORK, exist_ok=True)
            SAVE_DIR = WORK
            if SAVE_TO_DRIVE:
                try:
                    from google.colab import drive
                    drive.mount("/content/drive")
                    os.makedirs(DRIVE_FOLDER, exist_ok=True)
                    SAVE_DIR = DRIVE_FOLDER
                except Exception as e:
                    print(f"Google Drive is not connected ({e}). Progress stays on this Colab machine only; a disconnect loses it.")
            print("Progress is kept in", SAVE_DIR)
            """
        ),
        md("## 5. Unpack RATION's data (inside this notebook)"),
        code(
            f'''
            # @title Unpack the training and test orders (the data is inside this cell)
            import base64, gzip, hashlib, json, os
            from pathlib import Path
            WORK = os.environ.get("RATION_WORK", globals().get("WORK", "/content/ration_finetune"))
            DATA_DIR = Path(WORK) / "data"
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            _BLOB = """
            @@BLOB@@
            """
            _files = json.loads(gzip.decompress(base64.b64decode("".join(_BLOB.split()))).decode("utf-8"))
            for _name, _text in _files.items():
                (DATA_DIR / _name).write_text(_text, encoding="utf-8")
            MANIFEST = json.loads(_files["manifest.json"])
            for _name in ["train.jsonl", "test.jsonl"]:
                _sha = hashlib.sha256(_files[_name].encode("utf-8")).hexdigest()
                if _sha != MANIFEST["files"][_name]["sha256"]:
                    raise RuntimeError(f"{{_name}} is damaged inside the notebook; get the notebook again")
            SCHEMA = MANIFEST["order_schema"]
            GROUP_LABELS = MANIFEST["groups"]
            TEST_SHA = MANIFEST["files"]["test.jsonl"]["sha256"]
            TRAIN_SHA = MANIFEST["files"]["train.jsonl"]["sha256"]
            print(f"Training orders: {{MANIFEST['counts']['train']}}, test orders: {{MANIFEST['counts']['test']}} ({{MANIFEST['counts']['test_from_evals']}} from eval.ts)")
            print("Training orders by language:", {{GROUP_LABELS.get(k, k): v for k, v in MANIFEST["train_by_group"].items()}})
            ''',
            tags=["no-gpu"],
            cellView="form",
            blob=True,
        ),
        md("## 6. Scoring rules (the same as `ai-assist/eval.ts`)\nThis cell writes `score.py` from the repository unchanged and checks it."),
        code("%%writefile /content/ration_finetune/score.py\n" + score_src.rstrip("\n"), tags=["writefile"], cellView="form"),
        code(
            """
            import importlib, sys
            sys.path.insert(0, WORK)
            import score
            importlib.reload(score)
            score.self_test(DATA_DIR)
            """,
            tags=["no-gpu"],
        ),
        md("""
        ## 7. Helpers: the prompt exactly as Ollama builds it
        RATION's server calls Ollama's `/api/chat` with `think: false`. For Qwen 3.5, Ollama then writes the
        system and user messages in Qwen's chat format and starts the answer with an empty thinking block.
        Training and testing here use exactly that text.
        """),
        code(
            """
            import hashlib, json, random, time

            def render_prompt(system, user):
                \"\"\"Ollama's qwen3.5 renderer with think=false (no tools, one system and one user message).\"\"\"
                return (f"<|im_start|>system\\n{system.strip()}<|im_end|>\\n"
                        f"<|im_start|>user\\n{user.strip()}<|im_end|>\\n"
                        f"<|im_start|>assistant\\n<think>\\n\\n</think>\\n\\n")

            def load_jsonl(path):
                with open(path, encoding="utf-8") as f:
                    return [json.loads(line) for line in f if line.strip()]

            def fingerprint(*parts):
                return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]

            def read_json(path):
                try:
                    with open(path, encoding="utf-8") as f:
                        return json.load(f)
                except (OSError, ValueError):
                    return None

            def write_json(path, value):
                with open(path, "w", encoding="utf-8") as f:
                    json.dump(value, f, ensure_ascii=False, indent=1)

            class StopHere(Exception):
                \"\"\"Stops Run all on purpose (the message says why).\"\"\"

            TEST_CASES = load_jsonl(DATA_DIR / "test.jsonl")
            if TEST_LIMIT:
                _evals = [c for c in TEST_CASES if c["source"] == "eval"]
                _rest = [c for c in TEST_CASES if c["source"] != "eval"]
                random.Random(7).shuffle(_rest)
                TEST_CASES = (_evals + _rest)[: int(TEST_LIMIT)]
            for _c in TEST_CASES:
                _c["prompt"] = render_prompt(_c["messages"][0]["content"], _c["messages"][1]["content"])
            print(f"{len(TEST_CASES)} test orders ready")
            print("Example prompt ending:", repr(TEST_CASES[0]["prompt"][-120:]))
            """,
            tags=["no-gpu"],
        ),
        md("""
        ## 8. Load the plain Qwen 3.5 4B model
        Downloads about 9 GB from Hugging Face (a few minutes).
        """),
        code(
            """
            import gc, torch
            from unsloth import FastModel, is_bfloat16_supported
            MAX_SEQ = 2048
            try:
                model, processor = FastModel.from_pretrained(model_name=MODEL_ID, max_seq_length=MAX_SEQ, load_in_4bit=LOAD_IN_4BIT, full_finetuning=False)
            except Exception as e:
                raise RuntimeError(
                    f"Could not load {MODEL_ID}: {e}\\n"
                    "What to try: Runtime > Disconnect and delete runtime, then Run all again (a fresh install). If it still fails, "
                    "the README (If something goes wrong) lists the fallbacks: the newest Unsloth, or LOAD_IN_4BIT = True."
                ) from e
            tok = getattr(processor, "tokenizer", processor)
            if tok.pad_token_id is None:
                tok.pad_token = "<|endoftext|>"
            IM_END = tok.convert_tokens_to_ids("<|im_end|>")
            EOS_IDS = sorted({i for i in [IM_END, tok.eos_token_id] if isinstance(i, int) and i >= 0})
            EOS_SET = set(EOS_IDS)
            PAD_ID = tok.pad_token_id
            BF16 = is_bfloat16_supported()
            print(f"Loaded {MODEL_ID}; bfloat16 on this GPU: {BF16} (a T4 has none, so Unsloth trains Qwen 3.5 in float32 there: slower)")

            # The prompt above must be what the model's own chat template makes with thinking off.
            _c = TEST_CASES[0]
            _msgs = [{"role": "system", "content": _c["messages"][0]["content"]}, {"role": "user", "content": _c["messages"][1]["content"]}]
            try:
                _hf = tok.apply_chat_template(_msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
            except Exception as e:
                _hf = f"(no chat template: {e})"
            if _hf == _c["prompt"]:
                print("Prompt format: identical to the model's chat template with thinking off, and to Ollama's.")
            else:
                print("Note: the model's chat template differs from Ollama's prompt in places; this notebook uses Ollama's, as your server does.")
                print("  chat template ends:", repr(_hf[-160:]))
                print("  Ollama prompt ends:", repr(_c["prompt"][-160:]))
            """
        ),
        md("""
        ## 9. Measuring: answers in RATION's JSON shape, scored like `eval.ts`
        Ollama's `format` forces the answer into RATION's JSON shape; `lm-format-enforcer` does the same here.
        Greedy decoding is temperature 0.
        """),
        code(
            """
            from transformers import LogitsProcessor, LogitsProcessorList
            try:
                from lmformatenforcer import JsonSchemaParser, TokenEnforcer
                from lmformatenforcer.tokenenforcer import TokenEnforcerTokenizerData
                CONSTRAINED = True
            except Exception as e:
                CONSTRAINED = False
                print(f"WARNING: lm-format-enforcer is not available ({e}). Answers are not forced into the JSON shape, so the plain "
                      "model scores lower here than on your server, where Ollama forces it. Comparisons stay fair (same for both).")

            def _enforcer_data():
                vocab = len(tok)
                special = set(tok.all_special_ids)
                ids = [i for i in range(vocab) if i not in special]
                zero = tok.encode("0", add_special_tokens=False)[-1]
                alone = tok.batch_decode([[i] for i in ids])
                after0 = [s[1:] for s in tok.batch_decode([[zero, i] for i in ids])]
                regular = [(i, a0, len(a0) > len(a)) for i, a0, a in zip(ids, after0, alone)]
                return TokenEnforcerTokenizerData(regular, lambda t: tok.decode(t).rstrip("\\ufffd"), EOS_IDS, False, vocab)

            if CONSTRAINED:
                _t = time.time()
                ENF_DATA = _enforcer_data()
                print(f"JSON shape enforcer ready ({time.time() - _t:.0f} s)")

            class SchemaLogits(LogitsProcessor):
                \"\"\"Allows only tokens that keep each answer valid for RATION's schema (like Ollama's format).\"\"\"
                def __init__(self, prompt_len):
                    self.enforcer = TokenEnforcer(ENF_DATA, JsonSchemaParser(SCHEMA))
                    self.prompt_len = prompt_len
                    self.errors = 0
                def __call__(self, input_ids, scores):
                    mask = torch.full_like(scores, float("-inf"))
                    for row, ids in enumerate(input_ids.tolist()):
                        if any(t in EOS_SET for t in ids[self.prompt_len:]):
                            mask[row] = 0
                            continue
                        try:
                            allowed = list(self.enforcer.get_allowed_tokens(ids).allowed_tokens)
                        except Exception:
                            self.errors += 1
                            allowed = []
                        if allowed:
                            mask[row, allowed] = 0
                        else:
                            mask[row] = 0
                    return scores + mask

            MAX_NEW_TOKENS = 1024

            @torch.inference_mode()
            def generate_answers(cases, batch_size):
                FastModel.for_inference(model)
                tok.padding_side = "left"
                order = sorted(range(len(cases)), key=lambda i: len(cases[i]["prompt"]))
                out = [None] * len(cases)
                started = time.time()
                for b in range(0, len(order), batch_size):
                    idx = order[b : b + batch_size]
                    enc = tok([cases[i]["prompt"] for i in idx], return_tensors="pt", padding=True, add_special_tokens=False).to(model.device)
                    plen = enc["input_ids"].shape[1]
                    procs = LogitsProcessorList([SchemaLogits(plen)]) if CONSTRAINED else None
                    gen = model.generate(**enc, max_new_tokens=MAX_NEW_TOKENS, do_sample=False, logits_processor=procs,
                                         eos_token_id=EOS_IDS, pad_token_id=PAD_ID, use_cache=True)
                    for j, i in enumerate(idx):
                        new = gen[j, plen:].tolist()
                        stop = next((k for k, t in enumerate(new) if t in EOS_SET), None)
                        out[i] = {"id": cases[i]["id"], "answer": tok.decode(new[:stop], skip_special_tokens=True), "cut_off": stop is None}
                    done = min(b + batch_size, len(order))
                    rate = (time.time() - started) / done
                    print(f"\\r  {done}/{len(cases)} answered, about {rate * (len(cases) - done) / 60:.0f} min left   ", end="")
                print()
                return out

            def check_batching():
                \"\"\"Answers to a few orders must not change when they are answered together (padding). If they do, answer one at a time.\"\"\"
                global EVAL_BATCH
                if EVAL_BATCH <= 1:
                    return
                sample = TEST_CASES[:4]
                together = generate_answers(sample, len(sample))
                alone = [generate_answers([c], 1)[0] for c in sample]
                parsed = lambda a: score.score_answer({"id": "x", "expect": {"items": []}}, a["answer"], SCHEMA).get("answer")
                if any(parsed(a) != parsed(b) for a, b in zip(together, alone)):
                    EVAL_BATCH = 1
                    print("Answers changed when several orders were answered together: measuring one at a time (slower, about 1 hour).")
                else:
                    print(f"Batching check passed: answering {EVAL_BATCH} orders at a time.")

            def measure(title, key, extra=None):
                \"\"\"Answers every test order, scores it, saves the result (reused after a disconnect).\"\"\"
                fp = fingerprint(MODEL_ID, TEST_SHA, TEST_LIMIT, CONSTRAINED, LOAD_IN_4BIT, extra)
                path = f"{SAVE_DIR}/{key}_results.json"
                saved = read_json(path)
                if saved and saved.get("fingerprint") == fp:
                    print(f"(using the saved measurement from {path})")
                    score.print_summary(title, saved["summary"])
                    return saved["summary"]
                started = time.time()
                answers = generate_answers(TEST_CASES, EVAL_BATCH)
                results = [score.score_answer(c, a["answer"], SCHEMA, a["cut_off"]) for c, a in zip(TEST_CASES, answers)]
                summary = score.summarize(TEST_CASES, results, GROUP_LABELS)
                summary["minutes"] = round((time.time() - started) / 60, 1)
                summary["constrained"] = CONSTRAINED
                write_json(path, {"fingerprint": fp, "summary": summary, "answers": answers, "results": results})
                score.print_summary(title, summary)
                fails = [(c, r) for c, r in zip(TEST_CASES, results) if not r["passed"]]
                for c, r in fails[:6]:
                    said = c["messages"][1]["content"].replace("<said>\\n", "").replace("\\n</said>", "")
                    print(f"  failed: {said[:90]!r}: {r['problems'][0][:140]}")
                return summary
            """
        ),
        md("""
        ## 10. Measure the plain model
        About 10 to 20 minutes on a T4.
        """),
        code(
            """
            check_batching()
            BASE = measure("Plain Qwen 3.5 4B", "base")
            """
        ),
        md("## 11. Stop here if the plain model is already good enough"),
        code(
            """
            if BASE["percent"] >= GOOD_ENOUGH_PERCENT and not FINE_TUNE_ANYWAY:
                print("=" * 70)
                print(f"NO FINE-TUNING NEEDED: the plain model scored {BASE['percent']}% (at least {GOOD_ENOUGH_PERCENT}%).")
                print("Keep qwen3.5:4b as it is on your PC. Nothing to download.")
                print("=" * 70)
                raise StopHere("No fine-tuning needed. The notebook stops here on purpose.")
            print(f"The plain model scored {BASE['percent']}% (below {GOOD_ENOUGH_PERCENT}%): fine-tuning.")
            """
        ),
        md("""
        ## 12. Prepare the training orders
        Each example is the prompt above plus the right answer. The model learns only from the answers
        (the prompt part is not graded).
        """),
        code(
            """
            from datasets import Dataset
            _rows = load_jsonl(DATA_DIR / "train.jsonl")
            random.Random(3407).shuffle(_rows)
            N_TRAIN = (1500 if not BF16 else len(_rows)) if TRAIN_EXAMPLES == "auto" else int(TRAIN_EXAMPLES)
            _rows = _rows[:N_TRAIN]
            _examples, _skipped = [], 0
            for r in _rows:
                prompt_ids = tok(render_prompt(r["messages"][0]["content"], r["messages"][1]["content"]), add_special_tokens=False)["input_ids"]
                answer_ids = tok(r["messages"][2]["content"] + "<|im_end|>", add_special_tokens=False)["input_ids"]
                ids = prompt_ids + answer_ids
                if len(ids) > MAX_LENGTH:
                    _skipped += 1
                    continue
                _examples.append({"input_ids": ids, "labels": [-100] * len(prompt_ids) + answer_ids})
            TRAIN_DS = Dataset.from_list(_examples)
            _lens = sorted(len(e["input_ids"]) for e in _examples)
            print(f"{len(_examples)} training examples ({_skipped} longer than {MAX_LENGTH} tokens left out); "
                  f"tokens per example: median {_lens[len(_lens) // 2]}, longest {_lens[-1]}")

            def collate(batch):
                width = max(len(x["input_ids"]) for x in batch)
                pad = lambda seq, value: seq + [value] * (width - len(seq))
                return {
                    "input_ids": torch.tensor([pad(x["input_ids"], PAD_ID) for x in batch]),
                    "attention_mask": torch.tensor([pad([1] * len(x["input_ids"]), 0) for x in batch]),
                    "labels": torch.tensor([pad(x["labels"], -100) for x in batch]),
                }
            TRAIN_FP = fingerprint(MODEL_ID, TRAIN_SHA, N_TRAIN, EPOCHS, LORA_RANK, LEARNING_RATE, MAX_LENGTH, LOAD_IN_4BIT)
            """
        ),
        md("""
        ## 13. Add LoRA adapters
        Only small adapter layers are trained (about 1% of the model). If an earlier run already finished
        training (saved in Drive), that result is loaded instead.
        """),
        code(
            """
            ADAPTER_DIR = f"{SAVE_DIR}/adapter"
            CKPT_DIR = f"{SAVE_DIR}/checkpoints"
            _done = read_json(f"{ADAPTER_DIR}/training_done.json")
            TRAINED_BEFORE = bool(_done and _done.get("fingerprint") == TRAIN_FP)
            if TRAINED_BEFORE:
                print(f"Training finished in an earlier run ({_done['minutes']} min, {_done['steps']} steps): loading it from {ADAPTER_DIR}")
                del model
                gc.collect(); torch.cuda.empty_cache()
                model, processor = FastModel.from_pretrained(model_name=ADAPTER_DIR, max_seq_length=MAX_SEQ, load_in_4bit=LOAD_IN_4BIT, full_finetuning=False)
            else:
                model = FastModel.get_peft_model(
                    model,
                    finetune_vision_layers=False,   # orders are text only
                    finetune_language_layers=True,
                    finetune_attention_modules=True,
                    finetune_mlp_modules=True,
                    r=LORA_RANK, lora_alpha=LORA_RANK, lora_dropout=0, bias="none",
                    random_state=3407, use_gradient_checkpointing="unsloth",
                )
                model.print_trainable_parameters()
            """
        ),
        md("""
        ## 14. Fine-tune
        On a free T4 this takes 1 to 2 hours (the estimate appears after the first steps). Progress is saved
        to Drive every 25 steps; after a disconnect, **Run all** continues from the last save.
        """),
        code(
            """
            from transformers import TrainerCallback
            from trl import SFTConfig, SFTTrainer

            class TimeLimit(TrainerCallback):
                def __init__(self, minutes):
                    self.seconds, self.started, self.hit = minutes * 60, time.time(), False
                def on_step_end(self, args, state, control, **kw):
                    if time.time() - self.started > self.seconds:
                        self.hit = True
                        control.should_training_stop = True
                        control.should_save = True

            if not TRAINED_BEFORE:
                os.makedirs(CKPT_DIR, exist_ok=True)
                _marker = read_json(f"{CKPT_DIR}/settings.json")
                if _marker and _marker.get("fingerprint") != TRAIN_FP:
                    shutil.rmtree(CKPT_DIR); os.makedirs(CKPT_DIR)   # saved progress was for other settings
                write_json(f"{CKPT_DIR}/settings.json", {"fingerprint": TRAIN_FP})
                _resume = any(d.startswith("checkpoint-") for d in os.listdir(CKPT_DIR))
                FastModel.for_training(model)
                _limit = TimeLimit(MAX_TRAINING_MINUTES)
                trainer = SFTTrainer(
                    model=model,
                    processing_class=tok,
                    train_dataset=TRAIN_DS,
                    data_collator=collate,
                    callbacks=[_limit],
                    args=SFTConfig(
                        output_dir=CKPT_DIR,
                        per_device_train_batch_size=2,
                        gradient_accumulation_steps=4,
                        num_train_epochs=EPOCHS,
                        learning_rate=LEARNING_RATE,
                        warmup_steps=10,
                        lr_scheduler_type="linear",
                        optim="adamw_8bit",
                        weight_decay=0.001,
                        logging_steps=5,
                        save_strategy="steps",
                        save_steps=25,
                        save_total_limit=2,
                        seed=3407,
                        report_to="none",
                        bf16=BF16,
                        fp16=not BF16,
                        max_length=MAX_LENGTH,
                        packing=False,
                        dataset_text_field="",
                        dataset_kwargs={"skip_prepare_dataset": True},
                        remove_unused_columns=False,
                    ),
                )
                if _resume:
                    print("Continuing from the training progress saved in", CKPT_DIR)
                _t = time.time()
                _stats = trainer.train(resume_from_checkpoint=True if _resume else None)
                model.save_pretrained(ADAPTER_DIR)
                processor.save_pretrained(ADAPTER_DIR)
                write_json(f"{ADAPTER_DIR}/training_done.json", {
                    "fingerprint": TRAIN_FP, "steps": trainer.state.global_step, "minutes": round((time.time() - _t) / 60, 1),
                    "loss": _stats.training_loss, "stopped_by_time_limit": _limit.hit, "examples": len(TRAIN_DS),
                })
                print(f"Training done: {trainer.state.global_step} steps, loss {_stats.training_loss:.3f}"
                      + (" (stopped at the time limit; what it learned so far is kept)" if _limit.hit else ""))
            """
        ),
        md("## 15. Measure the fine-tuned model (same test orders, same settings)"),
        code(
            """
            TUNED = measure("Fine-tuned model", "tuned", extra=TRAIN_FP)
            """
        ),
        md("## 16. Compare"),
        code(
            """
            print(f"{'':40} {'plain':>8} {'fine-tuned':>11}")
            print(f"{'All test orders':40} {BASE['percent']:7.1f}% {TUNED['percent']:10.1f}%")
            for _name, _g in TUNED["by_language"].items():
                _b = BASE["by_language"].get(_name, {}).get("percent", 0.0)
                print(f"  {_name:38} {_b:7.1f}% {_g['percent']:10.1f}%  ({_g['total']} orders)")
            BETTER = TUNED["percent"] > BASE["percent"]
            write_json(f"{SAVE_DIR}/comparison.json", {"base": BASE, "tuned": TUNED, "better": BETTER, "train_fingerprint": TRAIN_FP})
            if not BETTER:
                print("=" * 70)
                print("The fine-tuned model is NOT better than the plain one. Keep qwen3.5:4b on your PC; nothing to install.")
                print("=" * 70)
                raise StopHere("Fine-tuned model not better. The notebook stops here on purpose.")
            print(f"Better by {TUNED['percent'] - BASE['percent']:.1f} points: making the GGUF file.")
            """
        ),
        md("""
        ## 17. Make the GGUF file (q4_k_m) for Ollama
        Unsloth merges the adapters into the model, builds llama.cpp and converts (15 to 25 minutes).
        """),
        code(
            """
            import glob
            GGUF_FILE = f"/content/{OUTPUT_NAME}-q4_k_m.gguf"
            _gguf_dir = "/content/ration_gguf"
            if not os.path.exists(GGUF_FILE):
                FastModel.for_inference(model)
                model.save_pretrained_gguf(_gguf_dir, processor, quantization_method="q4_k_m")
                _found = [p for p in glob.glob(f"{_gguf_dir}/**/*.gguf", recursive=True) if "mmproj" not in os.path.basename(p).lower()]
                _q4 = [p for p in _found if "q4_k_m" in os.path.basename(p).lower()] or _found
                if len(_q4) != 1:
                    raise RuntimeError(f"Expected one q4_k_m GGUF file, found: {_found}")
                shutil.move(_q4[0], GGUF_FILE)
            with open(GGUF_FILE, "rb") as f:
                if f.read(4) != b"GGUF":
                    raise RuntimeError(f"{GGUF_FILE} is not a GGUF file")
            _h = hashlib.sha256()
            with open(GGUF_FILE, "rb") as f:
                for _chunk in iter(lambda: f.read(1 << 24), b""):
                    _h.update(_chunk)
            GGUF_SHA256 = _h.hexdigest()
            GGUF_GB = os.path.getsize(GGUF_FILE) / 1e9
            try:
                import gguf
                _arch = gguf.GGUFReader(GGUF_FILE).fields["general.architecture"]
                print("Architecture:", bytes(_arch.parts[_arch.data[0]]).decode())
            except Exception:
                pass
            print(f"{GGUF_FILE}: {GGUF_GB:.2f} GB, sha256 {GGUF_SHA256}")
            if SAVE_DIR != WORK:
                print("Copying it to Google Drive (a few minutes)...")
                try:
                    shutil.copy(GGUF_FILE, f"{SAVE_DIR}/{os.path.basename(GGUF_FILE)}")
                    with open(f"{SAVE_DIR}/{os.path.basename(GGUF_FILE)}.sha256", "w") as f:
                        f.write(f"{GGUF_SHA256}  {os.path.basename(GGUF_FILE)}\\n")
                    print(f"In Google Drive: My Drive/{os.path.relpath(SAVE_DIR, '/content/drive/MyDrive')}/{os.path.basename(GGUF_FILE)}")
                except OSError as e:
                    print(f"Could not copy it to Google Drive ({e}; it needs about 3 GB free there). Use the download below.")
            """
        ),
        md("""
        ## 18. Download the file
        Your browser asks where to save it (about 2.7 GB). If the download stops or never starts, use the copy
        in Google Drive instead (drive.google.com → My Drive → ration_finetune → right-click the file → Download).
        """),
        code(
            """
            try:
                from google.colab import files
                files.download(GGUF_FILE)
            except Exception as e:
                print(f"The browser download did not start ({e}). Use the copy in Google Drive.")
            """
        ),
        md("## 19. Summary"),
        code(
            """
            print(f"Plain model:      {BASE['percent']}%")
            print(f"Fine-tuned model: {TUNED['percent']}%")
            for _name, _g in TUNED["by_language"].items():
                print(f"  {_name:38} {BASE['by_language'].get(_name, {}).get('percent', 0.0):5.1f}% -> {_g['percent']:5.1f}%")
            print(f"File: {os.path.basename(GGUF_FILE)} ({GGUF_GB:.2f} GB), sha256 {GGUF_SHA256}")
            print()
            print("Next, on your Windows PC (README: Install it on your PC):")
            print(f"  node scripts\\\\ai\\\\install-tuned-model.mjs <where you saved it>\\\\{os.path.basename(GGUF_FILE)} --name {OUTPUT_NAME}")
            print(f"Then Business Console > AI features > Voice ordering > Local model: {OUTPUT_NAME}")
            """
        ),
    ]


def build() -> dict:
    nb_cells = []
    for i, (kind, text, meta) in enumerate(cells(), 1):
        cell = {"cell_type": kind, "id": f"cell-{i:02d}", "metadata": {}, "source": text.splitlines(keepends=True)}
        tags = meta.get("tags")
        if tags:
            cell["metadata"]["tags"] = tags
        if meta.get("cellView"):
            cell["metadata"]["cellView"] = meta["cellView"]
        if kind == "code":
            cell["execution_count"] = None
            cell["outputs"] = []
        nb_cells.append(cell)
    return {
        "cells": nb_cells,
        "metadata": {
            "accelerator": "GPU",
            "colab": {"provenance": [], "gpuType": "T4", "name": NOTEBOOK.name},
            "kernelspec": {"name": "python3", "display_name": "Python 3"},
            "language_info": {"name": "python"},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def write() -> None:
    nb = build()
    NOTEBOOK.write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {NOTEBOOK.relative_to(HERE.parent.parent)} ({NOTEBOOK.stat().st_size / 1e6:.1f} MB, {len(nb['cells'])} cells)")


def python_of(cell_source: str) -> str:
    """The Python in a cell: Colab shell lines (!pip) and line magics become pass; %%writefile bodies are Python."""
    lines = cell_source.splitlines()
    if lines and lines[0].startswith("%%writefile"):
        return "\n".join(lines[1:])
    out = []
    for line in lines:
        stripped = line.lstrip()
        indent = line[: len(line) - len(stripped)]
        out.append(f"{indent}pass  # {stripped}" if stripped.startswith(("!", "%")) else line)
    return "\n".join(out)


def check() -> None:
    def ok(cond, msg):
        if not cond:
            raise SystemExit(f"build_notebook --check: {msg}")

    ok(NOTEBOOK.exists(), f"{NOTEBOOK.name} is missing: run python3 ai/finetune/build_notebook.py")
    text = NOTEBOOK.read_text(encoding="utf-8")
    nb = json.loads(text)
    ok(nb.get("nbformat") == 4 and isinstance(nb.get("cells"), list), "not a version 4 notebook")
    for c in nb["cells"]:
        ok(c["cell_type"] in ("code", "markdown") and isinstance(c["source"], list) and "id" in c, f"malformed cell {c.get('id')}")
        if c["cell_type"] == "code":
            ok(c.get("outputs") == [] and c.get("execution_count") is None, f"cell {c['id']} has saved outputs")
    ok(text == json.dumps(build(), ensure_ascii=False, indent=1) + "\n", "the notebook differs from what build_notebook.py makes from data/ and score.py now: rebuild it")

    # Every code cell compiles (Colab-only ! and % lines aside).
    code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
    for c in code_cells:
        src = python_of("".join(c["source"]))
        try:
            compile(src, c["id"], "exec")
        except SyntaxError as e:
            raise SystemExit(f"cell {c['id']} does not compile: {e}")
    print(f"notebook: valid JSON, {len(nb['cells'])} cells, all {len(code_cells)} code cells compile; {NOTEBOOK.stat().st_size / 1e6:.2f} MB")

    # The score.py cell is score.py exactly.
    wf = next(c for c in code_cells if "writefile" in c["metadata"].get("tags", []))
    ok(python_of("".join(wf["source"])) == (HERE / "score.py").read_text(encoding="utf-8").rstrip("\n"), "the score.py cell differs from score.py")

    # Run the cells that need no GPU, in order, in a temporary folder.
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["RATION_WORK"] = tmp
        ns: dict = {"__name__": "__notebook__"}
        sys.path.insert(0, tmp)
        (Path(tmp) / "score.py").write_text(python_of("".join(wf["source"])) + "\n", encoding="utf-8")
        for c in code_cells:
            if "no-gpu" in c["metadata"].get("tags", []):
                exec(compile(python_of("".join(c["source"])), c["id"], "exec"), ns)
        for name in DATA_FILES:
            ok((Path(tmp) / "data" / name).read_bytes() == (DATA / name).read_bytes(), f"{name} inside the notebook differs from data/{name}")
        cases = ns["TEST_CASES"]
        expected_start = "<|im_start|>system\nYou read what a customer said or typed to RATION's shopping assistant,"
        ok(all(c["prompt"].startswith(expected_start) and c["prompt"].endswith("</said><|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n") for c in cases), "prompt format")
        gold = [c for c in cases if c.get("answer")]
        results = [ns["score"].score_answer(c, json.dumps(c["answer"], ensure_ascii=False), ns["SCHEMA"]) for c in gold]
        ok(all(r["passed"] for r in results), "gold answers must pass inside the notebook too")
        summary = ns["score"].summarize(gold, results, ns["GROUP_LABELS"])
        print(f"no-GPU cells ran: data unpacked and identical to data/, score.py self-test passed, {len(cases)} prompts in Ollama's format, "
              f"{summary['percent']}% on {summary['total']} gold answers; languages: {', '.join(summary['by_language'])}")


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        check()
    else:
        write()
