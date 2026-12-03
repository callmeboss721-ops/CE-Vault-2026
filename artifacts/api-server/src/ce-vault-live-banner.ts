/**
 * CE VAULT · Giant Hero-Number Live Data Banner Engine (v6.0 Luxury Smooth 30fps · Cinema Edition)
 * ออกแบบใหม่ให้:
 * 1. พื้นหลังซ้ายทึบสนิทเนียนเป็นเนื้อเดียวกับฉาก (#040b15 -> #06101f) 100% ไม่มีตัวหนังสือเก่าซ้อนทะลุ (Zero Ghosting)
 *    และไม่ล้ำไปบังกราฟโฮโลแกรม 3D หรือหุ่นยนต์ด้านขวา
 * 2. ตัวเลขสำคัญโดดเด่นสูงสุดด้วยฟอนต์ Noto Sans Bold + 3D Metallic Gold / Mint / Ice Gradients + เงาลึก (feDropShadow)
 *    พร้อมกรอบกระจก Obsidian Glass ขอบแสง Specular Rim และแถบสีสถานะด้านซ้าย เข้าชุดกับงาน 3D บนการ์ด
 * 3. แอนิเมชัน MP4 ลื่นไหลระดับ 30fps (H.264 High Profile CRF 19) พร้อมเอฟเฟกต์ HUD Smooth Fade-In
 *    และแสงสะท้อนเฉียง (Specular Sheen Sweep) วิ่งผ่านหน้าการ์ดอย่างนุ่มนวล
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import sharp, { type OverlayOptions } from "sharp";
import { fmtClean } from "../../ce-vault/src/ce-vault-messages";
import type { VaultMediaKey } from "../../ce-vault/src/ce-vault-messages";

sharp.cache(false);
sharp.concurrency(1);

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ASSETS_DIR = path.join(__dirname, "..", "assets");

function ensureBannerFontConfig(): void {
  try {
    const fontsDir = path.join(DEFAULT_ASSETS_DIR, "fonts");
    if (!fs.existsSync(fontsDir)) return;
    const confPath = path.join(os.tmpdir(), "ce-vault-fonts.conf");
    const cacheDir = path.join(os.tmpdir(), "ce-vault-fontcache");
    fs.mkdirSync(cacheDir, { recursive: true });
    const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${fontsDir}</dir>
  <dir>/usr/share/fonts</dir>
  <dir>/usr/local/share/fonts</dir>
  <cachedir>${cacheDir}</cachedir>
</fontconfig>
`;
    if (!fs.existsSync(confPath) || fs.readFileSync(confPath, "utf8") !== xml) {
      fs.writeFileSync(confPath, xml, "utf8");
    }
    if (!process.env.FONTCONFIG_FILE) {
      process.env.FONTCONFIG_FILE = confPath;
    }
  } catch {
    /* ignore */
  }
}

ensureBannerFontConfig();

function ffmpegBin(): string {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

const W = 960;
const H = 540;

export type SlipStepKind = "OCR" | "REVIEW" | "IN" | "WAIT" | "OUTGOING" | "SETTLED" | "ALERT";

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
  todayInThb?: number;
  todaySentUsdt?: number;
  todayNetPendingUsdt?: number;
  // สำหรับ TODAY_LEDGER
  totalInThb?: number;
  totalOutUsdt?: number;
  netProfitThb?: number;
  hideProfit?: boolean;
  remainingUsdt?: number;
  sellRate?: number;
  txCount?: number;
  updatedAt?: string;
  // สำหรับ BATCH_RESULT
  batchCount?: number;
  readyCount?: number;
  alertCount?: number;
  // ภาพสลิปจริง (ถ้ามี)
  slipImageBuffer?: Buffer;
}

export interface GiantTxBannerInput {
  step: SlipStepKind;
  txId: string;
  room: string;
  thb: number;
  usdt: number;
  rate: number;
  bankCode: string;
  direction?: "IN" | "OUT";
  usdtCheckMode?: boolean;
  amountBoxLabel?: string;
  bankBoxPrefix?: string;
  todayInThb?: number;
  todayShouldSendUsdt?: number;
  todaySentUsdt?: number;
  todayNetPendingUsdt?: number;
  slipImageBuffer?: Buffer;
}

export interface StepWithSlipInput extends GiantTxBannerInput {}

export interface GiantLedgerBannerInput {
  room: string;
  totalInThb: number;
  totalOutUsdt: number;
  remainingUsdt: number;
  netProfitThb: number;
  hideProfit?: boolean;
  sellRate: number;
  txCount: number;
  updatedAt: string;
}

export interface UsdtSlipOcrInput {
  txId: string;
  room: string;
  usdt: number;
  rate: number;
  thb?: number;
  network?: string;
  txHash?: string;
  direction?: "IN" | "OUT";
  status?: "VERIFIED" | "PENDING_CHAIN" | "HASH_MISMATCH";
  todayInThb?: number;
  todayShouldSendUsdt?: number;
  todaySentUsdt?: number;
  todayNetPendingUsdt?: number;
  slipImageBuffer?: Buffer;
}

export interface RenderedBanner {
  buffer: Buffer;
  format: "mp4" | "png";
  cacheKey: string;
  renderMs: number;
}

const STEP_META: Record<
  SlipStepKind,
  { pill: string; unit: string; color: string; heroFill: string; media: VaultMediaKey }
> = {
  OCR:      { pill: "STEP 1 · OCR VERIFIED", unit: "USDT SETTLEMENT",    color: "#3fe0ff", heroFill: "url(#goldLux)", media: "ocr.mp4" },
  REVIEW:   { pill: "STEP 2 · REVIEW SLIP",  unit: "USDT · รอตรวจสอบ",   color: "#f5cf63", heroFill: "url(#goldLux)", media: "match.mp4" },
  IN:       { pill: "STEP 3 · MONEY IN",     unit: "USDT READY TO SEND", color: "#44d895", heroFill: "url(#goldLux)", media: "in.mp4" },
  ALERT:    { pill: "BANK ALERT · HOLD",     unit: "กรุณาตรวจสอบบัญชี",  color: "#ff4d6a", heroFill: "#ff6b81",       media: "alert.mp4" },
  WAIT:     { pill: "STEP 4 · QUEUE WAIT",   unit: "USDT IN QUEUE",      color: "#f5cf63", heroFill: "url(#goldLux)", media: "wait.mp4" },
  OUTGOING: { pill: "STEP 4 · SENDING",      unit: "USDT SENDING NOW",   color: "#3fe0ff", heroFill: "url(#cyanLux)", media: "outgoing.mp4" },
  SETTLED:  { pill: "STEP 5 · COMPLETED",    unit: "USDT TRANSFERRED ✓", color: "#44d895", heroFill: "url(#mintLux)", media: "settled.mp4" },
};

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

function svgSafeRoom(v: unknown, fallback = "VIP ROOM"): string {
  const cleaned = String(v ?? "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function shortHash(hash?: string): string {
  const h = String(hash || "").trim();
  if (!h) return "—";
  return h.length <= 14 ? h : `${h.slice(0, 6)}...${h.slice(-4)}`;
}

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
export const liveBannerCache = new BannerCache(16);

export function makeBannerCacheKey(data: LiveBannerData, mode: "png" | "mp4"): string {
  const { slipImageBuffer: _omit, ...rest } = data;
  return crypto
    .createHash("sha1")
    .update(JSON.stringify({ v: "cinema6_lux30fps", mode, hasSlip: Boolean(_omit), ...rest }))
    .digest("hex")
    .slice(0, 16);
}

const SHARED_LUXURY_SVG_DEFS = `
  <linearGradient id="goldLux" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#fff9d2"/>
    <stop offset="46%" stop-color="#f5cd5e"/>
    <stop offset="100%" stop-color="#c68f1e"/>
  </linearGradient>
  <linearGradient id="mintLux" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#b8ffe0"/>
    <stop offset="48%" stop-color="#44d895"/>
    <stop offset="100%" stop-color="#18a969"/>
  </linearGradient>
  <linearGradient id="cyanLux" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#d2f8ff"/>
    <stop offset="50%" stop-color="#3fe0ff"/>
    <stop offset="100%" stop-color="#0ea5e9"/>
  </linearGradient>
  <linearGradient id="iceLux" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#ffffff"/>
    <stop offset="100%" stop-color="#dbe9f8"/>
  </linearGradient>
  <linearGradient id="obsidianCard" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#0f223a" stop-opacity="0.96"/>
    <stop offset="100%" stop-color="#071220" stop-opacity="0.98"/>
  </linearGradient>
  <filter id="heroDepth" x="-10%" y="-15%" width="125%" height="135%">
    <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#000000" flood-opacity="0.78"/>
  </filter>
`;

let cachedSheenPng: Buffer | null = null;
async function getSpecularSheenPng(): Promise<Buffer> {
  if (cachedSheenPng) return cachedSheenPng;
  const svg = Buffer.from(`
    <svg width="240" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="luxSheen" x1="0" y1="0" x2="1" y2="0.18">
          <stop offset="0%" stop-color="#fff6cf" stop-opacity="0"/>
          <stop offset="24%" stop-color="#fff6cf" stop-opacity="0.035"/>
          <stop offset="48%" stop-color="#fff9e2" stop-opacity="0.11"/>
          <stop offset="58%" stop-color="#3fe0ff" stop-opacity="0.075"/>
          <stop offset="80%" stop-color="#ffffff" stop-opacity="0.025"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <polygon points="76,0 236,0 160,${H} 0,${H}" fill="url(#luxSheen)"/>
    </svg>
  `);
  cachedSheenPng = await sharp(svg).png().toBuffer();
  return cachedSheenPng;
}

/**
 * 1. SVG HUD ตัวเลขเด่นคมชัดกลมกลืนกับการ์ด 3D สำหรับทุกขั้นตอนสลิป
 */
export function buildGiantTxHudSvg(input: GiantTxBannerInput, hasSlip: boolean): Buffer {
  const st = STEP_META[input.step];
  const isOut = input.direction === "OUT" || input.step === "OUTGOING";
  const sign = isOut ? "-" : input.step === "OCR" || input.step === "IN" ? "+" : "";
  const heroNum = `${sign}${fmtClean(input.usdt, 2)}`;
  const thbSign = isOut ? "" : sign;
  const thbNum = `${thbSign}${fmtClean(input.thb, 0)}`;
  const bank = escXml((input.bankCode || "BANK").toUpperCase());
  const safeRoom = escXml(svgSafeRoom(input.room));
  const net = Number((input.todayNetPendingUsdt ?? 0).toFixed(2));
  const shouldSend =
    input.todayShouldSendUsdt !== undefined
      ? Number(input.todayShouldSendUsdt)
      : Number(((input.todaySentUsdt ?? 0) + net).toFixed(2));

  const amountLabel = escXml(
    input.amountBoxLabel ||
      (input.usdtCheckMode
        ? "ตรวจสอบส่วนต่างเหรียญ · USDT CHECK"
        : "ยอดเงินบาทที่รับเข้า · THB SLIP IN")
  );
  const bankPrefix = escXml(input.bankBoxPrefix || (input.usdtCheckMode || isOut ? "เครือข่าย" : "ธนาคาร"));
  const boxW = hasSlip ? 378 : 458;
  const maskW = hasSlip ? 650 : 548;
  const heroSize = heroNum.length > 10 ? 56 : heroNum.length > 8 ? 64 : 72;
  const secSize = thbNum.length > 9 ? 34 : 40;

  const usdtCheckTxt =
    net > 0.005
      ? `ส่งขาด ${fmtClean(net, 2)}`
      : net < -0.005
      ? `ส่งเกิน +${fmtClean(Math.abs(net), 2)}`
      : `ครบพอดี 0`;
  const usdtCheckCol = net > 0.005 ? "#f5cd5e" : net < -0.005 ? "#c084fc" : "#44d895";
  const usdtCheckSz = usdtCheckTxt.length > 12 ? 28 : 34;

  return Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        ${SHARED_LUXURY_SVG_DEFS}
        <linearGradient id="seamlessLeft" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#040b15" stop-opacity="1"/>
          <stop offset="80%" stop-color="#050e1b" stop-opacity="1"/>
          <stop offset="92%" stop-color="#050e1b" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="#050e1b" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <style>
        .pill { font: 700 13.5px 'Noto Sans', 'Noto Sans Thai', sans-serif; fill: ${st.color}; letter-spacing: 1px; }
        .hero { font: 800 ${heroSize}px 'Noto Sans', sans-serif; fill: ${st.heroFill}; letter-spacing: -0.5px; }
        .unit { font: 800 20px 'Noto Sans', 'Noto Sans Thai', sans-serif; fill: ${st.color}; letter-spacing: 1.2px; }
        .lbl  { font: 700 12px 'Noto Sans', 'Noto Sans Thai', sans-serif; fill: #8ea9c7; letter-spacing: 0.9px; }
        .sec  { font: 800 ${secSize}px 'Noto Sans', sans-serif; fill: url(#iceLux); letter-spacing: 0.3px; }
        .thbu { font: 700 20px 'Noto Sans', sans-serif; fill: #9fb8d4; }
        .chip { font: 700 14px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #e6f1fc; }
        .foot { font: 700 15px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #f1f6fc; }
      </style>

      <!-- ทึบสนิท 100% บนฝั่งตัวหนังสือ ป้องกันตัวอักษรพื้นหลังซ้อนทะลุ -->
      <rect x="0" y="0" width="${maskW}" height="${H}" fill="url(#seamlessLeft)"/>

      <!-- Step Badge Pill -->
      <rect x="38" y="36" width="258" height="34" rx="17" fill="#09182b" stroke="${st.color}" stroke-opacity="0.72" stroke-width="1.6"/>
      <circle cx="58" cy="53" r="4.5" fill="${st.color}"/>
      <text x="72" y="58" class="pill">${escXml(input.usdtCheckMode && isOut && net > 0.005 ? "USDT CHECK · SHORTFALL" : input.usdtCheckMode && isOut && net < -0.005 ? "USDT CHECK · OVERPAID" : st.pill)}</text>

      <!-- GIANT 3D METALLIC HERO NUMBER -->
      <text x="38" y="154" class="hero" filter="url(#heroDepth)">${escXml(heroNum)}</text>
      <text x="40" y="190" class="unit">${escXml(input.usdtCheckMode && isOut ? (net > 0.005 ? "USDT · โอนยังไม่ครบ" : net < -0.005 ? "USDT · โอนเกินยอด" : "USDT TRANSFERRED ✓") : st.unit)}</text>

      <!-- Frosted Obsidian Card: Pure USDT Check (on Crypto Slip) OR THB Amount (on Bank Slip) -->
      <rect x="38" y="216" width="${boxW}" height="148" rx="18" fill="url(#obsidianCard)" stroke="${input.usdtCheckMode ? usdtCheckCol : st.color}" stroke-opacity="0.56" stroke-width="1.6"/>
      <line x1="56" y1="217" x2="${38 + boxW - 24}" y2="217" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1"/>
      <rect x="38" y="234" width="5" height="112" rx="2.5" fill="${input.usdtCheckMode ? usdtCheckCol : st.color}"/>

      <text x="60" y="246" class="lbl">${amountLabel}</text>
      ${
        input.usdtCheckMode
          ? `<text x="60" y="296" style="font:800 ${usdtCheckSz}px 'Noto Sans Thai','Noto Sans',sans-serif;fill:${usdtCheckCol};" filter="url(#heroDepth)">${escXml(usdtCheckTxt)} <tspan class="thbu">USDT</tspan></text>
             <rect x="60" y="316" width="154" height="30" rx="9" fill="#06101d" stroke="#3fe0ff" stroke-opacity="0.35" stroke-width="1"/>
             <text x="137" y="336" text-anchor="middle" class="chip">ต้องส่ง <tspan fill="#f5cd5e">${fmtClean(shouldSend, 2)} U</tspan></text>`
          : `<text x="60" y="298" class="sec" filter="url(#heroDepth)">${escXml(thbNum)} <tspan class="thbu">THB</tspan></text>
             <rect x="60" y="316" width="146" height="30" rx="9" fill="#06101d" stroke="#3fe0ff" stroke-opacity="0.35" stroke-width="1"/>
             <text x="133" y="336" text-anchor="middle" class="chip">เรท <tspan fill="#f5cd5e">${fmtClean(input.rate, 2)}</tspan></text>`
      }

      <rect x="222" y="316" width="${Math.min(178, boxW - 196)}" height="30" rx="9" fill="#06101d" stroke="${st.color}" stroke-opacity="0.35" stroke-width="1"/>
      <text x="${222 + Math.min(178, boxW - 196) / 2}" y="336" text-anchor="middle" class="chip">${bankPrefix} <tspan fill="${st.color}">${bank}</tspan></text>

      <!-- Bottom Daily Totals + Room/TX Glass Bar -->
      <rect x="38" y="382" width="${boxW}" height="112" rx="16" fill="url(#obsidianCard)" stroke="#3fe0ff" stroke-opacity="0.34" stroke-width="1.3"/>
      <line x1="54" y1="383" x2="${38 + boxW - 20}" y2="383" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1"/>
      <text x="58" y="410" class="lbl">บิล ${escXml(input.txId)}  ·  ห้อง ${safeRoom}</text>
      ${
        input.todayInThb !== undefined
          ? (() => {
              const netTxt =
                net > 0.005
                  ? `ส่งขาด ${fmtClean(net, 2)} USDT`
                  : net < -0.005
                  ? `ส่งเกิน +${fmtClean(Math.abs(net), 2)} USDT`
                  : `ส่งครบพอดี 0.00 USDT`;
              const netCol = net > 0.005 ? "#f5cd5e" : net < -0.005 ? "#c084fc" : "#44d895";
              return `<text x="58" y="444" class="foot">รับบาท <tspan fill="#44d895">฿${fmtClean(input.todayInThb, 0)}</tspan>  ·  ส่งแล้ว <tspan fill="#3fe0ff">${fmtClean(input.todaySentUsdt ?? 0, 2)}</tspan>/<tspan fill="#f5cd5e">${fmtClean(shouldSend, 2)} U</tspan></text>
                      <rect x="58" y="458" width="256" height="24" rx="7" fill="${netCol}" fill-opacity="0.16"/>
                      <text x="68" y="475" style="font:700 13.5px 'Noto Sans Thai','Noto Sans',sans-serif;fill:${netCol};">● สถานะสุทธิ: ${netTxt}</text>`;
            })()
          : `<text x="58" y="454" class="foot">◈ CE VAULT · VERIFIED OTC LEDGER</text>`
      }

      ${
        hasSlip
          ? `<rect x="434" y="42" width="174" height="450" rx="16" fill="#071120" fill-opacity="0.97" stroke="${st.color}" stroke-width="1.8"/>
             <text x="521" y="66" text-anchor="middle" class="lbl" fill="${st.color}">SLIP PREVIEW</text>`
          : ""
      }
    </svg>
  `);
}

/**
 * 2. SVG HUD สำหรับการ์ด TODAY LEDGER (ไม่ล้ำไปทับโฮโลแกรมกราฟ 3D ด้านขวา)
 */
export function buildGiantLedgerHudSvg(input: GiantLedgerBannerInput): Buffer {
  const pSign = input.netProfitThb >= 0 ? "+" : "-";
  const thbStr = fmtClean(input.totalInThb, 0);
  const heroSz = thbStr.length > 9 ? 50 : 58;
  const safeRoom = escXml(svgSafeRoom(input.room));
  const remNet = Number((input.remainingUsdt ?? 0).toFixed(2));
  const remTitle =
    remNet > 0.005
      ? "ส่งขาด/ค้าง · SHORT"
      : remNet < -0.005
      ? "ส่งเกิน · OVERPAID"
      : "ส่งครบ · CLEARED";
  const remStroke = remNet > 0.005 ? "#f5cd5e" : remNet < -0.005 ? "#c084fc" : "#44d895";
  const remValStr =
    remNet < -0.005
      ? `+${fmtClean(Math.abs(remNet), 2)}`
      : fmtClean(Math.max(0, remNet), 2);
  return Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        ${SHARED_LUXURY_SVG_DEFS}
        <linearGradient id="ledgerSeamless" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#050c15" stop-opacity="1"/>
          <stop offset="88%" stop-color="#060f1a" stop-opacity="1"/>
          <stop offset="95%" stop-color="#060f1a" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#060f1a" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <style>
        .pill { font: 700 13.5px 'Noto Sans', 'Noto Sans Thai', sans-serif; fill: #3fe0ff; letter-spacing: 0.8px; }
        .lbl  { font: 700 13.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #93aecb; letter-spacing: 0.5px; }
        .hero { font: 800 ${heroSz}px 'Noto Sans', sans-serif; fill: url(#mintLux); letter-spacing: -0.4px; }
        .thbu { font: 800 24px 'Noto Sans', sans-serif; fill: #8ce8be; }
        .clbl { font: 700 12.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #94afc9; }
        .cval { font: 800 28px 'Noto Sans', sans-serif; fill: url(#iceLux); }
        .cyan { font: 800 28px 'Noto Sans', sans-serif; fill: ${remStroke}; }
        .gold { font: 800 28px 'Noto Sans', sans-serif; fill: url(#goldLux); }
        .foot { font: 600 14px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #bed0e4; }
      </style>

      <!-- ปิดตัวหนังสือ TODAY LEDGER เดิม 100% โดยไม่บังกราฟโฮโลแกรม 3D -->
      <rect x="0" y="0" width="562" height="${H}" fill="url(#ledgerSeamless)"/>

      <rect x="36" y="34" width="266" height="34" rx="17" fill="#09182b" stroke="#3fe0ff" stroke-opacity="0.7" stroke-width="1.6"/>
      <circle cx="56" cy="51" r="4.5" fill="#3fe0ff"/>
      <text x="70" y="56" class="pill">TODAY LEDGER · ${safeRoom}</text>

      <text x="38" y="100" class="lbl">ยอดรับเงินบาทสะสม · TOTAL IN</text>
      <text x="36" y="160" class="hero" filter="url(#heroDepth)">${thbStr} <tspan class="thbu">THB</tspan></text>

      <!-- 2x2 Frosted Obsidian KPI Tiles (x=36..496) -->
      <rect x="36" y="196" width="222" height="114" rx="16" fill="url(#obsidianCard)" stroke="#3fe0ff" stroke-opacity="0.48" stroke-width="1.5"/>
      <rect x="36" y="212" width="4.5" height="82" rx="2.2" fill="#3fe0ff"/>
      <text x="54" y="226" class="clbl">โอนออกสำเร็จ · SENT</text>
      <text x="54" y="278" class="cval" filter="url(#heroDepth)">${fmtClean(input.totalOutUsdt, 2)} <tspan font-size="16" fill="#9fb8d4">U</tspan></text>

      <rect x="272" y="196" width="222" height="114" rx="16" fill="url(#obsidianCard)" stroke="${remStroke}" stroke-opacity="0.56" stroke-width="1.5"/>
      <rect x="272" y="212" width="4.5" height="82" rx="2.2" fill="${remStroke}"/>
      <text x="290" y="226" class="clbl">${remTitle}</text>
      <text x="290" y="278" class="cyan" filter="url(#heroDepth)">${remValStr} <tspan font-size="16" fill="#e2e8f0">U</tspan></text>

      <rect x="36" y="326" width="222" height="114" rx="16" fill="url(#obsidianCard)" stroke="#f5cd5e" stroke-opacity="0.62" stroke-width="1.5"/>
      <rect x="36" y="342" width="4.5" height="82" rx="2.2" fill="#f5cd5e"/>
      ${
        input.hideProfit
          ? `<text x="54" y="356" class="clbl">ยอดเหรียญรวม · TOTAL</text>
             <text x="54" y="408" class="gold" filter="url(#heroDepth)">${fmtClean((input.totalOutUsdt || 0) + (input.remainingUsdt || 0), 2)} <tspan font-size="16" fill="#fde68a">U</tspan></text>`
          : `<text x="54" y="356" class="clbl">กำไรสุทธิ · NET PROFIT</text>
             <text x="54" y="408" class="gold" filter="url(#heroDepth)">${pSign}${fmtClean(Math.abs(input.netProfitThb), 0)} <tspan font-size="15" fill="#fde68a">฿</tspan></text>`
      }

      <rect x="272" y="326" width="222" height="114" rx="16" fill="url(#obsidianCard)" stroke="#44d895" stroke-opacity="0.52" stroke-width="1.5"/>
      <rect x="272" y="342" width="4.5" height="82" rx="2.2" fill="#44d895"/>
      <text x="290" y="356" class="clbl">เรทขายห้อง · SELL RATE</text>
      <text x="290" y="408" class="cval" filter="url(#heroDepth)">${fmtClean(input.sellRate, 2)} <tspan font-size="15" fill="#86efac">THB</tspan></text>

      <text x="38" y="484" class="foot">รวมสำเร็จ ${fmtClean(input.txCount, 0)} บิล  ·  อัปเดต ${escXml(input.updatedAt)} น.  ·  CE VAULT</text>
    </svg>
  `);
}

/**
 * 2b. SVG HUD สำหรับ LIVE_RATE และ BATCH_RESULT (เข้าชุด Cinema v6.0)
 */
export function buildLiveHudSvg(data: LiveBannerData): Buffer {
  const room = svgSafeRoom(data.room, "VIP ROOM");
  if (data.kind === "OCR_RESULT") {
    return buildGiantTxHudSvg(
      {
        step: "OCR",
        txId: data.txId || "#CE-TX",
        room,
        thb: data.thb ?? 0,
        usdt: data.usdt ?? 0,
        rate: data.rate ?? 0,
        bankCode: data.bankCode || "BANK",
        todayInThb: data.todayInThb,
        todaySentUsdt: data.todaySentUsdt,
        todayNetPendingUsdt: data.todayNetPendingUsdt,
        slipImageBuffer: data.slipImageBuffer,
      },
      Boolean(data.slipImageBuffer)
    );
  }

  if (data.kind === "TX_SETTLED" || data.kind === "TX_WAIT") {
    return buildGiantTxHudSvg(
      {
        step: data.kind === "TX_SETTLED" ? "SETTLED" : "WAIT",
        txId: data.txId || "#CE-TX",
        room,
        thb: data.thb ?? 0,
        usdt: data.usdt ?? 0,
        rate: data.rate ?? 0,
        bankCode: data.bankCode || "USDT",
        todayInThb: data.todayInThb,
        todaySentUsdt: data.todaySentUsdt,
        todayNetPendingUsdt: data.todayNetPendingUsdt,
      },
      false
    );
  }

  if (data.kind === "TODAY_LEDGER") {
    return buildGiantLedgerHudSvg({
      room,
      totalInThb: data.totalInThb ?? 0,
      totalOutUsdt: data.totalOutUsdt ?? 0,
      remainingUsdt: data.remainingUsdt ?? 0,
      netProfitThb: data.netProfitThb ?? 0,
      hideProfit: data.hideProfit,
      sellRate: data.sellRate ?? data.rate ?? 0,
      txCount: data.txCount ?? 0,
      updatedAt: data.updatedAt || "LIVE",
    });
  }

  if (data.kind === "LIVE_RATE") {
    const rate = fmtClean(data.rate ?? 0, 2);
    const mkt = data.marketRate ? fmtClean(data.marketRate, 2) : null;
    const spreadVal = data.rate && data.marketRate ? data.rate - data.marketRate : 0;
    const spreadStr = mkt ? ` (${spreadVal >= 0 ? "+" : ""}${fmtClean(spreadVal, 2)})` : "";
    const mktLine = mkt
      ? `ตลาด Binance TH: ${mkt}${spreadStr}  ·  ${escXml(room)}`
      : `${escXml(room)}  ·  อัปเดตสด ${escXml(data.updatedAt || "LIVE")}`;

    // วางในช่องกระจกดำด้านของ rate.mp4 (x=58..470, y=316..456) พร้อมแถบแสงทองและป้าย THB/USDT
    return Buffer.from(`
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          ${SHARED_LUXURY_SVG_DEFS}
          <clipPath id="rateGlassClip960">
            <rect x="60" y="318" width="408" height="138" rx="18"/>
          </clipPath>
        </defs>
        <style>
          .val  { font: 800 58px 'Noto Sans', sans-serif; fill: url(#goldLux); letter-spacing: -0.5px; }
          .pill { font: 800 15px 'Noto Sans', sans-serif; fill: #3fe0ff; letter-spacing: 0.8px; }
          .sub  { font: 600 15.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #dce8f5; }
        </style>
        <g clip-path="url(#rateGlassClip960)">
          <rect x="68" y="334" width="5" height="104" rx="2.5" fill="url(#goldLux)"/>
          <text x="88" y="394" class="val" filter="url(#heroDepth)">${rate}</text>
          <rect x="268" y="356" width="126" height="32" rx="10" fill="#071526" stroke="#3fe0ff" stroke-opacity="0.6" stroke-width="1.4"/>
          <text x="331" y="378" text-anchor="middle" class="pill">THB / USDT</text>
          <text x="88" y="432" class="sub">${mktLine}</text>
        </g>
      </svg>
    `);
  }

  // BATCH_RESULT
  const count = fmtClean(data.batchCount ?? 0, 0);
  const tIn = fmtClean(data.totalInThb ?? 0, 0);
  const tOut = fmtClean(data.totalOutUsdt ?? 0, 2);
  const ready = fmtClean(data.readyCount ?? 0, 0);
  const alert = fmtClean(data.alertCount ?? 0, 0);

  return Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        ${SHARED_LUXURY_SVG_DEFS}
        <linearGradient id="batchSeamless" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#040b15" stop-opacity="1"/>
          <stop offset="80%" stop-color="#050e1b" stop-opacity="1"/>
          <stop offset="100%" stop-color="#050e1b" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <style>
        .pill { font: 700 13.5px 'Noto Sans', 'Noto Sans Thai', sans-serif; fill: #3fe0ff; letter-spacing: 0.8px; }
        .hero { font: 800 66px 'Noto Sans', sans-serif; fill: url(#goldLux); }
        .unit { font: 800 20px 'Noto Sans', sans-serif; fill: #44d895; letter-spacing: 1.1px; }
        .lbl  { font: 700 12px 'Noto Sans', sans-serif; fill: #8ea9c7; letter-spacing: 0.8px; }
        .sec  { font: 800 38px 'Noto Sans', sans-serif; fill: url(#iceLux); }
        .meta { font: 700 16.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #e6f1fc; }
        .foot { font: 700 15.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #dce8f5; }
      </style>
      <rect x="0" y="0" width="548" height="${H}" fill="url(#batchSeamless)"/>
      <rect x="38" y="36" width="265" height="34" rx="17" fill="#09182b" stroke="#3fe0ff" stroke-opacity="0.7" stroke-width="1.6"/>
      <text x="170" y="58" text-anchor="middle" class="pill">BATCH ${count} SLIPS · ${escXml(room)}</text>

      <text x="38" y="154" class="hero" filter="url(#heroDepth)">${tOut}</text>
      <text x="40" y="190" class="unit">USDT TOTAL SETTLEMENT</text>

      <rect x="38" y="216" width="458" height="148" rx="18" fill="url(#obsidianCard)" stroke="#3fe0ff" stroke-opacity="0.52" stroke-width="1.6"/>
      <rect x="38" y="234" width="5" height="112" rx="2.5" fill="#3fe0ff"/>
      <text x="60" y="248" class="lbl">ยอดรวมเงินบาทชุดนี้ · BATCH TOTAL IN</text>
      <text x="60" y="302" class="sec" filter="url(#heroDepth)">${tIn} <tspan font-size="20" fill="#9fb8d4">THB</tspan></text>
      <text x="60" y="344" class="meta"><tspan fill="#44d895">●</tspan> พร้อมโอน ${ready} ใบ   ·   <tspan fill="#ff4d6a">●</tspan> ตรวจสอบ ${alert} ใบ</text>

      <rect x="38" y="384" width="458" height="92" rx="16" fill="url(#obsidianCard)" stroke="#3fe0ff" stroke-opacity="0.34" stroke-width="1.2"/>
      <text x="58" y="416" class="lbl">CE VAULT · BATCH PROCESSOR</text>
      <text x="58" y="452" class="foot">ประมวลผลชุดสลิปอัตโนมัติ ${count} รายการ · ห้อง ${escXml(room)}</text>
    </svg>
  `);
}

let ffmpegEncodeChain: Promise<unknown> = Promise.resolve();
function runFfmpegSerial<T>(fn: () => Promise<T>): Promise<T> {
  const next = ffmpegEncodeChain.then(fn, fn);
  ffmpegEncodeChain = next.catch(() => {});
  return next;
}

async function encodeSmoothLuxuryMp4(srcVideo: string, overlayPngPath: string, sheenPngPath: string, outMp4Path: string): Promise<void> {
  await runFfmpegSerial(async () => {
    await execFileAsync(
      ffmpegBin(),
      [
        "-y",
        "-threads", "1",
        "-i", srcVideo,
        "-loop", "1", "-t", "2.4", "-i", overlayPngPath,
        "-loop", "1", "-t", "2.4", "-i", sheenPngPath,
        "-filter_complex",
        "[0:v]fps=20[bg];[1:v]format=rgba,fade=t=in:st=0:d=0.20:alpha=1[hud];[bg][hud]overlay=0:0:shortest=1[v1];[2:v]format=rgba[sh];[v1][sh]overlay=x='-220+560*(t-0.15)':y=0:shortest=1:enable='between(t,0.15,1.25)'[outv]",
        "-map", "[outv]",
        "-an",
        "-threads", "1",
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "22",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        outMp4Path,
      ],
      { timeout: 14000 }
    );
  });
}

/**
 * 3. เรนเดอร์การ์ดขั้นตอน (Fast Live 4:4:4 JPEG ~30ms · ~100KB)
 */
export async function renderGiantTxBannerPng(
  input: GiantTxBannerInput,
  baseImagePath: string
): Promise<Buffer> {
  const hasSlip = !!input.slipImageBuffer;
  const layers: OverlayOptions[] = [{ input: buildGiantTxHudSvg(input, hasSlip), left: 0, top: 0 }];

  if (input.slipImageBuffer) {
    const slipThumb = await sharp(input.slipImageBuffer)
      .resize(156, 386, { fit: "contain", background: { r: 7, g: 17, b: 32, alpha: 1 } })
      .jpeg({ quality: 88 })
      .toBuffer();
    layers.push({ input: slipThumb, left: 443, top: 80 });
  }

  return sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite(layers)
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

/**
 * 4. เรนเดอร์การ์ดยอดวันนี้ (Fast Live 4:4:4 JPEG ~30ms · ~100KB)
 */
export async function renderGiantLedgerBannerPng(
  input: GiantLedgerBannerInput,
  baseImagePath: string
): Promise<Buffer> {
  return sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite([{ input: buildGiantLedgerHudSvg(input), left: 0, top: 0 }])
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

/**
 * 5. เรนเดอร์การ์ดขั้นตอนเป็น Smooth 30fps Live Animated MP4
 */
export async function renderGiantTxBannerMp4(
  input: GiantTxBannerInput,
  mediaDir: string,
  fallbackBasePng?: string
): Promise<RenderedBanner> {
  const t0 = Date.now();
  const st = STEP_META[input.step];
  const srcVideo = path.join(mediaDir, st.media);
  const cacheKey = crypto
    .createHash("sha1")
    .update(
      JSON.stringify({
        v: "cinema6_lux30fps_v3",
        step: input.step,
        direction: input.direction,
        usdtCheckMode: input.usdtCheckMode,
        txId: input.txId,
        room: svgSafeRoom(input.room),
        thb: input.thb,
        usdt: input.usdt,
        rate: input.rate,
        todayInThb: input.todayInThb,
        todayShouldSendUsdt: input.todayShouldSendUsdt,
        todaySentUsdt: input.todaySentUsdt,
        todayNetPendingUsdt: input.todayNetPendingUsdt,
        hasSlip: Boolean(input.slipImageBuffer),
      })
    )
    .digest("hex")
    .slice(0, 16);

  const hit = liveBannerCache.get(cacheKey);
  if (hit?.buffer) {
    return { buffer: hit.buffer, format: "mp4", cacheKey, renderMs: 0 };
  }

  const tmpId = `${cacheKey}_${Date.now()}`;
  const tmpOv = path.join(os.tmpdir(), `giant_ov_${tmpId}.png`);
  const tmpSh = path.join(os.tmpdir(), `giant_sh_${tmpId}.png`);
  const tmpOut = path.join(os.tmpdir(), `giant_out_${tmpId}.mp4`);

  try {
    const hasSlip = !!input.slipImageBuffer;
    const layers: OverlayOptions[] = [{ input: buildGiantTxHudSvg(input, hasSlip), left: 0, top: 0 }];
    if (input.slipImageBuffer) {
      const slipThumb = await sharp(input.slipImageBuffer)
        .resize(156, 386, { fit: "contain", background: { r: 7, g: 17, b: 32, alpha: 1 } })
        .png()
        .toBuffer();
      layers.push({ input: slipThumb, left: 443, top: 80 });
    }

    const [overlayBuf, sheenBuf] = await Promise.all([
      sharp({
        create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      })
        .composite(layers)
        .png()
        .toBuffer(),
      getSpecularSheenPng(),
    ]);

    await Promise.all([
      fs.promises.writeFile(tmpOv, overlayBuf),
      fs.promises.writeFile(tmpSh, sheenBuf),
    ]);
    await encodeSmoothLuxuryMp4(srcVideo, tmpOv, tmpSh, tmpOut);

    const buffer = await fs.promises.readFile(tmpOut);
    liveBannerCache.set(cacheKey, { buffer });
    return { buffer, format: "mp4", cacheKey, renderMs: Date.now() - t0 };
  } catch (err) {
    if (fallbackBasePng && fs.existsSync(fallbackBasePng)) {
      const pngBuf = await renderGiantTxBannerPng(input, fallbackBasePng);
      return { buffer: pngBuf, format: "png", cacheKey, renderMs: Date.now() - t0 };
    }
    throw err;
  } finally {
    fs.promises.unlink(tmpOv).catch(() => {});
    fs.promises.unlink(tmpSh).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}

/**
 * 6. เรนเดอร์เฟรม OCR สลิป USDT (แสดงเฉพาะยอด USDT + คำนวณส่งขาด/ส่งเกิน ไม่แสดงตัวเลขเงินบาทปน)
 */
export async function renderUsdtSlipOcrBanner(
  input: UsdtSlipOcrInput,
  baseImagePath: string
): Promise<Buffer> {
  const isOut = input.direction === "OUT";
  const net = Number((input.todayNetPendingUsdt ?? 0).toFixed(2));
  const step: SlipStepKind =
    input.status === "HASH_MISMATCH"
      ? "ALERT"
      : isOut
      ? net > 0.005
        ? "WAIT"
        : "SETTLED"
      : "OCR";
  return renderGiantTxBannerPng(
    {
      step,
      direction: input.direction,
      usdtCheckMode: true,
      bankBoxPrefix: "เครือข่าย",
      txId: input.txHash ? `${input.txId} · ${shortHash(input.txHash)}` : input.txId,
      room: input.room,
      thb: 0,
      usdt: input.usdt,
      rate: input.rate,
      bankCode: (input.network || "TRC20").toUpperCase(),
      todayInThb: input.todayInThb,
      todayShouldSendUsdt: input.todayShouldSendUsdt,
      todaySentUsdt: input.todaySentUsdt,
      todayNetPendingUsdt: input.todayNetPendingUsdt,
      slipImageBuffer: input.slipImageBuffer,
    },
    baseImagePath
  );
}

export async function renderUsdtSlipOcrMp4(
  input: UsdtSlipOcrInput,
  mediaDir: string,
  fallbackBasePng?: string
): Promise<RenderedBanner> {
  const isOut = input.direction === "OUT";
  const net = Number((input.todayNetPendingUsdt ?? 0).toFixed(2));
  const step: SlipStepKind =
    input.status === "HASH_MISMATCH"
      ? "ALERT"
      : isOut
      ? net > 0.005
        ? "WAIT"
        : "SETTLED"
      : "OCR";
  return renderGiantTxBannerMp4(
    {
      step,
      direction: input.direction,
      usdtCheckMode: true,
      bankBoxPrefix: "เครือข่าย",
      txId: input.txHash ? `${input.txId} · ${shortHash(input.txHash)}` : input.txId,
      room: input.room,
      thb: 0,
      usdt: input.usdt,
      rate: input.rate,
      bankCode: (input.network || "TRC20").toUpperCase(),
      todayInThb: input.todayInThb,
      todayShouldSendUsdt: input.todayShouldSendUsdt,
      todaySentUsdt: input.todaySentUsdt,
      todayNetPendingUsdt: input.todayNetPendingUsdt,
      slipImageBuffer: input.slipImageBuffer,
    },
    mediaDir,
    fallbackBasePng
  );
}

export const renderStepWithSlipBanner = renderGiantTxBannerPng;
export const renderStepWithSlipMp4 = renderGiantTxBannerMp4;

/**
 * Unified Fast Live PNG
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

  const layers: OverlayOptions[] = [{ input: buildLiveHudSvg(data), left: 0, top: 0 }];
  if (data.kind === "OCR_RESULT" && data.slipImageBuffer) {
    const slipThumb = await sharp(data.slipImageBuffer)
      .resize(156, 386, { fit: "contain", background: { r: 7, g: 17, b: 32, alpha: 1 } })
      .jpeg({ quality: 88 })
      .toBuffer();
    layers.push({ input: slipThumb, left: 443, top: 80 });
  }

  const buffer = await sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite(layers)
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();

  liveBannerCache.set(cacheKey, { buffer });
  return { buffer, format: "png", cacheKey, renderMs: Date.now() - t0 };
}

/**
 * Unified Smooth 30fps Live Animated MP4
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
  const tmpSh = path.join(os.tmpdir(), `sh_${tmpId}.png`);
  const tmpOut = path.join(os.tmpdir(), `live_${tmpId}.mp4`);

  try {
    const layers: OverlayOptions[] = [{ input: buildLiveHudSvg(data), left: 0, top: 0 }];
    if (data.kind === "OCR_RESULT" && data.slipImageBuffer) {
      const slipThumb = await sharp(data.slipImageBuffer)
        .resize(156, 386, { fit: "contain", background: { r: 7, g: 17, b: 32, alpha: 1 } })
        .png()
        .toBuffer();
      layers.push({ input: slipThumb, left: 443, top: 80 });
    }

    const [hudPng, sheenPng] = await Promise.all([
      sharp({
        create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      })
        .composite(layers)
        .png()
        .toBuffer(),
      getSpecularSheenPng(),
    ]);

    await Promise.all([
      fs.promises.writeFile(tmpHud, hudPng),
      fs.promises.writeFile(tmpSh, sheenPng),
    ]);
    await encodeSmoothLuxuryMp4(srcVideo, tmpHud, tmpSh, tmpOut);

    const buffer = await fs.promises.readFile(tmpOut);
    liveBannerCache.set(cacheKey, { buffer });
    return { buffer, format: "mp4", cacheKey, renderMs: Date.now() - t0 };
  } catch (err) {
    if (fallbackPngPath && fs.existsSync(fallbackPngPath)) {
      return renderLiveBannerPng(data, fallbackPngPath);
    }
    throw err;
  } finally {
    fs.promises.unlink(tmpHud).catch(() => {});
    fs.promises.unlink(tmpSh).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}
