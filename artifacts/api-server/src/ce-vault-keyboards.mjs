// AUTO-GENERATED from ce-vault-keyboards.ts
/**
 * CE VAULT · State-Based Telegram Inline Keyboards (v2.3)
 * ออกแบบสำหรับจอมือถือ Telegram:
 * - สูงสุด 2 ปุ่มต่อแถว (ป้องกันข้อความถูกตัดคำบนหน้าจอแคบ)
 * - ปุ่มเปิด CE Vault Desk อยู่แถวล่างสุดเต็มความกว้าง (ใช้ url เพื่อรองรับทั้งแชทกลุ่มและแชทส่วนตัว)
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
        text: "👑 สมัครสมาชิก VIP",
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
                { text: "📌 ขอบัญชีโอนเงิน", callback_data: "pin:show" },
                { text: "💱 เช็กเรท USDT สด", callback_data: "rate:refresh" },
            ],
            [
                { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
                registerButton(deskUrl, room),
            ],
            [deskButton("🌐 เข้าสู่ระบบ CE Vault Desk", deskUrl)],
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
                { text: "🔄 รีเฟรชเรทสด", callback_data: "rate:refresh" },
                { text: "📌 ดูบัญชีโอนเงิน", callback_data: "pin:show" },
            ],
            [
                { text: "📊 สรุปยอดห้องนี้", callback_data: "summary:show" },
                { text: "🤖 เรทออโต้ Binance", callback_data: "rate:auto" },
            ],
            [
                registerButton(deskUrl),
                deskButton("🌐 เปิดโต๊ะ CE Desk", deskUrl),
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
                { text: "✅ ยืนยันยอดพร้อมโอน", callback_data: safeCallback("tx:confirm", txId) },
                { text: "✏️ แก้ยอดเงิน THB", callback_data: safeCallback("tx:edit_thb", txId) },
            ],
            [
                { text: "❌ ปฏิเสธสลิป", callback_data: safeCallback("tx:reject", txId) },
                deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId),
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
                { text: "🔄 ตรวจซ้ำกับ PIN", callback_data: safeCallback("mismatch:recheck", txId) },
                { text: "⚡ อนุมัติพิเศษ", callback_data: safeCallback("tx:override", txId) },
            ],
            [
                { text: "❌ ปฏิเสธรายการ", callback_data: safeCallback("tx:reject", txId) },
                deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId),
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
                { text: "👑 โอนเหรียญครบแล้ว", callback_data: safeCallback("tx:settle", txId) },
                { text: "🟠 แจ้งโอนบางส่วน", callback_data: safeCallback("tx:short", txId) },
            ],
            [
                { text: "📌 ดูบัญชี PIN", callback_data: "pin:show" },
                deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId),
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
                { text: "💎 โอนยอดที่เหลือครบแล้ว", callback_data: safeCallback("tx:recover", txId) },
                deskButton("🌐 เปิดบิลใน Desk", deskUrl, txId),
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
                { text: "🧾 ออกใบเสร็จลูกค้า", callback_data: safeCallback("tx:receipt", txId) },
                { text: "📊 สรุปยอดรอบนี้", callback_data: "summary:show" },
            ],
            [
                { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
                deskButton("🌐 ดูบิลใน Desk", deskUrl, txId),
            ],
        ],
    };
}
/**
 * Helper เลือกชุดปุ่มอัตโนมัติตามสถานะของรายการ (Transaction Status)
 */
export function keyboardForStatus(status, txId, deskUrl = DEFAULT_DESK_URL) {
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
