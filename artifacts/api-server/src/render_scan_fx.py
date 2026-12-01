#!/usr/bin/env python3
"""Render dynamic CE EMPIRE Scan HUD (with official CE mascot + 5-step progress bar) -> +USDT reveal MP4."""
import math
import os
import shutil
import subprocess
import sys
import tempfile
import cv2
import numpy as np

slip_arg = sys.argv[1] if len(sys.argv) > 1 else ""
thb = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
rate = float(sys.argv[3]) if len(sys.argv) > 3 else 34.0
usdt = float(sys.argv[4]) if len(sys.argv) > 4 else (thb / rate if rate else 0.0)
bank = (sys.argv[5] if len(sys.argv) > 5 else "BANK").upper()
kind = sys.argv[6] if len(sys.argv) > 6 else "ok"  # "ok" | "review" | "alert"
out_mp4 = sys.argv[7]
out_webm = sys.argv[8] if len(sys.argv) > 8 else ""

HERE = os.path.dirname(os.path.abspath(__file__))
BG_PATH = os.path.join(HERE, "..", "assets", "animations", "scan_hud_bg.jpg")

W, H, FPS, FRAMES = 640, 360, 20, 56  # 2.8s: 0..24 step 1 OCR scan, 24..56 step 3 IN / step 2 MATCH reveal

bg = cv2.imread(BG_PATH)
if bg is None:
    bg = np.zeros((H, W, 3), dtype=np.uint8)
    bg[:] = (22, 14, 9)
else:
    bg = cv2.resize(bg, (W, H), interpolation=cv2.INTER_AREA)

# Center "Scan here" rounded box in 3DFACE69-2C09-4563-8221-C2F8ABE4CE33.jpg (above the CE robot's head!)
vp_x0, vp_y0, vp_x1, vp_y1 = int(W * 0.365), int(H * 0.225), int(W * 0.635), int(H * 0.575)
slip_canvas = bg.copy()
slip_img = cv2.imread(slip_arg) if (slip_arg and slip_arg != "-" and os.path.isfile(slip_arg)) else None
if slip_img is not None:
    max_h = vp_y1 - vp_y0 - 8
    max_w = vp_x1 - vp_x0 - 16
    sh, sw = slip_img.shape[:2]
    scale = min(max_w / max(1, sw), max_h / max(1, sh))
    nw, nh = max(36, int(sw * scale)), max(48, int(sh * scale))
    sx = (vp_x0 + vp_x1) // 2 - nw // 2
    sy = vp_y0 + (vp_y1 - vp_y0 - nh) // 2
    resized = cv2.resize(slip_img, (nw, nh), interpolation=cv2.INTER_AREA)
    cv2.rectangle(slip_canvas, (sx - 3, sy - 3), (sx + nw + 3, sy + nh + 3), (75, 55, 25), -1)
    slip_canvas[sy:sy + nh, sx:sx + nw] = resized

CYAN = (255, 224, 63)
GOLD = (55, 195, 245)
GREEN = (120, 240, 110)
ORANGE = (55, 120, 255)
WHITE = (250, 252, 255)
ACCENT = GREEN if kind == "ok" else (ORANGE if kind == "alert" else GOLD)
STEP_NAMES = ["1 OCR", "2 MATCH", "3 IN", "4 WAIT", "5 DONE"]

def draw_step_bar(frame, active_idx, accent):
    bar_h = 30
    ov = frame.copy()
    cv2.rectangle(ov, (0, 0), (W, bar_h), (16, 10, 5), -1)
    frame[:] = cv2.addWeighted(ov, 0.88, frame, 0.12, 0)
    cv2.line(frame, (0, bar_h), (W, bar_h), (95, 75, 35), 1, cv2.LINE_AA)
    slot_w = W // 5
    for idx, label in enumerate(STEP_NAMES):
        x0 = idx * slot_w + 8
        x1 = (idx + 1) * slot_w - 8
        yc = bar_h // 2
        is_active = (idx == active_idx)
        is_done = (idx < active_idx)
        bg_col = accent if is_active else ((45, 75, 45) if is_done else (32, 24, 16))
        txt_col = (15, 12, 8) if is_active else ((140, 235, 145) if is_done else (155, 170, 190))
        cv2.rectangle(frame, (x0, 4), (x1, bar_h - 4), bg_col, -1)
        cv2.rectangle(frame, (x0, 4), (x1, bar_h - 4), accent if is_active else (75, 65, 45), 1, cv2.LINE_AA)
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.40, 2 if is_active else 1)
        cv2.putText(frame, label, ((x0 + x1 - tw) // 2, yc + th // 2), cv2.FONT_HERSHEY_SIMPLEX, 0.40, txt_col, 2 if is_active else 1, cv2.LINE_AA)

tmp = tempfile.mkdtemp()
for f in range(FRAMES):
    frame = slip_canvas.copy()
    if f < 24:
        # Phase 1: Step [1 OCR] highlighted — cyan laser scans slip inside "Scan here" frame while CE mascot points up!
        p = f / 23.0
        sweep = p * 2 if p <= 0.5 else (1.0 - p) * 2
        ly = int(vp_y0 + 6 + (vp_y1 - vp_y0 - 12) * sweep)
        glow = frame.copy()
        cv2.rectangle(glow, (vp_x0 - 6, max(vp_y0, ly - 10)), (vp_x1 + 6, min(vp_y1, ly + 10)), CYAN, -1)
        frame = cv2.addWeighted(glow, 0.30, frame, 0.70, 0)
        cv2.line(frame, (vp_x0 - 6, ly), (vp_x1 + 6, ly), WHITE, 2, cv2.LINE_AA)
        draw_step_bar(frame, 0, CYAN)
    else:
        # Phase 2: Step [3 IN] (or [2 MATCH] if review/alert) highlighted — reveal converted +XX.XX USDT above the CE robot!
        target_step = 2 if kind == "ok" else 1
        t = min(1.0, (f - 24) / 8.0)
        pulse = 0.5 + 0.5 * math.sin((f - 24) * 0.35)

        cw, ch = int(420 * (0.88 + 0.12 * t)), int(146 * (0.88 + 0.12 * t))
        cx0, cy0 = W // 2 - cw // 2, int(H * 0.19)
        cx1, cy1 = cx0 + cw, cy0 + ch

        card = frame.copy()
        cv2.rectangle(card, (cx0, cy0), (cx1, cy1), (24, 15, 8), -1)
        frame = cv2.addWeighted(card, 0.94, frame, 0.06, 0)
        cv2.rectangle(frame, (cx0, cy0), (cx1, cy1), ACCENT, 2, cv2.LINE_AA)
        pad = int(4 + 5 * pulse)
        halo = frame.copy()
        cv2.rectangle(halo, (cx0 - pad, cy0 - pad), (cx1 + pad, cy1 + pad), CYAN, 1, cv2.LINE_AA)
        frame = cv2.addWeighted(halo, 0.45, frame, 0.55, 0)

        if t > 0.45:
            thb_str = f"THB {thb:,.2f}   @ {rate:.2f}   [{bank}]" if thb > 0 else f"RATE {rate:.2f} THB/USDT"
            (tw1, _), _ = cv2.getTextSize(thb_str, cv2.FONT_HERSHEY_SIMPLEX, 0.48, 1)
            cv2.putText(frame, thb_str, (W // 2 - tw1 // 2, cy0 + 28), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (205, 220, 235), 1, cv2.LINE_AA)
            cv2.line(frame, (cx0 + 22, cy0 + 40), (cx1 - 22, cy0 + 40), (80, 60, 35), 1, cv2.LINE_AA)

            cnt = min(1.0, (f - 25) / 8.0)
            shown_usdt = usdt * cnt
            label_big = f"+ {shown_usdt:,.2f} USDT" if usdt > 0 else "SCAN VERIFIED"
            (tw2, _), _ = cv2.getTextSize(label_big, cv2.FONT_HERSHEY_SIMPLEX, 1.08, 3)
            cv2.putText(frame, label_big, (W // 2 - tw2 // 2, cy0 + 94), cv2.FONT_HERSHEY_SIMPLEX, 1.08, ACCENT, 3, cv2.LINE_AA)

            sub = "STEP 3 · VAULT IN (READY)" if kind == "ok" else ("STEP 2 · BANK ALERT" if kind == "alert" else "STEP 2 · MATCH REVIEW")
            (tw3, _), _ = cv2.getTextSize(sub, cv2.FONT_HERSHEY_SIMPLEX, 0.46, 2)
            cv2.putText(frame, sub, (W // 2 - tw3 // 2, cy0 + 130), cv2.FONT_HERSHEY_SIMPLEX, 0.46, CYAN if kind == "ok" else ACCENT, 2, cv2.LINE_AA)

        draw_step_bar(frame, target_step, ACCENT)

    cv2.imwrite(os.path.join(tmp, f"f_{f:03d}.png"), frame)

ffmpeg_bin = shutil.which("ffmpeg")
if not ffmpeg_bin:
    try:
        import imageio_ffmpeg
        ffmpeg_bin = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        ffmpeg_bin = None

if ffmpeg_bin:
    subprocess.run([
        ffmpeg_bin, "-y", "-framerate", str(FPS), "-i", os.path.join(tmp, "f_%03d.png"),
        "-c:v", "libx264", "-profile:v", "baseline", "-level", "3.0",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", out_mp4
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    if out_webm:
        subprocess.run([
            ffmpeg_bin, "-y", "-framerate", str(FPS), "-i", os.path.join(tmp, "f_%03d.png"),
            "-c:v", "libvpx-vp9", "-b:v", "280k", "-pix_fmt", "yuv420p", "-an", out_webm
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
else:
    vw = cv2.VideoWriter(out_mp4, cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    for f in range(FRAMES):
        vw.write(cv2.imread(os.path.join(tmp, f"f_{f:03d}.png")))
    vw.release()

shutil.rmtree(tmp)
print(out_mp4)
