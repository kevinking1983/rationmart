"""The fine-tuning kit's chat formats (ai/finetune/chat_format.py), without a GPU: Qwen's prompts and
training answers stay byte-identical to what the kit wrote before Gemma's format was added (every
training example and test case of every feature), Gemma 4's are written in its own turns, the model
picks the format, and the notebook carries chat_format.py unchanged and passes its own check."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import unittest
from pathlib import Path

FT = Path(__file__).resolve().parents[1] / "finetune"


def _load(name: str):
    spec = importlib.util.spec_from_file_location(f"ration_test_{name}", FT / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


CF = _load("chat_format")


def old_qwen_prompt(system: str, user: str) -> str:
    """The notebook's render_prompt before chat formats, kept verbatim (Ollama's qwen3.5 renderer, think=false)."""
    return (f"<|im_start|>system\n{system.strip()}<|im_end|>\n"
            f"<|im_start|>user\n{user.strip()}<|im_end|>\n"
            f"<|im_start|>assistant\n<think>\n\n</think>\n\n")


def rows():
    manifest = json.loads((FT / "data" / "manifest.json").read_text(encoding="utf-8"))
    for f in manifest["features"]:
        for split in ("train", "test"):
            for line in (FT / "data" / f / f"{split}.jsonl").read_text(encoding="utf-8").splitlines():
                if line.strip():
                    yield json.loads(line)


class Formats(unittest.TestCase):
    def test_qwen_is_byte_identical_on_every_example(self):
        qwen = CF.pick("unsloth/Qwen3.5-4B")
        n = 0
        for r in rows():
            sys_, user = r["messages"][0]["content"], r["messages"][1]["content"]
            self.assertEqual(CF.render_prompt(qwen, sys_, user), old_qwen_prompt(sys_, user))
            if len(r["messages"]) > 2:
                answer = r["messages"][2]["content"]
                self.assertEqual(CF.answer_text(qwen, answer), answer + "<|im_end|>")  # the training cell's old suffix
            n += 1
        self.assertGreater(n, 9000)
        self.assertEqual((qwen["end"], qwen["pad"]), ("<|im_end|>", "<|endoftext|>"))

    def test_gemma_writes_its_own_turns(self):
        gemma = CF.pick("unsloth/gemma-4-E4B-it")
        self.assertEqual(gemma["name"], "gemma")
        self.assertEqual(CF.render_prompt(gemma, " Rules {x}. ", "\nadd 1 tomato\n"),
                         "<bos><|turn>system\nRules {x}.<turn|>\n<|turn>user\nadd 1 tomato<turn|>\n<|turn>model\n")
        self.assertEqual(CF.answer_text(gemma, '{"a":1}'), '{"a":1}<turn|>')
        self.assertTrue(gemma["follow_model_template"])  # a newer template on the model wins (the notebook checks on load)
        self.assertFalse(CF.pick("unsloth/Qwen3.5-9B")["follow_model_template"])

    def test_the_model_picks_the_format(self):
        for model, fam in [("unsloth/Qwen3.5-0.8B", "qwen"), ("unsloth/Qwen3.6-27B", "qwen"), ("unsloth/gemma-4-E4B-it", "gemma"),
                           ("google/gemma-4-26B-it", "gemma"), ("Qwen/Qwen3.5-4B", "qwen"), ("meta/muse-8b", None), ("", None)]:
            self.assertEqual(CF.family(model), fam, model)
        self.assertEqual(CF.pick("meta/muse-8b", "qwen")["name"], "qwen")  # CHAT_FORMAT names one
        with self.assertRaises(ValueError):
            CF.pick("meta/muse-8b")
        with self.assertRaises(ValueError):
            CF.pick("unsloth/Qwen3.5-4B", "llama")
        cands = json.loads((FT.parent / "bakeoff" / "candidates.json").read_text(encoding="utf-8"))["candidates"]
        for c in cands:
            self.assertEqual(CF.family(c["hf_model"]), "gemma" if c["name"].startswith("gemma") else "qwen", c["name"])

    def test_the_notebook_carries_it_and_passes_its_check(self):
        nb = json.loads((FT / "ration_assistant_finetune.ipynb").read_text(encoding="utf-8"))
        cell = next(c for c in nb["cells"] if "writefile-chat" in c["metadata"].get("tags", []))
        body = "".join(cell["source"]).split("\n", 1)[1]
        self.assertEqual(body, (FT / "chat_format.py").read_text(encoding="utf-8").rstrip("\n"))
        settings = next(c for c in nb["cells"] if c["cell_type"] == "code" and "MODEL_ID =" in "".join(c["source"]))
        self.assertIn('CHAT_FORMAT = "auto"', "".join(settings["source"]))
        # The check runs the no-GPU cells for Qwen (prompts exactly as before) and for Gemma 4 E4B.
        out = subprocess.run([sys.executable, str(FT / "build_notebook.py"), "--check"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout[-2000:] + out.stderr[-2000:])
        self.assertIn("Gemma's format checked on all", out.stdout)


if __name__ == "__main__":
    unittest.main()
