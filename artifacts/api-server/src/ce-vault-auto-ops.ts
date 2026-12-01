/**
 * CE VAULT · Auto-Ops Engine (v4.2)
 * รวม 3 ระบบอัตโนมัติ:
 * 1. Smart Limit Switch (85% / 95%) — แจ้งเตือนวงเงิน PIN ใกล้เต็มพร้อมปุ่มสลับบัญชีสำรองใน 1 คลิก
 * 2. TRON (TRC20) TxID Auto-Settle — วาง TxID / ลิงก์ TronScan ในห้อง เพื่อเช็กยอด USDT จริงและปิดบิลอัตโนมัติ
 * 3. Stalled Bill Escalation (15m+) — ยกระดับแจ้งเตือนบิลค้างนานไปยังห้องหลัก/หัวหน้าทีม
 */

import { InlineKeyboardMarkup, DEFAULT_DESK_URL, safeCallback } from "./ce-vault-keyboards";
import { escapeHtml, fmtClean } from "../../ce-vault/src/ce-vault-messages";

const HEADER_BAR = "🔷 ━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⬢ <i>CE VAULT · secure ledger</i>";

export const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

// ============================================================================
// 1. Smart Limit Switch (85% / 95% PIN Threshold Alert & 1-Tap Rotation)
// ============================================================================

export interface BackupPinAccount {
  code: string;
  account: string;
  holder: string;
  limitThb?: number;
}

export class PinLimitWatcher {
  private alerted = new Map<string, number>(); // key -> highest pct alerted (85 or 95)

  check(params: {
    roomKey: string;
    roomLabel: string;
    cycle: string;
    usedThb: number;
    limitThb: number;
    pinAccount: string;
    pinCode: string;
    backupPins?: BackupPinAccount[];
  }): {
    level: 85 | 95;
    pct: number;
    text: string;
    reply_markup: InlineKeyboardMarkup;
  } | null {
    const { roomKey, roomLabel, cycle, usedThb, limitThb, pinAccount, pinCode, backupPins = [] } = params;
    if (!pinAccount || !limitThb || limitThb <= 0) return null;

    const pct = Math.round((usedThb / limitThb) * 100);
    const level: 85 | 95 | null = pct >= 95 ? 95 : pct >= 85 ? 85 : null;
    if (!level) return null;

    const key = `${cycle}:${roomKey}:${pinAccount}`;
    const prev = this.alerted.get(key) || 0;
    if (prev >= level) return null;

    this.alerted.set(key, level);
    const remaining = Math.max(0, limitThb - usedThb);
    const nextBackup = backupPins.find((b) => b.account && b.account !== pinAccount);

    const buttons: InlineKeyboardMarkup["inline_keyboard"] = [];
    if (nextBackup) {
      buttons.push([
        {
          text: `🔄 สลับเป็น ${nextBackup.code} (${nextBackup.account.slice(-4)})`,
          callback_data: safeCallback("pin:rotate", nextBackup.account),
        },
      ]);
    }
    buttons.push([
      { text: "📌 ดูบัญชี PIN", callback_data: "pin:show" },
      { text: "📊 สรุปยอด", callback_data: "summary:show" },
    ]);

    const icon = level >= 95 ? "🚨" : "⚠️";
    return {
      level,
      pct,
      text: [
        HEADER_BAR,
        `⬢ <b>CE VAULT · ${icon} วงเงิน PIN ใกล้เต็ม (${pct}%) · ${escapeHtml(roomLabel)}</b>`,
        HEADER_BAR,
        `🏦 บัญชีปัจจุบัน  <b>${escapeHtml(pinCode)}</b> · <code>${escapeHtml(pinAccount)}</code>`,
        `📊 ใช้ไปแล้ว  <b>${fmtClean(usedThb, 0)} / ${fmtClean(limitThb, 0)} THB</b>`,
        `⏳ คงเหลือรับได้  <b>${fmtClean(remaining, 0)} THB</b>`,
        SUB_DIV,
        nextBackup
          ? `💡 แนะนำสลับเป็นบัญชีสำรอง <b>${escapeHtml(nextBackup.code)}</b> (<code>${escapeHtml(nextBackup.account)}</code>)`
          : `💡 พิมพ์ <code>/pin ชื่อ เลขบัญชี ธนาคาร วงเงิน</code> เพื่อเปลี่ยนบัญชีรับเงิน`,
        FOOTER_LINE,
      ].join("\n"),
      reply_markup: { inline_keyboard: buttons },
    };
  }
}

// ============================================================================
// 2. TRON (TRC20) TxID Auto-Settle
// ============================================================================

export function extractTronTxHash(rawText: string): string | null {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const urlMatch = text.match(/tronscan\.org\/#\/transaction\/([a-fA-F0-9]{64})/i);
  if (urlMatch) return urlMatch[1].toLowerCase();
  const hexMatch = text.match(/^(?:tx[:\s]*)?([a-fA-F0-9]{64})$/i);
  if (hexMatch) return hexMatch[1].toLowerCase();
  return null;
}

export interface TronVerifyResult {
  ok: boolean;
  confirmed?: boolean;
  txHash: string;
  amountUsdt?: number;
  toAddress?: string;
  fromAddress?: string;
  error?: string;
}

export async function verifyTronTrc20Transfer(
  txHash: string,
  timeoutMs = 8000
): Promise<TronVerifyResult> {
  try {
    const res = await fetch(
      `https://apilist.tronscanapi.com/api/transaction-info?hash=${encodeURIComponent(txHash)}`,
      { signal: AbortSignal.timeout(timeoutMs) }
    );
    if (!res.ok) {
      return { ok: false, txHash, error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as Record<string, any>;
    const transfers: any[] = Array.isArray(data?.trc20TransferInfo) ? data.trc20TransferInfo : [];
    const usdtTx = transfers.find(
      (t) =>
        String(t?.contract_address || "").toLowerCase() === USDT_TRC20_CONTRACT.toLowerCase() ||
        String(t?.symbol || "").toUpperCase() === "USDT"
    );
    if (!usdtTx) {
      return { ok: false, txHash, error: "ไม่พบรายการโอน USDT (TRC20) ใน TxID นี้" };
    }
    const decimals = Number(usdtTx.decimals ?? 6);
    const rawAmt = Number(usdtTx.amount_str ?? usdtTx.amount ?? 0);
    const amountUsdt = Number((rawAmt / Math.pow(10, decimals)).toFixed(2));
    if (!Number.isFinite(amountUsdt) || amountUsdt <= 0) {
      return { ok: false, txHash, error: "ยอดโอน USDT เป็น 0" };
    }
    return {
      ok: true,
      confirmed: Boolean(data?.confirmed ?? true),
      txHash,
      amountUsdt,
      toAddress: String(usdtTx.to_address || ""),
      fromAddress: String(usdtTx.from_address || ""),
    };
  } catch (err: any) {
    return { ok: false, txHash, error: String(err?.message || err) };
  }
}

// ============================================================================
// 3. Stalled Bill Escalation (15m+ Step-Up Alert)
// ============================================================================

export interface EscalationBill {
  txId: string;
  chatId: string | number;
  room: string;
  status: string;
  thb: number;
  usdt: number;
  createdAtMs: number;
}

export class StalledEscalationTracker {
  private readonly thresholdMs: number;
  private escalatedTxIds = new Set<string>();

  constructor(thresholdMinutes = 15) {
    this.thresholdMs = thresholdMinutes * 60 * 1000;
  }

  collectEscalations(
    bills: EscalationBill[],
    escalateToChatId: string | number,
    nowMs = Date.now(),
    deskUrl = DEFAULT_DESK_URL
  ) {
    const activeStatuses = new Set(["READY", "PENDING", "WAIT", "QUEUED"]);
    const out: Array<{
      chatId: string | number;
      txId: string;
      text: string;
      parse_mode: "HTML";
      reply_markup: InlineKeyboardMarkup;
    }> = [];

    if (!escalateToChatId) return out;

    for (const bill of bills) {
      const status = bill.status.toUpperCase();
      if (!activeStatuses.has(status)) {
        this.escalatedTxIds.delete(bill.txId);
        continue;
      }
      const elapsed = nowMs - bill.createdAtMs;
      if (elapsed < this.thresholdMs || this.escalatedTxIds.has(bill.txId)) continue;

      this.escalatedTxIds.add(bill.txId);
      const mins = Math.floor(elapsed / 60000);
      const deskLink = `${deskUrl.replace(/\/$/, "")}/?tx=${encodeURIComponent(bill.txId)}`;

      out.push({
        chatId: escalateToChatId,
        txId: bill.txId,
        parse_mode: "HTML",
        text: [
          HEADER_BAR,
          `⬢ <b>CE VAULT · 🚨 ESCALATION บิลค้าง ${mins} นาที</b>`,
          HEADER_BAR,
          `🏠 ห้อง  <b>${escapeHtml(bill.room)}</b>`,
          `🆔 รายการ  <code>${escapeHtml(bill.txId)}</code> (${escapeHtml(status)})`,
          SUB_DIV,
          `🟢 ยอดรับ  <b>${fmtClean(bill.thb)} THB</b>`,
          `🎯 ต้องส่ง  <b>${fmtClean(bill.usdt)} USDT</b>`,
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
    return out;
  }

  clear(txId: string): void {
    this.escalatedTxIds.delete(txId);
  }
}
