/**
 * CE VAULT · Ops Modules (SLA Timer + Cross-Room Slip Guard + 1-Tap Quick Fix)
 * รวม 3 ระบบปฏิบัติการสำหรับลดงานแอดมินและกันสลิปซ้ำข้ามทุกห้อง:
 * 1. SLA Timer & Stalled Bill Alert — จับเวลาตั้งแต่ OCR จน Settled และเตือนบิลค้าง > 5 นาที
 * 2. Cross-Room QR / Slip Guard — กันสลิปซ้ำข้ามทุกห้อง (CE1–CE43) พร้อมระบุห้องเดิมและเวลาเดิม
 * 3. 1-Tap Quick Fix (ForceReply) — กดปุ่ม "✏️ แก้ยอด THB" พิมพ์ยอดใหม่แล้วอัปเดตการ์ดเดิมใน 1 วิ
 */

import crypto from "node:crypto";
import { InlineKeyboardMarkup, DEFAULT_DESK_URL, readyOrWaitKeyboard, safeCallback } from "./ce-vault-keyboards";
import { TelegramCardPayload, escapeHtml, fmtClean, formatTxCard } from "../../ce-vault/src/ce-vault-messages";

const HEADER_BAR = "🔷 ━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⬢ <i>CE VAULT · secure ledger</i>";

// ============================================================================
// 1. SLA Timer & Stalled Bill Alert
// ============================================================================

export function formatSlaDuration(startedAtMs: number, endedAtMs = Date.now()): string {
  const diffSec = Math.max(0, Math.round((endedAtMs - startedAtMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`;
}

export interface TrackedBill {
  txId: string;
  chatId: string | number;
  room: string;
  status: string; // READY | PENDING | WAIT
  thb: number;
  usdt: number;
  createdAtMs: number;
}

export interface StalledAlertPayload {
  chatId: string | number;
  text: string;
  parse_mode: "HTML";
  reply_markup: InlineKeyboardMarkup;
}

export class StalledBillMonitor {
  private readonly thresholdMs: number;
  private alertedTxIds = new Set<string>();

  constructor(thresholdMinutes = 5) {
    this.thresholdMs = thresholdMinutes * 60 * 1000;
  }

  /**
   * ตรวจรายการที่ยังค้างสถานะ READY / PENDING / WAIT เกินเวลาที่กำหนด (ค่าเริ่มต้น 5 นาที)
   * คืนค่าเฉพาะบิลที่ยังไม่เคยส่งเตือน เพื่อไม่ให้เตือนซ้ำรบกวนแชท
   */
  collectStalledAlerts(
    bills: TrackedBill[],
    nowMs = Date.now(),
    deskUrl = DEFAULT_DESK_URL
  ): StalledAlertPayload[] {
    const activeStatuses = new Set(["READY", "PENDING", "WAIT", "QUEUED"]);
    const alerts: StalledAlertPayload[] = [];

    for (const bill of bills) {
      const status = bill.status.toUpperCase();
      if (!activeStatuses.has(status)) {
        this.alertedTxIds.delete(bill.txId);
        continue;
      }

      const elapsed = nowMs - bill.createdAtMs;
      if (elapsed < this.thresholdMs || this.alertedTxIds.has(bill.txId)) {
        continue;
      }

      this.alertedTxIds.add(bill.txId);
      const mins = Math.floor(elapsed / 60000);
      const deskLink = `${deskUrl.replace(/\/$/, "")}/?tx=${encodeURIComponent(bill.txId)}`;

      alerts.push({
        chatId: bill.chatId,
        parse_mode: "HTML",
        text: [
          HEADER_BAR,
          `⬢ <b>CE VAULT · แจ้งเตือนบิลค้าง · ${escapeHtml(bill.room)}</b>`,
          HEADER_BAR,
          `⏱️ รายการ <code>${escapeHtml(bill.txId)}</code> ค้างสถานะ <b>${escapeHtml(status)}</b> มาแล้ว <b>${mins} นาที</b>`,
          SUB_DIV,
          `🟢 ยอดรับ (Total In)  <b>${fmtClean(bill.thb)} THB</b>`,
          `🎯 ต้องส่ง (Should Send)  <b>${fmtClean(bill.usdt)} USDT</b>`,
          FOOTER_LINE,
        ].join("\n"),
        reply_markup: {
          inline_keyboard: [
            [
              { text: "💎 โอนครบแล้ว", callback_data: safeCallback("tx:settle", bill.txId) },
              { text: "🌐 เปิดบิลทันที", url: deskLink },
            ],
          ],
        },
      });
    }

    return alerts;
  }

  clearAlert(txId: string): void {
    this.alertedTxIds.delete(txId);
  }
}

// ============================================================================
// 2. Cross-Room QR / Slip Guard (กันสลิปซ้ำข้ามทุกห้อง CE1–CE43)
// ============================================================================

export interface SlipFingerprintRecord {
  key: string;       // QR payload hash หรือ Image SHA-256
  txId: string;
  room: string;
  seenAtText: string; // เช่น "15:59" หรือ "01/12/2569 15:59"
  thb: number;
  usdt: number;
}

export interface CrossRoomCheckResult {
  isDuplicate: boolean;
  original?: SlipFingerprintRecord;
  alertCard?: TelegramCardPayload;
}

export function buildSlipGuardKey(params: {
  qrPayload?: string;
  imageBuffer?: Buffer;
  fallbackFingerprint?: string;
}): string {
  if (params.qrPayload && params.qrPayload.trim()) {
    return "qr:" + crypto.createHash("sha256").update(params.qrPayload.trim()).digest("hex");
  }
  if (params.imageBuffer && params.imageBuffer.length > 0) {
    return "img:" + crypto.createHash("sha256").update(params.imageBuffer).digest("hex");
  }
  return "fp:" + String(params.fallbackFingerprint || "");
}

export class CrossRoomSlipGuard {
  private registry = new Map<string, SlipFingerprintRecord>();

  constructor(initialRecords: SlipFingerprintRecord[] = []) {
    for (const r of initialRecords) {
      this.registry.set(r.key, r);
    }
  }

  /**
   * ตรวจสอบสลิปข้ามทุกห้อง (CE1–CE43)
   * - ถ้าพบซ้ำ คืน isDuplicate: true พร้อมการ์ดแจ้งเตือน alert.mp4 ที่ระบุห้องเดิมและเวลาเดิม
   * - ถ้าไม่ซ้ำ บันทึกลง registry อัตโนมัติ
   */
  checkAndRegister(candidate: SlipFingerprintRecord, currentRoom: string): CrossRoomCheckResult {
    const existing = this.registry.get(candidate.key);
    if (existing) {
      const sameRoom = existing.room.toUpperCase() === currentRoom.toUpperCase();
      const scopeLabel = sameRoom ? "พบสลิปซ้ำในห้องนี้" : "พบสลิปซ้ำข้ามห้อง";

      return {
        isDuplicate: true,
        original: existing,
        alertCard: {
          media: "alert.mp4",
          parse_mode: "HTML",
          text: [
            HEADER_BAR,
            `⬢ <b>CE VAULT · ${scopeLabel} · ${escapeHtml(currentRoom)}</b>`,
            HEADER_BAR,
            `🟣 <b>ระบบบล็อกสลิปซ้ำอัตโนมัติ</b>`,
            SUB_DIV,
            `🏠 ห้องเดิม (Original Room)  <b>${escapeHtml(existing.room)}</b>`,
            `🕒 เวลาเดิม (Original Time)  <b>${escapeHtml(existing.seenAtText)}</b>`,
            `🆔 รายการเดิม (Original ID)  <code>${escapeHtml(existing.txId)}</code>`,
            SUB_DIV,
            `💵 ยอดเงิน (Amount)  <b>${fmtClean(existing.thb)} THB</b> (${fmtClean(existing.usdt)} USDT)`,
            FOOTER_LINE,
          ].join("\n"),
        },
      };
    }

    this.registry.set(candidate.key, candidate);
    return { isDuplicate: false };
  }

  has(key: string): boolean {
    return this.registry.has(key);
  }

  exportRecords(maxEntries = 500): SlipFingerprintRecord[] {
    const all = Array.from(this.registry.values());
    return all.length > maxEntries ? all.slice(all.length - maxEntries) : all;
  }
}

// ============================================================================
// 3. 1-Tap Quick Fix: แก้ยอด THB ด้วย ForceReply แล้วอัปเดตการ์ดเดิมใน 1 วินาที
// ============================================================================

export interface PendingThbEditSession {
  txId: string;
  targetChatId: string | number;
  cardMessageId: number;
  rate: number;
  bank: string;
  account: string;
  room?: string;
  slipTime?: string;
}

/**
 * สร้างข้อความ ForceReply เมื่อแอดมินกดปุ่ม "✏️ แก้ยอด THB" (tx:edit_thb:<id>)
 */
export function buildEditThbPrompt(txId: string, currentThb: number) {
  return {
    text: `✏️ <b>แก้ยอดสลิป</b> <code>${escapeHtml(txId)}</code>\nยอดเดิม: <b>${fmtClean(currentThb)} THB</b>\n\nพิมพ์ยอดบาท (THB) ที่ถูกต้องตอบกลับข้อความนี้ได้เลย (เช่น <code>10000</code>):`,
    parse_mode: "HTML" as const,
    reply_markup: {
      force_reply: true,
      selective: true,
      input_field_placeholder: "พิมพ์ยอดเงิน THB ที่ถูกต้อง...",
    },
  };
}

/**
 * แปลงข้อความที่แอดมินตอบกลับ ForceReply → คำนวณ USDT ใหม่ + คืนการ์ดพร้อมอัปเดต Message เดิม
 */
export function applyEditedThbReply(
  rawText: string,
  session: PendingThbEditSession,
  deskUrl = DEFAULT_DESK_URL
): {
  ok: boolean;
  errorMessage?: string;
  newThb?: number;
  newUsdt?: number;
  updatedCard?: TelegramCardPayload;
  updatedKeyboard?: InlineKeyboardMarkup;
} {
  const cleaned = String(rawText || "").replace(/,/g, "").trim();
  const match = cleaned.match(/^\d+(?:\.\d{1,2})?$/);
  if (!match) {
    return {
      ok: false,
      errorMessage: "⚠️ กรุณาพิมพ์ตัวเลขยอดเงิน THB เท่านั้น (เช่น 10000 หรือ 10500.50)",
    };
  }

  const newThb = Number(cleaned);
  if (!Number.isFinite(newThb) || newThb <= 0) {
    return { ok: false, errorMessage: "⚠️ ยอดเงินต้องมากกว่า 0 บาท" };
  }

  const newUsdt = Number((newThb / session.rate).toFixed(2));
  const updatedCard = formatTxCard({
    id: session.txId,
    room: session.room,
    statusLine: "🟢 แก้ยอดเรียบร้อย · พร้อมโอน (READY)",
    thb: newThb,
    rate: session.rate,
    usdtExpected: newUsdt,
    usdtSent: 0,
    bank: session.bank,
    account: session.account,
    slipTime: session.slipTime,
    media: "in.mp4",
  });

  return {
    ok: true,
    newThb,
    newUsdt,
    updatedCard,
    updatedKeyboard: readyOrWaitKeyboard(session.txId, deskUrl),
  };
}
