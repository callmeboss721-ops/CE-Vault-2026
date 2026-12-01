#!/usr/bin/env python3
"""Render dynamic CE SCAN -> USDT reveal MP4 animation on top of the CE SCAN HUD."""
import math
import os
import shutil
import subprocess
import sys
import tempfile
import cv2
import numpy as np

# Usage: render_scan_fx.py <slip_img_or_none> <thb> <rate> <usdt> <bank> <status_kind> <out_mp4> [out_webm]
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

W, H, FPS, FRAMES = 640, 360, 20, 56  # 2.8s: 0..24 scan slip, 24..56 reveal USDT

bg = cv2.imread(BG_PATH)
if bg is None:
    bg = np.zeros((H, W, 3), dtype=np.uint8)
    bg[:] = (22, 14, 9)
else:
    bg = cv2.resize(bg, (W, H), interpolation=cv2.INTER_AREA)

# Viewport inside the new CE VISION HUD (between gold corner brackets)
vp_x0, vp_y0, vp_x1, vp_y1 = int(W * 0.146), int(H * 0.198), int(W * 0.896), int(H * 0.845)
slip_canvas = bg.copy()
slip_img = cv2.imread(slip_arg) if (slip_arg and slip_arg != "-" and os.path.isfile(slip_arg)) else None
if slip_img is not None:
    max_h = vp_y1 - vp_y0 - 12
    max_w = int((vp_x1 - vp_x0) * 0.44)
    sh, sw = slip_img.shape[:2]
    scale = min(max_w / max(1, sw), max_h / max(1, sh))
    nw, nh = max(40, int(sw * scale)), max(60, int(sh * scale))
    sx = (vp_x0 + vp_x1) // 2 - nw // 2
    sy = vp_y0 + (vp_y1 - vp_y0 - nh) // 2
    resized = cv2.resize(slip_img, (nw, nh), interpolation=cv2.INTER_AREA)
    cv2.rectangle(slip_canvas, (sx - 4, sy - 4), (sx + nw + 4, sy + nh + 4), (75, 48, 22), -1)
    slip_canvas[sy:sy + nh, sx:sx + nw] = resized
    slip_box = (sx, sy, sx + nw, sy + nh)
else:
    # Draw stylized sleek digital slip silhouette when no image file is passed
    nw, nh = 136, int((vp_y1 - vp_y0) * 0.84)
    sx = (vp_x0 + vp_x1) // 2 - nw // 2
    sy = vp_y0 + (vp_y1 - vp_y0 - nh) // 2
    cv2.rectangle(slip_canvas, (sx, sy), (sx + nw, sy + nh), (38, 26, 16), -1)
    cv2.rectangle(slip_canvas, (sx, sy), (sx + nw, sy + nh), (190, 160, 70), 1, cv2.LINE_AA)
    for k in range(5):
        ly_line = sy + 24 + k * 26
        cv2.line(slip_canvas, (sx + 16, ly_line), (sx + nw - 16, ly_line), (110, 90, 60), 2, cv2.LINE_AA)
    slip_box = (sx, sy, sx + nw, sy + nh)

# Colors (BGR)
CYAN = (255, 224, 63)
GOLD = (55, 185, 235)
GREEN = (120, 240, 110)
ORANGE = (55, 140, 255)
WHITE = (250, 252, 255)
ACCENT = GREEN if kind == "ok" else (ORANGE if kind == "alert" else GOLD)

tmp = tempfile.mkdtemp()
for f in range(FRAMES):
    frame = slip_canvas.copy()
    # Cover bottom-left "READING SLIP" area so we can animate status text cleanly
    cv2.rectangle(frame, (int(W * 0.05), int(H * 0.915)), (int(W * 0.55), int(H * 0.985)), (16, 10, 5), -1)

    cx_mid = (vp_x0 + vp_x1) // 2
    if f < 24:
        # Phase 1: Laser scanning down & up across the slip
        p = f / 23.0
        sweep = p * 2 if p <= 0.5 else (1.0 - p) * 2
        ly = int(vp_y0 + 10 + (vp_y1 - vp_y0 - 20) * sweep)
        glow = frame.copy()
        cv2.rectangle(glow, (vp_x0 + 8, max(vp_y0, ly - 12)), (vp_x1 - 8, min(vp_y1, ly + 12)), CYAN, -1)
        frame = cv2.addWeighted(glow, 0.25, frame, 0.75, 0)
        cv2.line(frame, (vp_x0 + 8, ly), (vp_x1 - 8, ly), WHITE, 2, cv2.LINE_AA)
        bx0, by0, bx1, by1 = slip_box
        cv2.rectangle(frame, (bx0 - 4, by0 - 4), (bx1 + 4, by1 + 4), CYAN, 1, cv2.LINE_AA)
        dots = "." * ((f // 4) % 4)
        cv2.putText(frame, f"CE VISION · SCANNING SLIP{dots}", (vp_x0, int(H * 0.935)), cv2.FONT_HERSHEY_SIMPLEX, 0.50, (200, 215, 230), 1, cv2.LINE_AA)
    else:
        # Phase 2: Dim slip & reveal glowing converted USDT HUD card!
        t = min(1.0, (f - 24) / 8.0)
        pulse = 0.5 + 0.5 * math.sin((f - 24) * 0.35)

        dark = frame.copy()
        cv2.rectangle(dark, (vp_x0 + 4, vp_y0 + 4), (vp_x1 - 4, vp_y1 - 4), (14, 9, 5), -1)
        frame = cv2.addWeighted(dark, 0.76 * t, frame, 1.0 - 0.76 * t, 0)

        cw, ch = int(410 * (0.88 + 0.12 * t)), int(172 * (0.88 + 0.12 * t))
        cx0, cy0 = cx_mid - cw // 2, (vp_y0 + vp_y1) // 2 - ch // 2
        cx1, cy1 = cx0 + cw, cy0 + ch

        card = frame.copy()
        cv2.rectangle(card, (cx0, cy0), (cx1, cy1), (28, 18, 10), -1)
        frame = cv2.addWeighted(card, 0.92, frame, 0.08, 0)
        cv2.rectangle(frame, (cx0, cy0), (cx1, cy1), ACCENT, 2, cv2.LINE_AA)
        pad = int(4 + 5 * pulse)
        halo = frame.copy()
        cv2.rectangle(halo, (cx0 - pad, cy0 - pad), (cx1 + pad, cy1 + pad), CYAN, 1, cv2.LINE_AA)
        frame = cv2.addWeighted(halo, 0.45, frame, 0.55, 0)

        if t > 0.45:
            thb_str = f"THB {thb:,.2f}   @ {rate:.2f}   [{bank}]" if thb > 0 else f"RATE {rate:.2f} THB/USDT"
            (tw1, _), _ = cv2.getTextSize(thb_str, cv2.FONT_HERSHEY_SIMPLEX, 0.48, 1)
            cv2.putText(frame, thb_str, (cx_mid - tw1 // 2, cy0 + 34), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (205, 220, 235), 1, cv2.LINE_AA)

            cv2.line(frame, (cx0 + 24, cy0 + 48), (cx1 - 24, cy0 + 48), (75, 55, 35), 1, cv2.LINE_AA)

            cnt = min(1.0, (f - 25) / 8.0)
            shown_usdt = usdt * cnt
            usdt_num = f"{shown_usdt:,.2f}" if usdt > 0 else "READY"
            label_big = f"+ {usdt_num} USDT" if usdt > 0 else "SCAN VERIFIED"
            (tw2, _), _ = cv2.getTextSize(label_big, cv2.FONT_HERSHEY_SIMPLEX, 1.12, 3)
            cv2.putText(frame, label_big, (cx_mid - tw2 // 2, cy0 + 106), cv2.FONT_HERSHEY_SIMPLEX, 1.12, ACCENT, 3, cv2.LINE_AA)

            sub = "CE VISION · VERIFIED" if kind == "ok" else ("CHECK REQUIRED" if kind == "alert" else "REVIEW BEFORE SEND")
            (tw3, _), _ = cv2.getTextSize(sub, cv2.FONT_HERSHEY_SIMPLEX, 0.48, 2)
            cv2.putText(frame, sub, (cx_mid - tw3 // 2, cy0 + 148), cv2.FONT_HERSHEY_SIMPLEX, 0.48, CYAN if kind == "ok" else ACCENT, 2, cv2.LINE_AA)

        bot_txt = f"CE VISION · CONVERTED {usdt:,.2f} USDT" if usdt > 0 else "CE VISION · SLIP PROCESSED"
        cv2.putText(frame, bot_txt, (vp_x0, int(H * 0.935)), cv2.FONT_HERSHEY_SIMPLEX, 0.50, ACCENT, 2, cv2.LINE_AA)

    cv2.imwrite(os.path.join(tmp, f"f_{f:03d}.png"), frame)

# Encode Telegram-ready H.264 MP4 (silent -> autoplays inline as GIF)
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
            "-c:v", "libvpx-vp9", "-b:v", "260k", "-pix_fmt", "yuv420p", "-an", out_webm
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
else:
    # Pure OpenCV MP4 fallback if ffmpeg binary isn't installed on host
    vw = cv2.VideoWriter(out_mp4, cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    for f in range(FRAMES):
        vw.write(cv2.imread(os.path.join(tmp, f"f_{f:03d}.png")))
    vw.release()

shutil.rmtree(tmp)
print(out_mp4)
