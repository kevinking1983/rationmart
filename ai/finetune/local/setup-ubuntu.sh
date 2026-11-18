#!/usr/bin/env bash
# One-time setup inside Ubuntu (WSL) for fine-tuning on the PC's GPU (README, "On your PC").
#   bash /mnt/d/r/ai/finetune/local/setup-ubuntu.sh
# Installs the build tools llama.cpp needs for the GGUF file, and a Python environment in ~/ration-ft.
# The training packages themselves (Unsloth, PyTorch...) are installed by the notebook's own install step at
# the first run, pinned to the same versions as in Colab.
set -euo pipefail
FT="$HOME/ration-ft"

echo "1. The GPU from inside Ubuntu"
if ! nvidia-smi --query-gpu=name,memory.total --format=csv,noheader; then
  echo "nvidia-smi does not work inside Ubuntu. Update the NVIDIA driver on Windows (it brings WSL support), run 'wsl --shutdown' in PowerShell, and try again."
  exit 1
fi

echo; echo "2. Build tools (asks for your Ubuntu password)"
sudo apt-get update -qq
sudo apt-get install -y -qq python3 python3-venv python3-dev build-essential cmake git curl libcurl4-openssl-dev >/dev/null

echo; echo "3. Python environment in $FT/venv"
mkdir -p "$FT/runs"
[ -d "$FT/venv" ] || python3 -m venv "$FT/venv"
# shellcheck disable=SC1091
source "$FT/venv/bin/activate"
python -m pip install -q --upgrade pip
python -m pip install -q "ipython>=8.20" "nbconvert>=7.16" "ipykernel>=6.29" uv
python -c "import IPython, nbconvert; print('IPython', IPython.__version__, '/ nbconvert', nbconvert.__version__)"

echo; echo "4. Disk: the first run needs about 35 GB free on C: (model download, merged copy, the GGUF file)"
df -h "$HOME" | tail -1

echo; echo "Done. Start a run from Windows with ai\\finetune\\local\\overnight.ps1 (README, On your PC)."
