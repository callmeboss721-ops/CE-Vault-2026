/**
 * CE VAULT · Giant Hero-Number Live Data Banner Engine (v4.0 Mobile-First · Cinema Edition)
 * ออกแบบให้ "ตัวเลขผลลัพธ์จริง" เด่นและใหญ่ที่สุดบนแบนเนอร์ (58px–68px) อ่านชัดใน 1 วินาทีบนมือถือ:
 *
 * - โซนซ้าย: ตัวเลขผลลัพธ์หลักขนาดยักษ์ (+293.26 USDT / 125,000 THB) + กล่องยอดเทียบเท่าและเรท
 * - โซนกลาง: กรอบภาพสลิปรายการจริงขนาดใหญ่ (156x386px) สำหรับขั้นตอนตรวจ / เติม / ส่ง / Crypto OCR
 * - โซนขวา: หุ่นเกราะเงิน-ทองมงกุฎ CE ฉาก Cinema Edition ชัดเจนไม่โดนบัง
 * - รองรับทั้ง Fast Live PNG (~35ms) และ Live Animated MP4 (ซ้อนทับคลิป MP4 ผ่าน ffmpeg + LRU Cache)
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp, { type OverlayOptions } from "sharp";
import { fmtClean } from "../../ce-vault/src/ce-vault-messages";
import type { VaultMediaKey } from "../../ce-vault/src/ce-vault-messages";

const execFileAsync = promisify(execFile);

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
  todayInThb?: number;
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
  status?: "VERIFIED" | "PENDING_CHAIN" | "HASH_MISMATCH";
  slipImageBuffer?: Buffer;
}

export interface RenderedBanner {
  buffer: Buffer;
  format: "mp4" | "png";
  cacheKey: string;
  renderMs: number;
}

const STEP_META: Record<SlipStepKind, { pill: string; unit: string; color: string; media: VaultMediaKey }> = {
  OCR:      { pill: "STEP 1 · OCR VERIFIED", unit: "USDT SETTLEMENT",    color: "#3fe0ff", media: "ocr.mp4" },
  REVIEW:   { pill: "STEP 2 · REVIEW SLIP",  unit: "USDT (รอตรวจสอบ)",   color: "#f0d77b", media: "match.mp4" },
  IN:       { pill: "STEP 3 · MONEY IN",     unit: "USDT READY TO SEND", color: "#44d895", media: "in.mp4" },
  ALERT:    { pill: "BANK ALERT · HOLD",     unit: "กรุณาตรวจสอบบัญชี",  color: "#ff445f", media: "alert.mp4" },
  WAIT:     { pill: "STEP 4 · WAIT",         unit: "USDT IN QUEUE",      color: "#d4af37", media: "wait.mp4" },
  OUTGOING: { pill: "STEP 4 · OUTGOING",     unit: "USDT SENDING NOW",   color: "#f0d77b", media: "outgoing.mp4" },
  SETTLED:  { pill: "STEP 5 · SETTLED",      unit: "USDT COMPLETED",     color: "#44d895", media: "settled.mp4" },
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
export const liveBannerCache = new BannerCache(120);

export function makeBannerCacheKey(data: LiveBannerData, mode: "png" | "mp4"): string {
  const { slipImageBuffer: _omit, ...rest } = data;
  return crypto
    .createHash("sha1")
    .update(JSON.stringify({ v: "cinema5", mode, hasSlip: Boolean(_omit), ...rest }))
    .digest("hex")
    .slice(0, 16);
}

/**
 * 1. SVG HUD ตัวเลขขนาดยักษ์ (66px) สำหรับทุกขั้นตอนสลิป (OCR / REVIEW / IN / ALERT / WAIT / OUTGOING / SETTLED)
 */
export function buildGiantTxHudSvg(input: GiantTxBannerInput, hasSlip: boolean): Buffer {
  const st = STEP_META[input.step];
  const sign = input.step === "OCR" || input.step === "IN" ? "+" : "";
  const heroNum = `${sign}${fmtClean(input.usdt, 2)}`;
  const thbNum = `${sign}${fmtClean(input.thb, 0)} THB`;
  const bank = escXml((input.bankCode || "BANK").toUpperCase());
  const boxW = hasSlip ? 376 : 475;

  return Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="darkLeft" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#061020" stop-opacity="0.90"/>
          <stop offset="76%" stop-color="#061020" stop-opacity="0.86"/>
          <stop offset="100%" stop-color="#061020" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <style>
        .pill { font: 700 15px 'DejaVu Sans', sans-serif; fill: ${st.color}; }
        .hero { font: 800 66px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .unit { font: 800 24px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: ${st.color}; }
        .lbl  { font: 700 13px 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .sec  { font: 800 38px 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .meta { font: 700 18px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
        .foot { font: 700 17px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
      </style>

      <rect x="0" y="0" width="${hasSlip ? 655 : 590}" height="${H}" fill="url(#darkLeft)"/>

      <!-- Compact Step Pill -->
      <rect x="40" y="40" width="256" height="34" rx="17" fill="${st.color}" fill-opacity="0.16" stroke="${st.color}" stroke-width="2"/>
      <text x="168" y="62" text-anchor="middle" class="pill">${st.pill}</text>

      <!-- GIANT HERO RESULT NUMBER -->
      <text x="40" y="158" class="hero">${heroNum}</text>
      <text x="42" y="198" class="unit">${st.unit}</text>

      <!-- Secondary Big Box (THB + Rate + Bank) -->
      <rect x="40" y="232" width="${boxW}" height="144" rx="18" fill="#08162a" fill-opacity="0.92" stroke="${st.color}" stroke-width="2"/>
      <text x="62" y="260" class="lbl">AMOUNT IN (THB)</text>
      <text x="62" y="308" class="sec">${thbNum}</text>
      <text x="62" y="352" class="meta">เรท ${fmtClean(input.rate, 2)} · ธนาคาร ${bank}</text>

      <!-- Bottom Daily Totals + Room/TX Bar -->
      <rect x="40" y="394" width="${boxW}" height="102" rx="14" fill="#08162a" fill-opacity="0.90" stroke="#3fe0ff" stroke-opacity="0.45" stroke-width="1.4"/>
      <text x="58" y="421" class="lbl">บิล ${escXml(input.txId)} · ห้อง ${escXml(input.room)}</text>
      ${
        input.todayInThb !== undefined
          ? (() => {
              const net = Number((input.todayNetPendingUsdt ?? 0).toFixed(2));
              const netTxt =
                net > 0.005
                  ? `ค้างส่ง ${fmtClean(net, 2)}U`
                  : net < -0.005
                  ? `ส่งเกิน +${fmtClean(Math.abs(net), 2)}U`
                  : `ส่งครบ 0U`;
              const netCol = net > 0.005 ? "#f0d77b" : net < -0.005 ? "#c084fc" : "#44d895";
              return `<text x="58" y="452" style="font:700 15px 'Noto Sans Thai','DejaVu Sans',sans-serif;fill:#f4f7fa;">รับวันนี้ <tspan fill="#44d895">฿${fmtClean(input.todayInThb, 0)}</tspan> · ส่งแล้ว <tspan fill="#3fe0ff">${fmtClean(input.todaySentUsdt ?? 0, 2)}U</tspan></text>
                      <text x="58" y="480" style="font:700 15px 'Noto Sans Thai','DejaVu Sans',sans-serif;fill:${netCol};">สถานะวันนี้: ${netTxt}</text>`;
            })()
          : `<text x="58" y="460" class="foot">CE VAULT · SECURE LEDGER</text>`
      }

      ${
        hasSlip
          ? `<rect x="434" y="44" width="174" height="442" rx="16" fill="#081224" fill-opacity="0.95" stroke="${st.color}" stroke-width="2"/>
             <text x="521" y="67" text-anchor="middle" class="lbl" fill="${st.color}">REAL SLIP</text>`
          : ""
      }
    </svg>
  `);
}

/**
 * 2. SVG HUD ตัวเลขขนาดยักษ์สำหรับการ์ด TODAY LEDGER (ยอดวันนี้)
 */
export function buildGiantLedgerHudSvg(input: GiantLedgerBannerInput): Buffer {
  const pSign = input.netProfitThb >= 0 ? "+" : "-";
  return Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="ledgerLeft" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#061020" stop-opacity="0.92"/>
          <stop offset="78%" stop-color="#061020" stop-opacity="0.88"/>
          <stop offset="100%" stop-color="#061020" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <style>
        .pill { font: 700 15px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #3fe0ff; }
        .lbl  { font: 700 16px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .hero { font: 800 58px 'DejaVu Sans', sans-serif; fill: #44d895; }
        .clbl { font: 700 14px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #a5bcd4; }
        .cval { font: 800 32px 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .cyan { font: 800 32px 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
        .gold { font: 800 32px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .foot { font: 600 15px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #cbd5e1; }
      </style>

      <rect x="0" y="0" width="615" height="${H}" fill="url(#ledgerLeft)"/>

      <rect x="40" y="40" width="270" height="34" rx="17" fill="#3fe0ff" fill-opacity="0.14" stroke="#3fe0ff" stroke-width="2"/>
      <text x="175" y="62" text-anchor="middle" class="pill">TODAY LEDGER · ${escXml(input.room)}</text>

      <text x="40" y="106" class="lbl">TOTAL IN (ยอดรับวันนี้)</text>
      <text x="40" y="168" class="hero">${fmtClean(input.totalInThb, 0)} THB</text>

      <!-- 2x2 Big KPI Cards -->
      <rect x="40" y="214" width="236" height="112" rx="16" fill="#08162a" fill-opacity="0.92" stroke="#3fe0ff" stroke-opacity="0.7" stroke-width="2"/>
      <text x="58" y="244" class="clbl">OUTGOING (ส่งออก)</text>
      <text x="58" y="294" class="cval">${fmtClean(input.totalOutUsdt, 2)} U</text>

      <rect x="292" y="214" width="236" height="112" rx="16" fill="#08162a" fill-opacity="0.92" stroke="#3fe0ff" stroke-opacity="0.7" stroke-width="2"/>
      <text x="310" y="244" class="clbl">REMAINING (คงเหลือ)</text>
      <text x="310" y="294" class="cyan">${fmtClean(input.remainingUsdt, 2)} U</text>

      <rect x="40" y="344" width="236" height="112" rx="16" fill="#08162a" fill-opacity="0.92" stroke="#d4af37" stroke-width="2"/>
      <text x="58" y="374" class="clbl">NET PROFIT (กำไรสุทธิ)</text>
      <text x="58" y="424" class="gold">${pSign}${fmtClean(Math.abs(input.netProfitThb), 0)} THB</text>

      <rect x="292" y="344" width="236" height="112" rx="16" fill="#08162a" fill-opacity="0.92" stroke="#44d895" stroke-opacity="0.7" stroke-width="2"/>
      <text x="310" y="374" class="clbl">SELL RATE (เรทขาย)</text>
      <text x="310" y="424" class="cval">${fmtClean(input.sellRate, 2)} THB</text>

      <text x="40" y="492" class="foot">รายการทั้งหมด ${fmtClean(input.txCount, 0)} บิล · อัปเดต ${escXml(input.updatedAt)} · CE VAULT</text>
    </svg>
  `);
}

/**
 * 2b. SVG HUD ตัวเลขขนาดยักษ์สำหรับ LIVE_RATE และ BATCH_RESULT (เข้าชุด Cinema v4.0)
 */
export function buildLiveHudSvg(data: LiveBannerData): Buffer {
  const room = data.room || "CE VAULT";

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
      sellRate: data.sellRate ?? data.rate ?? 0,
      txCount: data.txCount ?? 0,
      updatedAt: data.updatedAt || "LIVE",
    });
  }

  if (data.kind === "LIVE_RATE") {
    const rate = fmtClean(data.rate ?? 0, 2);
    const mkt = data.marketRate ? fmtClean(data.marketRate, 2) : "—";
    const spreadVal = data.rate && data.marketRate ? data.rate - data.marketRate : 0;
    const spreadStr = data.marketRate ? `${spreadVal >= 0 ? "+" : ""}${fmtClean(spreadVal, 2)} THB` : "MANUAL";

    return Buffer.from(`
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="rateLeft" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#061020" stop-opacity="0.90"/>
            <stop offset="76%" stop-color="#061020" stop-opacity="0.86"/>
            <stop offset="100%" stop-color="#061020" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <style>
          .pill { font: 700 15px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #f0d77b; }
          .hero { font: 800 68px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
          .unit { font: 800 24px 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
          .lbl  { font: 700 13px 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
          .sec  { font: 800 34px 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
          .spr  { font: 700 18px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #44d895; }
          .foot { font: 700 17px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        </style>
        <rect x="0" y="0" width="590" height="${H}" fill="url(#rateLeft)"/>
        <rect x="40" y="40" width="260" height="34" rx="17" fill="#d4af37" fill-opacity="0.16" stroke="#d4af37" stroke-width="2"/>
        <text x="170" y="62" text-anchor="middle" class="pill">LIVE SELL RATE · ${escXml(room)}</text>

        <text x="40" y="160" class="hero">${rate}</text>
        <text x="42" y="200" class="unit">THB / USDT</text>

        <rect x="40" y="234" width="465" height="142" rx="18" fill="#08162a" fill-opacity="0.92" stroke="#d4af37" stroke-width="2"/>
        <text x="62" y="264" class="lbl">MARKET BENCHMARK (BINANCE TH)</text>
        <text x="62" y="312" class="sec">${mkt} THB</text>
        <text x="62" y="352" class="spr">ส่วนต่างห้อง (Spread): ${spreadStr}</text>

        <rect x="40" y="402" width="465" height="84" rx="14" fill="#08162a" fill-opacity="0.86" stroke="#3fe0ff" stroke-opacity="0.40" stroke-width="1.2"/>
        <text x="62" y="430" class="lbl">CE VAULT · SECURE LEDGER</text>
        <text x="62" y="464" class="foot">เรทอ้างอิงประจำห้อง ${escXml(room)}</text>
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
        <linearGradient id="batchLeft" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#061020" stop-opacity="0.90"/>
          <stop offset="76%" stop-color="#061020" stop-opacity="0.86"/>
          <stop offset="100%" stop-color="#061020" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <style>
        .pill { font: 700 15px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #3fe0ff; }
        .hero { font: 800 64px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .unit { font: 800 24px 'DejaVu Sans', sans-serif; fill: #44d895; }
        .lbl  { font: 700 13px 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .sec  { font: 800 36px 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .meta { font: 700 18px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
        .foot { font: 700 17px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
      </style>
      <rect x="0" y="0" width="590" height="${H}" fill="url(#batchLeft)"/>
      <rect x="40" y="40" width="265" height="34" rx="17" fill="#3fe0ff" fill-opacity="0.16" stroke="#3fe0ff" stroke-width="2"/>
      <text x="172" y="62" text-anchor="middle" class="pill">BATCH ${count} SLIPS · ${escXml(room)}</text>

      <text x="40" y="158" class="hero">${tOut}</text>
      <text x="42" y="198" class="unit">USDT TOTAL SETTLEMENT</text>

      <rect x="40" y="232" width="475" height="144" rx="18" fill="#08162a" fill-opacity="0.92" stroke="#3fe0ff" stroke-width="2"/>
      <text x="62" y="260" class="lbl">BATCH TOTAL IN (THB)</text>
      <text x="62" y="308" class="sec">${tIn} THB</text>
      <text x="62" y="352" class="meta"><tspan fill="#44d895">●</tspan> พร้อมโอน ${ready} ใบ   ·   <tspan fill="#ff445f">●</tspan> แจ้งเตือน ${alert} ใบ</text>

      <rect x="40" y="402" width="475" height="84" rx="14" fill="#08162a" fill-opacity="0.86" stroke="#3fe0ff" stroke-opacity="0.40" stroke-width="1.2"/>
      <text x="62" y="430" class="lbl">CE VAULT · SECURE LEDGER</text>
      <text x="62" y="464" class="foot">รวมชุดสลิป ${count} รายการ · ห้อง ${escXml(room)}</text>
    </svg>
  `);
}

/**
 * 3. เรนเดอร์การ์ดขั้นตอน (Fast Live PNG ~35ms) พร้อมตัวเลขยักษ์ + สลิปจริง
 */
export async function renderGiantTxBannerPng(
  input: GiantTxBannerInput,
  baseImagePath: string
): Promise<Buffer> {
  const hasSlip = !!input.slipImageBuffer;
  const layers: OverlayOptions[] = [{ input: buildGiantTxHudSvg(input, hasSlip), left: 0, top: 0 }];

  if (input.slipImageBuffer) {
    const slipThumb = await sharp(input.slipImageBuffer)
      .resize(156, 386, { fit: "contain", background: { r: 8, g: 18, b: 36, alpha: 1 } })
      .png()
      .toBuffer();
    layers.push({ input: slipThumb, left: 443, top: 80 });
  }

  return sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite(layers)
    .png({ compressionLevel: 7 })
    .toBuffer();
}

/**
 * 4. เรนเดอร์การ์ดยอดวันนี้ (Fast Live PNG ~35ms)
 */
export async function renderGiantLedgerBannerPng(
  input: GiantLedgerBannerInput,
  baseImagePath: string
): Promise<Buffer> {
  return sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite([{ input: buildGiantLedgerHudSvg(input), left: 0, top: 0 }])
    .png({ compressionLevel: 7 })
    .toBuffer();
}

/**
 * 5. เรนเดอร์การ์ดขั้นตอนเป็น Live Animated MP4 (ซ้อนตัวเลขยักษ์ + สลิปจริงบนคลิป Cinema MP4)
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
        v: "cinema5",
        step: input.step,
        txId: input.txId,
        thb: input.thb,
        usdt: input.usdt,
        rate: input.rate,
        todayInThb: input.todayInThb,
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
  const tmpOut = path.join(os.tmpdir(), `giant_out_${tmpId}.mp4`);

  try {
    const hasSlip = !!input.slipImageBuffer;
    const layers: OverlayOptions[] = [{ input: buildGiantTxHudSvg(input, hasSlip), left: 0, top: 0 }];
    if (input.slipImageBuffer) {
      const slipThumb = await sharp(input.slipImageBuffer)
        .resize(156, 386, { fit: "contain", background: { r: 8, g: 18, b: 36, alpha: 1 } })
        .png()
        .toBuffer();
      layers.push({ input: slipThumb, left: 443, top: 80 });
    }

    const overlayBuf = await sharp({
      create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite(layers)
      .png()
      .toBuffer();

    await fs.promises.writeFile(tmpOv, overlayBuf);
    await execFileAsync(
      ffmpegBin(),
      [
        "-y", "-i", srcVideo, "-i", tmpOv,
        "-filter_complex", "[0:v][1:v]overlay=0:0",
        "-an", "-c:v", "libx264", "-preset", "ultrafast",
        "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmpOut,
      ],
      { timeout: 12000 }
    );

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
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}

/**
 * 6. เรนเดอร์เฟรม OCR สลิป USDT ตัวเลขยักษ์ (+293.26 USDT + ค่าเทียบ THB + Network/Hash)
 */
export async function renderUsdtSlipOcrBanner(
  input: UsdtSlipOcrInput,
  baseImagePath: string
): Promise<Buffer> {
  const thbVal = input.thb !== undefined ? input.thb : Number((input.usdt * input.rate).toFixed(2));
  return renderGiantTxBannerPng(
    {
      step: input.status === "HASH_MISMATCH" ? "ALERT" : "OCR",
      txId: `${input.txId} · ${shortHash(input.txHash)}`,
      room: input.room,
      thb: thbVal,
      usdt: input.usdt,
      rate: input.rate,
      bankCode: (input.network || "TRC20").toUpperCase(),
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
  const thbVal = input.thb !== undefined ? input.thb : Number((input.usdt * input.rate).toFixed(2));
  return renderGiantTxBannerMp4(
    {
      step: input.status === "HASH_MISMATCH" ? "ALERT" : "OCR",
      txId: `${input.txId} · ${shortHash(input.txHash)}`,
      room: input.room,
      thb: thbVal,
      usdt: input.usdt,
      rate: input.rate,
      bankCode: (input.network || "TRC20").toUpperCase(),
      slipImageBuffer: input.slipImageBuffer,
    },
    mediaDir,
    fallbackBasePng
  );
}

export const renderStepWithSlipBanner = renderGiantTxBannerPng;
export const renderStepWithSlipMp4 = renderGiantTxBannerMp4;

/**
 * Unified Fast Live PNG (สำหรับ server.mjs ทุกโหมด)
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
      .resize(156, 386, { fit: "contain", background: { r: 8, g: 18, b: 36, alpha: 1 } })
      .png()
      .toBuffer();
    layers.push({ input: slipThumb, left: 443, top: 80 });
  }

  const buffer = await sharp(baseImagePath)
    .resize(W, H, { fit: "cover" })
    .composite(layers)
    .png({ compressionLevel: 7 })
    .toBuffer();

  liveBannerCache.set(cacheKey, { buffer });
  return { buffer, format: "png", cacheKey, renderMs: Date.now() - t0 };
}

/**
 * Unified Live Animated MP4 (ซ้อน Giant Hero HUD + สลิปจริงบน Cinema MP4)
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
    const layers: OverlayOptions[] = [{ input: buildLiveHudSvg(data), left: 0, top: 0 }];
    if (data.kind === "OCR_RESULT" && data.slipImageBuffer) {
      const slipThumb = await sharp(data.slipImageBuffer)
        .resize(156, 386, { fit: "contain", background: { r: 8, g: 18, b: 36, alpha: 1 } })
        .png()
        .toBuffer();
      layers.push({ input: slipThumb, left: 443, top: 80 });
    }

    const hudPng = await sharp({
      create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite(layers)
      .png()
      .toBuffer();
    await fs.promises.writeFile(tmpHud, hudPng);

    await execFileAsync(
      ffmpegBin(),
      [
        "-y", "-i", srcVideo, "-i", tmpHud,
        "-filter_complex", "[0:v][1:v]overlay=0:0",
        "-an", "-c:v", "libx264", "-preset", "ultrafast",
        "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmpOut,
      ],
      { timeout: 12000 }
    );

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
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}
