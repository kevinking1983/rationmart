#!/usr/bin/env bash
# Once, in Ubuntu (WSL) on the PC: a Python environment for the AI workshop (ai/README.md).
#   bash /mnt/d/r/ai/setup.sh
# Makes ~/ration-ai/venv with numpy, pandas and pyarrow (CPU only, about 200 MB), and psql for the
# nightly snapshot. Run again after ai/requirements.txt changes.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
HOME_AI="${RATION_AI_HOME:-$HOME/ration-ai}"
command -v psql >/dev/null || { echo "Installing psql (asks for your Ubuntu password once)..."; sudo apt-get update -qq && sudo apt-get install -y -qq postgresql-client python3-venv; }
mkdir -p "$HOME_AI"
[ -x "$HOME_AI/venv/bin/python" ] || python3 -m venv "$HOME_AI/venv"
"$HOME_AI/venv/bin/pip" install -q --upgrade pip
"$HOME_AI/venv/bin/pip" install -q -r "$HERE/requirements.txt"
cd "$HERE/.." && "$HOME_AI/venv/bin/python" -m unittest discover -s ai/tests -t . -q
echo "Ready: $HOME_AI/venv. Next: ai/README.md, 'Every night'."
