"""Builds ai/finetune/ration_assistant_finetune.ipynb: one Colab notebook with RATION's data and
scoring rules inside it (the repository is private, so nothing is downloaded from it).

  python3 ai/finetune/build_notebook.py           build the notebook from data/ and score.py
  python3 ai/finetune/build_notebook.py --check   check the notebook: valid JSON, every code cell
                                                  compiles, the data inside matches data/, and the
                                                  cells that need no GPU run here (data, scoring,
                                                  prompt format, training mix, export decision);
                                                  with lm-format-enforcer installed, also that the
                                                  JSON-shape enforcer accepts every right answer
  python3 ai/finetune/build_notebook.py --real    the same notebook with the reviewed real examples of
                                                  ai/finetune/real/ (make_data.mjs --real) inside too,
                                                  as ration_assistant_finetune_real.ipynb (git-ignored:
                                                  real customers' words, redacted, never committed)

Run node ai/finetune/make_data.mjs first when the data should change. Plain Python 3, no packages.
"""

from __future__ import annotations

import base64
import hashlib
import re
import gzip
import json
import os
import sys
import tempfile
import textwrap
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
NOTEBOOK = HERE / "ration_assistant_finetune.ipynb"
REAL = HERE / "real"
REAL_NOTEBOOK = HERE / "ration_assistant_finetune_real.ipynb"
WITH_REAL = False  # --real: the reviewed real examples go into the notebook too


def data_files() -> list[str]:
    """manifest.json and every feature's train.jsonl and test.jsonl."""
    manifest = json.loads((DATA / "manifest.json").read_text(encoding="utf-8"))
    return ["manifest.json"] + [f"{f}/{s}.jsonl" for f in manifest["features"] for s in ("train", "test")]


def md(text: str) -> tuple[str, str, dict]:
    return ("markdown", textwrap.dedent(text).strip("\n"), {})


def code(text: str, blob: bool = False, **meta) -> tuple[str, str, dict]:
    src = textwrap.dedent(text).strip("\n")
    return ("code", src.replace("@@BLOB@@", data_blob()) if blob else src, meta)


def real_files() -> list[str]:
    """real/manifest.json and each feature's real training examples (make_data.mjs --real), for --real only."""
    if not WITH_REAL:
        return []
    manifest = json.loads((REAL / "manifest.json").read_text(encoding="utf-8"))
    return ["real/manifest.json"] + [f"real/{f}/train.jsonl" for f, m in manifest["features"].items() if m["train"]]


def _comparable(nb: dict) -> list:
    """The notebook's cells with the data blob replaced by a hash of what it unpacks to."""
    out = []
    for c in nb["cells"]:
        src = "".join(c["source"])
        m = re.search(r'_BLOB = """(.*?)"""', src, re.S)
        if m:
            raw = gzip.decompress(base64.b64decode("".join(m.group(1).split())))
            src = src[: m.start(1)] + hashlib.sha256(raw).hexdigest() + src[m.end(1):]
        out.append((c["cell_type"], c.get("id"), src, json.dumps(c.get("metadata", {}), sort_keys=True)))
    return out + [json.dumps({k: v for k, v in nb.items() if k != "cells"}, sort_keys=True)]


def data_blob() -> str:
    files = {name: (DATA / name).read_text(encoding="utf-8") for name in data_files()}
    files.update({name: (HERE / name).read_text(encoding="utf-8") for name in real_files()})
    raw = json.dumps(files, ensure_ascii=False, sort_keys=True).encode("utf-8")
    b64 = base64.b64encode(gzip.compress(raw, 9, mtime=0)).decode("ascii")
    return "\n".join(b64[i : i + 4000] for i in range(0, len(b64), 4000))


def cells() -> list[tuple[str, str, dict]]:
    score_src = (HERE / "score.py").read_text(encoding="utf-8")
    chat_src = (HERE / "chat_format.py").read_text(encoding="utf-8")
    manifest = json.loads((DATA / "manifest.json").read_text(encoding="utf-8"))
    feats = manifest["features"]
    rows = "\n".join(f"| {f['label']} | {', '.join(f.get('cards') or [f['card']])} | {f['counts']['test']} | {f['counts']['train']} |" for f in feats.values())
    return [
        md(f"""
        # RATION: fine-tune the local model for every text AI feature

        This notebook teaches **Qwen 3.5 4B** (the model your PC runs in Ollama as `qwen3.5:4b`) all of RATION's
        text AI features at once, the customers' and the Business Console's admin assistant's. It reads requests in
        English, Hindi-English and Telugu-English in Latin letters, and Hindi and Telugu in their own scripts, and
        writes everything people read in English (replies, notes, translations, drafts; English only until the
        language upgrade):

        | Feature | Card on the AI features page | Test cases | Training examples |
        |---|---|---|---|
        {rows}

        The base-model bake-off (`ai/bakeoff`) runs this same notebook for other models by setting `MODEL_ID`;
        the prompts follow that model's chat format (Qwen's, or Gemma 4's for the voice challenger: `CHAT_FORMAT`).

        Photos (supplier bills, delivery slips and price lists, product photos, photos of lists) are not trained:
        there are no real labelled photos, and those cards keep Gemini or Claude.

        **How to use it:** Runtime → Change runtime type → **T4 GPU** → Save. Then **Runtime → Run all**.
        When it asks, allow Google Drive (it keeps your progress if Colab disconnects). Keep this tab open.

        What happens, in order:
        1. It measures the plain model on each feature's test cases, with the same settings as RATION's server
           (temperature 0, no thinking, the answer forced into the feature's JSON shape), and scores them with the
           same rules as `ai-assist/eval.ts`.
        2. If every feature already scores **95% or more** in English, it stops: no fine-tuning needed.
        3. Otherwise it fine-tunes the model (LoRA) on all features together (the mix is a setting), so it stays
           good at the features that were already fine.
        4. It measures the fine-tuned model on the same test cases.
        5. Only if the fine-tuned model is **not worse in English on any feature and better in English overall**, it makes one file,
           `ration-assistant-q4_k_m.gguf` (about 2.7 GB), offers it as a download and copies it to Google Drive.

        The data contains no personal details: everything in it is made up from RATION's product words and
        everyday situations. The fine-tuned model still only suggests; people decide, as before.
        """),
        md("""
        ## 1. Settings
        Change only these, if at all. The defaults suit a free T4.
        """),
        code(
            """
            MODEL_ID = "unsloth/Qwen3.5-4B"    # Qwen 3.5 4B (the model behind Ollama's qwen3.5:4b), as Unsloth trains it
            CHAT_FORMAT = "auto"                # the prompt format: "auto" picks it from MODEL_ID (Qwen or Gemma); or "qwen", "gemma"
            GOOD_ENOUGH_PERCENT = 95.0          # every feature at or above this in English with the plain model: no fine-tuning needed
            EPOCHS = 1                          # passes over the training examples (1 or 2)
            TRAIN_EXAMPLES = "auto"             # all features together. "auto": 1000 on a free T4 (it trains slowly there), all on faster GPUs; or a number
            TRAIN_MIX = {                       # share of the training examples per feature; a feature not listed gets 0.1
                "assistant": 0.28, "smart_search": 0.06, "list_to_cart": 0.06, "support_reply_draft": 0.07,
                "ask_data": 0.06, "report_digest": 0.07,
                "admin_intents": 0.13, "admin_summary": 0.05, "admin_themes": 0.02, "admin_drafts": 0.04,
                "support_triage": 0.04, "support_summary": 0.03, "support_translate": 0.03, "support_situation": 0.02,
                "packer_command": 0.02, "rider_command": 0.02,
            }
            USE_REAL_EXAMPLES = True            # a notebook built with --real: train on every reviewed real example too, besides the mix
            MAX_TRAINING_MINUTES = 150          # training stops after this long and keeps what it learned
            LOAD_IN_4BIT = False                # Unsloth advises 16-bit LoRA for Qwen 3.5; True only if the GPU runs out of memory
            LORA_RANK = 16
            TRAIN_BATCH = 2                     # examples per step on the GPU (8 per update either way); 1 for a 6 GB GPU
            LEARNING_RATE = 2e-4
            MAX_LENGTH = 3072                   # tokens per training example (prompt + answer); longer ones are left out
            EVAL_BATCH = 8                      # test cases answered at once
            MAX_NEW_TOKENS = 1200               # the longest answer measured (the server allows 1000 to 3000 per feature)
            TEST_LIMIT = None                   # per feature, e.g. 15 for a quick trial run; None = all test cases
            NOT_WORSE_BY = 0.0                  # points a feature's English score may drop and still count as "not worse"
            SAVE_TO_DRIVE = True                # keep measurements, training progress and the file in Google Drive
            DRIVE_FOLDER = "/content/drive/MyDrive/ration_finetune"
            OUTPUT_NAME = "ration-assistant"    # the file is called ration-assistant-q4_k_m.gguf
            FINE_TUNE_ANYWAY = False            # True: fine-tune even when every feature is good enough (testing)
            ONLY_FEATURES = None                # None = every feature; or a list: only those are measured, trained and decided on
                                                # (the customer-only run, local/run.sh --customer: local/customer.json)
            # A run on your own PC (local/run.sh) sets its own values here, e.g. 4-bit for a 6 GB GPU.
            import json as _json, os as _os
            for _k, _v in _json.loads(_os.environ.get("RATION_SETTINGS") or "{}").items():
                globals()[_k] = _v
            """,
            tags=["no-gpu"],
        ),
        md("## 2. Check the GPU"),
        code(
            """
            import shutil, subprocess
            _smi = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True) if shutil.which("nvidia-smi") else None
            if not _smi or _smi.returncode != 0 or not _smi.stdout.strip():
                raise RuntimeError("No GPU found. In Colab: Runtime > Change runtime type > T4 GPU > Save, then Runtime > Run all. On your PC: nvidia-smi must work inside Ubuntu (README, On your PC).")
            GPU_NAME = _smi.stdout.strip().splitlines()[0]
            print("GPU:", GPU_NAME)
            """
        ),
        md("""
        ## 3. Install Unsloth (5 to 10 minutes)
        Versions are pinned to ones that support Qwen 3.5 (Unsloth 2026.10.11, transformers 5.2.0, TRL 0.22.2,
        as in Unsloth's own Qwen 3.5 notebooks), plus `lm-format-enforcer`, which keeps answers in each feature's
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
        reconnect and **Run all** again: it picks up the saved measurements and training where they stopped.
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
            # @title Unpack the training and test examples (the data is inside this cell)
            import base64, gzip, hashlib, json, os
            from pathlib import Path
            WORK = os.environ.get("RATION_WORK", globals().get("WORK", "/content/ration_finetune"))
            DATA_DIR = Path(WORK) / "data"
            _BLOB = """
            @@BLOB@@
            """
            _files = json.loads(gzip.decompress(base64.b64decode("".join(_BLOB.split()))).decode("utf-8"))
            for _name, _text in _files.items():
                (DATA_DIR / _name).parent.mkdir(parents=True, exist_ok=True)
                (DATA_DIR / _name).write_text(_text, encoding="utf-8")
            MANIFEST = json.loads(_files["manifest.json"])
            # Real examples (reviewed, from RATION's own use; only in a notebook built with --real), kept apart from the made-up ones.
            REAL_MANIFEST = json.loads(_files["real/manifest.json"]) if "real/manifest.json" in _files else {{"features": {{}}, "files": {{}}}}
            for _name, _text in _files.items():
                _sums = REAL_MANIFEST["files"] if _name.startswith("real/") else MANIFEST["files"]
                if _name not in ("manifest.json", "real/manifest.json") and hashlib.sha256(_text.encode("utf-8")).hexdigest() != _sums[_name]["sha256"]:
                    raise RuntimeError(f"{{_name}} is damaged inside the notebook; get the notebook again")
            FEATURES = list(MANIFEST["features"])
            # A run for some features only (the customer app's three: local/customer.json): only they are measured,
            # trained on and compared, and the file is kept only if it is not worse in English on any of them and better in English overall.
            _only = globals().get("ONLY_FEATURES")
            if _only:
                _unknown = [f for f in _only if f not in FEATURES]
                if _unknown:
                    raise RuntimeError(f"ONLY_FEATURES names features the data does not have: {{_unknown}} (it has {{FEATURES}})")
                FEATURES = [f for f in FEATURES if f in _only]
                print("Only these features in this run:", ", ".join(FEATURES))
            SCHEMAS = {{f: MANIFEST["features"][f]["schema"] for f in FEATURES}}
            FEATURE_LABELS = {{f: MANIFEST["features"][f]["label"] for f in FEATURES}}
            GROUP_LABELS = MANIFEST["group_labels"]
            REAL_COUNTS = {{f: REAL_MANIFEST["features"].get(f, {{}}).get("train", 0) for f in FEATURES}}
            print(f"{{'Feature':22}} {{'made-up':>8}} {{'real':>5}} {{'test':>5}}  card on the AI features page")
            for _f in FEATURES:
                _m = MANIFEST["features"][_f]
                print(f"{{_f:22}} {{_m['counts']['train']:8}} {{REAL_COUNTS[_f]:5}} {{_m['counts']['test']:5}}  {{_m['card']}}")
            print("Real examples: " + (f"{{sum(REAL_COUNTS.values())}} reviewed ones from RATION's own use, trained on as well; never in the test cases."
                                       if any(REAL_COUNTS.values()) else "none in this notebook (only made-up examples)."))
            ''',
            tags=["no-gpu"],
            cellView="form",
            blob=True,
        ),
        md("## 6. Scoring rules (the same as `ai-assist/eval.ts`)\nThis cell writes `score.py` from the repository unchanged and checks it."),
        code("%%writefile {WORK}/score.py\n" + score_src.rstrip("\n"), tags=["writefile"], cellView="form"),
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
        md("## 7. Chat formats (the prompt as each model family is served)\nThis cell writes `chat_format.py` from the repository unchanged."),
        code("%%writefile {WORK}/chat_format.py\n" + chat_src.rstrip("\n"), tags=["writefile-chat"], cellView="form"),
        md("""
        ## 8. Helpers: the prompt exactly as Ollama builds it, the training mix, the decision
        RATION's server calls Ollama's `/api/chat` with `think: false`. Ollama then writes the system and user
        messages in the model's chat format: for Qwen 3.5, Qwen's format with an empty thinking block to start
        the answer; for Gemma 4, Gemma's turns with thinking left off. `CHAT_FORMAT` (or `MODEL_ID`) picks it.
        Training and testing here use exactly that text.
        """),
        code(
            """
            import hashlib, importlib, json, random, time
            import chat_format
            importlib.reload(chat_format)
            CHAT = chat_format.pick(MODEL_ID, CHAT_FORMAT)
            print(f"Chat format: {CHAT['label']} (for {MODEL_ID})")

            def render_prompt(system, user):
                \"\"\"Ollama's renderer for the model with think=false (no tools, one system and one user message).\"\"\"
                return chat_format.render_prompt(CHAT, system, user)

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

            def mix_counts(total, available, mix):
                \"\"\"Training examples per feature: the mix's shares of the total (a feature not in the mix gets 0.1), never more than a feature has.\"\"\"
                w = {f: float(mix.get(f, 0.1)) for f in available}
                s = sum(w.values()) or 1.0
                want = {f: min(available[f], int(round(total * w[f] / s))) for f in available}
                return {f: n for f, n in want.items() if n > 0}

            def decide(base, tuned, not_worse_by=0.0):
                \"\"\"English decides (the owner's rule of 26 Nov 2026): export only when no feature got worse in English and the
                average of the features' English scores got better. The other languages are measured and shown, not counted
                for now (nor is a feature with no English test case).\"\"\"
                en = score.english
                worse = [f for f in base if en(base[f]) and en(tuned[f]) and en(tuned[f])["percent"] < en(base[f])["percent"] - not_worse_by]
                ob, ot = score.overall_english(base), score.overall_english(tuned)
                return {"export": not worse and ot > ob, "worse": worse, "overall_base": ob, "overall_tuned": ot}

            def json_alphabet():
                \"\"\"Characters an answer may hold inside JSON strings: Latin, the Indian scripts, Urdu, punctuation and the rupee sign,
                plus every character in RATION's data. (lm-format-enforcer allows only plain ASCII unless told; Ollama allows all.)\"\"\"
                from string import printable
                chars = set(printable) - set("\\t\\n\\r\\x0b\\x0c")
                for lo, hi in [(0xA0, 0x24F), (0x600, 0x6FF), (0x900, 0xDFF), (0x2000, 0x206F), (0x20A0, 0x20CF)]:
                    chars.update(chr(c) for c in range(lo, hi + 1))
                for _f in FEATURES:
                    for _s in ("train", "test"):
                        chars.update((DATA_DIR / _f / f"{_s}.jsonl").read_text(encoding="utf-8"))
                return "".join(sorted(c for c in chars if ord(c) >= 0x20 and ord(c) != 0x7F))

            TEST_CASES = {}
            for _f in FEATURES:
                _cases = load_jsonl(DATA_DIR / _f / "test.jsonl")
                if TEST_LIMIT:
                    _evals = [c for c in _cases if c["source"] == "eval"]
                    _rest = [c for c in _cases if c["source"] != "eval"]
                    random.Random(7).shuffle(_rest)
                    _cases = (_evals + _rest)[: int(TEST_LIMIT)]
                for _c in _cases:
                    _c["prompt"] = render_prompt(_c["messages"][0]["content"], _c["messages"][1]["content"])
                    _c["max_new"] = min(MANIFEST["features"][_f]["max_tokens"], MAX_NEW_TOKENS)
                TEST_CASES[_f] = _cases
            TEST_SHA = {f: MANIFEST["files"][f"{f}/test.jsonl"]["sha256"] for f in FEATURES}
            TRAIN_SHA = {f: MANIFEST["files"][f"{f}/train.jsonl"]["sha256"] for f in FEATURES}
            ALPHABET = json_alphabet()
            print(f"{sum(len(v) for v in TEST_CASES.values())} test cases ready: " + ", ".join(f"{f} {len(v)}" for f, v in TEST_CASES.items()))
            print("Example prompt ending:", repr(TEST_CASES[FEATURES[0]][0]["prompt"][-120:]))
            """,
            tags=["no-gpu"],
        ),
        md("""
        ## 9. Load the plain model (Qwen 3.5 4B unless MODEL_ID says otherwise)
        Downloads about 9 GB from Hugging Face (a few minutes).
        """),
        code(
            """
            import gc, torch
            from unsloth import FastModel, is_bfloat16_supported
            MAX_SEQ = 8192                      # as the server's Ollama context (num_ctx)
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
                tok.pad_token = CHAT["pad"]
            _bad = lambda i: not isinstance(i, int) or i < 0 or i == tok.unk_token_id
            END_ID = tok.convert_tokens_to_ids(CHAT["end"])   # the end of an answer (Qwen's <|im_end|>, Gemma's end of turn)
            if _bad(END_ID) and CHAT["follow_model_template"]:
                # A newer release may end its turns with another token: the one its own template writes after an answer.
                try:
                    _full = tok.apply_chat_template([{"role": "user", "content": "x"}, {"role": "assistant", "content": "@@ANSWER@@"}], tokenize=False, enable_thinking=False)
                    _end = _full.split("@@ANSWER@@", 1)[1].split("\\n", 1)[0].strip()
                    if _end and not _bad(tok.convert_tokens_to_ids(_end)):
                        print(f"Note: answers end with {_end!r} (the model's own template), not {CHAT['end']!r}.")
                        CHAT = {**CHAT, "end": _end}
                        END_ID = tok.convert_tokens_to_ids(_end)
                except Exception:
                    pass
            if _bad(END_ID):
                raise RuntimeError(f"{MODEL_ID} has no {CHAT['end']!r} token: CHAT_FORMAT {CHAT['name']!r} does not fit this model (chat_format.py).")
            EOS_IDS = sorted({i for i in [END_ID, tok.eos_token_id] if isinstance(i, int) and i >= 0})
            EOS_SET = set(EOS_IDS)
            PAD_ID = tok.pad_token_id
            BF16 = is_bfloat16_supported()
            print(f"Loaded {MODEL_ID}; bfloat16 on this GPU: {BF16} (a T4 has none, so Unsloth trains in float32 there: slower)")

            # The prompt above must be what the model's own chat template makes with thinking off.
            _c = TEST_CASES[FEATURES[0]][0]
            _msgs = [{"role": "system", "content": _c["messages"][0]["content"]}, {"role": "user", "content": _c["messages"][1]["content"]}]
            try:
                _hf = tok.apply_chat_template(_msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
            except Exception as e:
                _hf = f"(no chat template: {e})"
            if _hf == _c["prompt"]:
                print("Prompt format: identical to the model's chat template with thinking off, and to Ollama's.")
            elif CHAT["follow_model_template"] and not _hf.startswith("(no chat template"):
                # A newer release may write its turns differently: train and measure the way the model's own template says.
                print("Note: this model's own chat template differs from chat_format.py's; measuring and training use the model's template.")
                print("  chat template ends:", repr(_hf[-160:]))
                print("  chat_format.py ends:", repr(_c["prompt"][-160:]))
                def render_prompt(system, user):
                    return tok.apply_chat_template([{"role": "system", "content": system.strip()}, {"role": "user", "content": user.strip()}],
                                                   tokenize=False, add_generation_prompt=True, enable_thinking=False)
                for _f in FEATURES:
                    for _x in TEST_CASES[_f]:
                        _x["prompt"] = render_prompt(_x["messages"][0]["content"], _x["messages"][1]["content"])
            else:
                print("Note: the model's chat template differs from Ollama's prompt in places; this notebook uses Ollama's, as your server does.")
                print("  chat template ends:", repr(_hf[-160:]))
                print("  Ollama prompt ends:", repr(_c["prompt"][-160:]))
            """
        ),
        md("""
        ## 10. Measuring: answers in each feature's JSON shape, scored like `eval.ts`
        Ollama's `format` forces the answer into the feature's JSON shape, keys in order; `lm-format-enforcer`
        does the same here. Greedy decoding is temperature 0. Each feature's measurement is saved as soon as it
        is done, so a disconnect loses at most one feature's.
        """),
        code(
            """
            from transformers import LogitsProcessor, LogitsProcessorList
            try:
                from lmformatenforcer import JsonSchemaParser, TokenEnforcer
                from lmformatenforcer.characterlevelparser import CharacterLevelParserConfig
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
                ENF_CONFIG = CharacterLevelParserConfig(alphabet=ALPHABET, force_json_field_order=True, max_json_array_length=60)
                print(f"JSON shape enforcer ready ({time.time() - _t:.0f} s)")

            class SchemaLogits(LogitsProcessor):
                \"\"\"Allows only tokens that keep each answer valid for the feature's schema (like Ollama's format).\"\"\"
                def __init__(self, prompt_len, schema):
                    self.enforcer = TokenEnforcer(ENF_DATA, JsonSchemaParser(schema, config=ENF_CONFIG))
                    self.prompt_len = prompt_len
                def __call__(self, input_ids, scores):
                    mask = torch.full_like(scores, float("-inf"))
                    for row, ids in enumerate(input_ids.tolist()):
                        if any(t in EOS_SET for t in ids[self.prompt_len:]):
                            mask[row] = 0
                            continue
                        try:
                            allowed = list(self.enforcer.get_allowed_tokens(ids).allowed_tokens)
                        except Exception:
                            allowed = []
                        if allowed:
                            mask[row, allowed] = 0
                        else:
                            mask[row] = 0
                    return scores + mask

            @torch.inference_mode()
            def generate_answers(cases, schema, batch_size):
                FastModel.for_inference(model)
                tok.padding_side = "left"
                order = sorted(range(len(cases)), key=lambda i: len(cases[i]["prompt"]))
                out = [None] * len(cases)
                started = time.time()
                for b in range(0, len(order), batch_size):
                    idx = order[b : b + batch_size]
                    enc = tok([cases[i]["prompt"] for i in idx], return_tensors="pt", padding=True, add_special_tokens=False).to(model.device)
                    plen = enc["input_ids"].shape[1]
                    procs = LogitsProcessorList([SchemaLogits(plen, schema)]) if CONSTRAINED else None
                    max_new = max(cases[i]["max_new"] for i in idx)
                    gen = model.generate(**enc, max_new_tokens=max_new, do_sample=False, logits_processor=procs,
                                         eos_token_id=EOS_IDS, pad_token_id=PAD_ID, use_cache=True)
                    for j, i in enumerate(idx):
                        new = gen[j, plen:].tolist()
                        stop = next((k for k, t in enumerate(new) if t in EOS_SET), None)
                        out[i] = {"id": cases[i]["id"], "answer": tok.decode(new[:stop], skip_special_tokens=True), "cut_off": stop is None or stop > cases[i]["max_new"]}
                    done = min(b + batch_size, len(order))
                    rate = (time.time() - started) / done
                    print(f"\\r  {done}/{len(cases)} answered, about {rate * (len(cases) - done) / 60:.0f} min left   ", end="")
                print()
                return out

            def check_batching():
                \"\"\"Answers must not change when they are answered together (padding). If they do, answer one at a time.\"\"\"
                global EVAL_BATCH
                if EVAL_BATCH <= 1:
                    return
                f = FEATURES[0]
                sample = TEST_CASES[f][:4]
                together = generate_answers(sample, SCHEMAS[f], len(sample))
                alone = [generate_answers([c], SCHEMAS[f], 1)[0] for c in sample]
                if any(a["answer"] != b["answer"] for a, b in zip(together, alone)):
                    EVAL_BATCH = 1
                    print("Answers changed when several cases were answered together: measuring one at a time (slower).")
                else:
                    print(f"Batching check passed: answering {EVAL_BATCH} cases at a time.")

            def measure(title, key, extra=None):
                \"\"\"Answers every test case of every feature, scores it, saves each feature's result (reused after a disconnect).\"\"\"
                summaries = {}
                for f in FEATURES:
                    fp = fingerprint(MODEL_ID, TEST_SHA[f], TEST_LIMIT, MAX_NEW_TOKENS, CONSTRAINED, LOAD_IN_4BIT, extra)
                    path = f"{SAVE_DIR}/{key}_{f}_results.json"
                    saved = read_json(path)
                    if saved and saved.get("fingerprint") == fp:
                        summaries[f] = saved["summary"]
                        score.print_summary(f"{title}, {f} (saved earlier)", saved["summary"], detail=False)
                        continue
                    print(f"{title}: {f} ({len(TEST_CASES[f])} cases)")
                    started = time.time()
                    answers = generate_answers(TEST_CASES[f], SCHEMAS[f], EVAL_BATCH)
                    results = [score.score_answer(c, a["answer"], SCHEMAS[f], a["cut_off"]) for c, a in zip(TEST_CASES[f], answers)]
                    summary = score.summarize(TEST_CASES[f], results, GROUP_LABELS)
                    summary["minutes"] = round((time.time() - started) / 60, 1)
                    summary["constrained"] = CONSTRAINED
                    write_json(path, {"fingerprint": fp, "summary": summary, "answers": answers, "results": results})
                    score.print_summary(f"{title}, {f}", summary, detail=False)
                    for c, r in [(c, r) for c, r in zip(TEST_CASES[f], results) if not r["passed"]][:4]:
                        print(f"  failed {c['name'][:60]!r}: {r['problems'][0][:140]}")
                    summaries[f] = summary
                return summaries
            """
        ),
        md("""
        ## 11. Measure the plain model
        About 45 to 75 minutes on a T4 for all features.
        """),
        code(
            """
            check_batching()
            BASE = measure(f"Plain {MODEL_ID.rsplit('/', 1)[-1]}", "base")
            print()
            score.print_table(BASE, None, FEATURE_LABELS)
            for _f in ("assistant", "admin_intents"):
                if _f in BASE:
                    print(f"\\n{FEATURE_LABELS[_f]}, per intent:")
                    score.print_intents(BASE[_f])
            """
        ),
        md("## 12. Stop here if every feature is already good enough"),
        code(
            """
            # English decides, for now (the other languages are shown in the table, not counted).
            BELOW = [f for f in FEATURES if score.english(BASE[f]) and score.english(BASE[f])["percent"] < GOOD_ENOUGH_PERCENT]
            if not BELOW and not FINE_TUNE_ANYWAY:
                print("=" * 70)
                print(f"NO FINE-TUNING NEEDED: every feature scored at least {GOOD_ENOUGH_PERCENT}% in English with the plain model.")
                print("Keep qwen3.5:4b as it is on your PC. Nothing to download.")
                print("=" * 70)
                raise StopHere("No fine-tuning needed. The notebook stops here on purpose.")
            print(f"Under {GOOD_ENOUGH_PERCENT}% in English: " + ", ".join(f"{f} ({score.english(BASE[f])['percent']}%)" for f in BELOW) + ". Fine-tuning on all features together.")
            """
        ),
        md("""
        ## 13. Prepare the training examples (all features together)
        Each example is the prompt above plus the right answer. The model learns only from the answers (the
        prompt part is not graded). `TRAIN_MIX` decides how many examples each feature gets.
        """),
        code(
            """
            from datasets import Dataset
            _pool = {f: load_jsonl(DATA_DIR / f / "train.jsonl") for f in FEATURES}
            N_TRAIN = (1000 if not BF16 else sum(len(v) for v in _pool.values())) if TRAIN_EXAMPLES == "auto" else int(TRAIN_EXAMPLES)
            COUNTS = mix_counts(N_TRAIN, {f: len(v) for f, v in _pool.items()}, TRAIN_MIX)
            _rows = []
            for f, n in COUNTS.items():
                _r = list(_pool[f])
                random.Random(3407).shuffle(_r)
                _rows += _r[:n]
            # Reviewed real examples, all of them, on top of the made-up ones (counted apart).
            _real = {f: load_jsonl(DATA_DIR / "real" / f / "train.jsonl") for f in FEATURES if USE_REAL_EXAMPLES and REAL_COUNTS.get(f)}
            for f, rows in _real.items():
                _rows += rows
            random.Random(3407).shuffle(_rows)
            _examples, _skipped = [], {}
            for r in _rows:
                prompt_ids = tok(render_prompt(r["messages"][0]["content"], r["messages"][1]["content"]), add_special_tokens=False)["input_ids"]
                answer_ids = tok(chat_format.answer_text(CHAT, r["messages"][2]["content"]), add_special_tokens=False)["input_ids"]
                ids = prompt_ids + answer_ids
                if len(ids) > MAX_LENGTH:
                    _skipped[r["feature"]] = _skipped.get(r["feature"], 0) + 1
                    continue
                _examples.append({"input_ids": ids, "labels": [-100] * len(prompt_ids) + answer_ids})
            TRAIN_DS = Dataset.from_list(_examples)
            _lens = sorted(len(e["input_ids"]) for e in _examples)
            print("Training examples per feature (made-up):", ", ".join(f"{f} {n}" for f, n in COUNTS.items()))
            print("Real examples (reviewed):", ", ".join(f"{f} {len(v)}" for f, v in _real.items()) if _real else "none")
            print(f"{len(_examples)} in all ({sum(_skipped.values())} longer than {MAX_LENGTH} tokens left out: {_skipped}); "
                  f"tokens per example: median {_lens[len(_lens) // 2]}, longest {_lens[-1]}")

            def collate(batch):
                width = max(len(x["input_ids"]) for x in batch)
                pad = lambda seq, value: seq + [value] * (width - len(seq))
                return {
                    "input_ids": torch.tensor([pad(x["input_ids"], PAD_ID) for x in batch]),
                    "attention_mask": torch.tensor([pad([1] * len(x["input_ids"]), 0) for x in batch]),
                    "labels": torch.tensor([pad(x["labels"], -100) for x in batch]),
                }
            TRAIN_FP = fingerprint(MODEL_ID, TRAIN_SHA, COUNTS, EPOCHS, LORA_RANK, LEARNING_RATE, MAX_LENGTH, LOAD_IN_4BIT,
                                   *([{f: REAL_MANIFEST["files"][f"real/{f}/train.jsonl"]["sha256"] for f in _real}] if _real else []))
            """
        ),
        md("""
        ## 14. Add LoRA adapters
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
                    finetune_vision_layers=False,   # every trained feature is text only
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
        ## 15. Fine-tune
        On a free T4 this takes 1.5 to 2.5 hours (the estimate appears after the first steps; it stops at
        `MAX_TRAINING_MINUTES` and keeps what it learned). Progress is saved to Drive every 25 steps; after a
        disconnect, **Run all** continues from the last save.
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
                        per_device_train_batch_size=TRAIN_BATCH,
                        gradient_accumulation_steps=max(1, 8 // TRAIN_BATCH),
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
                    "loss": _stats.training_loss, "stopped_by_time_limit": _limit.hit, "examples": len(TRAIN_DS), "per_feature": COUNTS,
                })
                print(f"Training done: {trainer.state.global_step} steps, loss {_stats.training_loss:.3f}"
                      + (" (stopped at the time limit; what it learned so far is kept)" if _limit.hit else ""))
            """
        ),
        md("## 16. Measure the fine-tuned model (same test cases, same settings)"),
        code(
            """
            TUNED = measure("Fine-tuned model", "tuned", extra=TRAIN_FP)
            """
        ),
        md("""
        ## 17. Compare, feature by feature
        English decides, for now: the file is made only if no feature got worse in English and the average of the
        features' English scores got better. The other languages are shown below them, not counted for now.
        """),
        code(
            """
            score.print_table(BASE, TUNED, FEATURE_LABELS)
            for _f in ("assistant", "admin_intents"):
                if _f in TUNED:
                    print(f"\\n{FEATURE_LABELS[_f]}, per intent:")
                    score.print_intents(BASE[_f], TUNED[_f])
            DECISION = decide(BASE, TUNED, NOT_WORSE_BY)
            write_json(f"{SAVE_DIR}/comparison.json", {"base": BASE, "tuned": TUNED, "decision": DECISION, "train_fingerprint": TRAIN_FP})
            print()
            if not DECISION["export"]:
                print("=" * 70)
                if DECISION["worse"]:
                    print("The fine-tuned model is WORSE in English on: " + ", ".join(f"{f} ({score.english(BASE[f])['percent']}% -> {score.english(TUNED[f])['percent']}%)" for f in DECISION["worse"]))
                else:
                    print(f"The fine-tuned model is NOT better in English overall ({DECISION['overall_base']}% -> {DECISION['overall_tuned']}%).")
                print("Keep qwen3.5:4b on your PC; nothing to install.")
                print("=" * 70)
                raise StopHere("Fine-tuned model not better on every feature. The notebook stops here on purpose.")
            print(f"Better in English overall by {DECISION['overall_tuned'] - DECISION['overall_base']:.1f} points and not worse in English on any feature: making the GGUF file.")
            """
        ),
        md("""
        ## 18. Make the GGUF file (q4_k_m) for Ollama
        Unsloth merges the adapters into the model, builds llama.cpp and converts (15 to 25 minutes).
        """),
        code(
            """
            import glob
            GGUF_FILE = f"{os.path.dirname(WORK)}/{OUTPUT_NAME}-q4_k_m.gguf"   # /content in Colab
            _gguf_dir = f"{os.path.dirname(WORK)}/ration_gguf"
            if not os.path.exists(GGUF_FILE):
                # A file left by an earlier, stopped conversion is not trusted: start from empty folders.
                for _d in glob.glob(f"{_gguf_dir}*"):
                    shutil.rmtree(_d, ignore_errors=True)
                FastModel.for_inference(model)
                model.save_pretrained_gguf(_gguf_dir, processor, quantization_method="q4_k_m")
                # Unsloth may write into "<folder>_gguf" instead of the folder given (seen on the PC, 26 Nov 2026:
                # ration_gguf_gguf/Qwen3.5-4B.Q4_K_M.gguf), so look in both. The vision part (mmproj) is not needed.
                _found = [p for _d in sorted(glob.glob(f"{_gguf_dir}*")) for p in glob.glob(f"{_d}/**/*.gguf", recursive=True)
                          if "mmproj" not in os.path.basename(p).lower()]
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
        ## 19. Download the file
        Your browser asks where to save it (about 2.7 GB). If the download stops or never starts, use the copy
        in Google Drive instead (drive.google.com → My Drive → ration_finetune → right-click the file → Download).
        """),
        code(
            """
            try:
                from google.colab import files
                files.download(GGUF_FILE)
            except ImportError:
                print(f"Not in Colab: the file is at {GGUF_FILE} (local/run.sh copies it for Ollama).")
            except Exception as e:
                print(f"The browser download did not start ({e}). Use the copy in Google Drive.")
            """
        ),
        md("## 20. Summary"),
        code(
            """
            score.print_table(BASE, TUNED, FEATURE_LABELS)
            print(f"File: {os.path.basename(GGUF_FILE)} ({GGUF_GB:.2f} GB), sha256 {GGUF_SHA256}")
            print()
            print("Next, on your Windows PC (README: Install it on your PC):")
            _only_arg = f" --features {','.join(FEATURES)}" if globals().get("ONLY_FEATURES") else ""
            print(f"  node scripts\\\\ai\\\\install-tuned-model.mjs <where you saved it>\\\\{os.path.basename(GGUF_FILE)} --name {OUTPUT_NAME}{_only_arg}")
            print(f"Then Business Console > AI features > Local model: {OUTPUT_NAME} on each of these cards (test system first):")
            for _card in sorted({c for f in FEATURES for c in (MANIFEST["features"][f].get("cards") or [MANIFEST["features"][f]["card"]])}):
                print("  -", _card)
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
    out = REAL_NOTEBOOK if WITH_REAL else NOTEBOOK
    if WITH_REAL:
        nb["metadata"]["colab"]["name"] = REAL_NOTEBOOK.name
    out.write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {out.relative_to(HERE.parent.parent)} ({out.stat().st_size / 1e6:.1f} MB, {len(nb['cells'])} cells)")
    if WITH_REAL:
        real = json.loads((REAL / "manifest.json").read_text(encoding="utf-8"))["features"]
        print("with real examples: " + ", ".join(f"{f} {m['train']}" for f, m in real.items() if m["train"]) + " (git-ignored: never commit this notebook)")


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


def qwen_prompt(system: str, user: str) -> str:
    """Ollama's qwen3.5 renderer with think=false, written out here so the check catches any change to Qwen's prompts."""
    return (f"<|im_start|>system\n{system.strip()}<|im_end|>\n"
            f"<|im_start|>user\n{user.strip()}<|im_end|>\n"
            f"<|im_start|>assistant\n<think>\n\n</think>\n\n")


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
    # Compared with the embedded data unpacked: gzip's bytes differ between zlib versions (Python 3.11 on
    # GitHub, 3.13 here) while the data itself is the same.
    ok(_comparable(nb) == _comparable(build()), "the notebook differs from what build_notebook.py makes from data/ and score.py now: rebuild it")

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
    cf = next(c for c in code_cells if "writefile-chat" in c["metadata"].get("tags", []))
    ok(python_of("".join(cf["source"])) == (HERE / "chat_format.py").read_text(encoding="utf-8").rstrip("\n"), "the chat_format.py cell differs from chat_format.py")

    # Run the cells that need no GPU, in order, in a temporary folder.
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["RATION_WORK"] = tmp
        sys.path.insert(0, tmp)
        (Path(tmp) / "score.py").write_text(python_of("".join(wf["source"])) + "\n", encoding="utf-8")
        (Path(tmp) / "chat_format.py").write_text(python_of("".join(cf["source"])) + "\n", encoding="utf-8")

        def run_no_gpu(settings: dict | None) -> dict:
            """The no-GPU cells in order, as Run all does them, with these settings (as local/run.sh passes them)."""
            before = os.environ.get("RATION_SETTINGS")
            os.environ["RATION_SETTINGS"] = json.dumps(settings or {})
            try:
                space: dict = {"__name__": "__notebook__"}
                for c in code_cells:
                    if "no-gpu" in c["metadata"].get("tags", []):
                        exec(compile(python_of("".join(c["source"])), c["id"], "exec"), space)
                return space
            finally:
                if before is None:
                    os.environ.pop("RATION_SETTINGS", None)
                else:
                    os.environ["RATION_SETTINGS"] = before

        ns = run_no_gpu(None)
        for name in data_files():
            ok((Path(tmp) / "data" / name).read_bytes() == (DATA / name).read_bytes(), f"{name} inside the notebook differs from data/{name}")
        sc = ns["score"]
        cases = ns["TEST_CASES"]
        lines = []
        ok(ns["CHAT"]["name"] == "qwen", "the default MODEL_ID is trained in Qwen's format")
        for f, fc in cases.items():
            # Qwen's prompts are exactly what Ollama's qwen3.5 renderer writes with think=false (as before chat_format.py).
            ok(all(c["prompt"] == qwen_prompt(c["messages"][0]["content"], c["messages"][1]["content"]) for c in fc), f"{f}: Qwen prompt format")
            gold = [c for c in fc if c.get("answer") is not None]
            results = [sc.score_answer(c, json.dumps(c["answer"], ensure_ascii=False), ns["SCHEMAS"][f]) for c in gold]
            ok(all(r["passed"] for r in results), f"{f}: gold answers must pass inside the notebook too")
            missing = {ch for c in gold for ch in json.dumps(c["answer"], ensure_ascii=False) if ch not in ns["ALPHABET"] and ch not in "\"\\"}
            ok(not missing, f"{f}: characters of right answers that the JSON enforcer would refuse: {sorted(missing)[:10]}")
            lines.append(f"{f} {len(fc)} prompts, {len(gold)} gold answers pass")
        # The training mix and the export decision.
        mix, mc, decide = ns["TRAIN_MIX"], ns["mix_counts"], ns["decide"]
        avail = {f: ns["MANIFEST"]["features"][f]["counts"]["train"] for f in ns["FEATURES"]}
        t4 = mc(1000, avail, mix)
        ok(990 <= sum(t4.values()) <= 1010 and set(t4) == set(avail), f"the T4 mix: {t4}")
        ok(mc(10**6, avail, mix) == avail, "a large total takes every example")
        ok(mc(100, {**avail, "new_feature": 500}, mix).get("new_feature", 0) > 0, "a feature not in TRAIN_MIX still gets examples")
        ok(set(mix) == set(avail), f"TRAIN_MIX names every feature and only them: {sorted(set(mix) ^ set(avail))}")
        ok(abs(sum(mix.values()) - 1.0) < 1e-9, "the TRAIN_MIX shares add up to 1")
        def en_score(en, alll=50.0):
            return {"percent": alll, "english": {"percent": en, "passed": 1, "total": 10}}
        b = {"a": en_score(90.0), "b": en_score(80.0)}
        ok(decide(b, {"a": en_score(95.0), "b": en_score(80.0)})["export"], "better in English on one, the same on the other: export")
        ok(not decide(b, {"a": en_score(99.0), "b": en_score(79.5)})["export"], "worse in English on one feature: no export")
        ok(decide(b, {"a": en_score(99.0), "b": en_score(79.5)}, 1.0)["export"], "NOT_WORSE_BY allows a small drop")
        ok(not decide(b, {"a": en_score(90.0), "b": en_score(80.0)})["export"], "the same: no export")
        ok(decide(b, {"a": en_score(95.0, 10.0), "b": en_score(80.0, 10.0)})["export"], "the other languages are not counted: export")
        ok(not decide(b, {"a": en_score(90.0, 99.0), "b": en_score(80.0, 99.0)})["export"], "better in the other languages only: no export")
        print("no-GPU cells ran: data unpacked and identical to data/, score.py self-test passed; " + "; ".join(lines))

        # The customer-only run (local/run.sh --customer): its settings, the three features only, its own mix.
        cust_settings = json.loads((HERE / "local" / "customer.json").read_text(encoding="utf-8"))
        cust = run_no_gpu(cust_settings)
        ok(cust["FEATURES"] == ["assistant", "smart_search", "list_to_cart"] and list(cust["TEST_CASES"]) == cust["FEATURES"], f"the customer-only run measures the three customer features: {cust['FEATURES']}")
        ok(set(cust["TRAIN_MIX"]) == set(cust["FEATURES"]) and abs(sum(cust["TRAIN_MIX"].values()) - 1.0) < 1e-9, "local/customer.json's TRAIN_MIX names the three features and adds up to 1")
        cavail = {f: cust["MANIFEST"]["features"][f]["counts"]["train"] for f in cust["FEATURES"]}
        cmix = cust["mix_counts"](int(cust["TRAIN_EXAMPLES"]), cavail, cust["TRAIN_MIX"])
        ok(set(cmix) == set(cust["FEATURES"]) and abs(sum(cmix.values()) - int(cust["TRAIN_EXAMPLES"])) <= 3, f"the customer-only mix: {cmix}")
        ok(cust["OUTPUT_NAME"] == "ration-customer", "the customer-only model is ration-customer (ration-assistant stays the full model)")
        print(f"customer-only run: {', '.join(cust['FEATURES'])}; {sum(len(v) for v in cust['TEST_CASES'].values())} test cases; training mix {cmix}")

        # The bake-off's Gemma candidate: the same cells with its MODEL_ID write Gemma's format.
        gem = run_no_gpu({"MODEL_ID": "unsloth/gemma-4-E4B-it"})
        ok(gem["CHAT"]["name"] == "gemma", "a Gemma MODEL_ID picks Gemma's format")
        for f, fc in gem["TEST_CASES"].items():
            ok(all(c["prompt"].startswith("<bos><|turn>system\n") and c["prompt"].endswith("<turn|>\n<|turn>model\n") and "<turn|>\n<|turn>user\n" in c["prompt"]
                   and "<|im_start|>" not in c["prompt"] for c in fc), f"{f}: Gemma prompt format")
        print(f"Gemma's format checked on all {sum(len(v) for v in gem['TEST_CASES'].values())} prompts (MODEL_ID unsloth/gemma-4-E4B-it)")
        print(f"training mix on a T4: {t4}; export decision rules checked")

        # The JSON-shape enforcer, when it is installed here (pip install lm-format-enforcer==0.11.3).
        try:
            from lmformatenforcer import JsonSchemaParser
            from lmformatenforcer.characterlevelparser import CharacterLevelParserConfig
        except ImportError:
            print("lm-format-enforcer is not installed here: the enforcer check was skipped")
            return
        config = CharacterLevelParserConfig(alphabet=ns["ALPHABET"], force_json_field_order=True, max_json_array_length=60)

        def accepts(schema, s):
            p = JsonSchemaParser(schema, config=config)
            for ch in s:
                if ch not in p.get_allowed_characters():
                    return False
                p = p.add_character(ch)
            return p.can_end()

        n = 0
        for f, fc in cases.items():
            schema = ns["SCHEMAS"][f]
            gold = [c["answer"] for c in fc if c.get("answer") is not None]
            ok(all(accepts(schema, json.dumps(a, ensure_ascii=False)) for a in gold), f"{f}: the enforcer refuses a right answer")
            ok(all(accepts(schema, json.dumps(a, ensure_ascii=False, separators=(",", ":"))) for a in gold), f"{f}: the enforcer refuses a compact right answer")
            g = gold[0]
            ok(not accepts(schema, json.dumps({k: v for k, v in g.items() if k != list(g)[-1]})), f"{f}: the enforcer allows a missing key")
            ok(not accepts(schema, json.dumps({**g, "extra": 1})), f"{f}: the enforcer allows an extra key")
            if len(g) > 1:
                ok(not accepts(schema, json.dumps(dict(reversed(list(g.items()))), ensure_ascii=False)), f"{f}: the enforcer allows keys out of order")
            n += len(gold)
        print(f"lm-format-enforcer: accepts all {n} right answers (Hindi, Telugu, ₹ included) and refuses wrong shapes and key order")


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        check()
    elif sys.argv[1:] == ["--real"]:
        if not (REAL / "manifest.json").exists():
            raise SystemExit("ai/finetune/real/ is empty: run node ai/finetune/make_data.mjs --real <export folder> first")
        WITH_REAL = True
        write()
    else:
        write()
