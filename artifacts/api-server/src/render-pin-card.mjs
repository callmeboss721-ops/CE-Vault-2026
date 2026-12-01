/**
 * CE VAULT · Dynamic PIN Card Image Renderer (v2.3 — Node ESM Runtime)
 * สร้างภาพปักหมุดบัญชีสำเร็จพร้อมไอคอนธนาคารจริง + เลขบัญชี + ชื่อบัญชี + วงเงินแบบเรียลไทม์
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ASSETS_DIR = path.join(__dirname, '..', 'assets');
const PUBLIC_BANKS_DIR = path.join(__dirname, '..', '..', 'ce-vault', 'public', 'banks');

// Ensure librsvg inside sharp always finds bundled Noto Sans Thai + Noto Sans even on minimal containers (e.g. Render)
function ensureFontConfig() {
  try {
    const fontsDir = path.join(DEFAULT_ASSETS_DIR, 'fonts');
    if (!fs.existsSync(fontsDir)) return;
    const confPath = path.join(os.tmpdir(), 'ce-vault-fonts.conf');
    const cacheDir = path.join(os.tmpdir(), 'ce-vault-fontcache');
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
    if (!fs.existsSync(confPath) || fs.readFileSync(confPath, 'utf8') !== xml) {
      fs.writeFileSync(confPath, xml, 'utf8');
    }
    if (!process.env.FONTCONFIG_FILE) {
      process.env.FONTCONFIG_FILE = confPath;
    }
  } catch {
    /* ignore */
  }
}

ensureFontConfig();

const sharpMod = await import('sharp');
const sharp = sharpMod.default || sharpMod;

const BANK_META = {
  KBANK: { th: 'ธนาคารกสิกรไทย', color: '#44d895', file: 'kbank.png' },
  SCB: { th: 'ธนาคารไทยพาณิชย์', color: '#c084fc', file: 'scb.png' },
  BBL: { th: 'ธนาคารกรุงเทพ', color: '#60a5fa', file: 'bbl.png' },
  KTB: { th: 'ธนาคารกรุงไทย', color: '#3fe0ff', file: 'ktb.png' },
  BAY: { th: 'ธนาคารกรุงศรีอยุธยา', color: '#f0d77b', file: 'bay.png' },
  TTB: { th: 'ธนาคารทหารไทยธนชาต', color: '#60a5fa', fallbackPublic: 'TTB.png' },
  GSB: { th: 'ธนาคารออมสิน', color: '#f472b6', fallbackPublic: 'GSB.png' },
  KKP: { th: 'ธนาคารเกียรตินาคินภัทร', color: '#a78bfa', fallbackPublic: 'KKP.png' },
  CIMB: { th: 'ธนาคารซีไอเอ็มบี ไทย', color: '#f87171', fallbackPublic: 'CIMB.png' },
  UOB: { th: 'ธนาคารยูโอบี', color: '#60a5fa', fallbackPublic: 'UOB.png' },
  TISCO: { th: 'ธนาคารทิสโก้', color: '#38bdf8', fallbackPublic: 'TISCO.png' },
  LH: { th: 'ธนาคารแลนด์ แอนด์ เฮ้าส์', color: '#fbbf24', fallbackPublic: 'LHB.png' },
  LHB: { th: 'ธนาคารแลนด์ แอนด์ เฮ้าส์', color: '#fbbf24', fallbackPublic: 'LHB.png' },
  BAAC: { th: 'ธ.ก.ส.', color: '#4ade80', fallbackPublic: 'BAAC.png' },
  PROMPTPAY: { th: 'พร้อมเพย์', color: '#3fe0ff', fallbackPublic: 'PromptPay.png' },
  TRUEMONEY: { th: 'ทรูมันนี่ วอลเล็ท', color: '#fb923c', fallbackPublic: 'TrueMoney.png' },
};

function escXml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtThb(n) {
  if (!n || !Number.isFinite(Number(n))) return '';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

async function loadBankIconBuffer(assetsDir, code, iconSize, accent) {
  const meta = BANK_META[code];
  if (meta?.file) {
    const iconPath = path.join(assetsDir, 'banks', meta.file);
    if (fs.existsSync(iconPath)) {
      return sharp(iconPath).resize(iconSize, iconSize).png().toBuffer();
    }
  }
  const pubFile = meta?.fallbackPublic || `${code}.png`;
  const pubPath = path.join(PUBLIC_BANKS_DIR, pubFile);
  if (fs.existsSync(pubPath)) {
    const inner = iconSize - 12;
    const circleMask = Buffer.from(
      `<svg width="${inner}" height="${inner}" xmlns="http://www.w3.org/2000/svg"><circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}" fill="#fff"/></svg>`
    );
    const roundedLogo = await sharp(pubPath)
      .resize(inner, inner, { fit: 'cover' })
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toBuffer();
    const ringSvg = Buffer.from(
      `<svg width="${iconSize}" height="${iconSize}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${iconSize / 2}" cy="${iconSize / 2}" r="${iconSize / 2 - 2}" fill="#0a1628" stroke="${accent}" stroke-width="3.5"/>
      </svg>`
    );
    return sharp(ringSvg)
      .composite([{ input: roundedLogo, left: 6, top: 6 }])
      .png()
      .toBuffer();
  }
  return null;
}

/**
 * เรนเดอร์การ์ดปักหมุดบัญชีสำเร็จเป็น PNG Buffer (1376x768)
 * พร้อมส่งเข้า Telegram ด้วย sendPhoto + pinChatMessage ได้ทันที
 */
export async function renderPinnedAccountCard(input) {
  const assetsDir = input.assetsDir || DEFAULT_ASSETS_DIR;
  const code = String(input.bankCode || '').trim().toUpperCase();
  const meta = BANK_META[code];

  const cleanBankTh = input.bankNameTh
    ? String(input.bankNameTh).startsWith('ธนาคาร') || code === 'PROMPTPAY' || code === 'TRUEMONEY' || code === 'BAAC'
      ? String(input.bankNameTh)
      : meta?.th || `ธนาคาร${input.bankNameTh}`
    : meta?.th || '';

  const bankTitle = cleanBankTh
    ? `${cleanBankTh} (${code || 'BANK'})`
    : code || 'ธนาคารรับเงิน';

  const accent = meta?.color || '#3fe0ff';
  const limitStr = fmtThb(input.limitThb);
  const metaParts = [escXml(input.holder)];
  if (limitStr) metaParts.push(`วงเงิน ฿${limitStr}`);
  if (input.rate && Number.isFinite(Number(input.rate))) {
    metaParts.push(`เรท ${Number(input.rate).toFixed(2)}`);
  }
  const subLine = metaParts.join('  ·  ');

  // พิกัดกล่องแก้วด้านซ้ายล่างบนภาพ pin-template.png (1376x768)
  const cardX = 104;
  const cardY = 470;
  const cardH = 195;
  const iconSize = 120;
  const iconX = cardX + 28;
  const iconY = cardY + Math.round((cardH - iconSize) / 2);
  const textX = iconX + iconSize + 24;
  const maxTextW = 416; // Keeps long text safely inside the glass card box!

  const subFontSize = subLine.length > 38 ? 19 : 22;
  const accFontSize = String(input.account || '').length > 15 ? 32 : 38;

  const svgOverlay = Buffer.from(`
    <svg width="1376" height="768" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id="cardTextClip">
          <rect x="${textX - 4}" y="${cardY + 8}" width="${maxTextW + 12}" height="${cardH - 16}" />
        </clipPath>
      </defs>
      <style>
        .bank { font: 700 25px 'Noto Sans Thai', 'Noto Sans', 'Sarabun', 'DejaVu Sans', sans-serif; fill: ${accent}; }
        .acc  { font: 800 ${accFontSize}px 'Noto Sans', 'Space Grotesk', 'DejaVu Sans', 'Noto Sans Thai', sans-serif; fill: #f4f7fa; letter-spacing: 1px; }
        .sub  { font: 600 ${subFontSize}px 'Noto Sans Thai', 'Noto Sans', 'Sarabun', 'DejaVu Sans', sans-serif; fill: #f0d77b; }
      </style>
      <g clip-path="url(#cardTextClip)">
        <text x="${textX}" y="${cardY + 56}" class="bank">${escXml(bankTitle)}</text>
        <text x="${textX}" y="${cardY + 108}" class="acc">${escXml(input.account)}</text>
        <text x="${textX}" y="${cardY + 154}" class="sub">${subLine}</text>
      </g>
    </svg>
  `);

  const layers = [];
  const iconBuf = await loadBankIconBuffer(assetsDir, code, iconSize, accent);
  if (iconBuf) {
    layers.push({ input: iconBuf, left: iconX, top: iconY });
  }
  layers.push({ input: svgOverlay, left: 0, top: 0 });

  const templatePath = path.join(assetsDir, 'pin-template.png');
  return sharp(templatePath).composite(layers).png({ compressionLevel: 8 }).toBuffer();
}

export function getSummaryBannerPath(assetsDir = DEFAULT_ASSETS_DIR) {
  return path.join(assetsDir, 'summary-banner.png');
}
