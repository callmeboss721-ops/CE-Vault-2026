#!/usr/bin/env python3
"""Persistent Warm OpenThai 2.1 OCR Worker for CE Vault (Low-Memory Render 512Mi Edition).
Keeps ONNX Runtime session loaded in memory (~150 MB RSS) so slip OCR runs in ~0.4-0.7s
instead of paying 2.5-4.0s Python + OpenCV + ONNX cold-start on every slip.
Auto-recycles after 35 slips or if RSS exceeds 225 MB to prevent any arena fragmentation.
"""
import gc
import json
import os
import resource
import sys

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("VECLIB_MAXIMUM_THREADS", "1")
os.environ.setdefault("NUMEXPR_NUM_THREADS", "1")

MODEL_DIRS = [
    os.environ.get("CE_OCR_MODEL_DIR", ""),
    os.path.join(os.path.dirname(__file__), "..", "ocr-model"),
    "/home/antigravity/OpenThai2.1-OCR-Text",
]

model_dir = next((d for d in MODEL_DIRS if d and os.path.isdir(os.path.join(d, "runtime"))), None)
if not model_dir:
    sys.stdout.write(json.dumps({"ready": False, "error": "model_not_found"}) + "\n")
    sys.stdout.flush()
    sys.exit(1)

sys.path.insert(0, model_dir)
from runtime.line_engine import LineOCR  # noqa: E402

threads = int(os.environ.get("CE_OCR_THREADS", "1"))
ocr = LineOCR(
    model_dir,
    threads=threads,
    runtime={"ort_low_memory": True},
    det={"limit": 960, "rescan_max": 1152},
    rec={"batch": 8},
)
gc.collect()
sys.stdout.write(json.dumps({"ready": True}) + "\n")
sys.stdout.flush()

MAX_JOBS = int(os.environ.get("CE_OCR_MAX_JOBS", "35"))
MAX_RSS_MB = float(os.environ.get("CE_OCR_MAX_RSS_MB", "225"))
jobs = 0

for raw_line in sys.stdin:
    line = raw_line.strip()
    if not line:
        continue
    req_id = None
    try:
        req = json.loads(line)
        req_id = req.get("id")
        if req.get("ping"):
            sys.stdout.write(json.dumps({"id": req_id, "ok": True, "pong": True}) + "\n")
            sys.stdout.flush()
            continue
        img_path = req.get("path", "")
        if not img_path or not os.path.isfile(img_path):
            sys.stdout.write(json.dumps({"id": req_id, "ok": False, "error": "image_not_found"}) + "\n")
            sys.stdout.flush()
            continue

        res = ocr.read(img_path)
        lines = res.get("lines") or []
        confs = [float(l.get("confidence", 0)) for l in lines if l.get("text", "").strip()]
        avg_conf = round((sum(confs) / len(confs)) * 100.0, 1) if confs else 0.0
        jobs += 1

        rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0
        should_recycle = jobs >= MAX_JOBS or rss_mb > MAX_RSS_MB

        out = {
            "id": req_id,
            "ok": True,
            "engine": "OpenThai2.1-OCR-Text",
            "text": res.get("text", ""),
            "confidence": avg_conf,
            "lineCount": len(lines),
            "lines": [
                {"text": l.get("text", ""), "confidence": round(float(l.get("confidence", 0)) * 100.0, 1)}
                for l in lines
            ],
            "recycle": should_recycle,
        }
        del res, lines, confs
        gc.collect()

        sys.stdout.write(json.dumps(out, ensure_ascii=False) + "\n")
        sys.stdout.flush()

        if should_recycle:
            break
    except Exception as exc:
        gc.collect()
        sys.stdout.write(
            json.dumps({"id": req_id, "ok": False, "error": "ocr_daemon_exception", "message": str(exc)[:260]}) + "\n"
        )
        sys.stdout.flush()
