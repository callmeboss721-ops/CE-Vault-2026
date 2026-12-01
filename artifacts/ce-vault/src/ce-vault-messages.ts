/**
 * CE VAULT · Modern Telegram HTML Message Templates (v2.3)
 * ออกแบบสำหรับ Telegram Mobile (parse_mode: "HTML")
 *
 * จุดที่ปรับปรุงจากเวอร์ชันเดิมของ Operator Desk:
 * 1. ใช้ native <blockquote> แทนเส้นประ ────────────────── (ไม่แตกบรรทัดบนจอมือถือ)
 * 2. ตัดการเคาะเว้นวรรคจัดคอลัมน์ออกทั้งหมด เพื่อให้อ่านง่ายบนฟอนต์มือถือทุกขนาด
 * 3. ใส่ <code> ให้เลขบัญชี, ยอด USDT และเลขรายการ แตะคัดลอกได้ใน 1 วินาที
 * 4. จัดลำดับสายตา 3 ชั้น: หัวสถานะ → กล่องตัวเลขสำคัญ → บรรทัดธนาคาร/เวลา
 * 5. ผูกชื่อไฟล์แอนิเมชัน (media/*.mp4) คู่กับทุกสถานะพร้อมส่งผ่าน sendAnimation
 */

export type VaultMediaKey =
  | "ocr.mp4"
  | "match.mp4"
  | "in.mp4"
  | "alert.mp4"
  | "wait.mp4"
  | "settled.mp4"
  | "pin.mp4"
  | "rate.mp4";

export interface TelegramCardPayload {
  text: string;
  parse_mode: "HTML";
  media?: VaultMediaKey;
}

export interface PinCardInput {
  code?: string;
  thaiBank?: string;
  account: string;
  holder: string;
  limitThb?: number;
  rate?: number;
}

export interface TxCardInput {
  id?: string;
  statusLine: string;
  thb?: number | string;
  rate?: number | string;
  usdtExpected?: number | string;
  usdtSent?: number | string;
  bank?: string;
  account?: string;
  slipTime?: string;
  blocked?: boolean;
  alertLine?: string;
  media?: VaultMediaKey;
}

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

function footerLine(bank?: string, account?: string, time?: string): string {
  const b = escapeHtml(String(bank || "BANK").toUpperCase());
  const acc = account ? ` · <code>${escapeHtml(account)}</code>` : "";
  const t = time ? `\n🕒 ${escapeHtml(time)}` : "";
  return `🏦 ${b}${acc}${t}`;
}

/**
 * แทนที่ va() เดิม — การ์ดปักหมุดบัญชีรับเงิน (Smart PIN)
 */
export function formatPinCard(s: PinCardInput): TelegramCardPayload {
  const bankLabel = s.thaiBank
    ? `${escapeHtml(s.thaiBank)} (${escapeHtml((s.code || "BANK").toUpperCase())})`
    : escapeHtml((s.code || "BANK").toUpperCase());
  const limit = fmtNum(s.limitThb ?? 0, 0);
  const rateLine = s.rate ? `\n💱 เรทห้อง: <b>${fmtNum(s.rate)}</b> THB/USDT` : "";

  const text = [
    `💎 <b>CE VAULT · บัญชีรับเงินวันนี้</b>`,
    `<blockquote>🏦 ธนาคาร: <b>${bankLabel}</b>`,
    `🔢 เลขบัญชี: <code>${escapeHtml(s.account)}</code>`,
    `👤 ชื่อบัญชี: <b>${escapeHtml(s.holder)}</b>`,
    `📊 วงเงินรับ: <b>฿${limit}</b>${rateLine}</blockquote>`,
    `<i>แตะที่เลขบัญชีเพื่อคัดลอก · ส่งสลิปในห้องนี้เพื่อตรวจอัตโนมัติ</i>`,
  ].join("\n");

  return { text, parse_mode: "HTML", media: "pin.mp4" };
}

/**
 * แทนที่ ul() เดิม — การ์ดรายการสลิป & โอนเหรียญหลัก
 */
export function formatTxCard(s: TxCardInput): TelegramCardPayload {
  const thb = Number(String(s.thb ?? 0).replace(/,/g, ""));
  const rate = Number(String(s.rate ?? 1).replace(/,/g, ""));
  const expected =
    s.usdtExpected !== undefined
      ? Number(String(s.usdtExpected).replace(/,/g, ""))
      : rate > 0
      ? Number((thb / rate).toFixed(2))
      : 0;
  const sent = Number(String(s.usdtSent ?? 0).replace(/,/g, ""));
  const remain = Math.max(0, Number((expected - sent).toFixed(2)));

  const title = s.id
    ? `💎 <b>CE VAULT</b> · <code>${escapeHtml(s.id)}</code>`
    : `💎 <b>CE VAULT · TRANSACTION</b>`;

  const outLine = s.blocked
    ? `🪙 ยอดโอน: <b>${fmtNum(expected)} USDT</b> <i>(พักโอน)</i>`
    : `🪙 ยอดโอน: <code>${fmtNum(expected)}</code> <b>USDT</b>`;

  const progressLine = s.blocked
    ? `📦 สถานะโอน: <i>รอตรวจสอบก่อนปลดล็อก</i>`
    : `📦 ส่งแล้ว <b>${fmtNum(sent)}</b> · ค้าง <b>${fmtNum(remain)} USDT</b>`;

  const lines = [
    title,
    `<b>${escapeHtml(s.statusLine)}</b>`,
    `<blockquote>💵 รับเข้า: <b>฿${fmtNum(thb)}</b>  <i>(@ ${fmtNum(rate)})</i>`,
    outLine,
    progressLine + `</blockquote>`,
    footerLine(s.bank, s.account, s.slipTime),
  ];

  if (s.alertLine) {
    lines.push(`\n⚠️ <b>${escapeHtml(s.alertLine)}</b>`);
  }

  return { text: lines.join("\n"), parse_mode: "HTML", media: s.media };
}

/**
 * ชุดเทมเพลตครบทุกสถานะของ CE VAULT Operator Desk
 */
export const CE_TEMPLATES = {
  PIN_CARD: (s: PinCardInput): TelegramCardPayload => formatPinCard(s),

  LIVE_BOT_TEST: (s: {
    cycle: string;
    bankCode: string;
    account: string;
    rate: number;
  }): TelegramCardPayload => ({
    media: "rate.mp4",
    parse_mode: "HTML",
    text: [
      `💎 <b>CE VAULT · เชื่อมต่อบอทสำเร็จ</b>`,
      `<blockquote>🏠 รอบงาน: <b>${escapeHtml(s.cycle)}</b>`,
      `📌 บัญชี PIN: <b>${escapeHtml(s.bankCode)}</b> · <code>${escapeHtml(s.account)}</code>`,
      `💱 เรทโต๊ะ: <b>${fmtNum(s.rate)}</b> THB/USDT</blockquote>`,
      `🟢 พร้อมรับสลิปและแจ้งเตือนแบบเรียลไทม์`,
    ].join("\n"),
  }),

  OCR_LOADING: (): TelegramCardPayload => ({
    media: "ocr.mp4",
    parse_mode: "HTML",
    text: `🔍 <b>CE VISION · กำลังอ่านสลิป...</b>\n<i>กำลังตรวจยอด วันที่ และบัญชีรับเงินอัตโนมัติ</i>`,
  }),

  OCR_READY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      `🟢 <b>สลิปผ่านการตรวจ · พร้อมโอน (READY)</b>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `🪙 ยอดโอน: <code>+${fmtNum(s.usdt)}</code> <b>USDT</b>`,
      `📦 ส่งแล้ว <b>${fmtNum(s.usdt_sent ?? 0)}</b> · ค้าง <b>${fmtNum(s.usdt_outstanding ?? s.usdt)} USDT</b></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
    ].join("\n"),
  }),

  OCR_FAIL: (): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🔴 <b>อ่านสลิปไม่สำเร็จ</b>`,
      `<blockquote>⚠️ ภาพไม่ชัดเจนหรือข้อมูลไม่ครบถ้วน</blockquote>`,
      `<i>กรุณาถ่ายหรือส่งรูปสลิปต้นฉบับใหม่อีกครั้ง</i>`,
    ].join("\n"),
  }),

  OCR_LOW_CONFIDENCE: (s: Record<string, any>): TelegramCardPayload => ({
    media: "match.mp4",
    parse_mode: "HTML",
    text: [
      `🟡 <b>รอตรวจสอบก่อนบันทึก (REVIEW)</b>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `🪙 ประเมินโอน: <b>${fmtNum(s.usdt)} USDT</b> <i>(พักโอน)</i></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
      `\n⚠️ <i>ภาพสลิปไม่ชัดเจน กรุณาตรวจยอดและบัญชีก่อนกดยืนยัน</i>`,
    ].join("\n"),
  }),

  SLIP_DATE_MISMATCH: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🔴 <b>วันที่สลิปไม่ตรงกับวันนี้ (DATE HOLD)</b>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `🪙 ประเมินโอน: <b>${fmtNum(s.usdt)} USDT</b> <i>(พักโอน)</i></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
      `\n⚠️ <b>เวลาในสลิปไม่ตรงกับวันปัจจุบัน · พักรายการอัตโนมัติ</b>`,
    ].join("\n"),
  }),

  BANK_MISMATCH: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🚨 <b>BANK ALERT · บัญชีไม่ตรง PIN วันนี้</b>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `🪙 ประเมินโอน: <b>${fmtNum(s.usdt)} USDT</b> <i>(พักโอน)</i>`,
      `🏦 สลิป: <b>${escapeHtml(String(s.bank || "BANK").toUpperCase())}</b> · <code>${escapeHtml(s.account)}</code>`,
      `📌 PIN: <b>${escapeHtml(s.pin_bank || "{{PIN_BANK}}")}</b> · <code>${escapeHtml(s.pin_account || "{{PIN_ACCOUNT}}")}</code></blockquote>`,
      s.slip_time ? `🕒 ${escapeHtml(s.slip_time)}\n⚠️ <b>กรุณาตรวจสอบบัญชีรับเงินก่อนอนุมัติ</b>` : `⚠️ <b>กรุณาตรวจสอบบัญชีรับเงินก่อนอนุมัติ</b>`,
    ].join("\n"),
  }),

  DUPLICATE: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🟣 <b>พบสลิปซ้ำในระบบ · บล็อกอัตโนมัติ</b>`,
      `<blockquote>🆔 รายการเดิม: <code>${escapeHtml(s.id)}</code>`,
      `💵 ยอดเงิน: <b>฿${fmtNum(s.thb)}</b> <i>(${fmtNum(s.usdt)} USDT)</i></blockquote>`,
      s.slip_time ? `🕒 ${escapeHtml(s.slip_time)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  }),

  LIMIT_EXCEEDED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🔴 <b>ยอดรับเกินวงเงินรอบนี้ (LIMIT HOLD)</b>`,
      `<blockquote>💵 สลิปนี้: <b>+฿${fmtNum(s.thb)}</b>`,
      `📊 ใช้ไปแล้ว: <b>฿${fmtNum(s.used, 0)}</b> / ฿${fmtNum(s.limit, 0)}</blockquote>`,
      `<i>กรุณาเปิดรอบใหม่หรือปรับวงเงินก่อนดำเนินการ</i>`,
    ].join("\n"),
  }),

  RATE_CHANGED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "rate.mp4",
    parse_mode: "HTML",
    text: [
      `💱 <b>อัปเดตเรทระหว่างทำรายการ</b>`,
      `<blockquote>💵 ยอดรับ: <b>฿${fmtNum(s.thb)}</b>`,
      `📈 เรทใหม่: <b>${fmtNum(s.rate)}</b> THB/USDT`,
      `🪙 ยอดโอนใหม่: <code>${fmtNum(s.usdt)}</code> <b>USDT</b></blockquote>`,
    ].join("\n"),
  }),

  TX_READY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      `🟢 <b>พร้อมยืนยันโอน (READY)</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `🪙 ต้องโอน: <code>${fmtNum(s.usdt)}</code> <b>USDT</b></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
    ].join("\n"),
  }),

  TX_PENDING: (s: Record<string, any>): TelegramCardPayload => ({
    media: "wait.mp4",
    parse_mode: "HTML",
    text: [
      `⏳ <b>อยู่ระหว่างรอโอน (WAIT)</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `✅ ส่งแล้ว: <b>${fmtNum(s.usdt_sent ?? 0)} USDT</b>`,
      `⏳ ค้างโอน: <code>${fmtNum(s.usdt_outstanding ?? s.usdt)}</code> <b>USDT</b></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
    ].join("\n"),
  }),

  TX_QUEUED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "wait.mp4",
    parse_mode: "HTML",
    text: [
      `⏳ <b>เข้าคิวรอโอน USDT</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `⏳ ค้างโอน: <code>${fmtNum(s.usdt_outstanding ?? s.usdt)}</code> <b>USDT</b></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
    ].join("\n"),
  }),

  TX_SETTLED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "settled.mp4",
    parse_mode: "HTML",
    text: [
      `🎉 <b>โอนเหรียญครบแล้ว (SETTLED)</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `✅ โอนแล้ว: <code>${fmtNum(s.usdt)}</code> <b>USDT</b>`,
      `📦 คงเหลือค้าง: <b>0.00 USDT</b></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
    ].join("\n"),
  }),

  TX_SHORT: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🔴 <b>โอนยังไม่ครบ (SHORT)</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 รับเข้า: <b>฿${fmtNum(s.thb)}</b>  <i>(@ ${fmtNum(s.rate)})</i>`,
      `🪙 ต้องโอนรวม: <b>${fmtNum(s.usdt_expected)} USDT</b>`,
      `✅ โอนแล้ว: <b>${fmtNum(s.usdt_sent)} USDT</b>`,
      `⚠️ ยอดขาด: <code>-${fmtNum(s.usdt_short)}</code> <b>USDT</b></blockquote>`,
      footerLine(s.bank, s.account, s.slip_time),
    ].join("\n"),
  }),

  TX_SHORT_RECOVERY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "wait.mp4",
    parse_mode: "HTML",
    text: [
      `🔵 <b>คิวโอนชดเชยยอดขาด</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>🪙 ต้องโอนรวม: <b>${fmtNum(s.usdt_expected)} USDT</b>`,
      `✅ โอนแล้ว: <b>${fmtNum(s.usdt_sent)} USDT</b>`,
      `⏳ โอนเพิ่ม: <code>${fmtNum(s.usdt_short)}</code> <b>USDT</b></blockquote>`,
    ].join("\n"),
  }),

  TX_SHORT_RESOLVED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "settled.mp4",
    parse_mode: "HTML",
    text: [
      `🎉 <b>โอนชดเชยครบสมบูรณ์</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>✅ โอนครบแล้ว: <b>${fmtNum(s.usdt_sent ?? s.usdt_expected)} USDT</b> · ค้าง <b>0.00 USDT</b></blockquote>`,
    ].join("\n"),
  }),

  TX_OVERRUN: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🔴 <b>บล็อกยอดโอนเกินกำหนด</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>🪙 ต้องโอน: <b>${fmtNum(s.usdt_expected)} USDT</b>`,
      `🚫 พยายามส่ง: <b>${fmtNum(s.usdt_sent)} USDT</b></blockquote>`,
    ].join("\n"),
  }),

  TX_REJECTED: (s: Record<string, any>): TelegramCardPayload => ({
    parse_mode: "HTML",
    text: [
      `⚫ <b>ปฏิเสธรายการ (REJECTED)</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 ยอดสลิป: <b>฿${fmtNum(s.thb)}</b>`,
      `📝 เหตุผล: ${escapeHtml(s.reason || "ไม่ผ่านการตรวจสอบ")}</blockquote>`,
    ].join("\n"),
  }),

  TX_REVERSED: (s: Record<string, any>): TelegramCardPayload => ({
    parse_mode: "HTML",
    text: [
      `🟤 <b>ย้อนกลับรายการ (REVERSED)</b> · <code>${escapeHtml(s.id)}</code>`,
      `<blockquote>💵 ยอดสลิป: <b>฿${fmtNum(s.thb)}</b> · <b>${fmtNum(s.usdt)} USDT</b>`,
      `👤 โดย: <b>${escapeHtml(s.operator || "ADMIN")}</b> (${escapeHtml(s.reason || "ปรับปรุงรายการ")})</blockquote>`,
    ].join("\n"),
  }),

  MISMATCH_STILL: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🟠 <b>บัญชีในสลิปยังไม่ตรง PIN ปัจจุบัน</b>`,
      `<blockquote>🏦 สลิป: <b>${escapeHtml(String(s.bank || "BANK").toUpperCase())}</b> · <code>${escapeHtml(s.account)}</code>`,
      `📌 PIN: <b>${escapeHtml(s.pin_bank || "{{PIN_BANK}}")}</b> · <code>${escapeHtml(s.pin_account || "{{PIN_ACCOUNT}}")}</code></blockquote>`,
    ].join("\n"),
  }),

  MISMATCH_CLEARED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      `🟢 <b>ตรวจสอบซ้ำผ่าน · บัญชีตรง PIN แล้ว</b>`,
      `<blockquote>💵 ยอดรับ: <b>฿${fmtNum(s.thb)}</b> → 🪙 <code>${fmtNum(s.usdt)}</code> <b>USDT</b></blockquote>`,
    ].join("\n"),
  }),

  OVERRIDE_SUCCESS: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      `⚡ <b>อนุมัติพิเศษพร้อมโอน (OVERRIDE)</b>`,
      `<blockquote>💵 ยอดรับ: <b>฿${fmtNum(s.thb)}</b> → 🪙 <code>${fmtNum(s.usdt)}</code> <b>USDT</b>`,
      `👤 โดย: <b>${escapeHtml(s.operator || "OPERATOR")}</b>${s.time ? ` (${escapeHtml(s.time)})` : ""}`,
      `📝 เหตุผล: ${escapeHtml(s.reason || "ยืนยันโดยเจ้าหน้าที่")}</blockquote>`,
    ].join("\n"),
  }),

  SUMMARY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "rate.mp4",
    parse_mode: "HTML",
    text: [
      `📊 <b>CE VAULT · รอบ ${escapeHtml(s.cycle_current)}</b>`,
      `<blockquote>💳 วงเงินรับ: <b>฿${fmtNum(s.limit, 0)}</b>`,
      `📈 ใช้ไปแล้ว: <b>฿${fmtNum(s.used, 0)}</b> <i>(คงเหลือ ฿${fmtNum(s.remaining, 0)})</i>`,
      `💱 เรทขาย: <b>${fmtNum(s.rate)}</b> THB/USDT</blockquote>`,
    ].join("\n"),
  }),

  CYCLE_SUMMARY: (s: Record<string, any>): TelegramCardPayload => ({
    parse_mode: "HTML",
    text: [
      `📊 <b>สรุปรอบงาน · ${escapeHtml(s.cycle_current)}</b>`,
      `<blockquote>💵 รับรวม: <b>฿${fmtNum(s.thb ?? s.used, 0)}</b> / ฿${fmtNum(s.limit, 0)}`,
      `✅ โอนแล้ว: <b>${fmtNum(s.usdt)} USDT</b>`,
      `⏳ ค้างโอน: <b>${fmtNum(s.usdt_expected)} USDT</b> <i>(ขาด ${fmtNum(s.usdt_short)} USDT)</i>`,
      `✨ กำไรรอบนี้: <b>฿${fmtNum(s.profit ?? 0)}</b> <i>(@ ${fmtNum(s.rate)})</i></blockquote>`,
    ].join("\n"),
  }),

  NEW_CYCLE_BLOCKED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      `🔴 <b>ปิดรอบไม่ได้ · ยังมีรายการค้าง</b>`,
      `<blockquote>⏳ รอโอน: <b>${s.count_pending ?? 0}</b> · 🔴 ส่งขาด: <b>${s.count_short ?? 0}</b> · 🟡 พร้อมโอน: <b>${s.count_ready ?? 0}</b></blockquote>`,
      `<i>กรุณาเคลียร์รายการค้างก่อนเปิดรอบใหม่</i>`,
    ].join("\n"),
  }),

  NEW_CYCLE_OPENED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "pin.mp4",
    parse_mode: "HTML",
    text: [
      `🟢 <b>เปิดรอบใหม่สำเร็จ · ${escapeHtml(s.cycle_new)}</b>`,
      `<blockquote>🔁 ปิดรอบเดิม: <b>${escapeHtml(s.cycle_current)}</b>`,
      `💳 วงเงินรอบใหม่: <b>฿${fmtNum(s.limit, 0)}</b></blockquote>`,
    ].join("\n"),
  }),
};
