/**
 * CE VAULT · Dynamic PIN Card Image Renderer (v2.3)
 * สร้างภาพปักหมุดบัญชีสำเร็จพร้อมไอคอนธนาคารจริง + เลขบัญชี + ชื่อบัญชี + วงเงินแบบเรียลไทม์
 *
 * Dependencies: npm i sharp
 * Assets required:
 *   ./assets/pin-template.png
 *   ./assets/banks/{kbank,scb,bbl,ktb,bay}.png
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp, { type OverlayOptions } from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DynamicPinCardInput {
  /** รหัสธนาคาร เช่น KBANK, SCB, BBL, KTB, BAY */
  bankCode: string;
  /** ชื่อธนาคารภาษาไทย เช่น ธนาคารไทยพาณิชย์ (ไม่ใส่จะดึงอัตโนมัติจากรหัส) */
  bankNameTh?: string;
  /** เลขบัญชีรับเงิน เช่น 307-4-08788-4 */
  account: string;
  /** ชื่อบัญชีผู้รับเงิน */
  holder: string;
  /** วงเงินรับของรอบนี้ (บาท) */
  limitThb?: number;
  /** เรทห้อง (ถ้าต้องการโชว์เพิ่ม) */
  rate?: number;
  /** โฟลเดอร์ที่วาง assets/ (ค่าเริ่มต้นคือโฟลเดอร์เดียวกับไฟล์นี้) */
  assetsDir?: string;
}

const BANK_META: Record<string, { th: string; color: string; file: string }> = {
  KBANK: { th: "ธนาคารกสิกรไทย", color: "#44d895", file: "kbank.png" },
  SCB: { th: "ธนาคารไทยพาณิชย์", color: "#c084fc", file: "scb.png" },
  BBL: { th: "ธนาคารกรุงเทพ", color: "#60a5fa", file: "bbl.png" },
  KTB: { th: "ธนาคารกรุงไทย", color: "#3fe0ff", file: "ktb.png" },
  BAY: { th: "ธนาคารกรุงศรีอยุธยา", color: "#f0d77b", file: "bay.png" },
};

function escXml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtThb(n?: number): string {
  if (!n || !Number.isFinite(n)) return "";
  return Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/**
 * เรนเดอร์การ์ดปักหมุดบัญชีสำเร็จเป็น PNG Buffer (1376x768)
 * พร้อมส่งเข้า Telegram ด้วย sendPhoto + pinChatMessage ได้ทันที
 */
export async function renderPinnedAccountCard(input: DynamicPinCardInput): Promise<Buffer> {
  const assetsDir = input.assetsDir || path.join(__dirname, "..", "assets");
  const code = String(input.bankCode || "").trim().toUpperCase();
  const meta = BANK_META[code];

  const bankTitle = input.bankNameTh
    ? `${input.bankNameTh} (${code || "BANK"})`
    : meta
    ? `${meta.th} (${code})`
    : code || "ธนาคารรับเงิน";

  const accent = meta?.color || "#3fe0ff";
  const limitStr = fmtThb(input.limitThb);
  const metaParts = [escXml(input.holder)];
  if (limitStr) metaParts.push(`วงเงิน ฿${limitStr}`);
  if (input.rate && Number.isFinite(input.rate)) {
    metaParts.push(`เรท ${Number(input.rate).toFixed(2)}`);
  }
  const subLine = metaParts.join("  ·  ");

  // พิกัดกล่องแก้วด้านซ้ายล่างบนภาพ pin-template.png (1376x768)
  const cardX = 104;
  const cardY = 470;
  const cardH = 195;
  const iconSize = 120;
  const iconX = cardX + 28;
  const iconY = cardY + Math.round((cardH - iconSize) / 2);
  const textX = iconX + iconSize + 24;

  // สร้าง SVG ข้อความคมชัด (fallback ฟอนต์ไทย + อังกฤษ/ตัวเลขอัตโนมัติ)
  const svgOverlay = Buffer.from(`
    <svg width="1376" height="768" xmlns="http://www.w3.org/2000/svg">
      <style>
        .bank { font: 700 25px 'Noto Sans Thai', 'Noto Sans', 'Sarabun', 'DejaVu Sans', sans-serif; fill: ${accent}; }
        .acc  { font: 800 38px 'Noto Sans', 'Space Grotesk', 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #f4f7fa; letter-spacing: 1px; }
        .sub  { font: 600 22px 'Noto Sans Thai', 'Noto Sans', 'Sarabun', 'DejaVu Sans', sans-serif; fill: #f0d77b; }
      </style>
      <text x="${textX}" y="${cardY + 56}" class="bank">${escXml(bankTitle)}</text>
      <text x="${textX}" y="${cardY + 108}" class="acc">${escXml(input.account)}</text>
      <text x="${textX}" y="${cardY + 154}" class="sub">${subLine}</text>
    </svg>
  `);

  const layers: OverlayOptions[] = [];

  // วางไอคอนธนาคารจริงถ้ามีใน assets/banks/
  if (meta) {
    const iconPath = path.join(assetsDir, "banks", meta.file);
    if (fs.existsSync(iconPath)) {
      const iconBuf = await sharp(iconPath).resize(iconSize, iconSize).png().toBuffer();
      layers.push({ input: iconBuf, left: iconX, top: iconY });
    }
  }

  layers.push({ input: svgOverlay, left: 0, top: 0 });

  const templatePath = path.join(assetsDir, "pin-template.png");
  return sharp(templatePath).composite(layers).png({ compressionLevel: 8 }).toBuffer();
}
