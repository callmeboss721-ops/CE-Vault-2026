/**
 * CE VAULT · Batch Slip Card & Anti-Spam Debouncer (v3.1 — Secure Ledger Layout)
 * การ์ดรวมสำหรับกรณีส่งสลิปมาพร้อมกันหลายใบ:
 * - ใช้กรอบหัว 🔷 ━━━━━━━━━━━━━ / ⬢ CE VAULT · ชุดสลิป · <ห้อง> / ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 * - แสดงสรุป 1 บรรทัดต่อ 1 ใบ (เวลา · ยอด THB → USDT · สถานะ) ไม่รกแชท
 * - รวมสลิปที่ส่งรัวภายใน 3 วินาทีเป็น 1 การ์ดเดียว แล้วอัปเดตบนการ์ดเดิมจนจบ
 */

import type { InlineKeyboardMarkup } from "./telegram-sender";
import { type VaultMediaKey, escapeHtml, fmtClean } from "../../ce-vault/src/ce-vault-messages";

export const DEFAULT_DESK_URL = "https://ce-vault-2026.vercel.app";

export function safeCallback(prefix: string, id: string): string {
  const raw = `${prefix}:${id}`;
  return Buffer.byteLength(raw) <= 64 ? raw : raw.slice(0, 64);
}

function deskButton(text: string, deskUrl: string, batchId?: string) {
  const base = deskUrl.replace(/\/$/, "");
  return { text, url: batchId ? `${base}/?batch=${encodeURIComponent(batchId)}` : base };
}

export type BatchSlipStatus =
  | "READY"
  | "REVIEW"
  | "MISMATCH"
  | "DATE_HOLD"
  | "DUPLICATE"
  | "PENDING"
  | "SETTLED"
  | "FAILED";

export interface BatchSlipItem {
  id: string;
  time?: string;
  thb: number;
  usdt: number;
  bank: string;
  status: BatchSlipStatus;
  note?: string;
}

export interface BatchCardInput {
  batchId: string;
  room?: string;
  timestamp?: string;
  rate: number;
  items: BatchSlipItem[];
  phase?: "SCANNING" | "RESULT" | "SETTLED";
  maxRows?: number;
  deskUrl?: string;
}

export interface BatchCardResult {
  text: string;
  parse_mode: "HTML";
  media: VaultMediaKey;
  reply_markup: InlineKeyboardMarkup;
}

const HEADER_BAR = "🔷 ━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⬢ <i>CE VAULT · secure ledger</i>";

const STATUS_BADGE: Record<BatchSlipStatus, string> = {
  READY: "🟢 Ready",
  PENDING: "⏳ Wait",
  SETTLED: "🟢 Settled",
  REVIEW: "🟡 Review",
  MISMATCH: "🚨 Mismatch",
  DATE_HOLD: "🔴 Date Hold",
  DUPLICATE: "🟣 Duplicate",
  FAILED: "❌ Failed",
};

const PRIORITY_ORDER: Record<BatchSlipStatus, number> = {
  MISMATCH: 1,
  DATE_HOLD: 2,
  REVIEW: 3,
  DUPLICATE: 4,
  FAILED: 5,
  READY: 6,
  PENDING: 7,
  SETTLED: 8,
};

function pickBatchMedia(items: BatchSlipItem[], phase: BatchCardInput["phase"]): VaultMediaKey {
  if (phase === "SCANNING") return "ocr.mp4";
  if (phase === "SETTLED") return "settled.mp4";
  if (items.some((x) => x.status === "MISMATCH" || x.status === "DATE_HOLD" || x.status === "FAILED")) {
    return "alert.mp4";
  }
  if (items.some((x) => x.status === "REVIEW" || x.status === "DUPLICATE")) {
    return "match.mp4";
  }
  if (items.every((x) => x.status === "PENDING")) return "wait.mp4";
  if (items.every((x) => x.status === "SETTLED")) return "settled.mp4";
  return "in.mp4";
}

function formatSlipRow(item: BatchSlipItem): string {
  const badge = STATUS_BADGE[item.status] || "⚪";
  const prefix = item.time ? `${escapeHtml(item.time)} · ` : "";
  if (item.status === "FAILED") {
    return `${prefix}<code>${escapeHtml(item.id)}</code> · ${badge}${item.note ? ` (${escapeHtml(item.note)})` : ""}`;
  }
  return `${prefix}<b>${fmtClean(item.thb, 0)} THB</b> → <b>${fmtClean(item.usdt)} USDT</b> · ${badge}`;
}

export function formatBatchCard(input: BatchCardInput): BatchCardResult {
  const { batchId, room, timestamp, rate, items, phase = "RESULT", maxRows = 6, deskUrl = DEFAULT_DESK_URL } = input;
  const media = pickBatchMedia(items, phase);
  const roomPart = room ? ` · ${escapeHtml(room)}` : "";

  if (phase === "SCANNING") {
    return {
      media: "ocr.mp4",
      parse_mode: "HTML",
      text: [
        HEADER_BAR,
        `⬢ <b>CE VAULT · ชุดสลิป (${items.length} ใบ)${roomPart}</b>`,
        HEADER_BAR,
        `🔍 กำลังอ่านและตรวจสอบสลิปรวมในการ์ดเดียว...`,
        FOOTER_LINE,
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [[deskButton("🌐 เปิด CE Vault Desk", deskUrl)]],
      },
    };
  }

  const readyItems = items.filter((x) => x.status === "READY" || x.status === "PENDING");
  const reviewItems = items.filter((x) => x.status === "REVIEW");
  const alertItems = items.filter(
    (x) => x.status === "MISMATCH" || x.status === "DATE_HOLD" || x.status === "DUPLICATE" || x.status === "FAILED"
  );
  const settledItems = items.filter((x) => x.status === "SETTLED");

  const valid = items.filter((x) => x.status !== "DUPLICATE" && x.status !== "FAILED");
  const totalIn = valid.reduce((s, x) => s + Number(x.thb || 0), 0);
  const shouldSend = valid.reduce((s, x) => s + Number(x.usdt || 0), 0);
  const sent = settledItems.reduce((s, x) => s + Number(x.usdt || 0), 0);
  const remainingUsdt = Math.max(0, Number((shouldSend - sent).toFixed(2)));
  const remainingThb = Math.round(remainingUsdt * rate);

  const sorted = [...items].sort((a, b) => (PRIORITY_ORDER[a.status] ?? 9) - (PRIORITY_ORDER[b.status] ?? 9));
  const visible = sorted.slice(0, maxRows);
  const hiddenCount = Math.max(0, sorted.length - visible.length);

  const itemLines = visible.map(formatSlipRow);
  if (hiddenCount > 0) {
    itemLines.push(`<i>...และรายการปกติอีก ${hiddenCount} ใบ (ดูทั้งหมดใน Desk)</i>`);
  }

  const isAllSettled = phase === "SETTLED" || settledItems.length === items.length;
  const lines: string[] = [
    HEADER_BAR,
    `⬢ <b>CE VAULT · ชุดสลิป ${items.length} ใบ${roomPart}</b>`,
    HEADER_BAR,
    ...(timestamp ? [`🕐 ${escapeHtml(timestamp)}`, SUB_DIV] : []),
    `🟢 เข้าบัญชี (Incoming) · <b>${items.length} รายการ</b>`,
    ...itemLines,
    SUB_DIV,
    `📊 ยอดรับรวม (Total In)  <b>${fmtClean(totalIn)} THB</b>`,
    `💱 เรทห้อง (Sell Rate)  <b>${fmtClean(rate)}</b>`,
    SUB_DIV,
    `🎯 ต้องส่ง (Should Send)  <b>${fmtClean(shouldSend)} USDT</b>`,
    `✅ ส่งไปแล้ว (Sent)  <b>${fmtClean(sent)} USDT</b>`,
    `⏳ คงเหลือ (Remaining)  <b>${fmtClean(remainingUsdt)} USDT</b>  <i>(${fmtClean(remainingThb, 0)} THB)</i>`,
    FOOTER_LINE,
  ];

  const rows: InlineKeyboardMarkup["inline_keyboard"] = [];
  if (isAllSettled) {
    rows.push([
      { text: "📊 ยอดวันนี้", callback_data: "summary:show" },
      deskButton("🌐 ดูชุดใน Desk", deskUrl, batchId),
    ]);
  } else {
    const row1: { text: string; callback_data: string }[] = [];
    if (readyItems.length > 0) {
      row1.push({
        text: `💎 โอนที่ผ่าน (${readyItems.length} ใบ)`,
        callback_data: safeCallback("batch:settle", batchId),
      });
    }
    if (alertItems.length > 0) {
      row1.push({
        text: "🔄 ตรวจซ้ำ PIN",
        callback_data: safeCallback("batch:recheck", batchId),
      });
    } else if (reviewItems.length > 0) {
      row1.push({
        text: "✅ ยืนยันทั้งชุด",
        callback_data: safeCallback("batch:confirm", batchId),
      });
    }
    if (row1.length > 0) rows.push(row1);
    rows.push([
      deskButton("🌐 จัดการทั้งชุดใน Desk", deskUrl, batchId),
    ]);
  }

  return {
    media,
    parse_mode: "HTML",
    text: lines.join("\n"),
    reply_markup: { inline_keyboard: rows },
  };
}

export class SlipBatchCollector<T> {
  private buckets = new Map<string, { items: T[]; timer: ReturnType<typeof setTimeout> }>();
  private readonly windowMs: number;
  private readonly onFlush: (chatKey: string, items: T[]) => Promise<void> | void;

  constructor(onFlush: (chatKey: string, items: T[]) => Promise<void> | void, windowMs = 3000) {
    this.onFlush = onFlush;
    this.windowMs = windowMs;
  }

  push(chatKey: string, item: T): void {
    const existing = this.buckets.get(chatKey);
    if (existing) {
      clearTimeout(existing.timer);
      existing.items.push(item);
      existing.timer = setTimeout(() => this.flush(chatKey), this.windowMs);
      return;
    }
    const timer = setTimeout(() => this.flush(chatKey), this.windowMs);
    this.buckets.set(chatKey, { items: [item], timer });
  }

  private async flush(chatKey: string): Promise<void> {
    const bucket = this.buckets.get(chatKey);
    if (!bucket) return;
    this.buckets.delete(chatKey);
    await this.onFlush(chatKey, bucket.items);
  }
}