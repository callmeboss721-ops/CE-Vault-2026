/**
 * CE VAULT · Telegram HTML Message Templates (v3.1 — Secure Ledger Layout)
 * รูปแบบมาตรฐาน CE VAULT:
 * - กรอบหัว 🔷 ━━━━━━━━━━━━━ / ⬢ CE VAULT · <หัวข้อ> · <ห้อง> / 🔷 ━━━━━━━━━━━━━
 * - เส้นคั่นหมวดหมู่แบบบางสะอาดตา ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 * - แบ่งโซนชัดเจน: เวลา → เข้าบัญชี → ส่งออก → ยอดรับรวม/เรท → ต้องส่ง/ส่งแล้ว/คงเหลือ → กำไรสุทธิ
 * - ปิดท้ายด้วย ⬢ CE VAULT · secure ledger
 * - ใช้ <b> เน้นตัวเลขและ <code> ให้เลขบัญชี/รหัสบิลแตะคัดลอกได้ทันทีบนมือถือ
 */

export type VaultMediaKey =
  | "ocr.mp4"
  | "ocr-match.mp4"
  | "match.mp4"
  | "in.mp4"
  | "alert.mp4"
  | "wait.mp4"
  | "settled.mp4"
  | "summary.mp4"
  | "rate.mp4"
  | "pin.mp4"
  | "pin-pinned.mp4"
  | "pin-kbank.mp4"
  | "pin-scb.mp4"
  | "pin-bbl.mp4"
  | "pin-ktb.mp4"
  | "pin-bay.mp4"
  | "ledger.mp4"
  | "batch.mp4"
  | "outgoing.mp4";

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
  room?: string;
  timestamp?: string;
}

export interface TxCardInput {
  id?: string;
  room?: string;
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
  /** สรุปยอดสะสมของห้องวันนี้ (แสดงท้ายการ์ดธุรกรรมทุกใบ) */
  todayInThb?: number;
  todaySentUsdt?: number;
  /** ค่าบวก = ค้างส่ง USDT, ค่าลบ = ส่งเกิน USDT, 0 = ส่งครบพอดี */
  todayNetPendingUsdt?: number;
}

export interface LedgerEntryItem {
  time: string;
  thb: number;
  usdt: number;
  statusLabel?: string;
  duration?: string;
}

export interface TodaySummaryOperator {
  name: string;
  count: number;
  netThb: number;
}

export interface TodaySummaryInput {
  room: string;
  timestamp: string; // เช่น "เสาร์ 25 ก.ค. 2569 03:00:03"
  incomingCount: number;
  incomingItems?: LedgerEntryItem[];
  outgoingCount: number;
  outgoingItems?: LedgerEntryItem[];
  totalInThb: number;
  sellRate: number;
  shouldSendUsdt: number;
  sentUsdt: number;
  remainingUsdt: number;
  remainingThb: number;
  netProfitThb: number;
  operators?: TodaySummaryOperator[];
}

const HEADER_BAR = "👑 ━━━━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⚜️ <i>CE EMPIRE · VIP OTC &amp; SECURE LEDGER</i>";

export function buildDailyTotalsLines(s?: Record<string, any>): string[] {
  if (
    !s ||
    (s.todayInThb === undefined &&
      s.todaySentUsdt === undefined &&
      s.todayNetPendingUsdt === undefined)
  ) {
    return [];
  }
  const tIn = Number(s.todayInThb ?? 0);
  const tSent = Number(s.todaySentUsdt ?? 0);
  const net = Number((s.todayNetPendingUsdt ?? 0).toFixed(2));
  const netLine =
    net > 0.005
      ? `⏳ ค้างส่งวันนี้  <b>${fmtClean(net)} USDT</b>`
      : net < -0.005
      ? `🟣 ส่งเกินวันนี้  <b>+${fmtClean(Math.abs(net))} USDT</b>`
      : `✅ สถานะยอดวันนี้  <b>ส่งครบพอดี (0 USDT)</b>`;
  return [
    SUB_DIV,
    `📊 <b>สรุปยอดสะสมห้องวันนี้</b>`,
    `💰 ยอดรับเงินบาทวันนี้  <b>${fmtClean(tIn, 0)} THB</b>`,
    `📤 ยอดส่ง USDT วันนี้  <b>${fmtClean(tSent)} USDT</b>`,
    netLine,
  ];
}

function headerBlock(title: string, room?: string): string[] {
  const roomPart = room ? ` · ${escapeHtml(room)}` : "";
  return [
    HEADER_BAR,
    `⚜️ <b>CE VAULT · ${escapeHtml(title)}${roomPart}</b>`,
    HEADER_BAR,
  ];
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** แสดงตัวเลขแบบสะอาด: ถ้าเป็นจำนวนเต็มไม่แสดง .00 (เช่น 0, 33, 10,000, 232.56) */
export function fmtClean(value: number | string | undefined, maxDecimals = 2): string {
  const n = Number(String(value ?? 0).replace(/,/g, ""));
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}


export function fmtNum(value: number | string | undefined, decimals = 2): string {
  const n = Number(String(value ?? 0).replace(/,/g, ""));
  if (!Number.isFinite(n)) return decimals === 0 ? "0" : "0.00";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function pinMediaForBank(code?: string): VaultMediaKey {
  const c = String(code || "").trim().toLowerCase();
  if (c === "kbank") return "pin-kbank.mp4";
  if (c === "scb") return "pin-scb.mp4";
  if (c === "bbl") return "pin-bbl.mp4";
  if (c === "ktb") return "pin-ktb.mp4";
  if (c === "bay") return "pin-bay.mp4";
  return "pin-pinned.mp4";
}

/**
 * 1. การ์ดยอดวันนี้ (Today's Ledger Summary) — ตรงตามรูปแบบ Secure Ledger
 */
export function formatTodaySummaryCard(s: TodaySummaryInput): TelegramCardPayload {
  const inLines =
    s.incomingItems && s.incomingItems.length > 0
      ? s.incomingItems.slice(0, 5).map((it) => {
          const st = it.statusLabel ? ` · ${escapeHtml(it.statusLabel)}` : "";
          const dur = it.duration ? ` · ${escapeHtml(it.duration)}` : "";
          return `${escapeHtml(it.time)} · <b>${fmtClean(it.thb, 0)} THB</b> → <b>${fmtClean(it.usdt)} USDT</b>${st}${dur}`;
        })
      : ["— ยังไม่มีรายการเข้าในรอบนี้ —"];

  const outLines =
    s.outgoingItems && s.outgoingItems.length > 0
      ? s.outgoingItems.slice(0, 5).map((it) => {
          const st = it.statusLabel ? ` · ${escapeHtml(it.statusLabel)}` : "";
          return `${escapeHtml(it.time)} · <b>${fmtClean(it.usdt)} USDT</b> (${fmtClean(it.thb, 0)} THB)${st}`;
        })
      : ["— ยังไม่มีรายการโอนออกในรอบนี้ —"];

  const profitSign = s.netProfitThb >= 0 ? "+" : "-";

  const lines: string[] = [
    ...headerBlock("ยอดวันนี้", s.room),
    `🕐 อัปเดตล่าสุด: <b>${escapeHtml(s.timestamp)}</b>`,
    SUB_DIV,
    `🟢 รายการเงินเข้า · <b>${fmtClean(s.incomingCount, 0)} บิล</b>`,
    ...inLines,
    SUB_DIV,
    `📤 รายการโอนเหรียญออก · <b>${fmtClean(s.outgoingCount, 0)} บิล</b>`,
    ...outLines,
    SUB_DIV,
    `💰 ยอดรับเงินบาทวันนี้  <b>${fmtClean(s.totalInThb)} THB</b>`,
    `💱 เรทประจำห้อง  <b>${fmtClean(s.sellRate)} THB/USDT</b>`,
    SUB_DIV,
    `🎯 ยอดต้องส่งรวม  <b>${fmtClean(s.shouldSendUsdt)} USDT</b>`,
    `✅ ยอดส่ง USDT วันนี้  <b>${fmtClean(s.sentUsdt)} USDT</b>`,
    `⏳ ค้างส่งคงเหลือ  <b>${fmtClean(s.remainingUsdt)} USDT</b>  <i>(≈ ${fmtClean(s.remainingThb, 0)} THB)</i>`,
    SUB_DIV,
    `🏆 กำไรสุทธิรอบนี้  <b>${profitSign}${fmtClean(Math.abs(s.netProfitThb))} THB</b>`,
  ];

  if (s.operators && s.operators.length > 0) {
    const medals = ["🥇", "🥈", "🥉"];
    lines.push(SUB_DIV);
    s.operators.slice(0, 3).forEach((op, idx) => {
      const sign = op.netThb >= 0 ? "+" : "-";
      lines.push(
        `${medals[idx] || "🔹"} <b>${escapeHtml(op.name)}</b> · ${op.count} บิล · <b>${sign}${fmtClean(Math.abs(op.netThb))} THB</b>`
      );
    });
  }

  lines.push(FOOTER_LINE);

  return {
    media: "summary.mp4",
    parse_mode: "HTML",
    text: lines.join("\n"),
  };
}

/**
 * 2. การ์ดปักหมุดบัญชีรับเงิน (Smart PIN) — รูปแบบ VIP Luxury
 */
export function formatPinCard(s: PinCardInput & { notice?: string }): TelegramCardPayload {
  const code = String(s.code || "BANK").toUpperCase();
  const bankLabel = s.thaiBank ? `${escapeHtml(s.thaiBank)} (${escapeHtml(code)})` : escapeHtml(code);
  const limitText = `${fmtClean(s.limitThb ?? 0, 0)} THB`;

  const fullCopyForm = [
    `👤 ชื่อบัญชี: ${escapeHtml(s.holder)}`,
    `🏦 ธนาคาร: ${bankLabel}`,
    `💳 เลขบัญชี: ${escapeHtml(s.account)}`,
    `💰 วงเงินรับ: ${limitText}`,
  ].join("\n");

  const lines: string[] = [
    ...headerBlock("บัญชีรับเงินวันนี้", s.room),
    ...(s.timestamp ? [`🕐 อัปเดตบัญชี: <b>${escapeHtml(s.timestamp)}</b>`, SUB_DIV] : []),
    `📋 <b>แตะกรอบด้านล่างเพื่อคัดลอกข้อมูลบัญชีครบทั้งชุด:</b>`,
    `<pre>${fullCopyForm}</pre>`,
    `🔢 แตะคัดลอกเฉพาะเลขบัญชี: <code>${escapeHtml(s.account)}</code>`,
    ...(s.rate ? [SUB_DIV, `💱 เรทประจำห้องนี้: <b>${fmtClean(s.rate)} THB/USDT</b>`] : []),
    `✨ <i>โอนเสร็จแล้วส่งรูปสลิปในแชทนี้ บอทตรวจและคำนวณเหรียญให้อัตโนมัติทันที</i>`,
    ...(s.notice ? [SUB_DIV, `📢 <b>${escapeHtml(s.notice)}</b>`] : []),
    FOOTER_LINE,
  ];

  return {
    media: pinMediaForBank(code),
    parse_mode: "HTML",
    text: lines.join("\n"),
  };
}

/**
 * 3. การ์ดรายการสลิป & โอนเหรียญหลัก (Transaction Card)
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
  const bank = escapeHtml(String(s.bank || "BANK").toUpperCase());

  const lines: string[] = [
    ...headerBlock(s.id ? `บิล ${s.id}` : "รายการสลิป", s.room),
    `<b>${escapeHtml(s.statusLine)}</b>`,
    ...(s.slipTime ? [`🕐 เวลาสลิป: <b>${escapeHtml(s.slipTime)}</b>`] : []),
    SUB_DIV,
    `💵 ยอดเงินโอนเข้า  <b>${fmtClean(thb)} THB</b>`,
    `💱 เรทคำนวณ  <b>${fmtClean(rate)} THB/USDT</b>`,
    SUB_DIV,
    `🎯 ยอดเหรียญสุทธิ  <b>${fmtClean(expected)} USDT</b>${s.blocked ? " <i>(พักโอนชั่วคราว)</i>" : ""}`,
    `✅ โอนออกแล้ว  <b>${s.blocked ? "—" : `${fmtClean(sent)} USDT`}</b>`,
    `⏳ ค้างโอนบิลนี้  <b>${s.blocked ? "—" : `${fmtClean(remain)} USDT`}</b>`,
    SUB_DIV,
    `🏦 เข้าบัญชี  <b>${bank}</b> · <code>${escapeHtml(s.account || "—")}</code>`,
  ];

  if (s.alertLine) {
    lines.push(SUB_DIV, `⚠️ <b>${escapeHtml(s.alertLine)}</b>`);
  }

  if (
    s.todayInThb !== undefined ||
    s.todaySentUsdt !== undefined ||
    s.todayNetPendingUsdt !== undefined
  ) {
    lines.push(...buildDailyTotalsLines(s));
  }

  lines.push(FOOTER_LINE);

  return {
    media: s.media,
    parse_mode: "HTML",
    text: lines.join("\n"),
  };
}

/**
 * ชุดเทมเพลตครบทุกสถานะของ CE VAULT Operator Desk
 */
export const CE_TEMPLATES = {
  PIN_CARD: (s: PinCardInput & { notice?: string }): TelegramCardPayload => formatPinCard(s),
  TODAY_SUMMARY: (s: TodaySummaryInput): TelegramCardPayload => formatTodaySummaryCard(s),

  LIVE_BOT_TEST: (s: {
    cycle: string;
    bankCode: string;
    account: string;
    rate: number;
  }): TelegramCardPayload => ({
    media: "rate.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("สถานะระบบพร้อมทำงาน", s.cycle),
      `🟢 <b>ระบบแจ้งเตือนอัตโนมัติเชื่อมต่อสมบูรณ์ 100%</b>`,
      SUB_DIV,
      `📌 บัญชีรับยอดปัจจุบัน  <b>${escapeHtml(s.bankCode)}</b> · <code>${escapeHtml(s.account)}</code>`,
      `💱 เรทประจำห้อง  <b>${fmtClean(s.rate)} THB/USDT</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OCR_LOADING: (): TelegramCardPayload => ({
    media: "ocr.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("กำลังตรวจสอบสลิป"),
      `🔍 ระบบ AI กำลังอ่านยอดเงิน เวลา และเทียบกับบัญชี PIN อัตโนมัติ...`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OCR_READY: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "💎 ตรวจสลิปผ่านสมบูรณ์ · พร้อมโอนเหรียญ (READY)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      usdtSent: s.usdt_sent ?? 0,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      media: "in.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  OCR_FAIL: (): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("อ่านภาพสลิปไม่สำเร็จ"),
      `🔴 <b>ระบบไม่สามารถดึงตัวเลขจากภาพนี้ได้</b>`,
      SUB_DIV,
      `💡 กรุณาส่งไฟล์ภาพสลิปต้นฉบับที่คมชัด ไม่ถูกตัดขอบอีกครั้งครับ`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OCR_LOW_CONFIDENCE: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🟡 รอเจ้าหน้าที่ตรวจสอบความถูกต้อง (REVIEW)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      blocked: true,
      alertLine: "ภาพสลิปมีความคมชัดต่ำ · รอแอดมินกดยืนยันยอด",
      media: "match.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  SLIP_DATE_MISMATCH: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🔴 วันที่บนสลิปไม่ตรงกับวันนี้ (DATE HOLD)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      blocked: true,
      alertLine: "ตรวจพบวันที่ย้อนหลังหรือไม่ตรงวันปัจจุบัน · พักรายการรอตรวจสอบ",
      media: "alert.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  BANK_MISMATCH: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("แจ้งเตือนโอนผิดบัญชี", s.room),
      `🚨 <b>บัญชีปลายทางบนสลิปไม่ตรงกับบัญชี PIN ปัจจุบัน</b>`,
      SUB_DIV,
      `💵 ยอดเงินบนสลิป  <b>${fmtClean(s.thb)} THB</b>`,
      `🎯 เทียบเท่าเหรียญ  <b>${fmtClean(s.usdt)} USDT</b> <i>(พักโอนชั่วคราว)</i>`,
      SUB_DIV,
      `🏦 บัญชีในสลิป  <b>${escapeHtml(String(s.bank || "BANK").toUpperCase())}</b> · <code>${escapeHtml(s.account)}</code>`,
      `📌 บัญชี PIN ห้องนี้  <b>${escapeHtml(s.pin_bank || "NONE")}</b> · <code>${escapeHtml(s.pin_account || "-")}</code>`,
      SUB_DIV,
      `⚠️ <b>กรุณาตรวจสอบยอดเข้าจริงก่อนกดอนุมัติพิเศษ</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  DUPLICATE: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("ตรวจพบสลิปซ้ำ", s.room),
      `🟣 <b>สลิปใบนี้เคยถูกบันทึกในระบบแล้ว (บล็อกอัตโนมัติ)</b>`,
      SUB_DIV,
      `🆔 รหัสบิลเดิม  <code>${escapeHtml(s.id)}</code>`,
      `💵 ยอดเงิน  <b>${fmtClean(s.thb)} THB</b> (${fmtClean(s.usdt)} USDT)`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  RATE_CHANGED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "rate.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("ประกาศอัปเดตเรทห้อง", s.room),
      `💱 เรทแลกเปลี่ยนล่าสุด  <b>${fmtClean(s.rate)} THB/USDT</b>`,
      ...(s.thb ? [`💵 ยอดรับสะสม  <b>${fmtClean(s.thb)} THB</b>`] : []),
      ...(s.usdt ? [`🎯 ยอดเหรียญคำนวณใหม่  <b>${fmtClean(s.usdt)} USDT</b>`] : []),
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_PENDING: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "⏳ กำลังดำเนินการโอนเหรียญ (IN QUEUE)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt_expected ?? s.usdt,
      usdtSent: s.usdt_sent ?? 0,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      media: "wait.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  TX_SETTLED: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "👑 โอนเหรียญ USDT ครบสมบูรณ์แล้ว (SETTLED)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt_expected ?? s.usdt,
      usdtSent: s.usdt_sent ?? s.usdt,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      media: "settled.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  TX_SHORT: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🟠 โอนเหรียญบางส่วน · รอส่งยอดที่เหลือ (SHORT)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt_expected,
      usdtSent: s.usdt_sent,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      alertLine: `ค้างโอนเพิ่มอีก ${fmtClean(s.usdt_short)} USDT`,
      media: "alert.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  LIMIT_EXCEEDED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("ยอดรับเกินวงเงิน", s.room),
      `🔴 <b>ยอดรับเกินวงเงินรอบนี้ (LIMIT HOLD)</b>`,
      SUB_DIV,
      `💵 สลิปนี้  <b>+${fmtClean(s.thb)} THB</b>`,
      `📊 ใช้ไปแล้ว  <b>${fmtClean(s.used, 0)}</b> / ${fmtClean(s.limit, 0)} THB`,
      SUB_DIV,
      `⚠️ <b>กรุณาเปิดรอบใหม่หรือสลับบัญชี PIN</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_READY: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🟢 ยืนยันสลิป · พร้อมโอน (READY)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      usdtSent: 0,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      media: "in.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  TX_QUEUED: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "⏳ เข้าคิวรอโอน (PENDING)",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      usdtSent: s.usdt_sent ?? 0,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      media: "wait.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  TX_SHORT_RECOVERY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "wait.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock(s.id ? `โอนชดเชย ${s.id}` : "โอนชดเชย", s.room),
      `🟡 รับโอนชดเชยแล้วบางส่วน`,
      SUB_DIV,
      `✅ รอบนี้ส่งเพิ่ม  <b>+${fmtClean(s.usdt_recovery)} USDT</b>`,
      `⚠️ คงเหลือขาด  <b>${fmtClean(s.usdt_short)} USDT</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_SHORT_RESOLVED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "settled.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock(s.id ? `ชดเชยครบ ${s.id}` : "ชดเชยครบ", s.room),
      `🎉 <b>โอนชดเชยครบสมบูรณ์ (Settled)</b>`,
      SUB_DIV,
      `✅ ส่งรวม  <b>${fmtClean(s.usdt_sent)}</b> / ${fmtClean(s.usdt_expected)} USDT`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_OVERRUN: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock(s.id ? `แจ้งเตือนโอนเกิน ${s.id}` : "แจ้งเตือนโอนเกิน", s.room),
      `🚨 <b>บล็อกการโอนเกินยอด (OVERRUN)</b>`,
      SUB_DIV,
      `🚫 พยายามส่ง  <b>${fmtClean(s.attempt_usdt)} USDT</b>`,
      `⏳ ค้างจริง  <b>${fmtClean(s.remaining_usdt)} USDT</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_REJECTED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock(s.id ? `ปฏิเสธรายการ ${s.id}` : "ปฏิเสธรายการ", s.room),
      `🚫 <b>ปฏิเสธสลิป (REJECTED)</b>`,
      SUB_DIV,
      `💵 ยอดเงิน  <b>${fmtClean(s.thb)} THB</b>`,
      ...(s.reason ? [`⚠️ เหตุผล  <i>${escapeHtml(s.reason)}</i>`] : []),
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_REVERSED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock(s.id ? `ย้อนรายการ ${s.id}` : "ย้อนรายการ", s.room),
      `↩️ <b>ย้อนสถานะ (REVERSED)</b>`,
      SUB_DIV,
      `💵 ยอดเงิน  <b>${fmtClean(s.thb)} THB</b>`,
      `⚠️ เหตุผล  <i>${escapeHtml(s.reason || "ยกเลิกรายการ")}</i>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  MISMATCH_STILL: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("ตรวจซ้ำบัญชีไม่ตรง", s.room),
      `🚨 <b>บัญชียังไม่ตรง PIN ปัจจุบัน</b>`,
      SUB_DIV,
      `🏦 สลิป  <b>${escapeHtml(String(s.bank || "BANK").toUpperCase())}</b> · <code>${escapeHtml(s.account)}</code>`,
      `📌 PIN วันนี้  <b>${escapeHtml(s.pin_bank || "NONE")}</b> · <code>${escapeHtml(s.pin_account || "-")}</code>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  MISMATCH_CLEARED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("ตรวจซ้ำผ่าน", s.room),
      `🟢 <b>ตรงกับบัญชี PIN แล้ว · พร้อมโอน (READY)</b>`,
      SUB_DIV,
      `🟢 ยอดรับ (Total In)  <b>${fmtClean(s.thb)} THB</b>`,
      `🎯 ต้องส่ง (Should Send)  <b>${fmtClean(s.usdt)} USDT</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OVERRIDE_SUCCESS: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("อนุมัติพิเศษ", s.room),
      `⚡ <b>อนุมัติพิเศษ (OVERRIDE) · พร้อมโอน</b>`,
      SUB_DIV,
      `🟢 ยอดรับ (Total In)  <b>${fmtClean(s.thb)} THB</b>`,
      `🎯 ต้องส่ง (Should Send)  <b>${fmtClean(s.usdt)} USDT</b>`,
      ...(s.operator ? [`👤 โดย  <b>${escapeHtml(s.operator)}</b>${s.time ? ` · ${escapeHtml(s.time)}` : ""}`] : []),
      ...(s.reason ? [`📝 <i>${escapeHtml(s.reason)}</i>`] : []),
      FOOTER_LINE,
    ].join("\n"),
  }),

  SUMMARY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "summary.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("สรุปยอดรอบ", s.cycle_current),
      `📊 วงเงินรอบ (Limit)  <b>${fmtClean(s.limit, 0)} THB</b>`,
      `🟢 ใช้ไปแล้ว (Used)  <b>${fmtClean(s.used, 0)} THB</b>`,
      `⏳ คงเหลือ (Remaining)  <b>${fmtClean(s.remaining, 0)} THB</b>`,
      SUB_DIV,
      `💱 เรทห้อง (Sell Rate)  <b>${fmtClean(s.rate)}</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  CYCLE_SUMMARY: (s: Record<string, any>): TelegramCardPayload => {
    const shortVal = Number(s.usdt_short ?? 0);
    const pendingVal = Number(s.usdt_expected ?? 0);
    const remainUsdt = Math.max(0, pendingVal);
    const remainThb = Math.round(remainUsdt * Number(s.rate || 0));
    return {
      media: "summary.mp4",
      parse_mode: "HTML",
      text: [
        ...headerBlock("สรุปยอดรอบ", s.cycle_current),
        `📊 ยอดรับรวม (Total In)  <b>${fmtClean(s.thb, 0)}</b> / ${fmtClean(s.limit, 0)} THB`,
        `💱 เรทห้อง (Sell Rate)  <b>${fmtClean(s.rate)}</b>`,
        SUB_DIV,
        `✅ ส่งไปแล้ว (Sent)  <b>${fmtClean(s.usdt)} USDT</b>`,
        `⏳ คงเหลือ (Remaining)  <b>${fmtClean(remainUsdt)} USDT</b>${shortVal > 0 ? ` <i>(ขาด ${fmtClean(shortVal)})</i>` : remainThb > 0 ? ` <i>(${fmtClean(remainThb, 0)} THB)</i>` : ""}`,
        SUB_DIV,
        `💰 กำไรสุทธิ (Net Profit)  <b>+${fmtClean(s.profit)} THB</b>`,
        FOOTER_LINE,
      ].join("\n"),
    };
  },

  NEW_CYCLE_BLOCKED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("เปิดรอบใหม่ไม่สำเร็จ", s.cycle_current),
      `🚫 <b>ยังมีรายการค้างไม่สามารถเปิดรอบใหม่ได้</b>`,
      SUB_DIV,
      `⏳ ค้างโอน  <b>${fmtClean(s.pending_count ?? 0, 0)} รายการ</b>`,
      `🔴 ยอดขาด  <b>${fmtClean(s.short_count ?? 0, 0)} รายการ</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  NEW_CYCLE_OPENED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "pin.mp4",
    parse_mode: "HTML",
    text: [
      ...headerBlock("เปิดรอบใหม่สำเร็จ", s.cycle_next),
      `🚀 <b>พร้อมรับยอดรอบ ${escapeHtml(s.cycle_next)}</b>`,
      SUB_DIV,
      `📊 วงเงินรอบ (Limit)  <b>${fmtClean(s.limit, 0)} THB</b>`,
      `💱 เรทห้อง (Sell Rate)  <b>${fmtClean(s.rate)}</b>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

};