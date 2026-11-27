#!/usr/bin/env bash
# Runs the fine-tuning notebook inside Ubuntu (WSL) on the PC's own GPU, top to bottom, with no browser.
# Started by overnight.ps1; by hand:  bash /mnt/d/r/ai/finetune/local/run.sh [--trial] [--customer]
#   --trial     a short check (5 test cases per feature, 60 training examples, 10 minutes of training):
#               proves everything works before a whole night's run. Its results are kept apart.
#   --customer  the customer app's AI only (shopping assistant, AI search, shopping list to cart): measures
#               and trains those three (local/customer.json), keeps the file only if it is not worse in English on
#               any of them and better in English overall (the notebook's decide(): English decides, for now), and
#               names it ration-customer (ration-assistant stays the full model).
#               A shorter run (about 3 to 5 hours on a 6 GB laptop card); its progress is kept apart.
# Progress (measurements, training checkpoints every 25 steps) is kept in ~/ration-ft, so a stopped run
# carries on where it was when started again. The finished file is copied to D:\ollama-models.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
FT="$HOME/ration-ft"
OUT_WIN_DIR="${RATION_GGUF_DIR:-/mnt/d/ollama-models}"
[ -x "$FT/venv/bin/python" ] || { echo "Run setup-ubuntu.sh first."; exit 1; }
# shellcheck disable=SC1091
source "$FT/venv/bin/activate"

# Settings for a 6 GB laptop GPU (RTX 3060 Laptop and similar). The notebook's defaults suit a 16 GB T4.
TRIAL=""
CUSTOMER=""
for a in "$@"; do
  case "$a" in
    --trial) TRIAL=1 ;;
    --customer) CUSTOMER=1 ;;
    *) echo "Unknown option $a (use --trial and/or --customer)."; exit 1 ;;
  esac
done
SETTINGS='{"LOAD_IN_4BIT": true, "TRAIN_BATCH": 1, "EVAL_BATCH": 4, "MAX_LENGTH": 2048,
  "TRAIN_EXAMPLES": 1500, "MAX_TRAINING_MINUTES": 300, "SAVE_TO_DRIVE": false}'
WORK="$FT/ration_finetune"
if [ -n "$TRIAL" ]; then
  SETTINGS='{"LOAD_IN_4BIT": true, "TRAIN_BATCH": 1, "EVAL_BATCH": 4, "MAX_LENGTH": 2048, "TEST_LIMIT": 5,
    "TRAIN_EXAMPLES": 60, "MAX_TRAINING_MINUTES": 10, "SAVE_TO_DRIVE": false, "FINE_TUNE_ANYWAY": true,
    "OUTPUT_NAME": "ration-assistant-trial"}'
  WORK="$FT/trial/ration_finetune"
fi
# Bigger GPU? Put your own JSON in ~/ration-ft/settings.json; it replaces the values above.
[ -f "$FT/settings.json" ] && [ -z "$TRIAL" ] && SETTINGS="$(cat "$FT/settings.json")"
# The customer-only run: local/customer.json's features, mix, length and name on top of the settings above
# (a trial keeps its own short limits), in its own work folder so it never mixes with the full run's progress.
if [ -n "$CUSTOMER" ]; then
  SETTINGS="$(RATION_SETTINGS="$SETTINGS" TRIAL="$TRIAL" python - "$HERE/customer.json" <<'PY'
import json, os, sys
s = json.loads(os.environ["RATION_SETTINGS"])
c = json.load(open(sys.argv[1], encoding="utf-8"))
if os.environ.get("TRIAL"):
    c = {"ONLY_FEATURES": c["ONLY_FEATURES"], "TRAIN_MIX": c["TRAIN_MIX"], "OUTPUT_NAME": c["OUTPUT_NAME"] + "-trial"}
s.update(c)
print(json.dumps(s))
PY
)"
  WORK="$FT/customer${TRIAL:+-trial}/ration_finetune"
fi
# The base-model bake-off (ai/bakeoff) runs one candidate at a time with its own settings (its model,
# its output name) and its own work folder, so candidates never share checkpoints.
[ -n "${RATION_FT_SETTINGS:-}" ] && SETTINGS="$RATION_FT_SETTINGS"
[ -n "${RATION_FT_WORK:-}" ] && WORK="$RATION_FT_WORK"
export RATION_SETTINGS="$SETTINGS" RATION_WORK="$WORK" PYTHONUNBUFFERED=1
# The prompts follow the trained model's chat format (chat_format.py: Qwen's or Gemma's, from MODEL_ID or
# CHAT_FORMAT). Checked before the long run, so a model the kit has no format for stops here, not hours later.
FORMAT="$(cd "$HERE/.." && python -c 'import json, os, chat_format as cf
s = json.loads(os.environ["RATION_SETTINGS"])
m = s.get("MODEL_ID", "unsloth/Qwen3.5-4B")
try:
    print(cf.pick(m, s.get("CHAT_FORMAT", "auto"))["name"])
except ValueError as e:
    print("ERROR " + str(e))')"
case "$FORMAT" in ERROR*) echo "${FORMAT#ERROR }"; exit 1 ;; esac
export PYTORCH_CUDA_ALLOC_CONF="expandable_segments:True"   # less memory lost to fragmentation on a small GPU
mkdir -p "$WORK" "$FT/runs"

STAMP="$(date +%Y%m%d-%H%M)"
LOG="$FT/runs/run-$STAMP${CUSTOMER:+-customer}${TRIAL:+-trial}.log"
SCRIPT="$FT/runs/notebook-$STAMP.py"
# The notebook as a script IPython runs line by line (its !pip and %%writefile lines included), so the log
# shows each step as it happens.
jupyter nbconvert --to python --log-level=WARN "$HERE/../ration_assistant_finetune.ipynb" --output "${SCRIPT%.py}" >/dev/null
[ -s "$SCRIPT" ] || { echo "Could not turn the notebook into a script ($SCRIPT)."; exit 1; }
# A run that reaches the end leaves this mark (IPython's exit code is not reliable after an error).
DONE="$FT/runs/.done-$STAMP"
echo "open('$DONE', 'w').close()" >> "$SCRIPT"
echo "Run $STAMP: log $LOG"
echo "Settings: $SETTINGS" | tee "$LOG"
echo "Chat format: $FORMAT" | tee -a "$LOG"
nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader | tee -a "$LOG"
set +e
( cd "$WORK" && ipython --no-banner --colors=NoColor "$SCRIPT" ) 2>&1 | tee -a "$LOG"
set -e
if [ ! -f "$DONE" ]; then
  if grep -q "StopHere" "$LOG"; then
    echo "RESULT: no new model file. The notebook stopped on purpose: the plain model is kept (the table above says why)." | tee -a "$LOG"
    exit 0
  fi
  echo "RESULT: the run stopped with an error (see the lines above, and $LOG). Start it again: it carries on from the last save." | tee -a "$LOG"
  exit 1
fi
rm -f "$DONE"

NAME="$(python -c 'import json,os; print(json.loads(os.environ["RATION_SETTINGS"]).get("OUTPUT_NAME","ration-assistant"))')"
GGUF="$(dirname "$WORK")/$NAME-q4_k_m.gguf"
if [ -f "$GGUF" ]; then
  mkdir -p "$OUT_WIN_DIR"
  echo "Copying $(basename "$GGUF") to $OUT_WIN_DIR ..." | tee -a "$LOG"
  cp "$GGUF" "$OUT_WIN_DIR/"
  ( cd "$OUT_WIN_DIR" && sha256sum "$(basename "$GGUF")" > "$(basename "$GGUF").sha256" )
  echo "RESULT: new model file $OUT_WIN_DIR/$(basename "$GGUF")" | tee -a "$LOG"
else
  echo "RESULT: no new model file (the plain model is kept; the table above says why)." | tee -a "$LOG"
fi
