// AUTO-GENERATED from ce-vault-batch-cards.ts
/**
 * CE VAULT · Batch Slip Card & Anti-Spam Debouncer (v3.1 — Secure Ledger Layout)
 * การ์ดรวมสำหรับกรณีส่งสลิปมาพร้อมกันหลายใบ:
 * - ใช้กรอบหัว 🔷 ━━━━━━━━━━━━━ / ⬢ CE VAULT · ชุดสลิป · <ห้อง> / ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 * - แสดงสรุป 1 บรรทัดต่อ 1 ใบ (เวลา · ยอด THB → USDT · สถานะ) ไม่รกแชท
 * - รวมสลิปที่ส่งรัวภายใน 3 วินาทีเป็น 1 การ์ดเดียว แล้วอัปเดตบนการ์ดเดิมจนจบ
 */
import { escapeHtml, fmtClean } from "./ce-vault-messages.mjs";
export const DEFAULT_DESK_URL = "https://ce-vault-2026.vercel.app";
export function safeCallback(prefix, id) {
    const raw = `${prefix}:${id}`;
    return Buffer.byteLength(raw) <= 64 ? raw : raw.slice(0, 64);
}
function deskButton(text, deskUrl, batchId) {
    const base = deskUrl.replace(/\/$/, "");
    return { text, url: batchId ? `${base}/?batch=${encodeURIComponent(batchId)}` : base };
}
const FOOTER_LINE = "◈ <i>CE VAULT · Automated OTC Desk</i>";
const STATUS_BADGE = {
    READY: "🟢 Ready",
    PENDING: "⏳ Wait",
    SETTLED: "✅ Settled",
    REVIEW: "🟡 Review",
    MISMATCH: "🚨 Mismatch",
    DATE_HOLD: "🔴 Date Hold",
    DUPLICATE: "🟣 Duplicate",
    FAILED: "✕ Failed",
};
const PRIORITY_ORDER = {
    MISMATCH: 1,
    DATE_HOLD: 2,
    REVIEW: 3,
    DUPLICATE: 4,
    FAILED: 5,
    READY: 6,
    PENDING: 7,
    SETTLED: 8,
};
function pickBatchMedia(items, phase) {
    if (phase === "SCANNING")
        return "ocr.mp4";
    if (phase === "SETTLED")
        return "settled.mp4";
    if (items.some((x) => x.status === "MISMATCH" || x.status === "DATE_HOLD" || x.status === "FAILED")) {
        return "alert.mp4";
    }
    if (items.some((x) => x.status === "REVIEW" || x.status === "DUPLICATE")) {
        return "match.mp4";
    }
    if (items.every((x) => x.status === "PENDING"))
        return "wait.mp4";
    if (items.every((x) => x.status === "SETTLED"))
        return "settled.mp4";
    return "in.mp4";
}
function formatSlipRow(item) {
    const badge = STATUS_BADGE[item.status] || "⚪";
    const prefix = item.time ? `${escapeHtml(item.time)} · ` : "";
    if (item.status === "FAILED") {
        return `• ${prefix}<code>${escapeHtml(item.id)}</code> · ${badge}${item.note ? ` (${escapeHtml(item.note)})` : ""}`;
    }
    return `• ${prefix}<b>${fmtClean(item.thb, 0)} THB</b> → <b>${fmtClean(item.usdt)} USDT</b> · ${badge}`;
}
export function formatBatchCard(input) {
    const { batchId, room, timestamp, rate, items, phase = "RESULT", maxRows = 6, deskUrl = DEFAULT_DESK_URL } = input;
    const media = pickBatchMedia(items, phase);
    const roomPart = room ? ` · <code>${escapeHtml(room)}</code>` : "";
    if (phase === "SCANNING") {
        return {
            media: "ocr.mp4",
            parse_mode: "HTML",
            text: [
                `◈ <b>CE VAULT · ชุดสลิป ${items.length} ใบ</b>${roomPart}`,
                `<blockquote>🔍 กำลังอ่านและตรวจสอบสลิปรวมในการ์ดเดียว...</blockquote>`,
                FOOTER_LINE,
            ].join("\n"),
            reply_markup: {
                inline_keyboard: [[deskButton("↗ เปิด CE Vault Desk", deskUrl)]],
            },
        };
    }
    const readyItems = items.filter((x) => x.status === "READY" || x.status === "PENDING");
    const reviewItems = items.filter((x) => x.status === "REVIEW");
    const alertItems = items.filter((x) => x.status === "MISMATCH" || x.status === "DATE_HOLD" || x.status === "DUPLICATE" || x.status === "FAILED");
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
        itemLines.push(`<i>...อีก ${hiddenCount} ใบ (ดูทั้งหมดใน Desk)</i>`);
    }
    const isAllSettled = phase === "SETTLED" || settledItems.length === items.length;
    const lines = [
        `◈ <b>CE VAULT · ชุดสลิป ${items.length} ใบ</b>${roomPart}`,
        ...(timestamp ? [`🕐 ${escapeHtml(timestamp)}`] : []),
        `<blockquote>💰 ยอดรับรวม: <b>${fmtClean(totalIn)} THB</b>  <i>(เรท ${fmtClean(rate)})</i>\n🎯 ต้องส่งรวม: <code>${fmtClean(shouldSend)}</code> <b>USDT</b>\n✅ ส่งแล้ว: <b>${fmtClean(sent)} USDT</b> · ⏳ คงเหลือ: <code>${fmtClean(remainingUsdt)}</code> <b>USDT</b> <i>(≈ ${fmtClean(remainingThb, 0)} THB)</i></blockquote>`,
        `<blockquote expandable>📥 <b>รายการสลิป (${items.length})</b>\n${itemLines.join("\n")}</blockquote>`,
        FOOTER_LINE,
    ];
    const rows = [];
    if (isAllSettled) {
        rows.push([
            { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
            deskButton("↗ ดูชุดใน Desk", deskUrl, batchId),
        ]);
    }
    else {
        const row1 = [];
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
        }
        else if (reviewItems.length > 0) {
            row1.push({
                text: "✅ ยืนยันทั้งชุด",
                callback_data: safeCallback("batch:confirm", batchId),
            });
        }
        if (row1.length > 0)
            rows.push(row1);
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
export class SlipBatchCollector {
    buckets = new Map();
    windowMs;
    onFlush;
    constructor(onFlush, windowMs = 350) {
        this.onFlush = onFlush;
        this.windowMs = windowMs;
    }
    push(chatKey, item, customWindowMs) {
        const waitMs = typeof customWindowMs === "number" && customWindowMs >= 0 ? customWindowMs : this.windowMs;
        const existing = this.buckets.get(chatKey);
        if (existing) {
            clearTimeout(existing.timer);
            existing.items.push(item);
            existing.timer = setTimeout(() => this.flush(chatKey), waitMs);
            return;
        }
        const timer = setTimeout(() => this.flush(chatKey), waitMs);
        this.buckets.set(chatKey, { items: [item], timer });
    }
    async flush(chatKey) {
        const bucket = this.buckets.get(chatKey);
        if (!bucket)
            return;
        this.buckets.delete(chatKey);
        await this.onFlush(chatKey, bucket.items);
    }
}
