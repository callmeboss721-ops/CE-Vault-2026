import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { THAI_BANKS, formatThaiSlipDateTime } from './smartPin.mjs';

sharp.cache(false);
sharp.concurrency(1);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(__dirname, 'ocr_runner.py');
const DAEMON = path.join(__dirname, 'ocr_daemon.py');
const FX_RUNNER = path.join(__dirname, 'render_scan_fx.py');
const VENV_PY = path.resolve(__dirname, '..', '..', '..', '.venv', 'bin', 'python3');
const PYTHON_BIN = fs.existsSync(VENV_PY) ? VENV_PY : 'python3';
const FAST_TMP_DIR = (() => {
  try {
    if (fs.existsSync('/dev/shm')) {
      fs.accessSync('/dev/shm', fs.constants.W_OK);
      return '/dev/shm';
    }
  } catch {}
  return os.tmpdir();
})();

// Global single-flight queue for CPU/RAM-heavy child processes (Python OCR / FX)
// Prevents 2+ concurrent slips from exceeding Render's 512Mi cgroup RAM limit.
let heavyTaskChain = Promise.resolve();
export function runHeavyTaskSerial(fn) {
  const next = heavyTaskChain.then(fn, fn);
  heavyTaskChain = next.catch(() => {});
  return next;
}

// Persistent Warm OCR Daemon Controller (~5x faster slip OCR, zero cold-start)
let daemonProc = null;
let daemonReadyPromise = null;
let daemonPending = null;
let daemonReqSeq = 0;

function killOcrDaemon() {
  const p = daemonProc;
  daemonProc = null;
  daemonReadyPromise = null;
  if (daemonPending) {
    const pend = daemonPending;
    daemonPending = null;
    pend.resolve(null);
  }
  if (p && !p.killed) {
    try { p.kill('SIGTERM'); } catch {}
  }
}

process.once('exit', () => {
  if (daemonProc && !daemonProc.killed) {
    try { daemonProc.kill('SIGTERM'); } catch {}
  }
});

function ensureOcrDaemon() {
  if (process.env.CE_DISABLE_OCR_DAEMON === '1' || !fs.existsSync(DAEMON)) {
    return Promise.resolve(false);
  }
  if (daemonProc && !daemonProc.killed && daemonReadyPromise) {
    return daemonReadyPromise;
  }
  daemonReadyPromise = new Promise((resolve) => {
    let settledReady = false;
    const child = spawn(PYTHON_BIN, [DAEMON], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, CE_OCR_THREADS: '1', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
    });
    child.unref();
    if (child.stdin?.unref) child.stdin.unref();
    daemonProc = child;

    const readyTimer = setTimeout(() => {
      if (!settledReady) {
        settledReady = true;
        killOcrDaemon();
        resolve(false);
      }
    }, 20000);
    if (readyTimer.unref) readyTimer.unref();

    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!settledReady && Object.prototype.hasOwnProperty.call(msg, 'ready')) {
        settledReady = true;
        clearTimeout(readyTimer);
        if (!msg.ready) {
          killOcrDaemon();
          resolve(false);
        } else {
          if (child.stdout?.unref) child.stdout.unref();
          resolve(true);
        }
        return;
      }
      if (daemonPending && msg.id === daemonPending.id) {
        const cur = daemonPending;
        daemonPending = null;
        clearTimeout(cur.timer);
        if (msg.recycle) {
          daemonProc = null;
          daemonReadyPromise = null;
        }
        cur.resolve(msg);
      }
    });

    const onExit = () => {
      clearTimeout(readyTimer);
      if (daemonProc === child) {
        daemonProc = null;
        daemonReadyPromise = null;
      }
      if (!settledReady) {
        settledReady = true;
        resolve(false);
      }
      if (daemonPending) {
        const cur = daemonPending;
        daemonPending = null;
        clearTimeout(cur.timer);
        cur.resolve(null);
      }
    };
    child.once('exit', onExit);
    child.once('error', onExit);
  });
  return daemonReadyPromise;
}

export function warmupOcrEngine() {
  if (process.env.CE_DISABLE_OCR_WARMUP === '1') return Promise.resolve(false);
  return runHeavyTaskSerial(() => ensureOcrDaemon());
}

async function queryOcrDaemon(tmpFile) {
  const ready = await ensureOcrDaemon();
  if (!ready || !daemonProc || daemonProc.killed) return null;
  // Ref stdout briefly while awaiting the active request so Node never exits mid-OCR
  if (daemonProc.stdout?.ref) daemonProc.stdout.ref();
  try {
    return await new Promise((resolve) => {
      const id = ++daemonReqSeq;
      const timer = setTimeout(() => {
        if (daemonPending?.id === id) {
          daemonPending = null;
          killOcrDaemon();
          resolve(null);
        }
      }, 22000);
      daemonPending = { id, timer, resolve };
      try {
        daemonProc.stdin.write(`${JSON.stringify({ id, path: tmpFile })}\n`);
      } catch {
        clearTimeout(timer);
        daemonPending = null;
        killOcrDaemon();
        resolve(null);
      }
    });
  } finally {
    if (daemonProc?.stdout?.unref) daemonProc.stdout.unref();
  }
}

export function renderDynamicScanMp4({ slipBuffer, ext = '.jpg', thb = 0, rate = 34, usdt = 0, bank = 'BANK', kind = 'ok' } = {}) {
  return runHeavyTaskSerial(
    () =>
      new Promise((resolve) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const tmpSlip = slipBuffer ? path.join(FAST_TMP_DIR, `ce-fx-slip-${id}${ext}`) : '-';
        const outMp4 = path.join(FAST_TMP_DIR, `ce-fx-out-${id}.mp4`);
        try {
          if (slipBuffer) fs.writeFileSync(tmpSlip, slipBuffer);
        } catch {
          return resolve(null);
        }
        execFile(
          PYTHON_BIN,
          [FX_RUNNER, tmpSlip, String(thb), String(rate), String(usdt), String(bank || 'BANK'), String(kind), outMp4],
          { timeout: 25000 },
          (err) => {
            if (slipBuffer) {
              try { fs.unlinkSync(tmpSlip); } catch {}
            }
            if (err || !fs.existsSync(outMp4)) return resolve(null);
            resolve(outMp4);
          }
        );
      })
  );
}

const THAI_MONTHS = {
  'ม.ค.': 1, 'มกราคม': 1, 'ก.พ.': 2, 'กุมภาพันธ์': 2, 'มี.ค.': 3, 'มีนาคม': 3,
  'เม.ย.': 4, 'เมษายน': 4, 'พ.ค.': 5, 'พฤษภาคม': 5, 'มิ.ย.': 6, 'มิถุนายน': 6,
  'ก.ค.': 7, 'กรกฎาคม': 7, 'ส.ค.': 8, 'สิงหาคม': 8, 'ก.ย.': 9, 'กันยายน': 9,
  'ต.ค.': 10, 'ตุลาคม': 10, 'พ.ย.': 11, 'พฤศจิกายน': 11, 'ธ.ค.': 12, 'ธันวาคม': 12,
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function runOpenThaiOcrBuffer(buffer, ext = '.jpg') {
  return runHeavyTaskSerial(async () => {
    let ocrBuf = buffer;
    let ocrExt = ext || '.jpg';
    try {
      const meta = await sharp(buffer).metadata();
      if ((meta.width && meta.width > 1120) || (meta.height && meta.height > 1480) || buffer.length > 550 * 1024) {
        ocrBuf = await sharp(buffer)
          .resize({ width: 1080, height: 1440, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 86 })
          .toBuffer();
        ocrExt = '.jpg';
      }
    } catch {
      ocrBuf = buffer;
    }

    const tmpFile = path.join(FAST_TMP_DIR, `ce-slip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ocrExt}`);
    try {
      fs.writeFileSync(tmpFile, ocrBuf);
    } catch (err) {
      return { ok: false, error: 'write_failed', message: String(err) };
    }

    try {
      const warmRes = await queryOcrDaemon(tmpFile);
      if (warmRes && warmRes.ok) {
        return warmRes;
      }

      // Fallback to one-shot runner if daemon was unavailable
      return await new Promise((resolve) => {
        execFile(
          PYTHON_BIN,
          [RUNNER, tmpFile],
          {
            timeout: 30000,
            maxBuffer: 4 * 1024 * 1024,
            env: { ...process.env, CE_OCR_THREADS: '1', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
          },
          (err, stdout, stderr) => {
            const raw = String(stdout || '').trim();
            if (raw) {
              try {
                return resolve(JSON.parse(raw));
              } catch {}
            }
            resolve({
              ok: false,
              error: 'ocr_exec_failed',
              message: String(stderr || err?.message || 'OCR execution failed').slice(0, 300),
            });
          }
        );
      });
    } finally {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  });
}

// Fix common OCR digit confusions inside numeric/time tokens (e.g. "900.O0" -> "900.00", "O0:31" -> "00:31")
function fixOcrDigits(s) {
  return String(s || '')
    .replace(/(?<=\d)[oO](?=[\d.:])/g, '0')
    .replace(/(?<=[\d.:])[oO](?=\d|\b)/g, '0')
    .replace(/\b[oO](?=\d[:.])/g, '0');
}

function findBankInLine(line) {
  const expanded = String(line || '').replace(/true\s*money/gi, 'truemoney');
  const allAliases = THAI_BANKS.flatMap((b) => b.aliases.map((alias) => ({ bank: b, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);
  for (const { bank: b, alias } of allAliases) {
    const isAscii = /^[a-z0-9.-]+$/i.test(alias);
    const esc = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = isAscii ? new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, 'i') : new RegExp(esc, 'i');
    if (re.test(expanded)) return b.code;
  }
  return '';
}

export function parseThaiSlipText(rawText, confidence = 0, fallbackBank = '') {
  const cleanedText = fixOcrDigits(rawText);
  const lines = cleanedText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // 1. Amount (THB) — handle multi-line label ("จำนวนเงิน\n8 900.00"), misread ฿ as 8/%/B, and "+7,950.00"
  let thb = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/(?:จำนวนเงิน|ยอดเงิน|ยอดโอน|รับโอนเงิน|amount)/i.test(lines[i])) {
      const window = `${lines[i]} ${lines[i + 1] || ''}`;
      // Strip leading misread ฿ symbol ("8 900.00" or "% 900.00") before decimal amount
      const m = window.match(/(?:[฿%8B]\s+)?([+]?\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})/);
      if (m) {
        const val = Number(m[1].replace(/[+,]/g, ''));
        if (val > 0 && val < 100_000_000) {
          thb = Number(val.toFixed(2));
          break;
        }
      }
    }
  }
  if (!thb) {
    // Fallback: pick largest positive decimal XX.XX that isn't preceded by "ค่าธรรมเนียม" or "-"
    let best = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/ค่าธรรมเนียม|fee/i.test(lines[i]) || (i > 0 && /^ค่าธรรมเนียม$/i.test(lines[i - 1]))) continue;
      const matches = [...lines[i].matchAll(/(?<![-\d])(?:[฿%8B]\s+)?([+]?\d{1,3}(?:,\d{3})*\.\d{2}|\d{2,8}\.\d{2})\b/g)];
      for (const m of matches) {
        const val = Number(m[1].replace(/[+,]/g, ''));
        if (val > best && val < 100_000_000) best = val;
      }
    }
    thb = Number(best.toFixed(2));
  }

  // 2. Bank & Account — scan top-to-bottom; the LAST bank/account on a Thai slip is the recipient (destination) account!
  const bankHits = [];
  for (let i = 0; i < lines.length; i++) {
    const code = findBankInLine(lines[i]);
    if (code) bankHits.push({ code, idx: i });
  }
  // Prefer destination bank (last non-wallet bank if multiple, else last detected, else fallback)
  let bank = '';
  if (bankHits.length >= 2) {
    bank = bankHits[bankHits.length - 1].code;
  } else if (bankHits.length === 1) {
    bank = bankHits[0].code;
  } else {
    bank = fallbackBank || 'KBANK';
  }

  // Account: exclude 08x/09x/06x masked mobile wallet numbers AND ref/transaction ID lines
  const REF_LINE_RE = /เลขที่รายการ|เลขที่อ้างอิง|รหัสอ้างอิง|หมายเลขอ้างอิง|ref\.?|transaction\s*id|biller/i;
  const acctCandidates = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (REF_LINE_RE.test(line)) continue;
    if (i > 0 && /^(?:เลขที่รายการ|เลขที่อ้างอิง|รหัสอ้างอิง|หมายเลขอ้างอิง)$/i.test(lines[i - 1])) continue;
    // Prefer masked/dashed bank accounts (xxx-x-xx123-x, 123-4-56789-0) or clean 10-digit account numbers
    const m = line.match(/(?:[xX•*]{2,}[-\s]?[xX•*\d-]{3,14}[xX•*\d]|\b\d{3}-\d-\d{5}-\d\b|\b\d{10}\b)/);
    if (m) {
      const raw = m[0].trim();
      const isPhoneMask = /^0[689]\d[-xX•*]/.test(raw);
      const isMaskedOrDashed = /[xX•*-]/.test(raw);
      acctCandidates.push({ raw, isPhoneMask, isMaskedOrDashed });
    }
  }
  const nonPhoneAccts = acctCandidates.filter((a) => !a.isPhoneMask);
  const maskedAccts = nonPhoneAccts.filter((a) => a.isMaskedOrDashed);
  const chosenAcct = maskedAccts.length
    ? maskedAccts[maskedAccts.length - 1].raw
    : nonPhoneAccts.length
    ? nonPhoneAccts[nonPhoneAccts.length - 1].raw
    : acctCandidates.length
    ? acctCandidates[acctCandidates.length - 1].raw
    : '';

  // 3. Sender (first person/company name on the slip)
  let sender = '';
  for (const line of lines) {
    const nm = line.match(/(?:นาย|นางสาว|นาง|น\.ส\.|บจก\.|บริษัท|Mr\.|Mrs\.|Ms\.)\s*[^\d\n]{2,40}/i);
    if (nm) {
      sender = nm[0].trim();
      break;
    }
  }
  if (!sender) sender = 'ลูกค้า';

  // 4. Slip Date/Time -> normalize to DD/MM/YYYY HH:mm (Buddhist Era)
  // Guard against OCR missing space between 2-digit year and HH:mm (e.g. "28 พ.ย. 6902:17" -> "28 พ.ย. 69 02:17")
  const dateReadyText = cleanedText.replace(/(\b(?:25\d{2}|20\d{2}|6[5-9]|7[0-5]))([012]\d:[0-5]\d)/g, '$1 $2');
  let slipDate = '';
  const timeMatch = dateReadyText.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/);
  const hhmm = timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : formatThaiSlipDateTime().split(' ')[1];

  const thaiDateMatch = dateReadyText.match(/(\d{1,2})\s*(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[.,]?\s*(25\d{2}|20\d{2}|\d{2})\b/i);
  const slashDateMatch = dateReadyText.match(/\b(\d{1,2})[/-](\d{1,2})[/-](25\d{2}|20\d{2}|\d{2})\b/);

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
    account: chosenAcct,
    sender,
    slipDate,
    confidence: Number(confidence) || 0,
  };
}
