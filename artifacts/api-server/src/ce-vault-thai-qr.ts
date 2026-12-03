/**
 * CE VAULT · Thai Bank Slip Mini-QR (EMVCo / BOT Slip Verify) Decoder & Shift Close Cards (v4.2)
 * 1. ถอดรหัส QR Code บนสลิปโอนเงินธนาคารไทยด้วย sharp + jsQR (3-Pass Multi-Crop สำหรับ QR ขนาดเล็กมุมสลิป)
 * 2. ตรวจสอบ CRC-16/CCITT-FALSE ตามมาตรฐาน EMVCo ป้องกันการปลอมแปลงข้อมูล QR
 * 3. ดึงรหัสธนาคารต้นทาง (Sending Bank) และเลขอ้างอิงธุรกรรม (Transaction Reference) เพื่อกันสลิปซ้ำข้ามทุกห้อง 100%
 * 4. การ์ดยืนยันปิดกะ/ปิดรอบงานอัตโนมัติ (/closecycle) พร้อมส่งรายงานสรุปเข้าห้องหัวหน้าแอดมิน
 */

import sharp from "sharp";
import jsQR from "jsqr";
import { InlineKeyboardMarkup, safeCallback } from "./ce-vault-keyboards";
import { escapeHtml, fmtClean, FOOTER_LINE } from "../../ce-vault/src/ce-vault-messages";

const BOT_BANK_CODE_MAP: Record<string, string> = {
  "002": "BBL",
  "004": "KBANK",
  "006": "KTB",
  "011": "TTB",
  "014": "SCB",
  "017": "CITI",
  "022": "CIMB",
  "024": "UOB",
  "025": "BAY",
  "030": "GSB",
  "034": "BAAC",
  "069": "KKP",
  "073": "LHB",
};

export interface ParsedThaiSlipQr {
  ok: boolean;
  rawPayload: string;
  crcValid: boolean;
  isThaiSlipQr: boolean;
  sendingBankCode?: string;
  sendingBankId?: string;
  transRef?: string;
}

/**
 * คำนวณค่า CRC-16/CCITT-FALSE (init 0xFFFF, poly 0x1021) มาตรฐาน EMVCo / Thai QR
 */
export function crc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= (input.charCodeAt(i) & 0xff) << 8;
    for (let b = 0; b < 8; b++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function parseTlvMap(str: string): Map<string, string> {
  const out = new Map<string, string>();
  let idx = 0;
  while (idx + 4 <= str.length) {
    const tag = str.slice(idx, idx + 2);
    const len = Number(str.slice(idx + 2, idx + 4));
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(len) || len < 0 || idx + 4 + len > str.length) {
      break;
    }
    out.set(tag, str.slice(idx + 4, idx + 4 + len));
    idx += 4 + len;
  }
  return out;
}

/**
 * แยกข้อมูล TLV จาก Payload ของ Thai Bank Slip Mini-QR
 */
export function parseThaiSlipQrPayload(rawPayload: string): ParsedThaiSlipQr {
  const raw = String(rawPayload || "").trim();
  if (!raw) {
    return { ok: false, rawPayload: "", crcValid: false, isThaiSlipQr: false };
  }

  // ตรวจ CRC-16 ท้ายสตริงกรณีเป็นรูปแบบ EMVCo (...6304XXXX)
  let crcValid = true;
  if (raw.length > 12 && raw.slice(-8, -4) === "6304") {
    const expectedCrc = raw.slice(-4).toUpperCase();
    const bodyForCrc = raw.slice(0, -4);
    crcValid = crc16CcittFalse(bodyForCrc) === expectedCrc;
  }

  const top = parseTlvMap(raw);
  // มาตรฐาน Bank of Thailand Mini-QR บนสลิปธนาคาร: Tag 00 เป็น Nested TLV (00=000001, 01=SendingBank 3-digit, 02=TransRef)
  const tag00 = top.get("00") || "";
  if (tag00.length >= 12 && tag00.startsWith("00")) {
    const sub00 = parseTlvMap(tag00);
    const apiId = sub00.get("00") || "";
    const bankIdRaw = sub00.get("01") || "";
    const bank3 = bankIdRaw.slice(-3);
    const transRef = (sub00.get("02") || "").trim();
    if ((apiId === "000001" || bank3) && transRef) {
      return {
        ok: crcValid,
        rawPayload: raw,
        crcValid,
        isThaiSlipQr: true,
        sendingBankId: bank3 || undefined,
        sendingBankCode: BOT_BANK_CODE_MAP[bank3] || undefined,
        transRef,
      };
    }
  }

  // กรณีสลิปบางธนาคารฝังข้อมูลไว้ใน Tag 51 หรือ Tag 62
  const tag62 = top.get("62") || "";
  if (tag62) {
    const sub62 = parseTlvMap(tag62);
    const ref = sub62.get("05") || sub62.get("01") || "";
    if (ref) {
      return {
        ok: crcValid,
        rawPayload: raw,
        crcValid,
        isThaiSlipQr: true,
        transRef: ref.trim(),
      };
    }
  }

  return {
    ok: crcValid,
    rawPayload: raw,
    crcValid,
    isThaiSlipQr: false,
  };
}

const jsQrDecode: typeof jsQR =
  typeof (jsQR as unknown) === "function" ? jsQR : ((jsQR as unknown as { default: typeof jsQR }).default || jsQR);

async function tryDecodeRegion(pipeline: ReturnType<typeof sharp>): Promise<string | null> {
  const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const hit = jsQrDecode(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, {
    inversionAttempts: "attemptBoth",
  });
  return hit?.data ? String(hit.data).trim() : null;
}

/**
 * สแกนหา QR Code จากไฟล์ภาพสลิปแบบ 3-Pass (ภาพเต็ม -> ครึ่งล่างขยายคมชัด -> มุมขวาล่างสำหรับสลิป KPlus/SCB)
 */
export async function decodeSlipQrFromImageBuffer(imageBuffer: Buffer): Promise<ParsedThaiSlipQr | null> {
  if (!imageBuffer || imageBuffer.length === 0) return null;
  try {
    const meta = await sharp(imageBuffer).metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (w < 40 || h < 40) return null;

    // Pass 1: ภาพเต็มย่อ/ขยายไม่เกิน 1100px
    const p1 = await tryDecodeRegion(
      sharp(imageBuffer).resize({ width: 1100, height: 1100, fit: "inside", withoutEnlargement: false })
    );
    if (p1) return parseThaiSlipQrPayload(p1);

    // Pass 2: ครึ่งล่างของสลิป (ตำแหน่งมาตรฐานของ Mini-QR ธนาคารไทย) พร้อมปรับ Contrast + Sharpen
    const topHalf = Math.floor(h * 0.42);
    const cropH = h - topHalf;
    if (cropH >= 40) {
      const p2 = await tryDecodeRegion(
        sharp(imageBuffer)
          .extract({ left: 0, top: topHalf, width: w, height: cropH })
          .resize({ width: Math.min(1400, Math.round(w * 1.6)), fit: "inside" })
          .normalize()
          .sharpen()
      );
      if (p2) return parseThaiSlipQrPayload(p2);
    }

    // Pass 3: มุมขวาล่างขยายพิเศษ (สำหรับ QR ขนาดเล็กมากบนสลิปยาว)
    const qLeft = Math.floor(w * 0.42);
    const qTop = Math.floor(h * 0.48);
    const qW = w - qLeft;
    const qH = h - qTop;
    if (qW >= 40 && qH >= 40) {
      const p3 = await tryDecodeRegion(
        sharp(imageBuffer)
          .extract({ left: qLeft, top: qTop, width: qW, height: qH })
          .resize({ width: Math.min(1200, Math.round(qW * 2.2)), fit: "inside" })
          .grayscale()
          .normalize()
          .sharpen()
      );
      if (p3) return parseThaiSlipQrPayload(p3);
    }
  } catch {
    // หากไฟล์รูปเสียหรือไม่ใช่ภาพปกติ ให้ปล่อยผ่านไปใช้ OCR ตามเดิม
  }
  return null;
}

export function buildCloseCycleConfirmCard(params: {
  currentCycle: string;
  nextCycle: string;
  receivedThb: number;
  sentUsdt: number;
  pendingUsdt: number;
  pendingCount: number;
  settledCount: number;
  rate: number;
}): {
  text: string;
  parse_mode: "HTML";
  reply_markup: InlineKeyboardMarkup;
} {
  const { currentCycle, nextCycle, receivedThb, sentUsdt, pendingUsdt, pendingCount, settledCount, rate } = params;
  const warnRow =
    pendingCount > 0
      ? `⚠️ บิลค้างโอน <b>${pendingCount} รายการ</b> (<code>${fmtClean(pendingUsdt)}</code> USDT) จะถูกยกยอดไปรอบใหม่โดยไม่สูญหาย`
      : `✅ เคลียร์บิลครบทุกใบ (ไม่มีรายการค้างโอน)`;

  return {
    parse_mode: "HTML",
    text: [
      `◈ <b>CE VAULT · ยืนยันปิดกะ / เปิดรอบใหม่</b> · <code>${escapeHtml(currentCycle)} → ${escapeHtml(nextCycle)}</code>`,
      `<blockquote>💰 ยอดรับเงินบาทรอบนี้: <b>${fmtClean(receivedThb, 0)} THB</b>\n📤 โอนออกสำเร็จ: <b>${fmtClean(sentUsdt)} USDT</b> <i>(${settledCount} บิล)</i>\n💱 เรทปัจจุบัน: <b>${fmtClean(rate)} THB/USDT</b>\n${warnRow}</blockquote>`,
      `<i>เมื่อกดยืนยัน ระบบจะส่งรายงานสรุปปิดรอบเข้าห้องแอดมินหลักและเริ่มนับรอบ ${escapeHtml(nextCycle)} ทันที</i>`,
      FOOTER_LINE,
    ].join("\n"),
    reply_markup: {
      inline_keyboard: [
        [
          { text: `✓ ปิดรอบ & เปิด ${nextCycle}`, callback_data: safeCallback("cycle:close", nextCycle) },
          { text: "✕ ยกเลิก", callback_data: "cycle:cancel" },
        ],
      ],
    },
  };
}
