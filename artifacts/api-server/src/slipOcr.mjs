import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THAI_BANKS, formatThaiSlipDateTime } from './smartPin.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(__dirname, 'ocr_runner.py');
const VENV_PY = path.resolve(__dirname, '..', '..', '..', '.venv', 'bin', 'python3');
const PYTHON_BIN = fs.existsSync(VENV_PY) ? VENV_PY : 'python3';

const THAI_MONTHS = {
  'ม.ค.': 1, 'มกราคม': 1, 'ก.พ.': 2, 'กุมภาพันธ์': 2, 'มี.ค.': 3, 'มีนาคม': 3,
  'เม.ย.': 4, 'เมษายน': 4, 'พ.ค.': 5, 'พฤษภาคม': 5, 'มิ.ย.': 6, 'มิถุนายน': 6,
  'ก.ค.': 7, 'กรกฎาคม': 7, 'ส.ค.': 8, 'สิงหาคม': 8, 'ก.ย.': 9, 'กันยายน': 9,
  'ต.ค.': 10, 'ตุลาคม': 10, 'พ.ย.': 11, 'พฤศจิกายน': 11, 'ธ.ค.': 12, 'ธันวาคม': 12,
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function runOpenThaiOcrBuffer(buffer, ext = '.jpg') {
  return new Promise((resolve) => {
    const tmpFile = path.join(os.tmpdir(), `ce-slip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`);
    try {
      fs.writeFileSync(tmpFile, buffer);
    } catch (err) {
      return resolve({ ok: false, error: 'write_failed', message: String(err) });
    }
    execFile('python3', [RUNNER, tmpFile], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      try { fs.unlinkSync(tmpFile); } catch {}
      const raw = String(stdout || '').trim();
      if (raw) {
        try {
          return resolve(JSON.parse(raw));
        } catch {}
      }
      resolve({
        ok: false,
        error: 'ocr_exec_failed',
        message: String(stderr || err?.message || 'OpenThai OCR execution failed').slice(0, 300),
      });
    });
  });
}

export function parseThaiSlipText(rawText, confidence = 0, fallbackBank = '') {
  const text = String(rawText || '');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // 1. Amount (THB)
  let thb = 0;
  const amtPatterns = [
    /(?:จำนวนเงิน|จำนวน|ยอดเงิน|ยอดโอน|amount)\s*[:：]?\s*[฿]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i,
    /(\d{1,3}(?:,\d{3})*\.\d{2})\s*(?:บาท|thb|฿)/i,
    /[฿]\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/,
    /\b(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})\b/,
  ];
  for (const re of amtPatterns) {
    const m = text.match(re);
    if (m) {
      const val = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0 && val < 100_000_000) {
        thb = Number(val.toFixed(2));
        break;
      }
    }
  }

  // 2. Bank (longest alias first; prefer recipient bank if multiple)
  let bank = '';
  const allAliases = THAI_BANKS.flatMap((b) => b.aliases.map((alias) => ({ bank: b, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);
  for (const { bank: b, alias } of allAliases) {
    const isAscii = /^[a-z0-9.-]+$/i.test(alias);
    const esc = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = isAscii ? new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, 'i') : new RegExp(esc, 'i');
    if (re.test(text)) {
      bank = b.code;
      break;
    }
  }
  if (!bank) bank = fallbackBank || 'KBANK';

  // 3. Account number (masked like xxx-x-x1670-x or full 10 digits)
  let account = '';
  const acctRe = /(?:[xX•*]{2,}[-\s]?[xX•*\d-]{3,14}\d|\b\d{3}-\d-\d{5}-\d\b|\b\d{10,12}\b)/;
  const acctMatch = text.match(acctRe);
  if (acctMatch) account = acctMatch[0].trim();

  // 4. Sender / name
  let sender = '';
  for (const line of lines) {
    const nm = line.match(/(?:นาย|นางสาว|นาง|น\.ส\.|บจก\.|บริษัท|Mr\.|Mrs\.|Ms\.)\s*[^\d\n]{2,40}/i);
    if (nm) {
      sender = nm[0].trim();
      break;
    }
  }
  if (!sender) sender = 'ลูกค้า (OCR)';

  // 5. Slip Date/Time -> normalize to DD/MM/YYYY HH:mm (Buddhist Era)
  let slipDate = '';
  const timeMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  const hhmm = timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : formatThaiSlipDateTime().split(' ')[1];

  const thaiDateMatch = text.match(/(\d{1,2})\s*(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[.,]?\s*(\d{2,4})/i);
  const slashDateMatch = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);

  const normalizeYearBE = (yRaw) => {
    let y = Number(yRaw);
    if (y < 100) y = y >= 50 ? 2500 + y : 2000 + y + 543;
    else if (y < 2400) y += 543;
    return y;
  };

  if (thaiDateMatch) {
    const dd = thaiDateMatch[1].padStart(2, '0');
    const mmNum = THAI_MONTHS[thaiDateMatch[2]] || THAI_MONTHS[thaiDateMatch[2].toLowerCase()] || 1;
    const yyyy = normalizeYearBE(thaiDateMatch[3]);
    slipDate = `${dd}/${String(mmNum).padStart(2, '0')}/${yyyy} ${hhmm}`;
  } else if (slashDateMatch) {
    const dd = slashDateMatch[1].padStart(2, '0');
    const mm = slashDateMatch[2].padStart(2, '0');
    const yyyy = normalizeYearBE(slashDateMatch[3]);
    slipDate = `${dd}/${mm}/${yyyy} ${hhmm}`;
  } else {
    slipDate = formatThaiSlipDateTime();
  }

  return {
    thb,
    bank,
    account,
    sender,
    slipDate,
    confidence: Number(confidence) || 0,
  };
}
