/**
 * CE VAULT · Quick +/- THB & USDT Ledger Commands (v4.1)
 * พิมพ์คำสั่งสั้นในห้อง Telegram เพื่อปรับยอด / บันทึกโอน / ตั้งเรทได้ใน 1 วินาที:
 *
 * รูปแบบที่รองรับ:
 *   +5000              -> เพิ่มยอดเงินบาท (+5,000 THB)
 *   -5000 หมายเหตุ     -> หัก/คืนยอดเงินบาท (-5,000 THB)
 *   +200u / +200 usdt  -> เพิ่มยอด USDT (+200 USDT)
 *   -200u / -200U      -> บันทึกส่งออก / ตัดยอดค้าง (-200 USDT)
 *   =34.25             -> ตั้งเรทห้องด่วน (Sell Rate = 34.25)
 *
 * ความปลอดภัย:
 * - แสดงการ์ดพรีวิวเทียบเรทห้อง + ปุ่ม [✅ ยืนยัน] / [❌ ยกเลิก] ก่อนบันทึกจริงทุกครั้ง (กันพิมพ์ศูนย์เกินบนมือถือ)
 * - กดยืนยันแล้วอัปเดตลงการ์ดเดิม (editMessageText) พร้อมโชว์ยอดคงเหลือใหม่ทันที
 */

import { InlineKeyboardMarkup, safeCallback } from "./ce-vault-keyboards";
import { escapeHtml, fmtClean } from "../../ce-vault/src/ce-vault-messages";

const HEADER_BAR = "🔷 ━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⬢ <i>CE VAULT · secure ledger</i>";

export type QuickCommandType = "ADJUST_THB" | "ADJUST_USDT" | "SET_RATE";

export interface ParsedQuickCommand {
  type: QuickCommandType;
  sign: 1 | -1;
  amount: number;
  currency: "THB" | "USDT" | "RATE";
  note?: string;
  raw: string;
}

export interface QuickAdjustPreview {
  actionId: string;
  room: string;
  rate: number;
  operatorName: string;
  parsed: ParsedQuickCommand;
  /** ยอดเทียบเท่าอีกสกุล (THB <-> USDT) */
  equivalentAmount: number;
  /** ยอดคงเหลือใหม่หลังบันทึก (ถ้าส่งยอดปัจจุบันเข้ามาคำนวณ) */
  projectedRemainingUsdt?: number;
}

/**
 * แปลงข้อความแชทเป็นคำสั่งด่วน (+ / - ยอดเงิน หรือ = ตั้งเรท)
 * คืน null ถ้าไม่ใช่คำสั่งด่วน (ปล่อยให้บอททำงานปกติ)
 */
export function parseQuickCommand(rawText: string): ParsedQuickCommand | null {
  const text = String(rawText || "").trim();
  if (!text) return null;

  // 1. ตั้งเรทด่วน: =34.25 หรือ = 34.25
  const rateMatch = text.match(/^=\s*(\d+(?:\.\d{1,4})?)(?:\s+(.+))?$/);
  if (rateMatch) {
    const rate = Number(rateMatch[1]);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return {
      type: "SET_RATE",
      sign: 1,
      amount: rate,
      currency: "RATE",
      note: rateMatch[2]?.trim(),
      raw: text,
    };
  }

  // 2. เพิ่ม/ลดยอดเงิน: +5000, -200u, +1,500.50 usdt, -300b โอนคืน
  // อนุญาตมี /add หรือ /sub นำหน้าได้ด้วย
  const normalized = text
    .replace(/^\/add\s+/i, "+")
    .replace(/^\/sub\s+/i, "-");

  const amtMatch = normalized.match(
    /^([+-])\s*(\d[\d,]*(?:\.\d{1,4})?)\s*(u|usdt|b|thb|บาท)?(?:\s+(.+))?$/i
  );
  if (!amtMatch) return null;

  const sign: 1 | -1 = amtMatch[1] === "-" ? -1 : 1;
  const amount = Number(amtMatch[2].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const unitRaw = (amtMatch[3] || "").toLowerCase();
  const isUsdt = unitRaw === "u" || unitRaw === "usdt";

  return {
    type: isUsdt ? "ADJUST_USDT" : "ADJUST_THB",
    sign,
    amount,
    currency: isUsdt ? "USDT" : "THB",
    note: amtMatch[4]?.trim(),
    raw: text,
  };
}

/**
 * สร้างการ์ดพรีวิวยืนยันก่อนบันทึก (กันพิมพ์ผิดบนมือถือ)
 */
export function buildQuickAdjustConfirmCard(input: QuickAdjustPreview): {
  text: string;
  parse_mode: "HTML";
  reply_markup: InlineKeyboardMarkup;
} {
  const { actionId, room, rate, operatorName, parsed, equivalentAmount, projectedRemainingUsdt } = input;
  const signStr = parsed.sign > 0 ? "+" : "-";

  if (parsed.type === "SET_RATE") {
    return {
      parse_mode: "HTML",
      text: [
        HEADER_BAR,
        `⬢ <b>CE VAULT · ยืนยันเปลี่ยนเรท · ${escapeHtml(room)}</b>`,
        HEADER_BAR,
        `💱 เรทใหม่ (New Rate)  <b>${fmtClean(parsed.amount, 4)} THB / USDT</b>`,
        `📊 เรทเดิม (Current)  <b>${fmtClean(rate, 4)}</b>`,
        `👤 โดย  <b>${escapeHtml(operatorName)}</b>`,
        FOOTER_LINE,
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [
            { text: `✅ ตั้งเรท ${fmtClean(parsed.amount, 2)}`, callback_data: safeCallback("qcmd:ok", actionId) },
            { text: "❌ ยกเลิก", callback_data: safeCallback("qcmd:cancel", actionId) },
          ],
        ],
      },
    };
  }

  const isUsdt = parsed.currency === "USDT";
  const actionLabel =
    isUsdt
      ? parsed.sign < 0
        ? "🔴 ตัดยอด / ส่งออก USDT (Outgoing)"
        : "🟢 เพิ่มยอด / โควต้า USDT"
      : parsed.sign > 0
      ? "🟢 เพิ่มยอดเงินบาท (Adjust IN)"
      : "🔴 หักยอดเงินบาท (Adjust OUT)";

  const mainValue = `${signStr}${fmtClean(parsed.amount)} ${parsed.currency}`;
  const eqValue = isUsdt
    ? `${signStr}${fmtClean(equivalentAmount, 0)} THB`
    : `${signStr}${fmtClean(equivalentAmount)} USDT`;

  const lines: string[] = [
    HEADER_BAR,
    `⬢ <b>CE VAULT · ปรับยอดด่วน · ${escapeHtml(room)}</b>`,
    HEADER_BAR,
    `<b>${actionLabel}</b>`,
    SUB_DIV,
    `💵 จำนวน (Amount)  <b>${mainValue}</b>`,
    `🔄 เทียบเท่า (≈ @ ${fmtClean(rate)})  <b>${eqValue}</b>`,
  ];

  if (projectedRemainingUsdt !== undefined) {
    lines.push(`⏳ คงเหลือใหม่ (New Balance)  <b>${fmtClean(projectedRemainingUsdt)} USDT</b>`);
  }
  if (parsed.note) {
    lines.push(`📝 หมายเหตุ  ${escapeHtml(parsed.note)}`);
  }
  lines.push(`👤 โดย  <b>${escapeHtml(operatorName)}</b>`, FOOTER_LINE);

  return {
    parse_mode: "HTML",
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [
          { text: `✅ ยืนยัน (${mainValue})`, callback_data: safeCallback("qcmd:ok", actionId) },
          { text: "❌ ยกเลิก", callback_data: safeCallback("qcmd:cancel", actionId) },
        ],
      ],
    },
  };
}

/**
 * สร้างข้อความหลังกดยืนยัน (อัปเดตทับการ์ดเดิมด้วย editMessageText)
 */
export function buildQuickAdjustCommittedText(
  input: QuickAdjustPreview,
  newRemainingUsdt: number
): string {
  const { room, parsed, operatorName } = input;
  const signStr = parsed.sign > 0 ? "+" : "-";
  const valueStr =
    parsed.type === "SET_RATE"
      ? `${fmtClean(parsed.amount, 4)} THB / USDT`
      : `${signStr}${fmtClean(parsed.amount)} ${parsed.currency}`;

  return [
    HEADER_BAR,
    `⬢ <b>CE VAULT · บันทึกสำเร็จ · ${escapeHtml(room)}</b>`,
    HEADER_BAR,
    `✅ <b>${parsed.type === "SET_RATE" ? "อัปเดตเรทห้องแล้ว" : "ปรับยอดเรียบร้อย"}</b>`,
    SUB_DIV,
    `📌 รายการ  <b>${valueStr}</b>`,
    ...(parsed.note ? [`📝 หมายเหตุ  ${escapeHtml(parsed.note)}`] : []),
    ...(parsed.type !== "SET_RATE"
      ? [`⏳ คงเหลือปัจจุบัน (Balance)  <b>${fmtClean(newRemainingUsdt)} USDT</b>`]
      : []),
    `👤 ยืนยันโดย  <b>${escapeHtml(operatorName)}</b>`,
    FOOTER_LINE,
  ].join("\n");
}
