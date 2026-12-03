/**
 * CE VAULT · Quick +/- THB & USDT Ledger Commands (v4.2 — Modern Clean Edition)
 * พิมพ์คำสั่งสั้นในห้อง Telegram เพื่อปรับยอด / บันทึกโอน / ตั้งเรทได้ใน 1 วินาที:
 *
 * รูปแบบที่รองรับ:
 *   +5000              -> เพิ่มยอดเงินบาท (+5,000 THB)
 *   -5000 หมายเหตุ     -> หัก/คืนยอดเงินบาท (-5,000 THB)
 *   +200u / +200 usdt  -> เพิ่มยอด USDT (+200 USDT)
 *   -200u / -200U      -> บันทึกส่งออก / ตัดยอดค้าง (-200 USDT)
 *   =34.25             -> ตั้งเรทห้องด่วน (Sell Rate = 34.25)
 */

import { InlineKeyboardMarkup, safeCallback } from "./ce-vault-keyboards";
import { escapeHtml, fmtClean } from "../../ce-vault/src/ce-vault-messages";

const FOOTER_LINE = "◈ <i>CE VAULT · Automated OTC Desk</i>";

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
  const normalized = text
    .replace(/^\/add\s+/i, "+")
    .replace(/^\/sub\s+/i, "-");

  const amtMatch = normalized.match(
    /^([+-])\s*(\d[\d,]*(?:\.\d{1,4})?)\s*(u|usdt|ยู|b|thb|บาท)?(?:\s+(.+))?$/i
  );
  if (!amtMatch) return null;

  const sign: 1 | -1 = amtMatch[1] === "-" ? -1 : 1;
  const amount = Number(amtMatch[2].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const unitRaw = (amtMatch[3] || "").toLowerCase();
  const isUsdt = unitRaw === "u" || unitRaw === "usdt" || unitRaw === "ยู";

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
        `◈ <b>CE VAULT · ยืนยันเปลี่ยนเรท</b> · <code>${escapeHtml(room)}</code>`,
        `<blockquote>💱 เรทใหม่: <code>${fmtClean(parsed.amount, 4)}</code> <b>THB/USDT</b>\n📊 เรทเดิม: <b>${fmtClean(rate, 4)} THB/USDT</b>\n👤 โดย: <b>${escapeHtml(operatorName)}</b></blockquote>`,
        FOOTER_LINE,
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [
            { text: `✓ ตั้งเรท ${fmtClean(parsed.amount, 2)}`, callback_data: safeCallback("qcmd:ok", actionId) },
            { text: "✕ ยกเลิก", callback_data: safeCallback("qcmd:cancel", actionId) },
          ],
        ],
      },
    };
  }

  const isUsdt = parsed.currency === "USDT";
  const actionLabel = isUsdt
    ? parsed.sign < 0
      ? "🔴 ตัดยอดส่งออกเหรียญ (USDT / u)"
      : "🟢 เพิ่มยอดต้องส่งเหรียญ (USDT / u)"
    : parsed.sign > 0
    ? "🟢 เพิ่มยอดรับเงินบาท (THB / บาท)"
    : "🔴 หัก/ลดยอดรับเงินบาท (THB / บาท)";

  const mainValue = `${signStr}${fmtClean(parsed.amount)} ${parsed.currency}`;
  const eqHint = isUsdt
    ? `<i>(รายการหน่วยเหรียญ u · ไม่กระทบยอดเงินบาท)</i>`
    : `<i>(คิดเป็น ${signStr}${fmtClean(equivalentAmount)} USDT @ ${fmtClean(rate)})</i>`;

  const detailRows: string[] = [
    `<b>${actionLabel}</b>`,
    `${isUsdt ? "💎 ยอดเหรียญ" : "💵 ยอดเงินบาท"}: <b>${mainValue}</b>  ${eqHint}`,
  ];

  if (projectedRemainingUsdt !== undefined) {
    const pNet = Number(projectedRemainingUsdt.toFixed(2));
    if (pNet > 0.005) {
      detailRows.push(`🟠 คำนวณหลังบันทึก: <b>ส่งขาดอีก <code>${fmtClean(pNet)}</code> USDT</b>`);
    } else if (pNet < -0.005) {
      detailRows.push(`🟣 คำนวณหลังบันทึก: <b>ส่งเกินไป +<code>${fmtClean(Math.abs(pNet))}</code> USDT</b>`);
    } else {
      detailRows.push(`✅ คำนวณหลังบันทึก: <b>ส่งครบพอดี (0 USDT)</b>`);
    }
  }
  if (parsed.note) {
    detailRows.push(`📝 หมายเหตุ: <i>${escapeHtml(parsed.note)}</i>`);
  }
  detailRows.push(`👤 โดย: <b>${escapeHtml(operatorName)}</b>`);

  return {
    parse_mode: "HTML",
    text: [
      `◈ <b>CE VAULT · ปรับยอดด่วน (${isUsdt ? "USDT" : "THB"})</b> · <code>${escapeHtml(room)}</code>`,
      `<blockquote>${detailRows.join("\n")}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
    reply_markup: {
      inline_keyboard: [
        [
          { text: `✓ ยืนยัน (${mainValue})`, callback_data: safeCallback("qcmd:ok", actionId) },
          { text: "✕ ยกเลิก", callback_data: safeCallback("qcmd:cancel", actionId) },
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
      ? `${fmtClean(parsed.amount, 4)} THB/USDT`
      : `${signStr}${fmtClean(parsed.amount)} ${parsed.currency}`;

  const net = Number((newRemainingUsdt ?? 0).toFixed(2));
  const netVerdict =
    net > 0.005
      ? `🟠 สถานะยอดเหรียญ: <b>ส่งขาดอีก <code>${fmtClean(net)}</code> USDT</b>`
      : net < -0.005
      ? `🟣 สถานะยอดเหรียญ: <b>ส่งเกินไป +<code>${fmtClean(Math.abs(net))}</code> USDT</b>`
      : `✅ สถานะยอดเหรียญ: <b>ส่งครบพอดี (0 USDT)</b>`;

  const rows = [
    `✅ <b>${parsed.type === "SET_RATE" ? "อัปเดตเรทห้องแล้ว" : `บันทึกยอด ${parsed.currency} สำเร็จ`}</b>`,
    `📌 รายการ: <b>${valueStr}</b>`,
    ...(parsed.note ? [`📝 หมายเหตุ: <i>${escapeHtml(parsed.note)}</i>`] : []),
    ...(parsed.type !== "SET_RATE" ? [netVerdict] : []),
    `👤 ยืนยันโดย: <b>${escapeHtml(operatorName)}</b>`,
  ];

  return [
    `◈ <b>CE VAULT · บันทึกสำเร็จ</b> · <code>${escapeHtml(room)}</code>`,
    `<blockquote>${rows.join("\n")}</blockquote>`,
    FOOTER_LINE,
  ].join("\n");
}
