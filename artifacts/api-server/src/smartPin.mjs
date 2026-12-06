// Smart PIN Auto-Parser & CE Standard Message Formatter
import { formatPinCard, formatTxCard } from './ce-vault-messages.mjs';

export const THAI_BANKS = [
  { code: 'KBANK', lower: 'kbank', thai: 'กสิกร', fullThai: 'กสิกรไทย', aliases: ['กสิกรไทย', 'กสิกรไท', 'กสิกร', 'กสก', 'kbank', 'k-bank', 'kasikorn', 'kplus', 'k-plus'] },
  { code: 'BBL', lower: 'bbl', thai: 'กรุงเทพ', fullThai: 'ธนาคารกรุงเทพ', aliases: ['ธนาคารกรุงเทพ', 'แบงก์กรุงเทพ', 'บัวหลวง', 'กรุงเทพ', 'bbl', 'bangkokbank', 'bangkok', 'bualuang'] },
  { code: 'SCB', lower: 'scb', thai: 'ไทยพาณิชย์', fullThai: 'ไทยพาณิชย์', aliases: ['ไทยพาณิชย์', 'ไทยพาณิช', 'ไทยพานิชย์', 'ไทยพานิช', 'scbeasy', 'scb', 'siamcommercial'] },
  { code: 'KTB', lower: 'ktb', thai: 'กรุงไทย', fullThai: 'กรุงไทย', aliases: ['กรุงไทย', 'ktb', 'krungthainext', 'krungthai'] },
  { code: 'TTB', lower: 'ttb', thai: 'ทหารไทยธนชาต', fullThai: 'ทหารไทยธนชาต', aliases: ['ทหารไทยธนชาต', 'ทหารไทยธนชาติ', 'ทหารไทย', 'ธนชาต', 'ธนชาติ', 'ทีทีบี', 'ttb', 'tmb'] },
  { code: 'BAY', lower: 'bay', thai: 'กรุงศรี', fullThai: 'กรุงศรีอยุธยา', aliases: ['กรุงศรีอยุธยา', 'กรุงศรีฯ', 'กรุงศรี', 'bay', 'krungsri', 'kma'] },
  { code: 'GSB', lower: 'gsb', thai: 'ออมสิน', fullThai: 'ออมสิน', aliases: ['ออมสิน', 'gsb', 'mymo'] },
  { code: 'KKP', lower: 'kkp', thai: 'เกียรตินาคิน', fullThai: 'เกียรตินาคินภัทร', aliases: ['เกียรตินาคินภัทร', 'เกียรตินาคิน', 'ภัทร', 'kkp'] },
  { code: 'CIMB', lower: 'cimb', thai: 'ซีไอเอ็มบี', fullThai: 'ซีไอเอ็มบี ไทย', aliases: ['ซีไอเอ็มบี', 'ซีไอ็มบี', 'cimb'] },
  { code: 'UOB', lower: 'uob', thai: 'ยูโอบี', fullThai: 'ยูโอบี', aliases: ['ยูโอบี', 'uob', 'tmrw'] },
  { code: 'TISCO', lower: 'tisco', thai: 'ทิสโก้', fullThai: 'ทิสโก้', aliases: ['ทิสโก้', 'tisco'] },
  { code: 'LH', lower: 'lh', thai: 'แลนด์แอนด์เฮ้าส์', fullThai: 'แลนด์แอนด์เฮ้าส์', aliases: ['แลนด์แอนด์เฮ้าส์', 'แลนด์ แอนด์ เฮ้าส์', 'แอลเอช', 'lhb', 'lhbank', 'lh'] },
  { code: 'BAAC', lower: 'baac', thai: 'ธ.ก.ส.', fullThai: 'ธ.ก.ส.', aliases: ['ธ.ก.ส.', 'ธกส', 'baac'] },
  { code: 'PROMPTPAY', lower: 'promptpay', thai: 'พร้อมเพย์', fullThai: 'พร้อมเพย์', aliases: ['พร้อมเพย์', 'พร้อมเพ', 'promptpay', 'pp'] },
  { code: 'TRUEMONEY', lower: 'truemoney', thai: 'ทรูมันนี่', fullThai: 'ทรูมันนี่ วอลเล็ท', aliases: ['ทรูมันนี่ วอลเล็ท', 'ทรูมันนี่', 'ทรูวอลเล็ท', 'ทรูวอลเลท', 'truemoney', 'truewallet', 'tmn'] },
];

export function findBankMeta(codeOrText) {
  const s = String(codeOrText || '').trim().toLowerCase();
  if (!s) return null;
  for (const bank of THAI_BANKS) {
    if (bank.code.toLowerCase() === s || bank.lower === s) return bank;
    for (const alias of bank.aliases) {
      if (s === alias.toLowerCase()) return bank;
    }
  }
  return null;
}

function parseShorthandNumber(raw) {
  const cleaned = String(raw || '').replace(/,/g, '').trim().toLowerCase();
  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*(k|m|ล้าน|แสน|หมื่น)?$/i);
  if (!m) return NaN;
  const val = Number(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'k') return val * 1000;
  if (unit === 'm' || unit === 'ล้าน') return val * 1000000;
  if (unit === 'แสน') return val * 100000;
  if (unit === 'หมื่น') return val * 10000;
  return val;
}

export function buildPlainPinPreview({ thaiBank, code, account, holder, limitThb }) {
  const bankLabel = thaiBank ? `${thaiBank} (${code})` : code;
  const limText = Number(limitThb || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  return [
    `👤 ชื่อบัญชี: ${holder}`,
    `🏦 ธนาคาร: ${bankLabel}`,
    `💳 เลขบัญชี: ${account}`,
    `💰 วงเงินรับ: ${limText} THB`,
  ].join('\n');
}

export function parseSmartPinText(rawInput, fallbackLimit = 500000) {
  const original = String(rawInput || '').trim();
  if (!original) return null;

  let working = original
    .replace(/\r/g, '\n')
    .replace(/ธนาคาร\s*[:：]/gi, ' ')
    .replace(/เลขที่บัญชี\s*[:：]|เลขบัญชี\s*[:：]|บัญชี\s*[:：]|เลขที่\s*[:：]/gi, ' ')
    .replace(/ชื่อ-นามสกุล\s*[:：]|ชื่อ-สกุล\s*[:：]|ชื่อบัญชี\s*[:：]|ชื่อผู้รับ\s*[:：]|ชื่อ\s*[:：]/gi, ' ');

  // 1. Extract explicit limit (e.g. "วงเงิน 50000", "วงเงิน: 50,000฿", "limit 300k")
  let limitThb = null;
  const limitKeywordRe = /(?:วงเงินรับ|วงเงิน|ลิมิต|limit|max|รับได้)\s*[:：]?\s*(\d[\d,.]*(?:\s*(?:k|m|ล้าน|แสน|หมื่น))?)\s*(?:฿|บาท|thb)?/i;
  const limMatch = working.match(limitKeywordRe);
  if (limMatch) {
    const parsed = parseShorthandNumber(limMatch[1].replace(/\.(?=\d{3}(?:\D|$))/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      limitThb = Math.round(parsed);
      working = working.replace(limMatch[0], ' ');
    }
  }

  // Also support currency-suffixed limit like "50000฿" or "50,000 บาท" or "300k"
  if (limitThb === null) {
    const currencyRe = /(?<![\d-])(\d[\d,.]*\s*(?:k|m|ล้าน|แสน|หมื่น)|\d[\d,.]*\s*(?:฿|บาท|thb))(?![\w])/i;
    const curMatch = working.match(currencyRe);
    if (curMatch) {
      const numPart = curMatch[1].replace(/฿|บาท|thb/gi, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').trim();
      const parsed = parseShorthandNumber(numPart);
      if (Number.isFinite(parsed) && parsed > 0) {
        limitThb = Math.round(parsed);
        working = working.replace(curMatch[0], ' ');
      }
    }
  }

  // 2a. Extract contiguous or hyphenated Bank Account Number (9-15 digits)
  let account = '';
  const acctCandidates = [...working.matchAll(/(?<![\d,])(\d[\d-]{7,18}\d)(?![\d,])/g)];
  for (const m of acctCandidates) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 15) {
      account = m[1].trim();
      working = working.replace(m[0], ' ');
      break;
    }
  }

  // 2b. Support space/dot-grouped Thai account numbers (e.g. "066 1 42488 5" or "089 123 4567")
  if (!account) {
    const spacedCandidates = [...working.matchAll(/(?<![\d,])(\d{1,4}(?:[ .]\d{1,6}){2,4})(?![\d,])/g)];
    for (const m of spacedCandidates) {
      const groups = m[1].trim().split(/[ .]+/);
      const digits = groups.join('');
      if (groups.every((g) => g.length <= 6) && digits.length >= 9 && digits.length <= 15) {
        account = groups.join('-');
        working = working.replace(m[0], ' ');
        break;
      }
    }
  }

  // Require a real 9-15 digit account number so bank-only text never creates a broken PIN!
  if (!account) return null;

  // 3. If limit still not found, look for a remaining standalone number (e.g. 50000 or 500,000)
  if (limitThb === null) {
    const numMatch = working.match(/(?<![\d-])(\d{1,3}(?:,\d{3})+|\d{4,8})(?![\d-])/);
    if (numMatch) {
      const parsed = Number(numMatch[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed >= 1000) {
        limitThb = Math.round(parsed);
        working = working.replace(numMatch[0], ' ');
      }
    }
  }

  // 4. Detect Bank (longest alias first to avoid partial matches)
  let detectedBank = null;
  const allAliases = THAI_BANKS.flatMap((b) => b.aliases.map((alias) => ({ bank: b, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);

  for (const { bank, alias } of allAliases) {
    const isAscii = /^[a-z0-9.-]+$/i.test(alias);
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = isAscii ? new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i') : new RegExp(escaped, 'i');
    const match = working.match(re);
    if (match) {
      detectedBank = bank;
      // Remove all aliases of the detected bank (e.g. both "ไทยพาณิชย์" and "SCB")
      for (const a of [...bank.aliases].sort((x, y) => y.length - x.length)) {
        const ascii = /^[a-z0-9.-]+$/i.test(a);
        const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rm = ascii ? new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, 'gi') : new RegExp(esc, 'gi');
        working = working.replace(rm, ' ');
      }
      break;
    }
  }

  // 5. Remaining cleaned text is the account holder name
  const holder = working
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, ' ')
    .replace(/(?:ชื่อ-นามสกุล|ชื่อ-สกุล|ชื่อบัญชี|ชื่อผู้รับ|ชื่อ|เลขที่บัญชี|เลขบัญชี|บัญชี|ธนาคาร|วงเงินรับ|วงเงิน|สาขา)\s*[:：]?/gi, ' ')
    .replace(/[()\[\]•·฿:：|/\\]+/g, ' ')
    .replace(/(?:^|\s)[-–—]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const bank = detectedBank || { code: 'BANK', lower: 'bank', thai: 'ธนาคาร', fullThai: 'ธนาคาร' };
  const finalLimit = limitThb ?? fallbackLimit;
  const resolvedHolder = holder || 'ไม่ระบุชื่อบัญชี';

  return {
    code: bank.code,
    lowerCode: bank.lower,
    thaiBank: bank.thai,
    name: `${bank.thai} (${bank.code})`,
    account,
    holder: resolvedHolder,
    limitThb: finalLimit,
    plainPreview: buildPlainPinPreview({
      thaiBank: bank.thai,
      code: bank.code,
      account,
      holder: resolvedHolder,
      limitThb: finalLimit,
    }),
    formattedMessage: formatSmartPinCard({
      thaiBank: bank.thai,
      lowerCode: bank.lower,
      account,
      holder: resolvedHolder,
      limitThb: finalLimit,
    }),
  };
}

/**
 * แยกข้อมูลบัญชีรับเงินและเรทประจำห้องจากข้อความที่ปักหมุดอยู่ในห้อง Telegram (pinned_message)
 * รองรับทั้งการ์ดปักหมุดมาตรฐาน CE VAULT ("👤 ชื่อบัญชี: ...") และข้อความดิบที่แอดมินปักหมุดไว้
 * เพื่อให้หลังเซิร์ฟเวอร์อัปเดตหรือรีสตาร์ท ระบบกู้คืน /pin และเรทห้องกลับมาอัตโนมัติ 100%
 */
export function parsePinnedCardForRestore(rawInput, fallbackLimit = 500000) {
  const plain = String(rawInput || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
  if (!plain) return null;

  const rateMatch = plain.match(/(?:เรทห้อง|เรทประจำห้อง|เรทแลกเปลี่ยน|เรท|rate)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:thb\s*\/\s*usdt)?/i);
  const parsedRate = rateMatch ? Number(rateMatch[1]) : null;
  const rate = Number.isFinite(parsedRate) && parsedRate > 1 && parsedRate < 500 ? Number(parsedRate.toFixed(4)) : null;

  // 1) กรณีเป็นการ์ดมาตรฐาน CE VAULT ("บัญชีรับเงินวันนี้" / "👤 ชื่อบัญชี:")
  const holderLine = plain.match(/ชื่อบัญชี\s*[:：]\s*([^\r\n]+)/i);
  const bankLine = plain.match(/ธนาคาร\s*[:：]\s*([^\r\n]+)/i);
  const acctLine = plain.match(/เลขบัญชี(?:ด่วน)?\s*[:：]\s*([\d-]{8,20})/i);
  const limitLine = plain.match(/วงเงินรับ\s*[:：]\s*([\d,]+(?:\.\d+)?)/i);

  if (acctLine && bankLine) {
    const codeParen = bankLine[1].match(/\(([A-Za-z0-9]+)\)/);
    const meta =
      (codeParen ? findBankMeta(codeParen[1]) : null) ||
      THAI_BANKS.find((b) => b.aliases.some((a) => bankLine[1].toLowerCase().includes(a.toLowerCase())));
    const code = (meta?.code || (codeParen ? codeParen[1] : 'BANK')).toUpperCase();
    const thaiBank = meta?.thai || bankLine[1].replace(/\([^)]*\)/g, '').trim() || code;
    const account = acctLine[1].trim();
    const holder = holderLine ? holderLine[1].trim() : 'ไม่ระบุชื่อบัญชี';
    const limNum = limitLine ? Number(limitLine[1].replace(/,/g, '')) : NaN;
    const limitThb = Number.isFinite(limNum) && limNum > 0 ? Math.round(limNum) : fallbackLimit;
    return {
      code,
      thaiBank,
      name: `${thaiBank} (${code})`,
      account,
      holder,
      limitThb,
      rate,
    };
  }

  // 2) กรณีเป็นข้อความปักหมุดดิบจากแอดมิน (ตัดบรรทัดคำโปรยท้ายการ์ดออกก่อนส่งเข้า parseSmartPinText)
  const stripped = plain
    .split(/\r?\n/)
    .filter((ln) => !/แตะกรอบบน|CE VAULT|Automated OTC Desk|บัญชีรับเงินวันนี้/i.test(ln))
    .join('\n');
  const rawParsed = parseSmartPinText(stripped, fallbackLimit);
  if (!rawParsed || !rawParsed.account || rawParsed.account === 'ไม่ระบุเลขบัญชี' || rawParsed.code === 'BANK') {
    return null;
  }
  return {
    code: rawParsed.code,
    thaiBank: rawParsed.thaiBank,
    name: rawParsed.name,
    account: rawParsed.account,
    holder: rawParsed.holder,
    limitThb: rawParsed.limitThb,
    rate,
  };
}

export function formatSmartPinCard({ thaiBank, lowerCode, code, account, holder, limitThb, rate }) {
  const meta = findBankMeta(lowerCode || code || thaiBank);
  const bThai = thaiBank || meta?.thai || code || 'ธนาคาร';
  const bCode = (meta?.code || code || lowerCode || 'BANK').toUpperCase();
  return formatPinCard({
    code: bCode,
    thaiBank: bThai,
    account,
    holder,
    limitThb,
    rate,
  }).text;
}

export function maskAccountLast4(account) {
  const s = String(account || '').trim();
  if (!s) return '••••';
  if (s.startsWith('••••')) return s;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 4) return `••••${digits.slice(-4)}`;
  return s;
}

export function formatThaiSlipDateTime(date = new Date()) {
  // Always Thai time (Asia/Bangkok, UTC+7, no DST) — servers like Render run in UTC.
  const src = date instanceof Date ? date : new Date(date);
  const d = new Date(src.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const beYear = d.getUTCFullYear() + 543;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${beYear} ${hh}:${min}`;
}

export function formatCeTransactionCard({
  id,
  statusLine,
  thb,
  rate,
  usdtExpected,
  usdtSent = 0,
  bank,
  account,
  slipTime,
  blocked = false,
  alertLine = '',
  media,
}) {
  return formatTxCard({
    id,
    statusLine,
    thb,
    rate,
    usdtExpected,
    usdtSent,
    bank,
    account: account || maskAccountLast4(account),
    slipTime: slipTime || formatThaiSlipDateTime(),
    blocked,
    alertLine,
    media,
  }).text;
}

