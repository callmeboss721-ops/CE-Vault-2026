// AUTO-GENERATED from ce-vault-keyboards.ts
/**
 * CE VAULT · State-Based Telegram Inline Keyboards (v4.0 — Clean Mobile Edition)
 * ออกแบบสำหรับจอมือถือ Telegram:
 * - สูงสุด 2 ปุ่มต่อแถว ข้อความสั้นกระชับ ไม่ถูกตัดคำบนหน้าจอแคบ
 * - callback_data ทุกตัวสั้นและคุมขนาด <= 64 bytes ตามมาตรฐาน Telegram
 */
export const DEFAULT_DESK_URL = process.env.CE_WEB_URL || process.env.CE_DESK_URL || "https://ce-vault-2026.vercel.app";
function deskButton(label, deskUrl = DEFAULT_DESK_URL, txId) {
    const cleanBase = deskUrl.replace(/\/$/, "");
    const url = txId ? `${cleanBase}/?tx=${encodeURIComponent(txId)}` : `${cleanBase}/`;
    return {
        text: label,
        url,
    };
}
function registerButton(deskUrl = DEFAULT_DESK_URL, room) {
    const cleanBase = deskUrl.replace(/\/$/, "");
    const url = room
        ? `${cleanBase}/register.html?room=${encodeURIComponent(room)}`
        : `${cleanBase}/register.html`;
    return {
        text: "👑 สมัคร VIP",
        url,
    };
}
function linksHubButton(deskUrl = DEFAULT_DESK_URL, room) {
    const cleanBase = deskUrl.replace(/\/$/, "");
    const url = room
        ? `${cleanBase}/links?lock=vip&room=${encodeURIComponent(room)}`
        : `${cleanBase}/links?lock=vip`;
    return {
        text: "🔗 รวมลิงก์ VIP",
        url,
    };
}
/** คุมขนาด callback_data ไม่ให้เกิน 64 bytes ตามข้อกำหนด Telegram Bot API */
export function safeCallback(prefix, id) {
    const raw = id ? `${prefix}:${id}` : prefix;
    const bytes = new TextEncoder().encode(raw);
    if (bytes.length <= 64)
        return raw;
    return raw.slice(0, 60);
}
/**
 * 0. การ์ดต้อนรับ /start /welcome /help
 */
export function welcomeKeyboard(deskUrl = DEFAULT_DESK_URL, room) {
    return {
        inline_keyboard: [
            [
                { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
                { text: "🔄 เช็กเรทสด", callback_data: "rate:refresh" },
            ],
            [
                { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
                registerButton(deskUrl, room),
            ],
            [
                linksHubButton(deskUrl, room),
                deskButton("↗ เปิด Desk", deskUrl),
            ],
        ],
    };
}
/**
 * 1. การ์ด RATE / PIN / สรุปรอบ
 */
export function rateAndSummaryKeyboard(deskUrl = DEFAULT_DESK_URL) {
    return {
        inline_keyboard: [
            [
                { text: "🔄 เช็กเรทสด", callback_data: "rate:refresh" },
                { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
            ],
            [
                { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
                { text: "🤖 เรทออโต้", callback_data: "rate:auto" },
            ],
            [
                registerButton(deskUrl),
                deskButton("↗ เปิด Desk", deskUrl),
            ],
        ],
    };
}
/**
 * 2. การ์ด ② MATCH / REVIEW (สลิปไม่ชัด / รอตรวจก่อนบันทึก)
 */
export function reviewKeyboard(txId, deskUrl = DEFAULT_DESK_URL) {
    return {
        inline_keyboard: [
            [
                { text: "✓ ยืนยันพร้อมโอน", callback_data: safeCallback("tx:confirm", txId) },
                { text: "✎ แก้ยอด THB", callback_data: safeCallback("tx:edit_thb", txId) },
            ],
            [
                { text: "✕ ปฏิเสธสลิป", callback_data: safeCallback("tx:reject", txId) },
                deskButton("↗ เปิดบิล", deskUrl, txId),
            ],
        ],
    };
}
/**
 * 3. การ์ด ③ ALERT (บัญชีไม่ตรง PIN / วันที่สลิปไม่ตรง)
 */
export function alertMismatchKeyboard(txId, deskUrl = DEFAULT_DESK_URL) {
    return {
        inline_keyboard: [
            [
                { text: "🔄 ตรวจซ้ำ PIN", callback_data: safeCallback("mismatch:recheck", txId) },
                { text: "⚡ อนุมัติพิเศษ", callback_data: safeCallback("tx:override", txId) },
            ],
            [
                { text: "✕ ปฏิเสธรายการ", callback_data: safeCallback("tx:reject", txId) },
                deskButton("↗ เปิดบิล", deskUrl, txId),
            ],
        ],
    };
}
/**
 * 4. การ์ด ③ IN / ④ WAIT (พร้อมโอน / อยู่ในคิวรอโอน USDT)
 */
export function readyOrWaitKeyboard(txId, deskUrl = DEFAULT_DESK_URL) {
    return {
        inline_keyboard: [
            [
                { text: "✓ โอนครบแล้ว", callback_data: safeCallback("tx:settle", txId) },
                { text: "◐ โอนบางส่วน", callback_data: safeCallback("tx:short", txId) },
            ],
            [
                { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
                deskButton("↗ เปิดบิล", deskUrl, txId),
            ],
        ],
    };
}
/**
 * 5. การ์ด SHORT (ยอดโอนขาด — รอส่งชดเชยเพิ่ม)
 */
export function shortRecoveryKeyboard(txId, deskUrl = DEFAULT_DESK_URL) {
    return {
        inline_keyboard: [
            [
                { text: "✓ โอนส่วนที่เหลือครบ", callback_data: safeCallback("tx:recover", txId) },
                deskButton("↗ เปิดบิล", deskUrl, txId),
            ],
        ],
    };
}
/**
 * 6. การ์ด ⑤ DONE (settled.mp4 — โอนเหรียญครบสมบูรณ์แล้ว)
 */
export function settledKeyboard(txId, deskUrl = DEFAULT_DESK_URL) {
    return {
        inline_keyboard: [
            [
                { text: "🧾 ออกใบเสร็จ", callback_data: safeCallback("tx:receipt", txId) },
                { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
            ],
            [
                { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
                deskButton("↗ ดูบิลใน Desk", deskUrl, txId),
            ],
        ],
    };
}
/**
 * Helper เลือกชุดปุ่มอัตโนมัติตามสถานะของรายการ (Transaction Status)
 */
function baseKeyboardForStatus(status, txId, deskUrl = DEFAULT_DESK_URL) {
    switch (String(status || "").toUpperCase()) {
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

/** keyboardForStatus + แถวแอดมิน: แก้ยอด / ล้างยอด (ตรวจสิทธิ์แอดมินฝั่ง callback) */
export function keyboardForStatus(status, txId, deskUrl = DEFAULT_DESK_URL) {
    const kb = baseKeyboardForStatus(status, txId, deskUrl);
    if (!txId || !["REVIEW", "OCR", "MISMATCH", "DATE_HOLD", "READY", "PENDING", "QUEUED", "SHORT", "SETTLED", "DONE"].includes(String(status || "").toUpperCase())) return kb;
    return {
        inline_keyboard: [
            ...kb.inline_keyboard,
            [
                { text: "✏️ แก้ยอด", callback_data: safeCallback("tx:edit_amt", txId) },
                { text: "🧹 ล้างยอด", callback_data: "clr:ask" },
            ],
        ],
    };
}
