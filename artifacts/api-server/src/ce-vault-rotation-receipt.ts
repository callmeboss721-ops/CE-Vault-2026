/**
 * CE VAULT · Auto-Switch Bank Rotation & 1-Tap Customer Receipt (v4.2)
 *
 * 1. Auto-Switch Bank Rotation:
 *    - ตรวจวงเงินรับของบัญชี PIN ปัจจุบัน เมื่อแตะ >= 85% ส่งการ์ดเตือนแอดมินพร้อมปุ่มสลับบัญชีสำรองใน 1 คลิก
 *    - พอกดปุ่ม `bank:rotate:<room>:<nextCode>` ระบบจะสลับบัญชี, เรนเดอร์ Dynamic PIN Card โลโก้ธนาคารใหม่ และปักหมุดแทนทันที
 *
 * 2. 1-Tap Customer Receipt:
 *    - เรนเดอร์ภาพใบเสร็จปิดบิลแบรนด์ CE EMPIRE (840x1040 PNG) พร้อม QR Code ตรวจ TxHash
 *    - แสดงเฉพาะข้อมูลฝั่งลูกค้า (ยอด THB -> USDT, เรท, เวลา, ธนาคาร, TxHash) โดยซ่อนกำไรและยอดรวมห้อง 100%
 */

import fs from "node:fs";
import sharp, { type OverlayOptions } from "sharp";
import QRCode from "qrcode";
import { InlineKeyboardMarkup, safeCallback } from "./ce-vault-keyboards";
import { TelegramCardPayload, escapeHtml, fmtClean, formatPinCard } from "../../ce-vault/src/ce-vault-messages";

const HEADER_BAR = "🔷 ━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⬢ <i>CE VAULT · secure ledger</i>";

// ============================================================================
// 1. AUTO-SWITCH BANK ROTATION (เตือนวงเงินใกล้เต็ม + สลับบัญชี PIN ใน 1 ปุ่ม)
// ============================================================================

export interface VaultBankAccount {
  code: string;     // KBANK | SCB | BBL | KTB | BAY
  thaiBank: string; // เช่น ธนาคารไทยพาณิชย์
  account: string;  // เช่น 307-4-08788-4
  holder: string;
  dailyLimitThb: number;
  usedThb: number;
}

export interface BankRotationAlert {
  shouldAlert: boolean;
  usagePercent: number;
  remainingThb: number;
  nextBackup?: VaultBankAccount;
  card?: {
    text: string;
    parse_mode: "HTML";
    reply_markup: InlineKeyboardMarkup;
  };
}

export class BankRotationMonitor {
  private alertedKeys = new Set<string>();
  private readonly warnThresholdPct: number;

  constructor(warnThresholdPct = 85) {
    this.warnThresholdPct = warnThresholdPct;
  }

  /**
   * ตรวจสอบวงเงินบัญชี PIN ปัจจุบันเทียบกับรายการบัญชีสำรองในห้อง
   */
  checkLimit(
    room: string,
    currentPin: VaultBankAccount,
    allBanks: VaultBankAccount[]
  ): BankRotationAlert {
    const limit = Math.max(1, Number(currentPin.dailyLimitThb || 0));
    const used = Number(currentPin.usedThb || 0);
    const usagePercent = Math.min(100, Math.round((used / limit) * 100));
    const remainingThb = Math.max(0, limit - used);

    const alertKey = `${room}:${currentPin.code}:${currentPin.account}:${usagePercent >= 95 ? "95" : "85"}`;
    if (usagePercent < this.warnThresholdPct || this.alertedKeys.has(alertKey)) {
      return { shouldAlert: false, usagePercent, remainingThb };
    }

    // หาบัญชีสำรองที่วงเงินยังเหลือเยอะที่สุด
    const backups = allBanks
      .filter(
        (b) =>
          !(b.code.toUpperCase() === currentPin.code.toUpperCase() && b.account === currentPin.account) &&
          b.dailyLimitThb - b.usedThb > 0
      )
      .sort((a, b) => b.dailyLimitThb - b.usedThb - (a.dailyLimitThb - a.usedThb));

    const nextBackup = backups[0];
    this.alertedKeys.add(alertKey);

    const severityIcon = usagePercent >= 95 ? "🔴" : "🟠";
    const lines: string[] = [
      HEADER_BAR,
      `⬢ <b>CE VAULT · แจ้งเตือนวงเงินบัญชี · ${escapeHtml(room)}</b>`,
      HEADER_BAR,
      `${severityIcon} บัญชี PIN ปัจจุบันใช้วงเงินไปแล้ว <b>${usagePercent}%</b>`,
      SUB_DIV,
      `🏦 บัญชีปัจจุบัน  <b>${escapeHtml(currentPin.code.toUpperCase())}</b> · <code>${escapeHtml(currentPin.account)}</code>`,
      `📊 ใช้ไปแล้ว  <b>${fmtClean(used, 0)} / ${fmtClean(limit, 0)} THB</b>`,
      `⏳ คงเหลือรับได้  <b>${fmtClean(remainingThb, 0)} THB</b>`,
    ];

    const buttons: InlineKeyboardMarkup["inline_keyboard"] = [];
    if (nextBackup) {
      const nextRem = Math.max(0, nextBackup.dailyLimitThb - nextBackup.usedThb);
      lines.push(
        SUB_DIV,
        `🔄 บัญชีสำรองแนะนำ  <b>${escapeHtml(nextBackup.code.toUpperCase())}</b> · <code>${escapeHtml(nextBackup.account)}</code>`,
        `💳 วงเงินว่าง  <b>${fmtClean(nextRem, 0)} THB</b>`
      );
      buttons.push([
        {
          text: `🔄 สลับไป ${nextBackup.code.toUpperCase()} + ปักหมุด`,
          callback_data: safeCallback("bank:rotate", `${room}:${nextBackup.code.toUpperCase()}`),
        },
      ]);
    } else {
      lines.push(SUB_DIV, `⚠️ <i>ไม่มีบัญชีสำรองว่าง กรุณาเพิ่มบัญชีใหม่ใน Desk</i>`);
    }

    lines.push(FOOTER_LINE);

    return {
      shouldAlert: true,
      usagePercent,
      remainingThb,
      nextBackup,
      card: {
        parse_mode: "HTML",
        text: lines.join("\n"),
        reply_markup: { inline_keyboard: buttons },
      },
    };
  }

  resetRoom(room: string): void {
    for (const k of [...this.alertedKeys]) {
      if (k.startsWith(`${room}:`)) this.alertedKeys.delete(k);
    }
  }
}

/**
 * สร้าง Payload การ์ดปักหมุดใหม่ทันทีเมื่อแอดมินกดปุ่มสลับบัญชีสำรอง
 */
export function buildRotatedPinPayload(
  room: string,
  newBank: VaultBankAccount,
  rate?: number
): TelegramCardPayload {
  return formatPinCard({
    code: newBank.code,
    thaiBank: newBank.thaiBank,
    account: newBank.account,
    holder: newBank.holder,
    limitThb: newBank.dailyLimitThb,
    rate,
    room,
  });
}

/**
 * ซ่อนเลขกลางของบัญชีธนาคาร (เช่น 307-4-08788-4 -> xxx-x-x8788-4)
 */
export function maskBankAccount(account?: string): string {
  const raw = String(account || "").trim();
  if (!raw || raw === "-") return "xxx-x-xxxxx-x";
  if (raw.includes("x") || raw.includes("X")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 6) {
    const tail = digits.slice(-4);
    return `xxx-x-x${tail.slice(0, 3)}-${tail.slice(3)}`;
  }
  return "xxx-x-xxxxx-x";
}

// ============================================================================
// 2. 1-TAP CUSTOMER RECEIPT (ใบเสร็จปิดบิลสำหรับส่งต่อลูกค้า — ซ่อนกำไร/ยอดห้อง)
// ============================================================================

export interface CustomerReceiptInput {
  receiptNo: string;     // เช่น #CE-2026-A104
  thbAmount: number;     // ยอดเงินบาทที่ลูกค้าโอนเข้า
  usdtAmount: number;    // ยอด USDT ที่ลูกค้าได้รับ
  rate: number;          // เรทที่ลูกค้าได้รับ
  bankCode: string;      // เช่น SCB, KBANK, BBL
  maskedAccount: string; // เช่น xxx-x-x7884-x (ซ่อนเลขกลางเพื่อความปลอดภัย)
  network?: string;      // เช่น TRC20, BEP20
  txHash?: string;       // Transaction Hash สำหรับสร้าง QR ตรวจสอบบนเชน
  timestamp: string;     // เช่น 02/12/2569 05:56 น.
  logoPath?: string;     // path รูปโลโก้ CE Empire (ถ้ามี)
}

function escXml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function explorerUrlForHash(txHash: string, network = "TRC20"): string {
  const n = network.toUpperCase();
  if (n.includes("ERC")) return `https://etherscan.io/tx/${txHash}`;
  if (n.includes("BEP") || n.includes("BSC")) return `https://bscscan.com/tx/${txHash}`;
  return `https://tronscan.org/#/transaction/${txHash}`;
}

function shortHash(h?: string): string {
  const s = String(h || "").trim();
  if (!s) return "Verified Off-Chain";
  return s.length <= 18 ? s : `${s.slice(0, 8)}...${s.slice(-6)}`;
}

/**
 * เรนเดอร์ภาพใบเสร็จปิดบิลสำหรับลูกค้า (840x1040 PNG)
 * ปลอดภัย 100%: ไม่มีข้อมูลกำไร ยอดรวมห้อง หรือชื่อโอเปอเรเตอร์
 */
export async function renderCustomerReceiptPng(input: CustomerReceiptInput): Promise<Buffer> {
  const W = 840;
  const H = 1040;
  const net = (input.network || "TRC20").toUpperCase();
  const qrPayload = input.txHash
    ? explorerUrlForHash(input.txHash, net)
    : `CE-EMPIRE-RECEIPT:${input.receiptNo}:${input.usdtAmount}USDT`;

  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    width: 168,
    margin: 1,
    color: { dark: "#061020", light: "#f4f7fa" },
  });

  const receiptSvg = Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#071326"/>
          <stop offset="100%" stop-color="#040b16"/>
        </linearGradient>
        <linearGradient id="goldLine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#d4af37" stop-opacity="0.1"/>
          <stop offset="50%" stop-color="#f0d77b" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="#d4af37" stop-opacity="0.1"/>
        </linearGradient>
      </defs>
      <style>
        .brand { font: 800 30px 'DejaVu Sans', sans-serif; fill: #f0d77b; letter-spacing: 2px; }
        .sub   { font: 700 15px 'DejaVu Sans', sans-serif; fill: #3fe0ff; letter-spacing: 2px; }
        .ok    { font: 700 18px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #44d895; }
        .hero  { font: 800 58px 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .unit  { font: 700 22px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .k     { font: 600 18px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .v     { font: 700 20px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #f4f7fa; }
        .vcyan { font: 700 18px 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
        .foot  { font: 600 14px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #7c93ad; }
      </style>

      <!-- Base Luxury Card -->
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#bgGrad)"/>
      <rect x="26" y="26" width="${W - 52}" height="${H - 52}" rx="28" fill="#0a1628" stroke="#d4af37" stroke-opacity="0.55" stroke-width="2"/>

      <!-- Header -->
      <text x="${W / 2}" y="96" text-anchor="middle" class="brand">CE EMPIRE</text>
      <text x="${W / 2}" y="124" text-anchor="middle" class="sub">OFFICIAL SETTLEMENT RECEIPT</text>
      <rect x="90" y="148" width="${W - 180}" height="2" fill="url(#goldLine)"/>

      <!-- Verified Badge -->
      <rect x="260" y="176" width="320" height="44" rx="22" fill="#44d895" fill-opacity="0.14" stroke="#44d895" stroke-width="1.8"/>
      <text x="${W / 2}" y="205" text-anchor="middle" class="ok">✓  โอนเหรียญสำเร็จแล้ว (SETTLED)</text>

      <!-- Hero USDT Amount -->
      <text x="${W / 2}" y="294" text-anchor="middle" class="hero">${fmtClean(input.usdtAmount, 2)} <tspan class="unit">USDT</tspan></text>
      <text x="${W / 2}" y="330" text-anchor="middle" class="k">ยอดโอนเข้า ${fmtClean(input.thbAmount, 2)} THB  ·  เรท ${fmtClean(input.rate, 2)} THB/USDT</text>

      <!-- Detail Box -->
      <rect x="64" y="366" width="${W - 128}" height="348" rx="20" fill="#061020" stroke="#3fe0ff" stroke-opacity="0.30" stroke-width="1.5"/>

      <text x="96" y="418" class="k">เลขที่ใบเสร็จ (Receipt No.)</text>
      <text x="${W - 96}" y="418" text-anchor="end" class="vcyan">${escXml(input.receiptNo)}</text>
      <line x1="96" y1="442" x2="${W - 96}" y2="442" stroke="#3fe0ff" stroke-opacity="0.15"/>

      <text x="96" y="484" class="k">วันที่ / เวลา (Timestamp)</text>
      <text x="${W - 96}" y="484" text-anchor="end" class="v">${escXml(input.timestamp)}</text>
      <line x1="96" y1="508" x2="${W - 96}" y2="508" stroke="#3fe0ff" stroke-opacity="0.15"/>

      <text x="96" y="550" class="k">บัญชีรับเงิน (Bank)</text>
      <text x="${W - 96}" y="550" text-anchor="end" class="v">${escXml(input.bankCode.toUpperCase())} · ${escXml(input.maskedAccount)}</text>
      <line x1="96" y1="574" x2="${W - 96}" y2="574" stroke="#3fe0ff" stroke-opacity="0.15"/>

      <text x="96" y="616" class="k">เครือข่าย (Network)</text>
      <text x="${W - 96}" y="616" text-anchor="end" class="v">${escXml(net)}</text>
      <line x1="96" y1="640" x2="${W - 96}" y2="640" stroke="#3fe0ff" stroke-opacity="0.15"/>

      <text x="96" y="682" class="k">รหัสธุรกรรม (TxHash)</text>
      <text x="${W - 96}" y="682" text-anchor="end" class="vcyan">${escXml(shortHash(input.txHash))}</text>

      <!-- QR Verification Footer Box -->
      <rect x="64" y="742" width="${W - 128}" height="206" rx="20" fill="#061020" stroke="#d4af37" stroke-opacity="0.40" stroke-width="1.5"/>
      <rect x="90" y="758" width="176" height="176" rx="14" fill="#f4f7fa"/>
      <text x="296" y="810" class="v">สแกน QR เพื่อตรวจสอบรายการ</text>
      <text x="296" y="846" class="k">Verify on Blockchain Explorer (${escXml(net)})</text>
      <text x="296" y="886" class="vcyan">${escXml(shortHash(input.txHash))}</text>
      <text x="296" y="920" class="foot">ขอบคุณที่ใช้บริการ CE EMPIRE · Secure Settlement</text>

      <text x="${W / 2}" y="990" text-anchor="middle" class="foot">CE EMPIRE VAULT · AUTOMATED CUSTOMER RECEIPT</text>
    </svg>
  `);

  const layers: OverlayOptions[] = [{ input: qrBuffer, left: 94, top: 762 }];

  if (input.logoPath && fs.existsSync(input.logoPath)) {
    const circleMask = Buffer.from(
      `<svg width="64" height="64"><circle cx="32" cy="32" r="32" fill="#fff"/></svg>`
    );
    const badge = await sharp(input.logoPath)
      .resize(64, 64, { fit: "cover" })
      .composite([{ input: circleMask, blend: "dest-in" }])
      .png()
      .toBuffer();
    layers.push({ input: badge, left: 68, top: 64 });
  }

  return sharp(receiptSvg).composite(layers).png({ compressionLevel: 8 }).toBuffer();
}
