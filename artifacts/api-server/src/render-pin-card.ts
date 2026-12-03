/**
 * CE VAULT · Dynamic PIN Card & Live Rate Renderer (v6.0 — Luxury Smooth 30fps & Metallic Gold Hero Typography)
 * ออกแบบให้ข้อมูลสำคัญในการ์ดปักหมุดและเรทแลกเปลี่ยนโดดเด่น คมชัด และเข้าชุดกับงาน 3D บนการ์ด:
 * - เลขที่บัญชี: ตัวเลขขนาดใหญ่สีทองเมทัลลิก 3 มิติ (3D Metallic Gold Gradient) + เงาลึก อยู่ในกรอบไฮไลต์พร้อมแถบสีธนาคาร
 * - ชื่อบัญชีผู้รับโอน: สีขาวมุกคมชัดเด่นรองลงมา พร้อมป้ายวงเงินและห้องแบบ Pill Badge
 * - แอนิเมชัน MP4: ยกระดับเป็น 30fps H.264 High Profile (CRF 19) พร้อม Smooth Fade-In และแสงสะท้อน Specular Sheen วิ่งผ่านหน้ากระจก
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import sharp, { type OverlayOptions } from "sharp";

sharp.cache(false);
sharp.concurrency(1);

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ASSETS_DIR = path.join(__dirname, "..", "assets");
const ROOT_TEMPLATES_DIR = path.join(__dirname, "..", "..", "..", "templates");
const ROOT_MEDIA_DIR = path.join(__dirname, "..", "..", "..", "media");
const PUBLIC_BANKS_DIR = path.join(__dirname, "..", "..", "ce-vault", "public", "banks");

function ensureFontConfig(): void {
  try {
    const fontsDir = path.join(DEFAULT_ASSETS_DIR, "fonts");
    if (!fs.existsSync(fontsDir)) return;
    const confPath = path.join(os.tmpdir(), "ce-vault-fonts.conf");
    const cacheDir = path.join(os.tmpdir(), "ce-vault-fontcache");
    fs.mkdirSync(cacheDir, { recursive: true });
    const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${fontsDir}</dir>
  <dir>/usr/share/fonts</dir>
  <dir>/usr/local/share/fonts</dir>
  <cachedir>${cacheDir}</cachedir>
</fontconfig>
`;
    if (!fs.existsSync(confPath) || fs.readFileSync(confPath, "utf8") !== xml) {
      fs.writeFileSync(confPath, xml, "utf8");
    }
    if (!process.env.FONTCONFIG_FILE) {
      process.env.FONTCONFIG_FILE = confPath;
    }
  } catch {
    /* ignore */
  }
}

ensureFontConfig();

export interface DynamicPinCardInput {
  bankCode: string;
  bankNameTh?: string;
  account: string;
  holder: string;
  limitThb?: number;
  rate?: number;
  room?: string;
  assetsDir?: string;
  baseDir?: string;
}

const BANK_META: Record<string, { th: string; color: string; file?: string; fallbackPublic?: string }> = {
  KBANK: { th: "ธนาคารกสิกรไทย", color: "#44d895", file: "kbank.png" },
  SCB: { th: "ธนาคารไทยพาณิชย์", color: "#c084fc", file: "scb.png" },
  BBL: { th: "ธนาคารกรุงเทพ", color: "#60a5fa", file: "bbl.png" },
  KTB: { th: "ธนาคารกรุงไทย", color: "#3fe0ff", file: "ktb.png" },
  BAY: { th: "ธนาคารกรุงศรีอยุธยา", color: "#f5cd5e", file: "bay.png" },
  TTB: { th: "ธนาคารทหารไทยธนชาต", color: "#60a5fa", fallbackPublic: "TTB.png" },
  GSB: { th: "ธนาคารออมสิน", color: "#f472b6", fallbackPublic: "GSB.png" },
  KKP: { th: "ธนาคารเกียรตินาคินภัทร", color: "#a78bfa", fallbackPublic: "KKP.png" },
  CIMB: { th: "ธนาคารซีไอ็มบี ไทย", color: "#f87171", fallbackPublic: "CIMB.png" },
  UOB: { th: "ธนาคารยูโอบี", color: "#60a5fa", fallbackPublic: "UOB.png" },
  TISCO: { th: "ธนาคารทิสโก้", color: "#38bdf8", fallbackPublic: "TISCO.png" },
  LH: { th: "ธนาคารแลนด์ แอนด์ เฮ้าส์", color: "#fbbf24", fallbackPublic: "LHB.png" },
  LHB: { th: "ธนาคารแลนด์ แอนด์ เฮ้าส์", color: "#fbbf24", fallbackPublic: "LHB.png" },
  BAAC: { th: "ธ.ก.ส.", color: "#4ade80", fallbackPublic: "BAAC.png" },
  PROMPTPAY: { th: "พร้อมเพย์", color: "#3fe0ff", fallbackPublic: "PromptPay.png" },
  TRUEMONEY: { th: "ทรูมันนี่ วอลเล็ท", color: "#fb923c", fallbackPublic: "TrueMoney.png" },
};

function escXml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function svgSafeRoom(v: unknown, fallback = "VIP ROOM"): string {
  const cleaned = String(v ?? "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function fmtThb(n?: number): string {
  if (!n || !Number.isFinite(Number(n))) return "";
  return Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function resolveTemplateFile(fileName: string, assetsDir = DEFAULT_ASSETS_DIR, baseDir?: string): string {
  const candidates = [
    baseDir ? path.join(baseDir, "templates", fileName) : "",
    path.join(assetsDir, "templates", fileName),
    path.join(ROOT_TEMPLATES_DIR, fileName),
    path.join(assetsDir, "live-posters", fileName === "pin-new-blank.jpg" ? "cinema-pin.jpg" : "rate.jpg"),
    path.join(assetsDir, "pin-template.png"),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}

async function loadBankIconBuffer(
  assetsDir: string,
  code: string,
  iconSize: number,
  accent: string,
  baseDir?: string
): Promise<Buffer | null> {
  const meta = BANK_META[code];
  if (meta?.file) {
    const bankCandidates = [
      baseDir ? path.join(baseDir, "banks", meta.file) : "",
      path.join(assetsDir, "banks", meta.file),
    ].filter(Boolean);
    for (const iconPath of bankCandidates) {
      if (fs.existsSync(iconPath)) {
        return sharp(iconPath).resize(iconSize, iconSize).png().toBuffer();
      }
    }
  }
  const pubFile = meta?.fallbackPublic || `${code}.png`;
  const pubPath = path.join(PUBLIC_BANKS_DIR, pubFile);
  if (fs.existsSync(pubPath)) {
    const inner = iconSize - 10;
    const circleMask = Buffer.from(
      `<svg width="${inner}" height="${inner}" xmlns="http://www.w3.org/2000/svg"><circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}" fill="#fff"/></svg>`
    );
    const roundedLogo = await sharp(pubPath)
      .resize(inner, inner, { fit: "cover" })
      .composite([{ input: circleMask, blend: "dest-in" }])
      .png()
      .toBuffer();
    const ringSvg = Buffer.from(
      `<svg width="${iconSize}" height="${iconSize}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${iconSize / 2}" cy="${iconSize / 2}" r="${iconSize / 2 - 2}" fill="#0a1626" stroke="${accent}" stroke-width="2.5"/>
      </svg>`
    );
    return sharp(ringSvg)
      .composite([{ input: roundedLogo, left: 5, top: 5 }])
      .png()
      .toBuffer();
  }
  return null;
}

let cachedPinSheen: Buffer | null = null;
async function getPinSheenPng(): Promise<Buffer> {
  if (cachedPinSheen) return cachedPinSheen;
  const svg = Buffer.from(`
    <svg width="210" height="540" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="pinSh" x1="0" y1="0" x2="1" y2="0.18">
          <stop offset="0%" stop-color="#fff6cf" stop-opacity="0"/>
          <stop offset="24%" stop-color="#fff6cf" stop-opacity="0.035"/>
          <stop offset="48%" stop-color="#fff9e2" stop-opacity="0.115"/>
          <stop offset="58%" stop-color="#44d895" stop-opacity="0.065"/>
          <stop offset="80%" stop-color="#ffffff" stop-opacity="0.025"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <polygon points="62,0 206,0 144,540 0,540" fill="url(#pinSh)"/>
    </svg>
  `);
  cachedPinSheen = await sharp(svg).png().toBuffer();
  return cachedPinSheen;
}

/**
 * เรนเดอร์การ์ดปักหมุดบัญชีภาพนิ่ง 1376x768 (3D Metallic Gold Account Number + Crisp Ice Holder)
 */
export async function renderNewPinnedAccountCard(input: DynamicPinCardInput): Promise<Buffer> {
  const assetsDir = input.assetsDir || DEFAULT_ASSETS_DIR;
  const code = String(input.bankCode || "").trim().toUpperCase();
  const meta = BANK_META[code];

  const cleanBankTh = input.bankNameTh
    ? String(input.bankNameTh).startsWith("ธนาคาร") || code === "PROMPTPAY" || code === "TRUEMONEY" || code === "BAAC"
      ? String(input.bankNameTh)
      : meta?.th || `ธนาคาร${input.bankNameTh}`
    : meta?.th || "";
  const title = cleanBankTh ? `${cleanBankTh} · ${code || "BANK"}` : code || "ธนาคารรับเงิน";
  const accent = meta?.color || "#3fe0ff";

  const acctStr = String(input.account || "-").trim();
  const holderStr = String(input.holder || "-").trim();
  const limitStr = fmtThb(input.limitThb);
  const subParts: string[] = [];
  if (limitStr) subParts.push(`วงเงิน ฿${limitStr}`);
  if (input.room) subParts.push(`ห้อง ${svgSafeRoom(input.room)}`);
  else if (input.rate && Number.isFinite(Number(input.rate))) subParts.push(`เรท ${Number(input.rate).toFixed(2)}`);
  const metaLine = subParts.join("   ·   ") || "โอนเข้าบัญชีนี้เท่านั้น";

  const accLen = acctStr.length;
  const accFontSize = accLen > 16 ? 40 : accLen > 13 ? 47 : 54;
  const holderFontSize = holderStr.length > 26 ? 24 : 29;

  const svg = Buffer.from(`
    <svg width="1376" height="768" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="pinGold1376" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fff9d2"/>
          <stop offset="48%" stop-color="#f5cd5e"/>
          <stop offset="100%" stop-color="#c68f1e"/>
        </linearGradient>
        <linearGradient id="pinIce1376" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#ddeaf8"/>
        </linearGradient>
        <filter id="pinShadow1376" x="-10%" y="-15%" width="125%" height="135%">
          <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000000" flood-opacity="0.78"/>
        </filter>
        <clipPath id="pinGlassClip1376">
          <rect x="114" y="378" width="490" height="294" rx="18"/>
        </clipPath>
      </defs>
      <style>
        .bank   { font: 700 24px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: ${accent}; }
        .hint   { font: 600 15.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #9fb8d4; }
        .acc    { font: 800 ${accFontSize}px 'Noto Sans', sans-serif; fill: url(#pinGold1376); letter-spacing: 1.4px; }
        .hlbl   { font: 700 16px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #94afc9; }
        .holder { font: 700 ${holderFontSize}px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: url(#pinIce1376); }
        .meta   { font: 700 18.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #44d895; }
      </style>
      <g clip-path="url(#pinGlassClip1376)">
        <text x="234" y="426" class="bank">${escXml(title)}</text>
        <text x="234" y="454" class="hint">ตรวจสอบชื่อบัญชีก่อนโอนทุกครั้ง</text>

        <!-- กรอบไฮไลต์เลขบัญชีโดดเด่นที่สุด -->
        <rect x="124" y="478" width="470" height="86" rx="14" fill="#060e18" fill-opacity="0.88" stroke="#f5cd5e" stroke-opacity="0.38" stroke-width="1.4"/>
        <rect x="124" y="492" width="5.5" height="58" rx="2.7" fill="${accent}"/>
        <text x="144" y="540" class="acc" filter="url(#pinShadow1376)">${escXml(acctStr)}</text>

        <text x="128" y="608" class="holder" filter="url(#pinShadow1376)">${escXml(holderStr)}</text>
        <text x="128" y="648" class="meta">● ${escXml(metaLine)}</text>
      </g>
    </svg>
  `);

  const layers: OverlayOptions[] = [];
  const iconBuf = await loadBankIconBuffer(assetsDir, code, 90, accent, input.baseDir);
  if (iconBuf) {
    layers.push({ input: iconBuf, left: 128, top: 384 });
  }
  layers.push({ input: svg, left: 0, top: 0 });

  const tplPath = resolveTemplateFile("pin-new-blank.jpg", assetsDir, input.baseDir);
  return sharp(tplPath)
    .resize(1376, 768, { fit: "cover" })
    .composite(layers)
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

export async function renderPinnedAccountCard(input: DynamicPinCardInput): Promise<Buffer> {
  return renderNewPinnedAccountCard(input);
}

/**
 * เรนเดอร์การ์ดเรทแลกเปลี่ยนสดลงในช่องกระจกดำด้านของ `templates/rate-new.jpg` (1376x768)
 */
export async function renderNewLiveRateCard(input: {
  rate: number;
  marketRate?: number;
  room?: string;
  updatedAt?: string;
  assetsDir?: string;
  baseDir?: string;
}): Promise<Buffer> {
  const assetsDir = input.assetsDir || DEFAULT_ASSETS_DIR;
  const rateStr = Number(input.rate || 0).toFixed(2);
  const safeRoom = svgSafeRoom(input.room, "VIP ROOM");
  const mktLine = input.marketRate
    ? `ตลาด Binance TH: ${Number(input.marketRate).toFixed(2)}   ·   ${escXml(safeRoom)}`
    : `${escXml(safeRoom)}   ·   อัปเดตสด ${escXml(input.updatedAt || "LIVE")}`;

  const svg = Buffer.from(`
    <svg width="1376" height="768" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="rateGold1376" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fff9d2"/>
          <stop offset="48%" stop-color="#f5cd5e"/>
          <stop offset="100%" stop-color="#c68f1e"/>
        </linearGradient>
        <filter id="rateShadow1376" x="-10%" y="-15%" width="125%" height="135%">
          <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#000000" flood-opacity="0.78"/>
        </filter>
      </defs>
      <style>
        .val  { font: 800 82px 'Noto Sans', sans-serif; fill: url(#rateGold1376); letter-spacing: -0.5px; }
        .pill { font: 800 22px 'Noto Sans', sans-serif; fill: #3fe0ff; letter-spacing: 1px; }
        .sub  { font: 600 22px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #dce8f5; }
      </style>
      <rect x="108" y="476" width="7" height="146" rx="3.5" fill="url(#rateGold1376)"/>
      <text x="134" y="560" class="val" filter="url(#rateShadow1376)">${rateStr}</text>
      <rect x="386" y="508" width="178" height="46" rx="14" fill="#071526" stroke="#3fe0ff" stroke-opacity="0.6" stroke-width="2"/>
      <text x="475" y="539" text-anchor="middle" class="pill">THB / USDT</text>
      <text x="134" y="614" class="sub">${mktLine}</text>
    </svg>
  `);

  const tplPath = resolveTemplateFile("rate-new.jpg", assetsDir, input.baseDir);
  return sharp(tplPath)
    .resize(1376, 768, { fit: "cover" })
    .composite([{ input: svg, left: 0, top: 0 }])
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

export function getSummaryBannerPath(assetsDir = DEFAULT_ASSETS_DIR): string {
  return path.join(assetsDir, "summary-banner.png");
}

export function getWelcomeBannerPath(assetsDir = DEFAULT_ASSETS_DIR): string {
  return resolveTemplateFile("welcome-new.jpg", assetsDir);
}

const PIN_MP4_CACHE = new Map<string, Buffer>();

/**
 * เรนเดอร์การ์ดปักหมุดบัญชีเป็นคลิปแอนิเมชัน Smooth 30fps Cinema MP4 (960x540)
 */
export async function renderPinnedAccountMp4(
  input: DynamicPinCardInput & { mediaDir?: string }
): Promise<{ buffer: Buffer; format: "mp4" | "png"; cacheKey: string }> {
  const assetsDir = input.assetsDir || DEFAULT_ASSETS_DIR;
  const mediaDir = input.mediaDir || ROOT_MEDIA_DIR;
  const code = String(input.bankCode || "").trim().toUpperCase();
  const meta = BANK_META[code];

  const cacheKey = crypto
    .createHash("sha1")
    .update(
      JSON.stringify({
        v: "pinCinemaV6Smooth30_v2",
        code,
        account: input.account,
        holder: input.holder,
        limitThb: input.limitThb,
        rate: input.rate,
        room: svgSafeRoom(input.room),
      })
    )
    .digest("hex")
    .slice(0, 16);

  const cached = PIN_MP4_CACHE.get(cacheKey);
  if (cached) {
    return { buffer: cached, format: "mp4", cacheKey };
  }

  const bankClips: Record<string, string> = {
    KBANK: "pin-kbank.mp4",
    SCB: "pin-scb.mp4",
    BBL: "pin-bbl.mp4",
    KTB: "pin-ktb.mp4",
    BAY: "pin-bay.mp4",
  };
  const clipName = bankClips[code] || "pin-pinned.mp4";
  const srcCandidates = [
    path.join(mediaDir, clipName),
    path.join(assetsDir, "animations", clipName),
    path.join(mediaDir, "pin-pinned.mp4"),
    path.join(assetsDir, "animations", "pin-pinned.mp4"),
  ];
  const srcVideo = srcCandidates.find((p) => fs.existsSync(p));

  if (!srcVideo) {
    const png = await renderNewPinnedAccountCard(input);
    return { buffer: png, format: "png", cacheKey };
  }

  const W = 960;
  const H = 540;
  const cleanBankTh = input.bankNameTh
    ? String(input.bankNameTh).startsWith("ธนาคาร") || code === "PROMPTPAY" || code === "TRUEMONEY" || code === "BAAC"
      ? String(input.bankNameTh)
      : meta?.th || `ธนาคาร${input.bankNameTh}`
    : meta?.th || "";
  const title = cleanBankTh ? `${cleanBankTh} · ${code || "BANK"}` : code || "ธนาคารรับเงิน";
  const accent = meta?.color || "#3fe0ff";

  const acctStr = String(input.account || "-").trim();
  const holderStr = String(input.holder || "-").trim();
  const limitStr = fmtThb(input.limitThb);
  const subParts: string[] = [];
  if (limitStr) subParts.push(`วงเงิน ฿${limitStr}`);
  if (input.room) subParts.push(`ห้อง ${svgSafeRoom(input.room)}`);
  else if (input.rate && Number.isFinite(Number(input.rate))) subParts.push(`เรท ${Number(input.rate).toFixed(2)}`);
  const metaLine = subParts.join("  ·  ") || "โอนเข้าบัญชีนี้เท่านั้น";

  const accLen = acctStr.length;
  const accFontSize = accLen > 16 ? 28 : accLen > 13 ? 33 : 38;
  const holderFontSize = holderStr.length > 26 ? 17 : 20.5;

  // พิกัดด้านในของกรอบกระจกดำด้านในคลิป 960x540: x=73..425, y=260..474
  const svg960 = Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="glassMatteBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#111f2d" stop-opacity="0.98"/>
          <stop offset="100%" stop-color="#08111a" stop-opacity="0.99"/>
        </linearGradient>
        <linearGradient id="pinGold960" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fff9d2"/>
          <stop offset="48%" stop-color="#f5cd5e"/>
          <stop offset="100%" stop-color="#c68f1e"/>
        </linearGradient>
        <linearGradient id="pinIce960" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#ddeaf8"/>
        </linearGradient>
        <filter id="pinShadow960" x="-10%" y="-15%" width="125%" height="135%">
          <feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-color="#000000" flood-opacity="0.80"/>
        </filter>
        <clipPath id="pinGlassClip960">
          <rect x="76" y="262" width="346" height="208" rx="13"/>
        </clipPath>
      </defs>
      <style>
        .bank   { font: 700 16.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: ${accent}; }
        .hint   { font: 600 11.5px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #9fb8d4; }
        .acc    { font: 800 ${accFontSize}px 'Noto Sans', sans-serif; fill: url(#pinGold960); letter-spacing: 1.1px; }
        .holder { font: 700 ${holderFontSize}px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: url(#pinIce960); }
        .meta   { font: 700 13px 'Noto Sans Thai', 'Noto Sans', sans-serif; fill: #44d895; }
      </style>

      <rect x="73" y="260" width="352" height="213" rx="14" fill="url(#glassMatteBg)"/>
      <g clip-path="url(#pinGlassClip960)">
        <line x1="88" y1="262" x2="410" y2="262" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1"/>
        <text x="160" y="298" class="bank">${escXml(title)}</text>
        <text x="160" y="318" class="hint">ตรวจสอบชื่อบัญชีก่อนโอนทุกครั้ง</text>

        <!-- กล่องเน้นเลขบัญชีสีทองเมทัลลิก 3 มิติ เด่นชัดที่สุดในการ์ด -->
        <rect x="84" y="334" width="330" height="62" rx="11" fill="#050b12" fill-opacity="0.92" stroke="#f5cd5e" stroke-opacity="0.38" stroke-width="1.2"/>
        <rect x="84" y="344" width="4.5" height="42" rx="2.2" fill="${accent}"/>
        <text x="100" y="378" class="acc" filter="url(#pinShadow960)">${escXml(acctStr)}</text>

        <text x="88" y="426" class="holder" filter="url(#pinShadow960)">${escXml(holderStr)}</text>
        <text x="88" y="454" class="meta">● ${escXml(metaLine)}</text>
      </g>
    </svg>
  `);

  const tmpId = `${cacheKey}_${Date.now()}`;
  const tmpOv = path.join(os.tmpdir(), `pin_ov_${tmpId}.png`);
  const tmpSh = path.join(os.tmpdir(), `pin_sh_${tmpId}.png`);
  const tmpOut = path.join(os.tmpdir(), `pin_live_${tmpId}.mp4`);

  try {
    const layers: OverlayOptions[] = [{ input: svg960, left: 0, top: 0 }];
    const iconBuf = await loadBankIconBuffer(assetsDir, code, 60, accent, input.baseDir);
    if (iconBuf) {
      layers.push({ input: iconBuf, left: 86, top: 268 });
    }
    const [ovBuf, sheenBuf] = await Promise.all([
      sharp({
        create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      })
        .composite(layers)
        .png()
        .toBuffer(),
      getPinSheenPng(),
    ]);
    await Promise.all([
      fs.promises.writeFile(tmpOv, ovBuf),
      fs.promises.writeFile(tmpSh, sheenBuf),
    ]);

    await execFileAsync(
      process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-y",
        "-threads", "1",
        "-i", srcVideo,
        "-loop", "1", "-t", "4", "-i", tmpOv,
        "-loop", "1", "-t", "4", "-i", tmpSh,
        "-filter_complex",
        "[0:v]fps=30[bg];[1:v]format=rgba,fade=t=in:st=0:d=0.22:alpha=1[hud];[bg][hud]overlay=0:0:shortest=1[v1];[2:v]format=rgba[sh];[v1][sh]overlay=x='-190+460*(t-0.22)':y=0:shortest=1:enable='between(t,0.22,1.38)'[outv]",
        "-map", "[outv]",
        "-an",
        "-threads", "1",
        "-c:v", "libx264",
        "-profile:v", "high",
        "-preset", "superfast",
        "-crf", "20",
        "-x264-params", "rc-lookahead=5:ref=1:bframes=0",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        tmpOut,
      ],
      { timeout: 14000 }
    );

    const mp4Buf = await fs.promises.readFile(tmpOut);
    if (PIN_MP4_CACHE.size >= 8) {
      const oldest = PIN_MP4_CACHE.keys().next().value;
      if (oldest) PIN_MP4_CACHE.delete(oldest);
    }
    PIN_MP4_CACHE.set(cacheKey, mp4Buf);
    return { buffer: mp4Buf, format: "mp4", cacheKey };
  } catch {
    const png = await renderNewPinnedAccountCard(input);
    return { buffer: png, format: "png", cacheKey };
  } finally {
    fs.promises.unlink(tmpOv).catch(() => {});
    fs.promises.unlink(tmpSh).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}
