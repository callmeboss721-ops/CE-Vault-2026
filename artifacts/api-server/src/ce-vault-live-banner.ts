/**
 * CE VAULT · Live Data Banner & Animated Video HUD Engine (v4.0)
 * เปลี่ยนแบนเนอร์ตกแต่งให้เป็น "Live Data Banner" ที่แสดงตัวเลขผลลัพธ์จริงแบบอัตโนมัติและมีประสิทธิภาพสูง:
 *
 * สถาปัตยกรรม 2 ระดับ (Dual-Mode Performance):
 * 1. Fast Live PNG (`renderLiveBannerPng`):
 *    - ใช้ `sharp` + SVG HUD Overlay (~30-60ms/ภาพ) เหมาะกับงานเรียลไทม์ที่ตัวเลขเปลี่ยนทุกวินาที
 * 2. Live Animated MP4 (`renderLiveBannerMp4`):
 *    - ซ้อน SVG/PNG HUD ตัวเลขจริงลงบนคลิปแอนิเมชัน `.mp4` เดิมด้วย `ffmpeg` (preset ultrafast/superfast)
 *    - มี In-Memory LRU Cache เก็บ Telegram `file_id` / Buffer หากข้อมูลไม่เปลี่ยนไม่ต้องเรนเดอร์ซ้ำ
 *    - มี Auto-Fallback: หากเครื่องไม่มี `ffmpeg` หรือเรนเดอร์เกินเวลา จะสลับกลับไปส่ง Fast Live PNG อัตโนมัติ
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import { fmtClean } from "../../ce-vault/src/ce-vault-messages";
import type { VaultMediaKey } from "../../ce-vault/src/ce-vault-messages";

const execFileAsync = promisify(execFile);

/**
 * ffmpeg binary: ใช้ FFMPEG_PATH ถ้ามี (เช่น imageio-ffmpeg ใน .venv บน Render) ไม่งั้นใช้ "ffmpeg" ใน PATH
 */
function ffmpegBin(): string {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

export type LiveBannerKind =
  | "OCR_RESULT"
  | "TODAY_LEDGER"
  | "LIVE_RATE"
  | "BATCH_RESULT"
  | "TX_SETTLED"
  | "TX_WAIT";

export interface LiveBannerData {
  kind: LiveBannerKind;
  room?: string;
  txId?: string;
  bankCode?: string;
  thb?: number;
  usdt?: number;
  rate?: number;
  marketRate?: number;
  // สำหรับ TODAY_LEDGER
  totalInThb?: number;
  totalOutUsdt?: number;
  netProfitThb?: number;
  remainingUsdt?: number;
  txCount?: number;
  // สำหรับ BATCH_RESULT
  batchCount?: number;
  readyCount?: number;
  alertCount?: number;
}

export interface RenderedBanner {
  buffer: Buffer;
  format: "mp4" | "png";
  cacheKey: string;
  renderMs: number;
}

const W = 960;
const H = 540;

const KIND_MEDIA_MAP: Record<LiveBannerKind, VaultMediaKey> = {
  OCR_RESULT: "ocr.mp4",
  TODAY_LEDGER: "ledger.mp4",
  LIVE_RATE: "rate.mp4",
  BATCH_RESULT: "batch.mp4",
  TX_SETTLED: "settled.mp4",
  TX_WAIT: "wait.mp4",
};

function escXml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * สร้าง SVG HUD Layer (960x540 พื้นหลังโปร่งใส) ที่มีตัวเลขผลลัพธ์จริง
 * วางในตำแหน่งพื้นที่ว่างด้านล่างซ้าย/ขวาของแบนเนอร์แต่ละแบบไม่ให้บังหน้าหุ่น CE
 */
export function buildLiveHudSvg(data: LiveBannerData): Buffer {
  const roomTag = data.room ? escXml(data.room) : "CE VAULT";
  let body = "";

  if (data.kind === "OCR_RESULT") {
    const thb = fmtClean(data.thb ?? 0, 0);
    const usdt = fmtClean(data.usdt ?? 0, 2);
    const rate = fmtClean(data.rate ?? 0, 2);
    const bank = escXml((data.bankCode || "BANK").toUpperCase());

    // การ์ดผลลัพธ์ OCR วางตรงกลางกรอบสแกนบนแบนเนอร์ ocr.mp4
    body = `
      <g transform="translate(275, 165)">
        <rect x="0" y="0" width="410" height="122" rx="16" fill="#061020" fill-opacity="0.92" stroke="#44d895" stroke-width="2.5"/>
        <rect x="135" y="10" width="140" height="22" rx="11" fill="#44d895" fill-opacity="0.18" stroke="#44d895" stroke-width="1"/>
        <text x="205" y="25" text-anchor="middle" class="tag-green">${bank} · OCR VERIFIED</text>
        <text x="205" y="68" text-anchor="middle" class="num-lg-gold">+ ${usdt} USDT</text>
        <text x="205" y="100" text-anchor="middle" class="sub-white">฿${thb} THB  ·  เรท ${rate} (${roomTag})</text>
      </g>
    `;
  } else if (data.kind === "TODAY_LEDGER") {
    const tIn = fmtClean(data.totalInThb ?? 0, 0);
    const tOut = fmtClean(data.totalOutUsdt ?? 0, 2);
    const profit = fmtClean(Math.abs(data.netProfitThb ?? 0), 0);
    const pSign = (data.netProfitThb ?? 0) >= 0 ? "+" : "-";
    const rem = fmtClean(data.remainingUsdt ?? 0, 2);

    // แถบ KPI 4 ช่องแบบโปร่งแสงด้านล่างของ ledger.mp4
    body = `
      <g transform="translate(46, 408)">
        <rect x="0" y="0" width="868" height="92" rx="14" fill="#061020" fill-opacity="0.88" stroke="#3fe0ff" stroke-opacity="0.6" stroke-width="1.5"/>
        <text x="24" y="28" class="lbl-muted">INCOMING (${roomTag})</text>
        <text x="24" y="64" class="num-md-green">฿${tIn}</text>

        <line x1="225" y1="16" x2="225" y2="76" stroke="#3fe0ff" stroke-opacity="0.22"/>
        <text x="245" y="28" class="lbl-muted">OUTGOING</text>
        <text x="245" y="64" class="num-md-white">${tOut} USDT</text>

        <line x1="455" y1="16" x2="455" y2="76" stroke="#3fe0ff" stroke-opacity="0.22"/>
        <text x="475" y="28" class="lbl-muted">REMAINING</text>
        <text x="475" y="64" class="num-md-cyan">${rem} USDT</text>

        <line x1="675" y1="16" x2="675" y2="76" stroke="#3fe0ff" stroke-opacity="0.22"/>
        <text x="695" y="28" class="lbl-muted">NET PROFIT</text>
        <text x="695" y="64" class="num-md-gold">${pSign}฿${profit}</text>
      </g>
    `;
  } else if (data.kind === "LIVE_RATE") {
    const rate = fmtClean(data.rate ?? 0, 2);
    const mkt = data.marketRate ? fmtClean(data.marketRate, 2) : null;
    const spread =
      data.rate && data.marketRate ? fmtClean(data.rate - data.marketRate, 2) : null;

    // การ์ดแสดงตัวเลขเรทจริงขนาดใหญ่ด้านล่างซ้ายของ rate.mp4
    body = `
      <g transform="translate(54, 396)">
        <rect x="0" y="0" width="440" height="100" rx="14" fill="#061020" fill-opacity="0.90" stroke="#d4af37" stroke-width="1.8"/>
        <text x="22" y="28" class="lbl-cyan">SELL RATE · ${roomTag}</text>
        <text x="22" y="72" class="num-xl-gold">${rate} <tspan class="unit-sm">THB / USDT</tspan></text>
        ${
          mkt
            ? `<text x="418" y="30" text-anchor="end" class="lbl-muted">MKT ${mkt}</text>
               <text x="418" y="70" text-anchor="end" class="tag-green">+${spread}</text>`
            : ""
        }
      </g>
    `;
  } else if (data.kind === "BATCH_RESULT") {
    const count = fmtClean(data.batchCount ?? 0, 0);
    const tIn = fmtClean(data.totalInThb ?? 0, 0);
    const tOut = fmtClean(data.totalOutUsdt ?? 0, 2);
    const ready = fmtClean(data.readyCount ?? 0, 0);
    const alert = fmtClean(data.alertCount ?? 0, 0);

    body = `
      <g transform="translate(54, 396)">
        <rect x="0" y="0" width="480" height="100" rx="14" fill="#061020" fill-opacity="0.90" stroke="#3fe0ff" stroke-width="1.8"/>
        <text x="22" y="28" class="lbl-cyan">BATCH ${count} SLIPS · ${roomTag}</text>
        <text x="22" y="68" class="num-md-gold">฿${tIn}  →  ${tOut} USDT</text>
        <text x="22" y="89" class="sub-white"><tspan fill="#44d895">●</tspan> พร้อมโอน ${ready} ใบ   ·   <tspan fill="#ff6b6b">●</tspan> แจ้งเตือน ${alert} ใบ</text>
      </g>
    `;
  } else {
    // TX_SETTLED / TX_WAIT
    const isSettled = data.kind === "TX_SETTLED";
    const border = isSettled ? "#44d895" : "#d4af37";
    const txId = escXml(data.txId || "#CE-TX");
    const thb = fmtClean(data.thb ?? 0, 0);
    const usdt = fmtClean(data.usdt ?? 0, 2);

    body = `
      <g transform="translate(54, 404)">
        <rect x="0" y="0" width="430" height="92" rx="14" fill="#061020" fill-opacity="0.90" stroke="${border}" stroke-width="1.8"/>
        <text x="20" y="27" class="lbl-cyan">${txId} · ${isSettled ? "SETTLED" : "PROCESSING"}</text>
        <text x="20" y="67" class="num-md-gold">${usdt} USDT <tspan class="unit-sm">(฿${thb})</tspan></text>
      </g>
    `;
  }

  return Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <style>
        .tag-green   { font: 700 13px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #44d895; }
        .lbl-cyan    { font: 700 14px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #3fe0ff; letter-spacing: 0.8px; }
        .lbl-muted   { font: 700 12px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #9fb4cc; letter-spacing: 0.6px; }
        .num-xl-gold { font: 800 34px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .num-lg-gold { font: 800 30px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .num-md-gold { font: 800 24px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .num-md-green{ font: 800 24px 'DejaVu Sans', sans-serif; fill: #44d895; }
        .num-md-cyan { font: 800 24px 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
        .num-md-white{ font: 800 24px 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .unit-sm     { font: 600 16px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #cbd5e1; }
        .sub-white   { font: 600 15px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
      </style>
      ${body}
    </svg>
  `);
}

/**
 * In-Memory LRU Cache (เก็บทั้ง Buffer และ Telegram file_id เพื่อส่งซ้ำได้ทันทีใน 0ms)
 */
class BannerCache {
  private map = new Map<string, { buffer?: Buffer; fileId?: string }>();
  private readonly maxEntries: number;

  constructor(maxEntries = 120) {
    this.maxEntries = maxEntries;
  }

  get(key: string) {
    const val = this.map.get(key);
    if (!val) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, val: { buffer?: Buffer; fileId?: string }) {
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest) this.map.delete(oldest);
    }
    this.map.set(key, val);
  }
}

export const liveBannerCache = new BannerCache(120);

export function makeBannerCacheKey(data: LiveBannerData, mode: "png" | "mp4"): string {
  return crypto
    .createHash("sha1")
    .update(JSON.stringify({ mode, ...data }))
    .digest("hex")
    .slice(0, 16);
}

/**
 * โหมดที่ 1: Fast Live PNG (~35ms) — ซ้อนตัวเลขจริงลงบนเฟรมภาพฐานทันที
 */
export async function renderLiveBannerPng(
  data: LiveBannerData,
  baseImagePath: string
): Promise<RenderedBanner> {
  const t0 = Date.now();
  const cacheKey = makeBannerCacheKey(data, "png");
  const hit = liveBannerCache.get(cacheKey);
  if (hit?.buffer) {
    return { buffer: hit.buffer, format: "png", cacheKey, renderMs: 0 };
  }

  const hudSvg = buildLiveHudSvg(data);
  const buffer = await sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite([{ input: hudSvg, left: 0, top: 0 }])
    .png({ compressionLevel: 7 })
    .toBuffer();

  liveBannerCache.set(cacheKey, { buffer });
  return { buffer, format: "png", cacheKey, renderMs: Date.now() - t0 };
}

/**
 * โหมดที่ 2: Live Animated MP4 (~0.8-1.5s) — ซ้อนตัวเลขจริงลงบนคลิป MP4 เดิมด้วย ffmpeg
 * มี Fallback อัตโนมัติเป็น PNG หาก ffmpeg ไม่พร้อมใช้งาน
 */
export async function renderLiveBannerMp4(
  data: LiveBannerData,
  mediaDir: string,
  fallbackPngPath?: string
): Promise<RenderedBanner> {
  const t0 = Date.now();
  const cacheKey = makeBannerCacheKey(data, "mp4");
  const hit = liveBannerCache.get(cacheKey);
  if (hit?.buffer) {
    return { buffer: hit.buffer, format: "mp4", cacheKey, renderMs: 0 };
  }

  const mediaFile = KIND_MEDIA_MAP[data.kind];
  const srcVideo = path.join(mediaDir, mediaFile);
  const tmpId = `${cacheKey}_${Date.now()}`;
  const tmpHud = path.join(os.tmpdir(), `hud_${tmpId}.png`);
  const tmpOut = path.join(os.tmpdir(), `live_${tmpId}.mp4`);

  try {
    // 1. แปลง SVG HUD เป็น PNG โปร่งใสด้วย sharp (เร็ว ~15ms)
    const hudPng = await sharp(buildLiveHudSvg(data)).png().toBuffer();
    await fs.promises.writeFile(tmpHud, hudPng);

    // 2. กำหนดเวลาให้ HUD เด้งขึ้นบนคลิป (OCR ขึ้นตอนวินาทีที่ 1.8, แบบอื่นขึ้นตลอดคลิป)
    const overlayFilter =
      data.kind === "OCR_RESULT"
        ? "[0:v][1:v]overlay=0:0:enable='gte(t,1.6)'"
        : "[0:v][1:v]overlay=0:0";

    await execFileAsync(
      ffmpegBin(),
      [
        "-y",
        "-i", srcVideo,
        "-i", tmpHud,
        "-filter_complex", overlayFilter,
        "-an",
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "22",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        tmpOut,
      ],
      { timeout: 12000 }
    );

    const buffer = await fs.promises.readFile(tmpOut);
    liveBannerCache.set(cacheKey, { buffer });
    return { buffer, format: "mp4", cacheKey, renderMs: Date.now() - t0 };
  } catch (err) {
    // Fallback ไป Fast Live PNG ถ้า ffmpeg ไม่พร้อมหรือไม่ทันเวลา
    if (fallbackPngPath && fs.existsSync(fallbackPngPath)) {
      return renderLiveBannerPng(data, fallbackPngPath);
    }
    throw err;
  } finally {
    fs.promises.unlink(tmpHud).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}