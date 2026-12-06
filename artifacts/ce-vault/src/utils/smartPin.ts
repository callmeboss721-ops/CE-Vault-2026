// Smart PIN Auto-Parser & CE Standard Message Formatter (Frontend + Browser Engine)

export interface ThaiBankMeta {
  code: string;
  lower: string;
  thai: string;
  fullThai: string;
  aliases: string[];
}

export interface ParsedSmartPin {
  code: string;
  lowerCode: string;
  thaiBank: string;
  name: string;
  account: string;
  holder: string;
  limitThb: number;
  plainPreview: string;
  formattedMessage: string;
}

export const THAI_BANKS: ThaiBankMeta[] = [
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

export function findBankMeta(codeOrText?: string): ThaiBankMeta | null {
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

function parseShorthandNumber(raw: string): number {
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

import { formatPinCard, formatTxCard, type VaultMediaKey } from '../ce-vault-messages';

export function buildPlainPinPreview(input: {
  thaiBank?: string;
  code: string;
  account: string;
  holder: string;
  limitThb: number;
}): string {
  const bankLabel = input.thaiBank ? `${input.thaiBank} (${input.code})` : input.code;
  const limText = Number(input.limitThb || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  return [
    `👤 ชื่อบัญชี: ${input.holder}`,
    `🏦 ธนาคาร: ${bankLabel}`,
    `💳 เลขบัญชี: ${input.account}`,
    `💰 วงเงินรับ: ${limText} THB`,
  ].join('\n');
}

export function formatSmartPinCard(input: {
  thaiBank?: string;
  lowerCode?: string;
  code?: string;
  account: string;
  holder: string;
  limitThb: number;
  rate?: number;
}): string {
  const meta = findBankMeta(input.lowerCode || input.code || input.thaiBank);
  const bThai = input.thaiBank || meta?.thai || input.code || 'ธนาคาร';
  const bCode = (meta?.code || input.code || input.lowerCode || 'BANK').toUpperCase();
  return formatPinCard({
    code: bCode,
    thaiBank: bThai,
    account: input.account,
    holder: input.holder,
    limitThb: input.limitThb,
    rate: input.rate,
  }).text;
}

export function parseSmartPinText(rawInput: string, fallbackLimit = 500000): ParsedSmartPin | null {
  const original = String(rawInput || '').trim();
  if (!original) return null;

  let working = original
    .replace(/\r/g, '\n')
    .replace(/ธนาคาร\s*[:：]/gi, ' ')
    .replace(/เลขที่บัญชี\s*[:：]|เลขบัญชี\s*[:：]|บัญชี\s*[:：]|เลขที่\s*[:：]/gi, ' ')
    .replace(/ชื่อ-นามสกุล\s*[:：]|ชื่อ-สกุล\s*[:：]|ชื่อบัญชี\s*[:：]|ชื่อผู้รับ\s*[:：]|ชื่อ\s*[:：]/gi, ' ');

  let limitThb: number | null = null;
  const limitKeywordRe = /(?:วงเงินรับ|วงเงิน|ลิมิต|limit|max|รับได้)\s*[:：]?\s*(\d[\d,.]*(?:\s*(?:k|m|ล้าน|แสน|หมื่น))?)\s*(?:฿|บาท|thb)?/i;
  const limMatch = working.match(limitKeywordRe);
  if (limMatch) {
    const parsed = parseShorthandNumber(limMatch[1].replace(/\.(?=\d{3}(?:\D|$))/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      limitThb = Math.round(parsed);
      working = working.replace(limMatch[0], ' ');
    }
  }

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

  if (!account) return null;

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

  let detectedBank: ThaiBankMeta | null = null;
  const allAliases = THAI_BANKS.flatMap((b) => b.aliases.map((alias) => ({ bank: b, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);

  for (const { bank, alias } of allAliases) {
    const isAscii = /^[a-z0-9.-]+$/i.test(alias);
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = isAscii ? new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i') : new RegExp(escaped, 'i');
    const match = working.match(re);
    if (match) {
      detectedBank = bank;
      for (const a of [...bank.aliases].sort((x, y) => y.length - x.length)) {
        const ascii = /^[a-z0-9.-]+$/i.test(a);
        const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rm = ascii ? new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, 'gi') : new RegExp(esc, 'gi');
        working = working.replace(rm, ' ');
      }
      break;
    }
  }

  const holder = working
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, ' ')
    .replace(/(?:ชื่อ-นามสกุล|ชื่อ-สกุล|ชื่อบัญชี|ชื่อผู้รับ|ชื่อ|เลขที่บัญชี|เลขบัญชี|บัญชี|ธนาคาร|วงเงินรับ|วงเงิน|สาขา)\s*[:：]?/gi, ' ')
    .replace(/[()[\]•·฿:：|/\\]+/g, ' ')
    .replace(/(?:^|\s)[-–—]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const bank = detectedBank || { code: 'BANK', lower: 'bank', thai: 'ธนาคาร', fullThai: 'ธนาคาร', aliases: [] };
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

export function maskAccountLast4(account?: string): string {
  const s = String(account || '').trim();
  if (!s) return '••••';
  if (s.startsWith('••••')) return s;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 4) return `••••${digits.slice(-4)}`;
  return s;
}

export function formatThaiSlipDateTime(date: Date = new Date()): string {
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

export function formatCeTransactionCard(params: {
  id?: string;
  statusLine: string;
  thb: number;
  rate: number;
  usdtExpected?: number;
  usdtSent?: number;
  bank?: string;
  account?: string;
  slipTime?: string;
  blocked?: boolean;
  alertLine?: string;
  media?: VaultMediaKey;
}): string {
  return formatTxCard({
    id: params.id,
    statusLine: params.statusLine,
    thb: params.thb,
    rate: params.rate,
    usdtExpected: params.usdtExpected,
    usdtSent: params.usdtSent ?? 0,
    bank: params.bank,
    account: params.account || maskAccountLast4(params.account),
    slipTime: params.slipTime || formatThaiSlipDateTime(),
    blocked: params.blocked,
    alertLine: params.alertLine,
    media: params.media,
  }).text;
}

