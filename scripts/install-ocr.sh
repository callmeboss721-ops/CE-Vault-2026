#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VENV_DIR="$ROOT_DIR/.venv"
MODEL_DIR="$ROOT_DIR/artifacts/api-server/ocr-model"

echo "🧠 [CE-Vault] Installing Python onnxruntime + OpenThai 2.1 OCR Text (6.6 MB)..."
python3 -m venv "$VENV_DIR"
"$VENV_DIR/bin/pip" install --no-cache-dir -q --upgrade pip
"$VENV_DIR/bin/pip" install --no-cache-dir -q "numpy>=2.0,<3" opencv-python-headless pyclipper onnxruntime huggingface_hub imageio-ffmpeg

if [ ! -d "$MODEL_DIR/runtime" ]; then
  "$VENV_DIR/bin/python" -c "
from huggingface_hub import snapshot_download
snapshot_download('iapp/OpenThai2.1-OCR-Text-20261118', local_dir='$MODEL_DIR')
"
fi
echo "✅ [CE-Vault] OpenThai 2.1 OCR ready at $MODEL_DIR"
