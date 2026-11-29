#!/usr/bin/env python3
"""OpenThai 2.1 OCR Text runner for CE Vault slip scanning."""
import json
import os
import sys

MODEL_DIRS = [
    os.environ.get("CE_OCR_MODEL_DIR", ""),
    os.path.join(os.path.dirname(__file__), "..", "ocr-model"),
    "/home/antigravity/OpenThai2.1-OCR-Text",
]

model_dir = next((d for d in MODEL_DIRS if d and os.path.isdir(os.path.join(d, "runtime"))), None)
if not model_dir:
    print(json.dumps({"ok": False, "error": "model_not_found", "message": "OpenThai2.1-OCR-Text model directory not found"}))
    sys.exit(1)

if len(sys.argv) < 2 or not os.path.isfile(sys.argv[1]):
    print(json.dumps({"ok": False, "error": "image_not_found", "message": "Image path required"}))
    sys.exit(1)

sys.path.insert(0, model_dir)
from runtime.line_engine import LineOCR

ocr = LineOCR(model_dir, threads=int(os.environ.get("CE_OCR_THREADS", "2")))
res = ocr.read(sys.argv[1])
lines = res.get("lines") or []
confs = [float(l.get("confidence", 0)) for l in lines if l.get("text", "").strip()]
avg_conf = round((sum(confs) / len(confs)) * 100.0, 1) if confs else 0.0

print(json.dumps({
    "ok": True,
    "engine": "OpenThai2.1-OCR-Text",
    "text": res.get("text", ""),
    "confidence": avg_conf,
    "lineCount": len(lines),
    "lines": [{"text": l.get("text", ""), "confidence": round(float(l.get("confidence", 0)) * 100.0, 1)} for l in lines],
}, ensure_ascii=False))
