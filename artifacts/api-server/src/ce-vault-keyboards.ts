/**
 * CE VAULT · State-Based Telegram Inline Keyboards (v2.3)
 * ออกแบบสำหรับจอมือถือ Telegram:
 * - สูงสุด 2 ปุ่มต่อแถว (ป้องกันข้อความถูกตัดคำบนหน้าจอแคบ)
 * - ปุ่มเปิด CE Vault Desk อยู่แถวล่างสุดเต็มความกว้าง (ใช้ url เพื่อรองรับทั้งแชทกลุ่มและแชทส่วนตัว)
 * - callback_data ทุกตัวสั้นและคุมขนาด <= 64 bytes ตามมาตรฐาน Telegram
 */

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export const DEFAULT_DESK_URL =
  process.env.CE_DESK_URL || "https://ce-vault-operator-desk.onrender.com/";

function deskButton(label: string, deskUrl = DEFAULT_DESK_URL, txId?: string): InlineKeyboardButton {
  const url = txId ? `${deskUrl.replace(/\/$/, "")}/?tx=${encodeURIComponent(txId)}` : deskUrl;
  return {
    text: label,
    url,
  };
}

/** คุมขนาด callback_data ไม่ให้เกิน 64 bytes ตามข้อกำหนด Telegram Bot API */
export function safeCallback(prefix: string, id?: string): string {
  const raw = id ? `${prefix}:${id}` : prefix;
  const bytes = new TextEncoder().encode(raw);
  if (bytes.length <= 64) return raw;
  return raw.slice(0, 60);
}

/**
 * 1. การ์ด RATE / PIN / สรุปรอบ
 */
export function rateAndSummaryKeyboard(deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "🔄 รีเฟรชเรท", callback_data: "rate:refresh" },
        { text: "📊 สรุปยอด", callback_data: "summary:show" },
      ],
      [
        { text: "🤖 ออโต้เรท", callback_data: "rate:auto" },
        { text: "📌 บัญชี PIN", callback_data: "pin:show" },
      ],
      [deskButton("🌐 เปิด CE Vault Desk", deskUrl)],
    ],
  };
}

/**
 * 2. การ์ด ② MATCH / REVIEW (สลิปไม่ชัด / รอตรวจก่อนบันทึก)
 */
export function reviewKeyboard(txId: string, deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "✅ ยืนยันพร้อมโอน", callback_data: safeCallback("tx:confirm", txId) },
        { text: "✏️ แก้ยอด THB", callback_data: safeCallback("tx:edit_thb", txId) },
      ],
      [
        { text: "❌ ปฏิเสธ", callback_data: safeCallback("tx:reject", txId) },
        deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId),
      ],
    ],
  };
}

/**
 * 3. การ์ด ③ ALERT (บัญชีไม่ตรง PIN / วันที่สลิปไม่ตรง)
 */
export function alertMismatchKeyboard(txId: string, deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "🔄 ตรวจซ้ำ PIN", callback_data: safeCallback("mismatch:recheck", txId) },
        { text: "⚡ อนุมัติพิเศษ", callback_data: safeCallback("tx:override", txId) },
      ],
      [
        { text: "❌ ปฏิเสธรายการ", callback_data: safeCallback("tx:reject", txId) },
        deskButton("🌐 เปิด Desk", deskUrl, txId),
      ],
    ],
  };
}

/**
 * 4. การ์ด ③ IN / ④ WAIT (พร้อมโอน / อยู่ในคิวรอโอน USDT)
 */
export function readyOrWaitKeyboard(txId: string, deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "💎 โอนครบแล้ว", callback_data: safeCallback("tx:settle", txId) },
        { text: "⚠️ ส่งไม่ครบ", callback_data: safeCallback("tx:short", txId) },
      ],
      [deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId)],
    ],
  };
}

/**
 * 5. การ์ด SHORT (ยอดโอนขาด — รอส่งชดเชยเพิ่ม)
 */
export function shortRecoveryKeyboard(txId: string, deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "🔵 โอนชดเชยครบ", callback_data: safeCallback("tx:recover", txId) },
        deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId),
      ],
    ],
  };
}

/**
 * 6. การ์ด ⑤ DONE (settled.mp4 — โอนเหรียญครบสมบูรณ์แล้ว)
 */
export function settledKeyboard(txId: string, deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "🧾 ออกใบเสร็จลูกค้า", callback_data: safeCallback("tx:receipt", txId) },
        { text: "📊 สรุปรอบนี้", callback_data: "summary:show" },
      ],
      [deskButton("🌐 ดูรายการใน Desk", deskUrl, txId)],
    ],
  };
}

/**
 * Helper เลือกชุดปุ่มอัตโนมัติตามสถานะของรายการ (Transaction Status)
 */
export function keyboardForStatus(
  status: string,
  txId: string,
  deskUrl = DEFAULT_DESK_URL
): InlineKeyboardMarkup {
  switch (status.toUpperCase()) {
    case "REVIEW":
    case "OCR":
      return reviewKeyboard(txId, deskUrl);
    case "MISMATCH":
    case "DATE_HOLD":
      return alertMismatchKeyboard(txId, deskUrl);
    case "READY":
    case "PENDING":
    case "QUEUED":
      return readyOrWaitKeyboard(txId, deskUrl);
    case "SHORT":
      return shortRecoveryKeyboard(txId, deskUrl);
    case "SETTLED":
    case "DONE":
      return settledKeyboard(txId, deskUrl);
    default:
      return rateAndSummaryKeyboard(deskUrl);
  }
}
