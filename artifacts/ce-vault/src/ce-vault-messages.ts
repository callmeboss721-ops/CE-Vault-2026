/**
 * CE VAULT · Telegram HTML Message Templates (v4.0 — Modern Clean Edition)
 * ดีไซน์ทันสมัย สะอาดตา สะดวก มีประสิทธิภาพ:
 * - หัวข้อบรรทัดเดียวกระชับ: ◈ CE VAULT · <หัวข้อ> · <code><ห้อง></code>
 * - จัดกลุ่มข้อมูลด้วย <blockquote> และ <blockquote expandable> แทนเส้นประรกตา
 * - คัดลอกด่วนในแตะเดียวด้วย <pre> (ชุดข้อมูลเต็ม) และ <code> (ตัวเลขล้วนสำหรับวางแอปธนาคาร/กระเป๋าเหรียญ)
 * - ปิดท้ายด้วย ◈ CE VAULT · Automated OTC Desk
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
  /** กระเป๋ารับเหรียญของลูกค้าประจำห้อง (แตะคัดลอก 1 คลิก) */
  customerWallet?: string;
  customerWalletNet?: string;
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
  hideProfit?: boolean;
  operators?: TodaySummaryOperator[];
}

export const FOOTER_LINE = "◈ <i>CE VAULT · Automated OTC Desk</i>";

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
  const tShould =
    s.todayShouldSendUsdt !== undefined
      ? Number(s.todayShouldSendUsdt)
      : Number((tSent + net).toFixed(2));
  const netLine =
    net > 0.005
      ? `🟠 แจ้งเตือนยอดสุทธิ: <b>ส่งขาดอีก <code>${fmtClean(net)}</code> USDT</b>`
      : net < -0.005
      ? `🟣 แจ้งเตือนยอดสุทธิ: <b>ส่งเกินไป +<code>${fmtClean(Math.abs(net))}</code> USDT</b>`
      : `✅ สถานะยอดสุทธิ: <b>ส่งครบพอดี (0 USDT)</b>`;
  return [
    `<blockquote>📊 <b>สรุปยอดสะสมห้องวันนี้</b>`,
    `💰 ยอดรับเงินบาทวันนี้: <b>${fmtClean(tIn, 0)} THB</b>`,
    `🎯 ยอดต้องส่ง USDT รวม: <b>${fmtClean(tShould)} USDT</b>`,
    `📤 ยอดส่ง USDT ออกแล้ว: <b>${fmtClean(tSent)} USDT</b>`,
    `${netLine}</blockquote>`,
  ];
}

function headerLine(title: string, room?: string): string {
  const roomBadge = room ? ` · <code>${escapeHtml(room)}</code>` : "";
  return `◈ <b>CE VAULT · ${escapeHtml(title)}</b>${roomBadge}`;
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
 * 1. การ์ดยอดวันนี้ (Today's Ledger Summary) — Modern Minimal Glass Layout
 */
export function formatTodaySummaryCard(s: TodaySummaryInput): TelegramCardPayload {
  const inLines =
    s.incomingItems && s.incomingItems.length > 0
      ? s.incomingItems.slice(0, 5).map((it) => {
          const st = it.statusLabel ? ` · ${escapeHtml(it.statusLabel)}` : "";
          const dur = it.duration ? ` · ${escapeHtml(it.duration)}` : "";
          return `• ${escapeHtml(it.time)}  <b>${fmtClean(it.thb, 0)}</b> THB → <b>${fmtClean(it.usdt)}</b> USDT${st}${dur}`;
        })
      : ["• ยังไม่มีรายการรับเข้า"];

  const outLines =
    s.outgoingItems && s.outgoingItems.length > 0
      ? s.outgoingItems.slice(0, 5).map((it) => {
          const st = it.statusLabel ? ` · ${escapeHtml(it.statusLabel)}` : "";
          return `• ${escapeHtml(it.time)}  <b>-${fmtClean(it.usdt)}</b> USDT${st}`;
        })
      : ["• ยังไม่มีรายการโอนออก"];

  const profitSign = s.netProfitThb >= 0 ? "+" : "-";
  const netDiff = Number((Number(s.shouldSendUsdt || 0) - Number(s.sentUsdt || 0)).toFixed(2));
  const remainBadge =
    netDiff > 0.005
      ? `🟠 สถานะยอดสุทธิ: <b>ส่งขาดอีก <code>${fmtClean(netDiff)}</code> USDT</b> <i>(≈ ${fmtClean(netDiff * s.sellRate, 0)} THB)</i>`
      : netDiff < -0.005
      ? `🟣 สถานะยอดสุทธิ: <b>ส่งเกินไป +<code>${fmtClean(Math.abs(netDiff))}</code> USDT</b> <i>(≈ ${fmtClean(Math.abs(netDiff) * s.sellRate, 0)} THB)</i>`
      : `✅ สถานะยอดสุทธิ: <b>ส่งครบพอดี (0 USDT)</b>`;

  const mainKpiRows = [
    `💰 ยอดรับเงินบาทวันนี้: <b>${fmtClean(s.totalInThb)} THB</b>`,
    `💱 เรทประจำห้อง: <b>${fmtClean(s.sellRate)} THB/USDT</b>`,
    `🎯 ยอดต้องส่งรวม: <b>${fmtClean(s.shouldSendUsdt)} USDT</b>`,
    `📤 ยอดส่ง USDT ออกแล้ว: <b>${fmtClean(s.sentUsdt)} USDT</b>`,
    remainBadge,
    ...(s.hideProfit ? [] : [`🏆 กำไรสุทธิ: <b>${profitSign}${fmtClean(Math.abs(s.netProfitThb))} THB</b>`]),
  ];

  const lines: string[] = [
    headerLine("ยอดวันนี้", s.room),
    `🕐 ${escapeHtml(s.timestamp)}`,
    `<blockquote>${mainKpiRows.join("\n")}</blockquote>`,
    `<blockquote expandable>📥 <b>บิลรับเข้า (${fmtClean(s.incomingCount, 0)})</b>\n${inLines.join("\n")}\n\n📤 <b>บิลโอนออก (${fmtClean(s.outgoingCount, 0)})</b>\n${outLines.join("\n")}</blockquote>`,
  ];

  if (!s.hideProfit && s.operators && s.operators.length > 0) {
    const medals = ["🥇", "🥈", "🥉"];
    const opRows = s.operators.slice(0, 3).map((op, idx) => {
      const sign = op.netThb >= 0 ? "+" : "-";
      return `${medals[idx] || "•"} <b>${escapeHtml(op.name)}</b> · ${op.count} บิล · <b>${sign}${fmtClean(Math.abs(op.netThb))} THB</b>`;
    });
    lines.push(`<blockquote>${opRows.join("\n")}</blockquote>`);
  }

  lines.push(FOOTER_LINE);

  return {
    media: "summary.mp4",
    parse_mode: "HTML",
    text: lines.join("\n"),
  };
}

/**
 * 2. การ์ดปักหมุดบัญชีรับเงิน (Smart PIN) — Clean 1-Tap Copy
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

  const metaItems: string[] = [
    `🔢 เลขบัญชีด่วน: <code>${escapeHtml(s.account)}</code>`,
  ];
  if (s.rate) {
    metaItems.push(`💱 เรทห้อง: <b>${fmtClean(s.rate)} THB/USDT</b>`);
  }
  if (s.timestamp) {
    metaItems.push(`🕐 อัปเดต: ${escapeHtml(s.timestamp)}`);
  }

  const lines: string[] = [
    headerLine("บัญชีรับเงินวันนี้", s.room),
    `🏦 <b>${bankLabel}</b>\n💳 <b><code>${escapeHtml(s.account)}</code></b>\n💰 วงเงินรับ <b>${limitText}</b>${s.rate ? ` · 💱 เรท <b>${fmtClean(s.rate)}</b>` : ""}`,
    `<pre>${fullCopyForm}</pre>`,
    `<blockquote>${metaItems.join("\n")}</blockquote>`,
    `<i>👆 แตะกรอบบนคัดลอกทั้งชุด · โอนแล้วส่งรูปสลิปในแชทนี้ได้เลย</i>`,
    ...(s.notice ? [`<blockquote>📢 <b>${escapeHtml(s.notice)}</b></blockquote>`] : []),
    FOOTER_LINE,
  ];

  return {
    media: pinMediaForBank(code),
    parse_mode: "HTML",
    text: lines.join("\n"),
  };
}

/**
 * 3. การ์ดรายการสลิป & โอนเหรียญหลัก (Transaction Card) — Fast Scannable Layout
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

  const remainLine = s.blocked
    ? `⏸ สถานะโอน: <i>พักรายการชั่วคราว</i>`
    : remain > 0.005
    ? `⏳ ค้างโอน: <code>${fmtClean(remain)}</code> <b>USDT</b>${sent > 0 ? ` <i>(ส่งแล้ว ${fmtClean(sent)})</i>` : ""}`
    : `✅ โอนแล้ว: <b>${fmtClean(sent || expected)} USDT (ครบถ้วน)</b>`;

  const txRows = [
    `💵 ยอดโอนเข้า: <b>${fmtClean(thb)} THB</b>  <i>(เรท ${fmtClean(rate)})</i>`,
    `🎯 ยอดเหรียญสุทธิ: <code>${fmtClean(expected)}</code> <b>USDT</b>`,
    remainLine,
    `🏦 บัญชีรับ: <b>${bank}</b> · <code>${escapeHtml(s.account || "—")}</code>`,
  ];
  if (s.customerWallet) {
    const netLabel = s.customerWalletNet ? ` (${escapeHtml(s.customerWalletNet)})` : "";
    txRows.push(`💎 กระเป๋าลูกค้า${netLabel}: <code>${escapeHtml(s.customerWallet)}</code>`);
  }

  const lines: string[] = [
    headerLine(s.id ? `บิล ${s.id}` : "รายการสลิป", s.room),
    `<b>${escapeHtml(s.statusLine)}</b>${s.slipTime ? ` · 🕐 ${escapeHtml(s.slipTime)}` : ""}`,
    `💎 <b>${fmtClean(expected)} USDT</b>  ←  <b>${fmtClean(thb)} THB</b> ÷ ${fmtClean(rate)}`,
    `<blockquote>${txRows.join("\n")}</blockquote>`,
  ];

  if (s.alertLine) {
    lines.push(`<blockquote>⚠️ <b>${escapeHtml(s.alertLine)}</b></blockquote>`);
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
 * ชุดเทมเพลตครบทุกสถานะของ CE VAULT Operator Desk (v4.0 Clean Edition)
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
      headerLine("ระบบพร้อมทำงาน", s.cycle),
      `🟢 <b>เชื่อมต่อแจ้งเตือนอัตโนมัติสำเร็จ</b>`,
      `<blockquote>📌 บัญชี PIN: <b>${escapeHtml(s.bankCode)}</b> · <code>${escapeHtml(s.account)}</code>\n💱 เรทประจำห้อง: <b>${fmtClean(s.rate)} THB/USDT</b></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OCR_LOADING: (): TelegramCardPayload => ({
    media: "ocr.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("กำลังตรวจสลิป"),
      `<blockquote>🔍 กำลังอ่านยอดเงิน เวลา และเทียบกับบัญชี PIN อัตโนมัติ...</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OCR_READY: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🟢 สลิปถูกต้อง · พร้อมโอนเหรียญ",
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
      headerLine("อ่านสลิปไม่สำเร็จ"),
      `<blockquote>🔴 <b>ไม่พบข้อมูลยอดเงินบนภาพนี้</b>\n💡 กรุณาส่งภาพสลิปต้นฉบับที่ชัดเจนและเห็นยอดเงินครบถ้วน</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OCR_LOW_CONFIDENCE: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🟡 รอแอดมินตรวจสอบยอด",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      blocked: true,
      alertLine: "ภาพสลิปไม่คมชัด กรุณาตรวจยอดก่อนกดยืนยัน",
      media: "match.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  SLIP_DATE_MISMATCH: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🔴 วันที่สลิปไม่ตรงวันนี้",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      blocked: true,
      alertLine: "ตรวจพบเวลาสลิปไม่ตรงวันปัจจุบัน · พักโอนอัตโนมัติ",
      media: "alert.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  BANK_MISMATCH: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("บัญชีไม่ตรง PIN", s.room),
      `🚨 <b>พักรายการอัตโนมัติ · รอตรวจสอบ</b>`,
      `<blockquote>💵 ยอดบนสลิป: <b>${fmtClean(s.thb)} THB</b> <i>(≈ ${fmtClean(s.usdt)} USDT)</i>\n🏦 ในสลิป: <b>${escapeHtml(String(s.bank || "BANK").toUpperCase())}</b> · <code>${escapeHtml(s.account)}</code>\n📌 PIN ห้องนี้: <b>${escapeHtml(s.pin_bank || "NONE")}</b> · <code>${escapeHtml(s.pin_account || "-")}</code></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  DUPLICATE: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("สลิปซ้ำในระบบ", s.room),
      `<blockquote>🟣 <b>บล็อกสลิปซ้ำอัตโนมัติ</b>\n🆔 ตรงกับบิลเดิม: <code>${escapeHtml(s.id)}</code>\n💵 ยอดเงิน: <b>${fmtClean(s.thb)} THB</b> (${fmtClean(s.usdt)} USDT)</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  RATE_CHANGED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "rate.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("อัปเดตเรทห้อง", s.room),
      `<blockquote>💱 เรทปัจจุบัน: <code>${fmtClean(s.rate)}</code> <b>THB/USDT</b>${s.thb ? `\n💵 ยอดรับ: <b>${fmtClean(s.thb)} THB</b>` : ""}${s.usdt ? `\n🎯 ต้องส่ง: <code>${fmtClean(s.usdt)}</code> <b>USDT</b>` : ""}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_PENDING: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "⏳ อยู่ระหว่างดำเนินการโอน",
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
      statusLine: "✅ โอนเหรียญครบสมบูรณ์",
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
      statusLine: "🟠 โอนเหรียญยังไม่ครบ · ส่งขาด",
      thb: s.thb,
      rate: s.rate,
      usdtExpected: s.usdt_expected,
      usdtSent: s.usdt_sent,
      bank: s.bank,
      account: s.account,
      slipTime: s.slip_time,
      alertLine: `ส่งขาดอีก ${fmtClean(s.usdt_short)} USDT · รอโอนชดเชย`,
      media: "alert.mp4",
      todayInThb: s.todayInThb,
      todaySentUsdt: s.todaySentUsdt,
      todayNetPendingUsdt: s.todayNetPendingUsdt,
    }),

  LIMIT_EXCEEDED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("วงเงินบัญชีเต็ม", s.room),
      `<blockquote>🔴 <b>ยอดรับเกินวงเงินรอบนี้</b>\n💵 สลิปนี้: <b>+${fmtClean(s.thb)} THB</b>\n📊 สะสม: <b>${fmtClean(s.used, 0)}</b> / ${fmtClean(s.limit, 0)} THB\n💡 กรุณาสลับบัญชี PIN หรือเปิดรอบใหม่</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_READY: (s: Record<string, any>): TelegramCardPayload =>
    formatTxCard({
      id: s.id,
      room: s.room,
      statusLine: "🟢 ยืนยันยอดแล้ว · พร้อมโอน",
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
      statusLine: "⏳ เข้าคิวรอโอนเหรียญ",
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
      headerLine(s.id ? `โอนเพิ่ม ${s.id}` : "โอนเพิ่ม", s.room),
      `<blockquote>🟡 <b>รับยอดโอนชดเชยบางส่วน</b>\n✅ ส่งเพิ่มรอบนี้: <b>+${fmtClean(s.usdt_recovery)} USDT</b>\n⏳ คงเหลือค้าง: <code>${fmtClean(s.usdt_short)}</code> <b>USDT</b></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_SHORT_RESOLVED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "settled.mp4",
    parse_mode: "HTML",
    text: [
      headerLine(s.id ? `ปิดบิล ${s.id}` : "ปิดบิลสมบูรณ์", s.room),
      `<blockquote>✅ <b>โอนชดเชยครบสมบูรณ์แล้ว</b>\n💎 ยอดส่งรวม: <b>${fmtClean(s.usdt_sent)}</b> / ${fmtClean(s.usdt_expected)} USDT</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_OVERRUN: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine(s.id ? `ป้องกันโอนเกิน ${s.id}` : "ป้องกันโอนเกิน", s.room),
      `<blockquote>🚨 <b>ระบบบล็อกยอดโอนเกินอัตโนมัติ</b>\n🚫 ยอดที่กดส่ง: <b>${fmtClean(s.attempt_usdt)} USDT</b>\n⏳ ค้างจริงเพียง: <code>${fmtClean(s.remaining_usdt)}</code> <b>USDT</b></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_REJECTED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine(s.id ? `ปฏิเสธบิล ${s.id}` : "ปฏิเสธบิล", s.room),
      `<blockquote>✕ <b>ยกเลิกรายการสลิปแล้ว</b>\n💵 ยอดเงิน: <b>${fmtClean(s.thb)} THB</b>${s.reason ? `\n📝 เหตุผล: <i>${escapeHtml(s.reason)}</i>` : ""}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  TX_REVERSED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine(s.id ? `ย้อนสถานะ ${s.id}` : "ย้อนสถานะ", s.room),
      `<blockquote>↩️ <b>ย้อนสถานะรายการกลับแล้ว</b>\n💵 ยอดเงิน: <b>${fmtClean(s.thb)} THB</b>\n📝 เหตุผล: <i>${escapeHtml(s.reason || "ปรับปรุงรายการ")}</i></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  MISMATCH_STILL: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("บัญชียังไม่ตรง PIN", s.room),
      `<blockquote>🚨 <b>ตรวจสอบซ้ำแล้วยังไม่ตรง</b>\n🏦 ในสลิป: <b>${escapeHtml(String(s.bank || "BANK").toUpperCase())}</b> · <code>${escapeHtml(s.account)}</code>\n📌 PIN ปัจจุบัน: <b>${escapeHtml(s.pin_bank || "NONE")}</b> · <code>${escapeHtml(s.pin_account || "-")}</code></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  MISMATCH_CLEARED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("ตรวจซ้ำผ่าน", s.room),
      `<blockquote>🟢 <b>ตรงกับบัญชี PIN แล้ว · พร้อมโอน</b>\n💵 ยอดรับ: <b>${fmtClean(s.thb)} THB</b>${s.rate ? `  <i>(เรทห้อง ${fmtClean(s.rate)})</i>` : ""}\n🎯 ต้องส่ง: <code>${fmtClean(s.usdt)}</code> <b>USDT</b></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  OVERRIDE_SUCCESS: (s: Record<string, any>): TelegramCardPayload => ({
    media: "in.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("อนุมัติพิเศษ", s.room),
      `<blockquote>⚡ <b>อนุมัติพิเศษสำเร็จ · พร้อมโอน</b>\n💵 ยอดรับ: <b>${fmtClean(s.thb)} THB</b>${s.rate ? `  <i>(เรทห้อง ${fmtClean(s.rate)})</i>` : ""}\n🎯 ต้องส่ง: <code>${fmtClean(s.usdt)}</code> <b>USDT</b>${s.operator ? `\n👤 อนุมัติโดย: <b>${escapeHtml(s.operator)}</b>${s.time ? ` (${escapeHtml(s.time)})` : ""}` : ""}${s.reason ? `\n📝 <i>${escapeHtml(s.reason)}</i>` : ""}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  SUMMARY: (s: Record<string, any>): TelegramCardPayload => ({
    media: "summary.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("สรุปยอดรอบ", s.cycle_current),
      `<blockquote>📊 วงเงินรอบ: <b>${fmtClean(s.limit, 0)} THB</b>\n🟢 ใช้ไปแล้ว: <b>${fmtClean(s.used, 0)} THB</b>\n⏳ วงเงินคงเหลือ: <b>${fmtClean(s.remaining, 0)} THB</b>\n💱 เรทประจำห้อง: <b>${fmtClean(s.rate)} THB/USDT</b></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  CYCLE_SUMMARY: (s: Record<string, any>): TelegramCardPayload => {
    const shortVal = Number(s.usdt_short ?? 0);
    const pendingVal = Number(s.usdt_expected ?? 0);
    const remainUsdt = Math.max(0, pendingVal);
    const remainThb = Math.round(remainUsdt * Number(s.rate || 0));
    const rows = [
      `💰 ยอดรับรวม: <b>${fmtClean(s.thb, 0)}</b> / ${fmtClean(s.limit, 0)} THB`,
      `💱 เรทประจำห้อง: <b>${fmtClean(s.rate)} THB/USDT</b>`,
      `📤 ส่งแล้ว: <b>${fmtClean(s.usdt)} USDT</b>`,
      `⏳ คงเหลือ: <code>${fmtClean(remainUsdt)}</code> <b>USDT</b>${shortVal > 0 ? ` <i>(ขาด ${fmtClean(shortVal)})</i>` : remainThb > 0 ? ` <i>(≈ ${fmtClean(remainThb, 0)} THB)</i>` : ""}`,
      ...(s.hideProfit ? [] : [`🏆 กำไรสุทธิ: <b>+${fmtClean(s.profit)} THB</b>`]),
    ];
    return {
      media: "summary.mp4",
      parse_mode: "HTML",
      text: [
        headerLine("สรุปยอดรอบ", s.cycle_current),
        `<blockquote>${rows.join("\n")}</blockquote>`,
        FOOTER_LINE,
      ].join("\n"),
    };
  },

  NEW_CYCLE_BLOCKED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "alert.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("ยังไม่สามารถปิดรอบได้", s.cycle_current),
      `<blockquote>🚫 <b>พบรายการค้างโอนในรอบปัจจุบัน</b>\n⏳ ค้างโอน: <b>${fmtClean(s.pending_count ?? 0, 0)} บิล</b>\n🟠 ยอดขาด: <b>${fmtClean(s.short_count ?? 0, 0)} บิล</b></blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

  NEW_CYCLE_OPENED: (s: Record<string, any>): TelegramCardPayload => ({
    media: "pin.mp4",
    parse_mode: "HTML",
    text: [
      headerLine("เปิดรอบงานใหม่", s.cycle_next || s.cycle_new),
      `<blockquote>🚀 <b>พร้อมรับยอดรอบ ${escapeHtml(s.cycle_next || s.cycle_new)}</b>\n💰 วงเงินรอบ: <b>${fmtClean(s.limit, 0)} THB</b>${s.rate ? `\n💱 เรทเริ่มต้น: <b>${fmtClean(s.rate)} THB/USDT</b>` : ""}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  }),

};