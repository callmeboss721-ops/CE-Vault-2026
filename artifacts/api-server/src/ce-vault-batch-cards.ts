/**
 * CE VAULT · Batch Slip Card & Anti-Spam Debouncer (v2.3)
 * แก้ปัญหา "ส่งสลิปมาตูมเดียวหลายใบแล้วรกแชท" บน Telegram:
 * - รวมสลิปที่ส่งมาติดกัน (Album / รัวภายใน 2.5–3.5 วิ) เป็น 1 Batch Master Card เดียว
 * - แสดงสรุป 1 บรรทัดต่อสลิปใน <blockquote> (เรียงใบที่มีปัญหา/รอตรวจขึ้นบนสุด)
 * - ถ้าเกิน maxRows (ค่าเริ่มต้น 6 ใบ) จะยุบใบที่ผ่านปกติรวมไว้บรรทัดเดียว ไม่ล้นจอมือถือ
 * - อัปเดตบนการ์ดเดิมด้วย editMessageMedia / editMessageCaption จนปิดบิลครบทุกใบ
 */

import type { InlineKeyboardMarkup } from "./telegram-sender";

export type VaultMediaKey =
  | "ocr.mp4"
  | "ocr-match.mp4"
  | "match.mp4"
  | "in.mp4"
  | "alert.mp4"
  | "wait.mp4"
  | "settled.mp4"
  | "summary.mp4"
  | "pin.mp4"
  | "rate.mp4";

export const DEFAULT_DESK_URL = "https://ce-vault-2026.vercel.app";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function fmtNum(value: number | string | undefined, decimals = 2): string {
  const n = Number(String(value ?? 0).replace(/,/g, ""));
  if (!Number.isFinite(n)) return decimals === 0 ? "0" : "0.00";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** callback_data ของ Telegram ต้องไม่เกิน 64 bytes */
export function safeCallback(prefix: string, id: string): string {
  const raw = `${prefix}:${id}`;
  return Buffer.byteLength(raw) <= 64 ? raw : raw.slice(0, 64);
}

/** ลิงก์เปิด Desk — ใช้ปุ่ม url (web_app ใช้ได้เฉพาะแชทส่วนตัว ในกลุ่มจะถูก Telegram ปฏิเสธ) */
function deskButton(text: string, deskUrl: string, batchId?: string) {
  const base = deskUrl.replace(/\/$/, "");
  return { text, url: batchId ? `${base}/?batch=${encodeURIComponent(batchId)}` : base };
}

export type BatchSlipStatus = "READY" | "REVIEW" | "MISMATCH" | "DATE_HOLD" | "DUPLICATE" | "PENDING" | "SETTLED" | "FAILED";

export interface BatchSlipItem {
  id: string;
  thb: number;
  usdt: number;
  bank: string;
  status: BatchSlipStatus;
  note?: string;
}

export interface BatchCardInput {
  batchId: string;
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

const STATUS_ICON: Record<BatchSlipStatus, string> = {
  READY: "🟢",
  PENDING: "⏳",
  SETTLED: "✅",
  REVIEW: "🟡",
  MISMATCH: "🚨",
  DATE_HOLD: "🔴",
  DUPLICATE: "🟣",
  FAILED: "❌",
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

/**
 * เลือกคลิปแบนเนอร์ให้ตรงกับภาพรวมของชุดสลิปทั้งก้อน (ส่งแค่คลิปเดียวต่อ Batch)
 */
function pickBatchMedia(items: BatchSlipItem[], phase: BatchCardInput["phase"]): VaultMediaKey {
  if (phase === "SCANNING") return "ocr.mp4";
  if (phase === "SETTLED") return "settled.mp4";

  const hasAlert = items.some((x) => x.status === "MISMATCH" || x.status === "DATE_HOLD" || x.status === "FAILED");
  if (hasAlert) return "alert.mp4";

  const hasReview = items.some((x) => x.status === "REVIEW" || x.status === "DUPLICATE");
  if (hasReview) return "match.mp4";

  const allPending = items.every((x) => x.status === "PENDING");
  if (allPending) return "wait.mp4";

  const allSettled = items.every((x) => x.status === "SETTLED");
  if (allSettled) return "settled.mp4";

  return "in.mp4";
}

function formatSlipRow(item: BatchSlipItem): string {
  const icon = STATUS_ICON[item.status] || "⚪";
  const bank = escapeHtml(String(item.bank || "BANK").toUpperCase());
  const id = `<code>${escapeHtml(item.id)}</code>`;

  if (item.status === "READY" || item.status === "PENDING" || item.status === "SETTLED") {
    return `${icon} ${id} · ฿${fmtNum(item.thb, 0)} → <b>${fmtNum(item.usdt)}</b> <i>(${bank})</i>`;
  }
  if (item.status === "MISMATCH") {
    return `${icon} ${id} · ฿${fmtNum(item.thb, 0)} · <b>บัญชีไม่ตรง PIN</b> <i>(${bank})</i>`;
  }
  if (item.status === "DATE_HOLD") {
    return `${icon} ${id} · ฿${fmtNum(item.thb, 0)} · <b>วันที่สลิปไม่ตรง</b>`;
  }
  if (item.status === "DUPLICATE") {
    return `${icon} ${id} · ฿${fmtNum(item.thb, 0)} · <b>สลิปซ้ำ</b>`;
  }
  if (item.status === "REVIEW") {
    return `${icon} ${id} · ฿${fmtNum(item.thb, 0)} · <b>รอตรวจสลิป</b>`;
  }
  return `${icon} ${id} · <i>${escapeHtml(item.note || "อ่านสลิปไม่สำเร็จ")}</i>`;
}

/**
 * สร้างการ์ดรวมสำหรับ Batch (1 ข้อความเดียว ไม่รกแชท)
 */
export function formatBatchCard(input: BatchCardInput): BatchCardResult {
  const { batchId, rate, items, phase = "RESULT", maxRows = 6, deskUrl = DEFAULT_DESK_URL } = input;
  const media = pickBatchMedia(items, phase);

  if (phase === "SCANNING") {
    return {
      media: "ocr.mp4",
      parse_mode: "HTML",
      text: [
        `🔍 <b>CE VISION · กำลังอ่านชุดสลิป (${items.length} ใบ)</b>`,
        `<blockquote>⏳ กำลังตรวจยอด วันที่ และบัญชีรับเงินรวมในชุดเดียว...</blockquote>`,
        `<i>จะอัปเดตผลทั้งหมดในการ์ดนี้โดยไม่ส่งข้อความซ้ำ</i>`,
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [[deskButton("🌐 ดูคิวใน CE Vault Desk", deskUrl)]],
      },
    };
  }

  // นับสรุปแต่ละกลุ่มสถานะ
  const readyItems = items.filter((x) => x.status === "READY" || x.status === "PENDING");
  const reviewItems = items.filter((x) => x.status === "REVIEW");
  const alertItems = items.filter((x) => x.status === "MISMATCH" || x.status === "DATE_HOLD" || x.status === "DUPLICATE" || x.status === "FAILED");
  const settledItems = items.filter((x) => x.status === "SETTLED");

  const validForTotal = items.filter((x) => x.status !== "DUPLICATE" && x.status !== "FAILED");
  const totalThb = validForTotal.reduce((s, x) => s + Number(x.thb || 0), 0);
  const totalUsdt = validForTotal.reduce((s, x) => s + Number(x.usdt || 0), 0);

  // บรรทัดสรุปจำนวนสถานะ
  const badges: string[] = [];
  if (readyItems.length) badges.push(`🟢 ${readyItems.length} พร้อมโอน`);
  if (settledItems.length) badges.push(`✅ ${settledItems.length} จบแล้ว`);
  if (reviewItems.length) badges.push(`🟡 ${reviewItems.length} รอตรวจ`);
  if (alertItems.length) badges.push(`🚨 ${alertItems.length} แจ้งเตือน`);

  // เรียงรายการที่มีปัญหา/รอตรวจขึ้นบนสุด เพื่อให้แอดมินเห็นทันที
  const sorted = [...items].sort((a, b) => (PRIORITY_ORDER[a.status] ?? 9) - (PRIORITY_ORDER[b.status] ?? 9));
  const visible = sorted.slice(0, maxRows);
  const hiddenCount = Math.max(0, sorted.length - visible.length);

  const rowLines = visible.map(formatSlipRow);
  if (hiddenCount > 0) {
    rowLines.push(`<i>...และรายการปกติอีก ${hiddenCount} ใบ (ดูทั้งหมดใน Desk)</i>`);
  }

  const headerTitle =
    phase === "SETTLED" || settledItems.length === items.length
      ? `🎉 <b>CE VAULT · ปิดชุดสลิปครบแล้ว (${items.length} ใบ)</b>`
      : `💎 <b>CE VAULT · สรุปชุดสลิป (${items.length} ใบ)</b>`;

  const text = [
    `${headerTitle} · <code>${escapeHtml(batchId)}</code>`,
    badges.join("  ·  "),
    `<blockquote>💵 รับรวม: <b>฿${fmtNum(totalThb)}</b>  <i>(@ ${fmtNum(rate)})</i>\n🪙 โอนรวม: <code>${fmtNum(totalUsdt)}</code> <b>USDT</b></blockquote>`,
    `<blockquote>${rowLines.join("\n")}</blockquote>`,
  ].join("\n");

  // ปุ่มกดแบบ 2 ปุ่ม/แถว ตามสถานะรวมของ Batch
  const rows: InlineKeyboardMarkup["inline_keyboard"] = [];
  if (phase === "SETTLED" || settledItems.length === items.length) {
    rows.push([
      { text: "📊 สรุปรอบนี้", callback_data: "summary:show" },
      deskButton("🌐 ดูชุดใน Desk", deskUrl, batchId),
    ]);
  } else {
    const firstRow: { text: string; callback_data: string }[] = [];
    if (readyItems.length > 0) {
      firstRow.push({
        text: `💎 โอนที่ผ่าน (${readyItems.length} ใบ)`,
        callback_data: safeCallback("batch:settle", batchId),
      });
    }
    if (alertItems.length > 0) {
      firstRow.push({
        text: "🔄 ตรวจซ้ำ PIN",
        callback_data: safeCallback("batch:recheck", batchId),
      });
    } else if (reviewItems.length > 0) {
      firstRow.push({
        text: "✅ ยืนยันทั้งชุด",
        callback_data: safeCallback("batch:confirm", batchId),
      });
    }
    if (firstRow.length > 0) rows.push(firstRow);

    rows.push([
      deskButton("🌐 จัดการทั้งชุดใน Desk", deskUrl, batchId),
    ]);
  }

  return {
    media,
    parse_mode: "HTML",
    text,
    reply_markup: { inline_keyboard: rows },
  };
}

/**
 * ตัวช่วยรวมสลิปที่ถูกส่งรัวติดกัน (Batch Window ~3 วินาที) ก่อนยิงเข้าแชท
 * ป้องกันกรณีลูกค้าโยน 5-10 รูปพร้อมกันแล้วบอทยิงการ์ดท่วมห้อง
 */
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