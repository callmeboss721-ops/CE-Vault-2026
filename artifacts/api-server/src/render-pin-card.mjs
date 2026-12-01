// AUTO-GENERATED from render-pin-card.ts
/**
 * CE VAULT · Dynamic PIN Card Image Renderer (v4.3 — Giant Account Cinema Edition)
 * สร้างภาพปักหมุดบัญชีสำเร็จพร้อมไอคอนธนาคารจริง + เลขบัญชีขนาดยักษ์ + ชื่อบัญชี + วงเงินแบบเรียลไทม์
 * ออกแบบให้อ่านเลขบัญชีบนจอมือถือ Telegram ได้ชัดเจนในเสี้ยววินาที (Giant Hero Account Number)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ASSETS_DIR = path.join(__dirname, "..", "assets");
const ROOT_BASES_DIR = path.join(__dirname, "..", "..", "..", "bases");
const PUBLIC_BANKS_DIR = path.join(__dirname, "..", "..", "ce-vault", "public", "banks");
function ensureFontConfig() {
    try {
        const fontsDir = path.join(DEFAULT_ASSETS_DIR, "fonts");
        if (!fs.existsSync(fontsDir))
            return;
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
    }
    catch {
        /* ignore */
    }
}
ensureFontConfig();
const BANK_META = {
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
function escXml(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}
function fmtThb(n) {
    if (!n || !Number.isFinite(Number(n)))
        return "";
    return Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
}
async function loadBankIconBuffer(assetsDir, code, iconSize, accent) {
    const meta = BANK_META[code];
    if (meta?.file) {
        const iconPath = path.join(assetsDir, "banks", meta.file);
        if (fs.existsSync(iconPath)) {
            return sharp(iconPath).resize(iconSize, iconSize).png().toBuffer();
        }
    }
    const pubFile = meta?.fallbackPublic || `${code}.png`;
    const pubPath = path.join(PUBLIC_BANKS_DIR, pubFile);
    if (fs.existsSync(pubPath)) {
        const inner = iconSize - 12;
        const circleMask = Buffer.from(`<svg width="${inner}" height="${inner}" xmlns="http://www.w3.org/2000/svg"><circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}" fill="#fff"/></svg>`);
        const roundedLogo = await sharp(pubPath)
            .resize(inner, inner, { fit: "cover" })
            .composite([{ input: circleMask, blend: "dest-in" }])
            .png()
            .toBuffer();
        const ringSvg = Buffer.from(`<svg width="${iconSize}" height="${iconSize}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${iconSize / 2}" cy="${iconSize / 2}" r="${iconSize / 2 - 2}" fill="#0a1628" stroke="${accent}" stroke-width="3.5"/>
      </svg>`);
        return sharp(ringSvg)
            .composite([{ input: roundedLogo, left: 6, top: 6 }])
            .png()
            .toBuffer();
    }
    return null;
}
/**
 * เรนเดอร์การ์ดปักหมุดบัญชีสำเร็จเป็น PNG Buffer (1376x768)
 * ขยายตัวเลขบัญชีให้ใหญ่ระดับ Hero (76px–88px) เด่นที่สุดบนการ์ด อ่านง่ายใน 1 วินาทีบนมือถือ
 */
export async function renderPinnedAccountCard(input) {
    const assetsDir = input.assetsDir || DEFAULT_ASSETS_DIR;
    const W = 1376;
    const H = 768;
    const code = String(input.bankCode || "").trim().toUpperCase();
    const meta = BANK_META[code];
    const cleanBankTh = input.bankNameTh
        ? String(input.bankNameTh).startsWith("ธนาคาร") || code === "PROMPTPAY" || code === "TRUEMONEY" || code === "BAAC"
            ? String(input.bankNameTh)
            : meta?.th || `ธนาคาร${input.bankNameTh}`
        : meta?.th || "";
    const bankTitle = cleanBankTh
        ? `${cleanBankTh} (${code || "BANK"})`
        : code || "ธนาคารรับเงิน";
    const accent = meta?.color || "#3fe0ff";
    const acctStr = String(input.account || "-").trim();
    const holderStr = String(input.holder || "-").trim();
    const limitStr = fmtThb(input.limitThb);
    const metaBadges = [];
    if (limitStr)
        metaBadges.push(`วงเงินรับ ฿${limitStr}`);
    if (input.rate && Number.isFinite(Number(input.rate))) {
        metaBadges.push(`เรทห้อง ${Number(input.rate).toFixed(2)} THB/USDT`);
    }
    const metaFooter = metaBadges.length > 0 ? metaBadges.join("   ·   ") : "CE VAULT · SECURE RECEIVING ACCOUNT";
    // ขนาดฟอนต์เลขบัญชีแบบยักษ์ ปรับอัตโนมัติตามความยาวเพื่อให้เต็มกรอบแต่ไม่ล้น
    const accLen = acctStr.length;
    const accFontSize = accLen > 16 ? 66 : accLen > 13 ? 78 : 92;
    const holderFontSize = holderStr.length > 28 ? 34 : 42;
    const iconSize = 108;
    const iconX = 76;
    const iconY = 152;
    const bankTextX = iconX + iconSize + 26;
    // เลือกพื้นหลัง Cinema PIN (ถ้ามี) เพื่อเปิดพื้นที่ฝั่งซ้ายเต็มใบให้เลขบัญชีใหญ่สุด ๆ
    const cinemaPinA = path.join(assetsDir, "live-posters", "cinema-pin.jpg");
    const cinemaPinB = path.join(ROOT_BASES_DIR, "cinema-pin.jpg");
    const baseTemplate = fs.existsSync(cinemaPinA)
        ? cinemaPinA
        : fs.existsSync(cinemaPinB)
            ? cinemaPinB
            : path.join(assetsDir, "pin-template.png");
    const svgOverlay = Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="pinDarkLeft" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#050e1d" stop-opacity="0.95"/>
          <stop offset="74%" stop-color="#061224" stop-opacity="0.90"/>
          <stop offset="100%" stop-color="#061224" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="acctBoxGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#091930" stop-opacity="0.96"/>
          <stop offset="100%" stop-color="#061020" stop-opacity="0.96"/>
        </linearGradient>
        <clipPath id="acctClip">
          <rect x="64" y="290" width="760" height="215" rx="22"/>
        </clipPath>
        <clipPath id="holderClip">
          <rect x="64" y="525" width="760" height="175" rx="18"/>
        </clipPath>
      </defs>
      <style>
        .pill   { font: 800 19px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: ${accent}; letter-spacing: 0.8px; }
        .btitle { font: 800 38px 'Noto Sans Thai', 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .bsub   { font: 700 22px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: ${accent}; }
        .albl   { font: 700 20px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; letter-spacing: 1.2px; }
        .acc    { font: 800 ${accFontSize}px 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #f0d77b; letter-spacing: 2px; }
        .hlbl   { font: 700 19px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .holder { font: 800 ${holderFontSize}px 'Noto Sans Thai', 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #ffffff; }
        .meta   { font: 700 23px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #44d895; }
      </style>

      <!-- ฉากไล่เฉดด้านซ้าย + กรอบทองหรู -->
      <rect x="0" y="0" width="900" height="${H}" fill="url(#pinDarkLeft)"/>
      <rect x="28" y="26" width="${W - 56}" height="${H - 52}" rx="26" fill="none" stroke="#d4af37" stroke-opacity="0.45" stroke-width="2"/>

      <!-- Pill สถานะด้านบน -->
      <rect x="64" y="58" width="430" height="46" rx="23" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="2"/>
      <text x="279" y="88" text-anchor="middle" class="pill">ACCOUNT PINNED · บัญชีรับเงินวันนี้</text>

      <!-- แถวโลโก้ + ชื่อธนาคาร -->
      <text x="${bankTextX}" y="198" class="btitle">${escXml(bankTitle)}</text>
      <text x="${bankTextX}" y="238" class="bsub">โอนเข้าบัญชีนี้เท่านั้น · ตรวจสอบชื่อก่อนโอน</text>

      <!-- กล่องตัวเลขบัญชีขนาดยักษ์ (HERO ACCOUNT BOX) -->
      <rect x="64" y="286" width="768" height="216" rx="24" fill="url(#acctBoxGrad)" stroke="${accent}" stroke-width="3"/>
      <rect x="64" y="316" width="10" height="156" rx="5" fill="${accent}"/>
      <text x="98" y="334" class="albl">ACCOUNT NUMBER · เลขที่บัญชี</text>
      <g clip-path="url(#acctClip)">
        <text x="98" y="446" class="acc">${escXml(acctStr)}</text>
      </g>

      <!-- กล่องชื่อบัญชี + วงเงิน/เรท -->
      <rect x="64" y="524" width="768" height="176" rx="20" fill="#08162a" fill-opacity="0.92" stroke="#d4af37" stroke-opacity="0.55" stroke-width="2"/>
      <g clip-path="url(#holderClip)">
        <text x="96" y="564" class="hlbl">ACCOUNT NAME · ชื่อบัญชีผู้รับเงิน</text>
        <text x="96" y="622" class="holder">${escXml(holderStr)}</text>
        <text x="96" y="672" class="meta">${escXml(metaFooter)}</text>
      </g>
    </svg>
  `);
    const layers = [{ input: svgOverlay, left: 0, top: 0 }];
    const iconBuf = await loadBankIconBuffer(assetsDir, code, iconSize, accent);
    if (iconBuf) {
        layers.push({ input: iconBuf, left: iconX, top: iconY });
    }
    return sharp(baseTemplate)
        .resize(W, H, { fit: "cover" })
        .composite(layers)
        .png({ compressionLevel: 8 })
        .toBuffer();
}
export function getSummaryBannerPath(assetsDir = DEFAULT_ASSETS_DIR) {
    return path.join(assetsDir, "summary-banner.png");
}
/**
 * เรนเดอร์การ์ดปักหมุดบัญชีสำเร็จเป็นคลิปแอนิเมชัน Cinema MP4 (ซ้อนตัวเลขบัญชี 92px + โลโก้ธนาคารจริงบน pin-<bank>.mp4)
 * หากเครื่องไม่มี ffmpeg จะ fallback คืนค่า PNG อัตโนมัติ
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import crypto from "node:crypto";
const execFileAsync = promisify(execFile);
const PIN_MP4_CACHE = new Map();
export async function renderPinnedAccountMp4(input) {
    const assetsDir = input.assetsDir || DEFAULT_ASSETS_DIR;
    const mediaDir = input.mediaDir || path.join(__dirname, "..", "..", "..", "media");
    const code = String(input.bankCode || "").trim().toUpperCase();
    const meta = BANK_META[code];
    const cacheKey = crypto
        .createHash("sha1")
        .update(JSON.stringify({
        v: "pinCinema1",
        code,
        account: input.account,
        holder: input.holder,
        limitThb: input.limitThb,
        rate: input.rate,
    }))
        .digest("hex")
        .slice(0, 16);
    const cached = PIN_MP4_CACHE.get(cacheKey);
    if (cached) {
        return { buffer: cached, format: "mp4", cacheKey };
    }
    const bankClips = {
        KBANK: "pin-kbank.mp4",
        SCB: "pin-scb.mp4",
        BBL: "pin-bbl.mp4",
        KTB: "pin-ktb.mp4",
        BAY: "pin-bay.mp4",
    };
    const clipName = bankClips[code] || "pin-pinned.mp4";
    const srcVideo = fs.existsSync(path.join(mediaDir, clipName))
        ? path.join(mediaDir, clipName)
        : path.join(mediaDir, "pin.mp4");
    if (!fs.existsSync(srcVideo)) {
        const png = await renderPinnedAccountCard(input);
        return { buffer: png, format: "png", cacheKey };
    }
    // สร้าง Overlay 960x540 (ขนาดตรงกับคลิป Cinema MP4)
    const W = 960;
    const H = 540;
    const cleanBankTh = input.bankNameTh
        ? String(input.bankNameTh).startsWith("ธนาคาร") || code === "PROMPTPAY" || code === "TRUEMONEY" || code === "BAAC"
            ? String(input.bankNameTh)
            : meta?.th || `ธนาคาร${input.bankNameTh}`
        : meta?.th || "";
    const bankTitle = cleanBankTh ? `${cleanBankTh} (${code || "BANK"})` : code || "ธนาคารรับเงิน";
    const accent = meta?.color || "#3fe0ff";
    const acctStr = String(input.account || "-").trim();
    const holderStr = String(input.holder || "-").trim();
    const limitStr = fmtThb(input.limitThb);
    const metaBadges = [];
    if (limitStr)
        metaBadges.push(`วงเงิน ฿${limitStr}`);
    if (input.rate && Number.isFinite(Number(input.rate))) {
        metaBadges.push(`เรท ${Number(input.rate).toFixed(2)}`);
    }
    const metaFooter = metaBadges.length > 0 ? metaBadges.join("  ·  ") : "CE VAULT · SECURE LEDGER";
    const accLen = acctStr.length;
    const accFontSize = accLen > 16 ? 48 : accLen > 13 ? 56 : 66;
    const holderFontSize = holderStr.length > 28 ? 24 : 30;
    const iconSize = 76;
    const iconX = 48;
    const iconY = 104;
    const bankTextX = iconX + iconSize + 18;
    const svg960 = Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="pinMp4Left" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#050e1d" stop-opacity="0.94"/>
          <stop offset="76%" stop-color="#061224" stop-opacity="0.88"/>
          <stop offset="100%" stop-color="#061224" stop-opacity="0"/>
        </linearGradient>
        <clipPath id="accClip960">
          <rect x="44" y="200" width="545" height="152" rx="18"/>
        </clipPath>
        <clipPath id="hldClip960">
          <rect x="44" y="368" width="545" height="126" rx="16"/>
        </clipPath>
      </defs>
      <style>
        .pill   { font: 800 14px 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: ${accent}; }
        .btitle { font: 800 27px 'Noto Sans Thai', 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #f4f7fa; }
        .bsub   { font: 700 16px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: ${accent}; }
        .albl   { font: 700 14px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; letter-spacing: 0.8px; }
        .acc    { font: 800 ${accFontSize}px 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #f0d77b; letter-spacing: 1.5px; }
        .hlbl   { font: 700 14px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #9fb4cc; }
        .holder { font: 800 ${holderFontSize}px 'Noto Sans Thai', 'Noto Sans', 'DejaVu Sans', sans-serif; fill: #ffffff; }
        .meta   { font: 700 17px 'Noto Sans Thai', 'DejaVu Sans', sans-serif; fill: #44d895; }
      </style>

      <rect x="0" y="0" width="640" height="${H}" fill="url(#pinMp4Left)"/>
      <rect x="44" y="38" width="315" height="34" rx="17" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="1.8"/>
      <text x="201" y="60" text-anchor="middle" class="pill">ACCOUNT PINNED · บัญชีรับเงินวันนี้</text>

      <text x="${bankTextX}" y="138" class="btitle">${escXml(bankTitle)}</text>
      <text x="${bankTextX}" y="166" class="bsub">โอนเข้าบัญชีนี้เท่านั้น · ตรวจสอบชื่อก่อนโอน</text>

      <rect x="44" y="198" width="552" height="154" rx="18" fill="#08162a" fill-opacity="0.95" stroke="${accent}" stroke-width="2.5"/>
      <rect x="44" y="220" width="8" height="110" rx="4" fill="${accent}"/>
      <text x="68" y="232" class="albl">ACCOUNT NUMBER · เลขที่บัญชี</text>
      <g clip-path="url(#accClip960)">
        <text x="68" y="316" class="acc">${escXml(acctStr)}</text>
      </g>

      <rect x="44" y="368" width="552" height="126" rx="16" fill="#08162a" fill-opacity="0.92" stroke="#d4af37" stroke-opacity="0.55" stroke-width="1.8"/>
      <g clip-path="url(#hldClip960)">
        <text x="68" y="398" class="hlbl">ACCOUNT NAME · ชื่อบัญชีผู้รับเงิน</text>
        <text x="68" y="440" class="holder">${escXml(holderStr)}</text>
        <text x="68" y="476" class="meta">${escXml(metaFooter)}</text>
      </g>
    </svg>
  `);
    const tmpId = `${cacheKey}_${Date.now()}`;
    const tmpOv = path.join(os.tmpdir(), `pin_ov_${tmpId}.png`);
    const tmpOut = path.join(os.tmpdir(), `pin_live_${tmpId}.mp4`);
    try {
        const layers = [{ input: svg960, left: 0, top: 0 }];
        const iconBuf = await loadBankIconBuffer(assetsDir, code, iconSize, accent);
        if (iconBuf) {
            layers.push({ input: iconBuf, left: iconX, top: iconY });
        }
        const ovBuf = await sharp({
            create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
        })
            .composite(layers)
            .png()
            .toBuffer();
        await fs.promises.writeFile(tmpOv, ovBuf);
        await execFileAsync(process.env.FFMPEG_PATH || "ffmpeg", [
            "-y", "-i", srcVideo, "-i", tmpOv,
            "-filter_complex", "[0:v][1:v]overlay=0:0",
            "-an", "-c:v", "libx264", "-preset", "ultrafast",
            "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmpOut,
        ], { timeout: 12000 });
        const mp4Buf = await fs.promises.readFile(tmpOut);
        if (PIN_MP4_CACHE.size >= 40) {
            const oldest = PIN_MP4_CACHE.keys().next().value;
            if (oldest)
                PIN_MP4_CACHE.delete(oldest);
        }
        PIN_MP4_CACHE.set(cacheKey, mp4Buf);
        return { buffer: mp4Buf, format: "mp4", cacheKey };
    }
    catch {
        const png = await renderPinnedAccountCard(input);
        return { buffer: png, format: "png", cacheKey };
    }
    finally {
        fs.promises.unlink(tmpOv).catch(() => { });
        fs.promises.unlink(tmpOut).catch(() => { });
    }
}
