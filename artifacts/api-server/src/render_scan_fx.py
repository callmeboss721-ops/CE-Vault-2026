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

# Clear the center viewport of the HUD so we can composite the actual slip cleanly
vp_x0, vp_y0, vp_x1, vp_y1 = int(W * 0.045), int(H * 0.255), int(W * 0.955), int(H * 0.905)
bg_clean = bg.copy()
bg_clean[vp_y0:vp_y1, vp_x0:vp_x1] = (20, 12, 6)

# Place slip image (actual uploaded slip if provided, else keep original center slip from HUD)
slip_canvas = bg_clean.copy()
slip_img = cv2.imread(slip_arg) if (slip_arg and slip_arg != "-" and os.path.isfile(slip_arg)) else None
if slip_img is not None:
    max_h = vp_y1 - vp_y0 - 14
    max_w = int((vp_x1 - vp_x0) * 0.42)
    sh, sw = slip_img.shape[:2]
    scale = min(max_w / max(1, sw), max_h / max(1, sh))
    nw, nh = max(40, int(sw * scale)), max(60, int(sh * scale))
    resized = cv2.resize(slip_img, (nw, nh), interpolation=cv2.INTER_AREA)
    sx = W // 2 - nw // 2
    sy = vp_y0 + (vp_y1 - vp_y0 - nh) // 2
    cv2.rectangle(slip_canvas, (sx - 5, sy - 5), (sx + nw + 5, sy + nh + 5), (75, 45, 20), -1)
    slip_canvas[sy:sy + nh, sx:sx + nw] = resized
    slip_box = (sx, sy, sx + nw, sy + nh)
else:
    # Keep the slip from the original HUD template
    slip_canvas = bg.copy()
    sx, sy = int(W * 0.42), int(H * 0.28)
    slip_box = (sx, sy, int(W * 0.58), int(H * 0.88))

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

    if f < 24:
        # Phase 1: Laser scanning down & up across the slip
        p = f / 23.0
        sweep = p * 2 if p <= 0.5 else (1.0 - p) * 2
        ly = int(vp_y0 + 10 + (vp_y1 - vp_y0 - 20) * sweep)
        glow = frame.copy()
        cv2.rectangle(glow, (vp_x0 + 8, max(vp_y0, ly - 12)), (vp_x1 - 8, min(vp_y1, ly + 12)), CYAN, -1)
        frame = cv2.addWeighted(glow, 0.25, frame, 0.75, 0)
        cv2.line(frame, (vp_x0 + 8, ly), (vp_x1 - 8, ly), WHITE, 2, cv2.LINE_AA)
        # Corner brackets around slip
        bx0, by0, bx1, by1 = slip_box
        cv2.rectangle(frame, (bx0 - 4, by0 - 4), (bx1 + 4, by1 + 4), CYAN, 1, cv2.LINE_AA)
        dots = "." * ((f // 4) % 4)
        cv2.putText(frame, f"READING SLIP{dots}", (int(W * 0.06), int(H * 0.962)), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (200, 215, 230), 1, cv2.LINE_AA)
    else:
        # Phase 2: Dim slip & reveal glowing converted USDT HUD card!
        t = min(1.0, (f - 24) / 8.0)  # quick 0.4s pop-in, then hold & pulse
        pulse = 0.5 + 0.5 * math.sin((f - 24) * 0.35)

        dark = frame.copy()
        cv2.rectangle(dark, (vp_x0, vp_y0), (vp_x1, vp_y1), (14, 9, 5), -1)
        frame = cv2.addWeighted(dark, 0.72 * t, frame, 1.0 - 0.72 * t, 0)

        # Slide slip preview slightly left or keep subtle behind card; draw main HUD conversion card
        cw, ch = int(430 * (0.88 + 0.12 * t)), int(178 * (0.88 + 0.12 * t))
        cx0, cy0 = W // 2 - cw // 2, (vp_y0 + vp_y1) // 2 - ch // 2
        cx1, cy1 = cx0 + cw, cy0 + ch

        card = frame.copy()
        cv2.rectangle(card, (cx0, cy0), (cx1, cy1), (28, 18, 10), -1)
        frame = cv2.addWeighted(card, 0.92, frame, 0.08, 0)
        cv2.rectangle(frame, (cx0, cy0), (cx1, cy1), ACCENT, 2, cv2.LINE_AA)
        # Outer pulse halo
        pad = int(4 + 5 * pulse)
        halo = frame.copy()
        cv2.rectangle(halo, (cx0 - pad, cy0 - pad), (cx1 + pad, cy1 + pad), CYAN, 1, cv2.LINE_AA)
        frame = cv2.addWeighted(halo, 0.45, frame, 0.55, 0)

        if t > 0.45:
            # Top line: THB -> RATE
            thb_str = f"THB {thb:,.2f}   @ {rate:.2f}   [{bank}]" if thb > 0 else f"RATE {rate:.2f} THB/USDT"
            (tw1, _), _ = cv2.getTextSize(thb_str, cv2.FONT_HERSHEY_SIMPLEX, 0.50, 1)
            cv2.putText(frame, thb_str, (W // 2 - tw1 // 2, cy0 + 34), cv2.FONT_HERSHEY_SIMPLEX, 0.50, (205, 220, 235), 1, cv2.LINE_AA)

            # Divider
            cv2.line(frame, (cx0 + 24, cy0 + 48), (cx1 - 24, cy0 + 48), (75, 55, 35), 1, cv2.LINE_AA)

            # Big glowing USDT amount (count-up during reveal, then hold)
            cnt = min(1.0, (f - 25) / 8.0)
            shown_usdt = usdt * cnt
            usdt_num = f"{shown_usdt:,.2f}" if usdt > 0 else "READY"
            label_big = f"+ {usdt_num} USDT" if usdt > 0 else "SCAN VERIFIED"
            (tw2, _), _ = cv2.getTextSize(label_big, cv2.FONT_HERSHEY_SIMPLEX, 1.15, 3)
            cv2.putText(frame, label_big, (W // 2 - tw2 // 2, cy0 + 108), cv2.FONT_HERSHEY_SIMPLEX, 1.15, ACCENT, 3, cv2.LINE_AA)

            # Sub-badge
            sub = "VERIFIED - READY TO SEND" if kind == "ok" else ("CHECK REQUIRED" if kind == "alert" else "REVIEW BEFORE SEND")
            (tw3, _), _ = cv2.getTextSize(sub, cv2.FONT_HERSHEY_SIMPLEX, 0.50, 2)
            cv2.putText(frame, sub, (W // 2 - tw3 // 2, cy0 + 150), cv2.FONT_HERSHEY_SIMPLEX, 0.50, CYAN if kind == "ok" else ACCENT, 2, cv2.LINE_AA)

        bot_txt = f"CONVERTED: {usdt:,.2f} USDT" if usdt > 0 else "SLIP PROCESSED"
        cv2.putText(frame, bot_txt, (int(W * 0.06), int(H * 0.962)), cv2.FONT_HERSHEY_SIMPLEX, 0.52, ACCENT, 2, cv2.LINE_AA)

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
