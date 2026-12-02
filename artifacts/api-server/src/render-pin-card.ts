/**
 * CE VAULT · Dynamic PIN Card & Live Rate Renderer (v5.0 — Cinema 4D Robot Templates)
 * รองรับการแปะข้อมูลจริงลงในช่องกระจกดำด้านของแบนเนอร์ใหม่:
 * - `renderPinnedAccountCard()` / `renderNewPinnedAccountCard()` -> แปะโลโก้ธนาคารจริง + เลขบัญชีเด่นชัด + ชื่อบัญชี + วงเงินลงบน `templates/pin-new-blank.jpg` (1376x768)
 * - `renderPinnedAccountMp4()` -> แปะข้อมูลชุดเดียวกันลงในกรอบกระจกดำด้านของ `media/pin-<bank>.mp4` (960x540) โดยไม่บังหัวข้อ 3D และหุ่นยนต์ CE
 * - `renderNewLiveRateCard()` -> แปะเรทขายจริง + เรทตลาด Binance TH ลงบน `templates/rate-new.jpg` (1376x768)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import sharp, { type OverlayOptions } from "sharp";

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
  BAY: { th: "ธนาคารกรุงศรีอยุธยา", color: "#f0d77b", file: "bay.png" },
  TTB: { th: "ธนาคารทหารไทยธนชาต", color: "#60a5fa", fallbackPublic: "TTB.png" },
  GSB: { th: "ธนาคารออมสิน", color: "#f472b6", fallbackPublic: "GSB.png" },
  KKP: { th: "ธนาคารเกียรตินาคินภัทร", color: "#a78bfa", fallbackPublic: "KKP.png" },
  CIMB: { th: "ธนาคารซีไอเอ็มบี ไทย", color: "#f87171", fallbackPublic: "CIMB.png" },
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
        <circle cx="${iconSize / 2}" cy="${iconSize / 2}" r="${iconSize / 2 - 2}" fill="#0a1628" stroke="${accent}" stroke-width="3"/>
      </svg>`
    );
    return sharp(ringSvg)
      .composite([{ input: roundedLogo, left: 5, top: 5 }])
      .png()
      .toBuffer();
  }
  return null;
}

/**
 * เรนเดอร์การ์ดปักหมุดบัญชีสำเร็จลงในช่องกระจกดำด้านของ `templates/pin-new-blank.jpg` (1376x768)
 * พิกัดกล่องกระจกดำด้าน: x=104..614, y=370..680 (ไม่ทับหัวข้อ ACCOUNT PINNED และไม่ทับหุ่นยนต์ 3D)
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
  const title = cleanBankTh ? `${cleanBankTh} (${code || "BANK"})` : code || "ธนาคารรับเงิน";
  const accent = meta?.color || "#3fe0ff";

  const acctStr = String(input.account || "-").trim();
  const holderStr = String(input.holder || "-").trim();
  const limitStr = fmtThb(input.limitThb);
  const subParts: string[] = [];
  if (limitStr) subParts.push(`วงเงิน ฿${limitStr}`);
  if (input.room) subParts.push(`ห้อง ${input.room}`);
  else if (input.rate && Number.isFinite(Number(input.rate))) subParts.push(`เรท ${Number(input.rate).toFixed(2)}`);
  const metaLine = subParts.join("  ·  ") || "โอนเข้าบัญชีนี้เท่านั้น";

  const accLen = acctStr.length;
  const accFontSize = accLen > 16 ? 38 : accLen > 13 ? 44 : 50;
  const holderFontSize = holderStr.length > 26 ? 23 : 27;

  const svg = Buffer.from(`
    <svg width="1376" height="768" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id="pinGlassClip1376">
          <rect x="114" y="378" width="490" height="294" rx="18"/>
        </clipPath>
      </defs>
      <style>
        .bank   { font: 700 23px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: ${accent}; }
        .hint   { font: 600 16px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .acc    { font: 800 ${accFontSize}px 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #f4f7fa; letter-spacing: 1px; }
        .holder { font: 700 ${holderFontSize}px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .meta   { font: 600 19px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #44d895; }
      </style>
      <g clip-path="url(#pinGlassClip1376)">
        <text x="234" y="428" class="bank">${escXml(title)}</text>
        <text x="234" y="456" class="hint">ตรวจสอบชื่อบัญชีก่อนโอนทุกครั้ง</text>
        <line x1="128" y1="486" x2="592" y2="486" stroke="${accent}" stroke-opacity="0.28" stroke-width="1.5"/>
        <text x="128" y="552" class="acc">${escXml(acctStr)}</text>
        <text x="128" y="606" class="holder">${escXml(holderStr)}</text>
        <text x="128" y="646" class="meta">${escXml(metaLine)}</text>
      </g>
    </svg>
  `);

  const layers: OverlayOptions[] = [];
  const iconBuf = await loadBankIconBuffer(assetsDir, code, 90, accent, input.baseDir);
  if (iconBuf) {
    layers.push({ input: iconBuf, left: 128, top: 386 });
  }
  layers.push({ input: svg, left: 0, top: 0 });

  const tplPath = resolveTemplateFile("pin-new-blank.jpg", assetsDir, input.baseDir);
  return sharp(tplPath)
    .resize(1376, 768, { fit: "cover" })
    .composite(layers)
    .png({ compressionLevel: 8 })
    .toBuffer();
}

export async function renderPinnedAccountCard(input: DynamicPinCardInput): Promise<Buffer> {
  return renderNewPinnedAccountCard(input);
}

/**
 * เรนเดอร์การ์ดเรทแลกเปลี่ยนสดลงในช่องกระจกดำด้านของ `templates/rate-new.jpg` (1376x768)
 * พิกัดกล่องกระจกดำด้าน: x=96..675, y=446..654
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
  const mktLine = input.marketRate
    ? `Binance TH: ${Number(input.marketRate).toFixed(2)}  ·  ${escXml(input.room || "CE VAULT")}`
    : `${escXml(input.room || "CE VAULT")}  ·  ${escXml(input.updatedAt || "LIVE")}`;

  const svg = Buffer.from(`
    <svg width="1376" height="768" xmlns="http://www.w3.org/2000/svg">
      <style>
        .val  { font: 800 72px 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .unit { font: 700 28px 'DejaVu Sans', sans-serif; fill: #3fe0ff; }
        .sub  { font: 600 22px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #cbd5e1; }
      </style>
      <text x="136" y="556" class="val">${rateStr} <tspan class="unit">THB / USDT</tspan></text>
      <text x="136" y="612" class="sub">${mktLine}</text>
    </svg>
  `);

  const tplPath = resolveTemplateFile("rate-new.jpg", assetsDir, input.baseDir);
  return sharp(tplPath)
    .resize(1376, 768, { fit: "cover" })
    .composite([{ input: svg, left: 0, top: 0 }])
    .png({ compressionLevel: 8 })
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
 * เรนเดอร์การ์ดปักหมุดบัญชีเป็นคลิปแอนิเมชัน Cinema 4D MP4 (960x540)
 * วางข้อมูลบัญชีจริงลงในกรอบกระจกดำด้านซ้ายล่าง (x=72..426, y=260..474)
 * คงหัวข้อ 3D `ACCOUNT PINNED / บัญชีรับเงินวันนี้` และหุ่นยนต์ 3D ด้านขวาไว้ครบ 100%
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
        v: "pinCinemaV5Glass",
        code,
        account: input.account,
        holder: input.holder,
        limitThb: input.limitThb,
        rate: input.rate,
        room: input.room,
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
  const title = cleanBankTh ? `${cleanBankTh} (${code || "BANK"})` : code || "ธนาคารรับเงิน";
  const accent = meta?.color || "#3fe0ff";

  const acctStr = String(input.account || "-").trim();
  const holderStr = String(input.holder || "-").trim();
  const limitStr = fmtThb(input.limitThb);
  const subParts: string[] = [];
  if (limitStr) subParts.push(`วงเงิน ฿${limitStr}`);
  if (input.room) subParts.push(`ห้อง ${input.room}`);
  else if (input.rate && Number.isFinite(Number(input.rate))) subParts.push(`เรท ${Number(input.rate).toFixed(2)}`);
  const metaLine = subParts.join("  ·  ") || "โอนเข้าบัญชีนี้เท่านั้น";

  const accLen = acctStr.length;
  const accFontSize = accLen > 16 ? 27 : accLen > 13 ? 31 : 35;
  const holderFontSize = holderStr.length > 26 ? 16.5 : 19.5;

  // พิกัดด้านในของกรอบกระจกดำด้านในคลิป 960x540: x=73..425, y=260..474 (คงขอบทองเรืองแสงรอบนอกไว้)
  const svg960 = Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="glassMatteBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#14212b" stop-opacity="0.98"/>
          <stop offset="100%" stop-color="#0b141c" stop-opacity="0.98"/>
        </linearGradient>
        <clipPath id="pinGlassClip960">
          <rect x="76" y="262" width="346" height="208" rx="13"/>
        </clipPath>
      </defs>
      <style>
        .bank   { font: 700 16px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: ${accent}; }
        .hint   { font: 600 11.5px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .acc    { font: 800 ${accFontSize}px 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #f4f7fa; letter-spacing: 0.8px; }
        .holder { font: 700 ${holderFontSize}px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #f0d77b; }
        .meta   { font: 600 13.5px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #44d895; }
      </style>

      <rect x="73" y="260" width="352" height="213" rx="14" fill="url(#glassMatteBg)"/>
      <g clip-path="url(#pinGlassClip960)">
        <text x="162" y="300" class="bank">${escXml(title)}</text>
        <text x="162" y="320" class="hint">ตรวจสอบชื่อบัญชีก่อนโอนทุกครั้ง</text>
        <line x1="88" y1="340" x2="412" y2="340" stroke="${accent}" stroke-opacity="0.28" stroke-width="1.2"/>
        <text x="88" y="388" class="acc">${escXml(acctStr)}</text>
        <text x="88" y="426" class="holder">${escXml(holderStr)}</text>
        <text x="88" y="454" class="meta">${escXml(metaLine)}</text>
      </g>
    </svg>
  `);

  const tmpId = `${cacheKey}_${Date.now()}`;
  const tmpOv = path.join(os.tmpdir(), `pin_ov_${tmpId}.png`);
  const tmpOut = path.join(os.tmpdir(), `pin_live_${tmpId}.mp4`);

  try {
    const layers: OverlayOptions[] = [{ input: svg960, left: 0, top: 0 }];
    const iconBuf = await loadBankIconBuffer(assetsDir, code, 62, accent, input.baseDir);
    if (iconBuf) {
      layers.push({ input: iconBuf, left: 88, top: 270 });
    }
    const ovBuf = await sharp({
      create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite(layers)
      .png()
      .toBuffer();
    await fs.promises.writeFile(tmpOv, ovBuf);

    await execFileAsync(
      process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-y", "-i", srcVideo, "-i", tmpOv,
        "-filter_complex", "[0:v][1:v]overlay=0:0",
        "-an", "-c:v", "libx264", "-preset", "ultrafast",
        "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmpOut,
      ],
      { timeout: 12000 }
    );

    const mp4Buf = await fs.promises.readFile(tmpOut);
    if (PIN_MP4_CACHE.size >= 40) {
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
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}
