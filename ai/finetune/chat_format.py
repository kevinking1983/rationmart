"""The chat formats the fine-tuning kit writes its prompts and answers in, chosen by the model trained.

Training and measuring must use the exact text RATION's server makes Ollama send the model
(`/api/chat` with `think: false`, one system and one user message), or the fine-tuned model learns
a format it never sees in use. Each base-model family writes that text differently:

  qwen    Qwen 3.5 / 3.6 (Ollama's qwen3.5 renderer): ChatML plus an empty thinking block.
  gemma   Gemma 4 (the voice challenger of the bake-off): its own turn markers and a system turn;
          thinking stays off by leaving the thinking switch out of the system turn.

`family(model_id)` picks one from the model's name (MODEL_ID in the notebook, `hf_model` in the
bake-off's candidates.json); the notebook's CHAT_FORMAT setting can name one instead. The notebook
also compares the prompt with the model's own chat template when it loads the model: Qwen's must be
identical (Ollama's is used either way, as before); for a family marked `follow_model_template`,
a different template wins and both measuring and training use it, so a model whose template
changes after a release is still trained the way it is served.

Plain Python 3, no packages: the notebook writes this file next to score.py and imports it, and
the bake-off and the tests import it from here.
"""

from __future__ import annotations

FORMATS: dict[str, dict] = {
    "qwen": {
        "label": "Qwen (ChatML, thinking off)",
        "system": "<|im_start|>system\n{system}<|im_end|>\n",
        "user": "<|im_start|>user\n{user}<|im_end|>\n",
        "answer_start": "<|im_start|>assistant\n<think>\n\n</think>\n\n",
        # The answer ends with this token in training; generation stops on it.
        "end": "<|im_end|>",
        # Qwen's tokenizer has no pad token of its own.
        "pad": "<|endoftext|>",
        "follow_model_template": False,
    },
    "gemma": {
        "label": "Gemma 4 (turn markers, system turn, thinking off)",
        "system": "<bos><|turn>system\n{system}<turn|>\n",
        "user": "<|turn>user\n{user}<turn|>\n",
        "answer_start": "<|turn>model\n",
        "end": "<turn|>",
        "pad": "<pad>",
        "follow_model_template": True,
    },
}

# Which family a model belongs to, by words in its name (lower case), checked in this order.
_NAMES = [("gemma", "gemma"), ("qwen", "qwen")]


def family(model_id: str) -> str | None:
    """'qwen', 'gemma', or None when the kit has no chat format for this model."""
    name = (model_id or "").lower().rsplit("/", 1)[-1]
    return next((fam for word, fam in _NAMES if word in name), None)


def pick(model_id: str, setting: str = "auto") -> dict:
    """The format to write for a model: CHAT_FORMAT 'auto' picks it from the name; 'qwen' or 'gemma' forces one."""
    fam = family(model_id) if setting in (None, "", "auto") else setting
    if fam not in FORMATS:
        known = ", ".join(sorted(FORMATS))
        raise ValueError(f"No chat format for {model_id!r} (CHAT_FORMAT {setting!r}). The kit writes: {known}. "
                         "Set CHAT_FORMAT to one of them if the model uses it, or add its format to chat_format.py.")
    return {"name": fam, **FORMATS[fam]}


def render_prompt(fmt: dict, system: str, user: str) -> str:
    """The prompt as Ollama sends it with think=false: the system and user messages, then the start of the answer."""
    return fmt["system"].format(system=system.strip()) + fmt["user"].format(user=user.strip()) + fmt["answer_start"]


def answer_text(fmt: dict, answer: str) -> str:
    """The right answer as the model must write it in training: the answer, then the end-of-turn token."""
    return answer + fmt["end"]
