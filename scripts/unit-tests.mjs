#!/usr/bin/env node
// scripts/unit-tests.mjs — Comprehensive Unit, HTML/XML & Contract Tests for CE-Vault Monorepo
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CE_TEMPLATES, formatPinCard, formatTxCard } from '../artifacts/api-server/src/ce-vault-messages.mjs';
import { parsePinnedCardForRestore } from '../artifacts/api-server/src/smartPin.mjs';
import { sanitizeCustomHubLinks } from '../artifacts/api-server/src/autoconfig.mjs';
import { safeHtmlCaption, keyboardForStatus, rateAndSummaryKeyboard, welcomeKeyboard } from '../artifacts/api-server/src/telegram-sender.mjs';
import {
  crc16CcittFalse,
  parseThaiSlipQrPayload,
  buildCloseCycleConfirmCard,
  buildPendingQueueCard,
  buildWalletQuickCopyCard,
} from '../artifacts/api-server/src/ce-vault-thai-qr.mjs';
import {
  parseCustomerWalletInput,
  buildCustomerWalletStatusCard,
  buildCustomerWalletPendingCard,
  buildCustomerWalletBoundCard,
  buildAdminListCard,
} from '../artifacts/api-server/src/ce-vault-admin-wallet.mjs';
import {
  hasCryptoSlipIndicators,
  parseUsdtCryptoSlip,
  buildUsdtOutgoingSettledCard,
  buildUsdtIncomingSlipCard,
} from '../artifacts/api-server/src/ce-vault-usdt-slip.mjs';
import {
  parseQuickCommand,
  buildQuickAdjustConfirmCard,
  buildQuickAdjustCommittedText,
} from '../artifacts/api-server/src/ce-vault-quick-commands.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const requiredFiles = [
  '.replit',
  'REPLIT_SETUP.md',
  'vercel.json',
  '.env.example',
  'DEPLOY_VERCEL.md',
  'api/[...path].ts',
  'cleanup.sh',
  'history-cleanup.sh',
  '.gitignore',
  'CLEANUP_REPORT.md',
  'install.sh',
  'artifacts/ce-vault/src/index.css',
  'artifacts/ce-vault/src/components/ui/CeIcon.tsx',
  'artifacts/ce-vault/src/components/ui/StatusBadge.tsx',
  'artifacts/ce-vault/src/components/ui/KpiCard.tsx',
  'artifacts/ce-vault/src/components/ui/CeButton.tsx',
  'artifacts/ce-vault/src/components/ui/TxItem.tsx',
  'artifacts/ce-vault/src/components/ui/index.ts',
  'artifacts/ce-vault/src/constants/messages.ts',
  'artifacts/api-server/src/server.mjs',
  'artifacts/api-server/src/autoconfig.mjs',
  'artifacts/api-server/src/ce-vault-admin-wallet.mjs',
  'artifacts/api-server/src/ce-vault-thai-qr.mjs',
  'artifacts/api-server/src/ce-vault-usdt-slip.ts',
  'artifacts/api-server/src/ce-vault-usdt-slip.mjs',
];

for (const rel of requiredFiles) {
  const full = path.join(ROOT, rel);
  assert.ok(fs.existsSync(full), `Missing required file: ${rel}`);
}

const css = fs.readFileSync(path.join(ROOT, 'artifacts/ce-vault/src/index.css'), 'utf8');
assert.ok(css.includes('--c: #3fe0ff;'), 'index.css must contain patched cyan token');
assert.ok(css.includes('--g: #d4af37;'), 'index.css must contain patched gold token');

const vercelJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
assert.equal(vercelJson.outputDirectory, 'artifacts/ce-vault/dist/public');

// Regression guard: ensure no raw .slice(0, 1024) caption cuts or summary.shortfallUsdt typos
const serverSrc = fs.readFileSync(path.join(ROOT, 'artifacts/api-server/src/server.mjs'), 'utf8');
assert.ok(!serverSrc.includes('shortfallUsdt'), 'server.mjs must use summary.shortUsdt, never undefined shortfallUsdt');
for (const rel of [
  'artifacts/api-server/src/telegram-sender.mjs',
  'artifacts/api-server/src/telegram-sender.ts',
  'artifacts/ce-vault/src/telegram-sender.ts',
  'artifacts/ce-vault/src/localApiFallback.ts',
]) {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(!txt.includes('.slice(0, 1024)'), `${rel} must use safeHtmlCaption instead of raw .slice(0, 1024)`);
}

// Strict Telegram HTML & 64-byte Callback Validator
const ALLOWED_TG_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'code', 'pre', 'a', 'blockquote', 'tg-spoiler',
]);

function validateTelegramHtml(html, label) {
  assert.equal(typeof html, 'string', `${label}: html must be string`);
  assert.ok(!html.includes('undefined'), `${label}: contains literal undefined`);
  assert.ok(!html.includes('NaN'), `${label}: contains literal NaN`);
  const stack = [];
  const tagRe = /<\/?([a-zA-Z0-9-]+)(?:\s+[^>]*)?>/g;
  let lastIdx = 0;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const chunk = html.slice(lastIdx, m.index);
    assert.ok(!/[<>]/.test(chunk), `${label}: unescaped < or > in text`);
    const rawAmp = chunk.replace(/&(amp|lt|gt|quot|#\d+|#x[0-9a-fA-F]+);/g, '');
    assert.ok(!rawAmp.includes('&'), `${label}: unescaped & in text`);
    const full = m[0];
    const tag = m[1].toLowerCase();
    assert.ok(ALLOWED_TG_TAGS.has(tag), `${label}: disallowed tag <${tag}>`);
    if (full.startsWith('</')) {
      const top = stack.pop();
      assert.equal(top, tag, `${label}: mismatched </${tag}> (expected </${top}>)`);
    } else if (!full.endsWith('/>')) {
      stack.push(tag);
    }
    lastIdx = tagRe.lastIndex;
  }
  const tail = html.slice(lastIdx);
  assert.ok(!/[<>]/.test(tail), `${label}: trailing unescaped < or >`);
  assert.equal(stack.length, 0, `${label}: unclosed tags ${stack.join(',')}`);
}

function validateKeyboard(kb, label) {
  if (!kb?.inline_keyboard) return;
  for (const row of kb.inline_keyboard) {
    for (const btn of row) {
      assert.ok(btn.text && btn.text.length > 0, `${label}: empty button text`);
      if (btn.callback_data !== undefined) {
        const bytes = Buffer.byteLength(btn.callback_data, 'utf8');
        assert.ok(bytes >= 1 && bytes <= 64, `${label}: callback_data exceeds 64 bytes (${bytes})`);
      }
    }
  }
}

const adv = 'Somchai <Admin> & "Co"';
for (const [k, fn] of Object.entries(CE_TEMPLATES)) {
  const res = fn({
    id: '#CE-2026-A099',
    room: adv,
    cycle_current: 'CE45',
    cycle_new: 'CE46',
    thb: 50000,
    used: 150000,
    limit: 500000,
    rate: 34.25,
    market_rate: 33.95,
    spread: 0.3,
    usdt: 1459.85,
    usdt_expected: 1459.85,
    usdt_sent: 1000,
    usdt_outstanding: 459.85,
    usdt_short: 459.85,
    profit: 438,
    bank: 'KBANK',
    account: '123-4-56789-0',
    holder: adv,
    pin_bank: 'SCB',
    pin_account: '999-9-99999-9',
    sender: adv,
    operator: adv,
    reason: adv,
    slip_time: '03/12/2569 14:22',
    time: '14:22',
  });
  validateTelegramHtml(res.text, `CE_TEMPLATES.${k}`);
  const cap = safeHtmlCaption(res.text, 1024);
  if (cap.parseMode === 'HTML') validateTelegramHtml(cap.caption, `safeHtmlCaption(${k})`);
}

validateTelegramHtml(formatPinCard({ code: 'KBANK', account: '123-4-56789-0', holder: adv, limitThb: 500000, rate: 34.25 }).text, 'formatPinCard');
validateTelegramHtml(formatTxCard({ id: '#CE-2026-A099', room: adv, statusLine: 'READY', thb: 34250, rate: 34.25, usdtExpected: 1000, usdtSent: 0, bank: 'KBANK', account: '123', slipTime: '14:22' }).text, 'formatTxCard');

for (const st of ['READY', 'PENDING', 'SHORT', 'MISMATCH', 'REVIEW', 'OCR', 'SETTLED']) {
  validateKeyboard(keyboardForStatus(st, '#CE-2026-A099'), `keyboardForStatus(${st})`);
}
validateKeyboard(rateAndSummaryKeyboard(), 'rateAndSummaryKeyboard');

// Thai Slip Mini-QR CRC-16 + TLV tests
const sub00 = '000600000101030040220014098154231CBA09988';
const qrBody = `00${String(sub00.length).padStart(2, '0')}${sub00}5102TH6304`;
const qrCrc = crc16CcittFalse(qrBody);
const parsedQr = parseThaiSlipQrPayload(qrBody + qrCrc);
assert.equal(parsedQr.ok, true);
assert.equal(parsedQr.crcValid, true);
assert.equal(parsedQr.sendingBankCode, 'KBANK');
assert.equal(parsedQr.transRef, '014098154231CBA09988');
assert.equal(parseThaiSlipQrPayload(qrBody + (qrCrc === 'FFFF' ? '0000' : 'FFFF')).crcValid, false);

// /setwallet multi-network parser tests
assert.equal(parseCustomerWalletInput('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t').network, 'TRC20');
assert.equal(parseCustomerWalletInput('0x8f4a9cd1209b3ee7741abc9012ce28bb45123456 bep20').network, 'BEP20');
assert.equal(parseCustomerWalletInput('binance 498120554').network, 'BINANCE UID');

// /pending, /closecycle, and wallet cards
const pq = buildPendingQueueCard({
  scopeLabel: adv,
  isCrossRoom: true,
  items: [{ id: '#CE-2026-A021', roomLabel: 'CE12', status: 'READY', thb: 34250, usdtRemaining: 1000, waitMinutes: 4, qrVerified: true, customerWallet: { network: 'TRC20', address: 'TXk9vQp7LzM2n8Rw4YcB1sDf99CE12VIPa' } }],
  reviewCount: 1,
  updatedAt: '15:45',
});
validateTelegramHtml(pq.text, 'buildPendingQueueCard');
validateKeyboard(pq.reply_markup, 'buildPendingQueueCard');

const wq = buildWalletQuickCopyCard({ id: '#CE-2026-A021', roomLabel: adv, thb: 34250, usdtRemaining: 1000, qrVerified: true, transRef: 'REF<1>&2', customerWallet: { network: 'TRC20', address: 'TXk9vQp7LzM2n8Rw4YcB1sDf99CE12VIPa' } });
validateTelegramHtml(wq.text, 'buildWalletQuickCopyCard');
validateKeyboard(wq.reply_markup, 'buildWalletQuickCopyCard');

const cc = buildCloseCycleConfirmCard({ currentCycle: 'CE45', nextCycle: 'CE46', receivedThb: 500000, sentUsdt: 14500, pendingUsdt: 200, pendingCount: 1, settledCount: 12, rate: 34.25 });
validateTelegramHtml(cc.text, 'buildCloseCycleConfirmCard');
validateKeyboard(cc.reply_markup, 'buildCloseCycleConfirmCard');

validateTelegramHtml(buildCustomerWalletStatusCard(adv, null), 'buildCustomerWalletStatusCard');
validateTelegramHtml(buildCustomerWalletPendingCard({ bindId: 'b1', roomLabel: adv, requesterName: adv, network: 'TRC20', address: 'TXk9vQp7LzM2n8Rw4YcB1sDf99CE12VIPa' }).text, 'buildCustomerWalletPendingCard');
validateTelegramHtml(buildCustomerWalletBoundCard({ roomLabel: adv, network: 'TRC20', address: 'TXk9vQp7LzM2n8Rw4YcB1sDf99CE12VIPa', approvedBy: adv }), 'buildCustomerWalletBoundCard');
validateTelegramHtml(buildAdminListCard(['boss_admin'], 123, adv), 'buildAdminListCard');

// Outgoing Binance / Crypto USDT Withdrawal Slip Regression Tests (-139 USDT + TRX + 2-line address + Network 2 USDT fee)
const binanceOutOcr = [
  'รายละเอียดการถอน',
  '-139 USDT',
  '() คำสังรอการอนุมัติ',
  'ระบนกำลังตำเรืินการ ตำเพินการถอนส่ำเร็อ',
  'Network TRX',
  'Address',
  'TP7AQVzD7v5QZxEvhjnBBb',
  'ezwyjVsupRFe',
  'ศาอขรมเนียผ Network',
  '2 USDT',
].join('\n');
const parsedOut = parseUsdtCryptoSlip(binanceOutOcr, { isThaiSlipQr: false, isSenderAdmin: true });
assert.equal(parsedOut.isUsdtSlip, true);
assert.equal(parsedOut.direction, 'OUT');
assert.equal(parsedOut.usdtAmount, 139);
assert.equal(parsedOut.feeUsdt, 2);
assert.equal(parsedOut.network, 'TRC20');
assert.equal(parsedOut.toAddress, 'TP7AQVzD7v5QZxEvhjnBBbezwyjVsupRFe');
assert.equal(parsedOut.isPendingChain, true);

// Thai Bank Slip with EMVCo QR or Thai bank names must NEVER be classified as a USDT slip
assert.equal(parseUsdtCryptoSlip(binanceOutOcr, { isThaiSlipQr: true }).isUsdtSlip, false);
assert.equal(hasCryptoSlipIndicators('โอนเงินสำเร็จ\nกสิกรไทย\nจำนวนเงิน 5,000.00 บาท', false), false);
assert.equal(hasCryptoSlipIndicators('รายละเอียดการถอน\nNetwork TRX\nกำลังรอการอนุมัติ', false), true);

// Explicit +USDT deposit slip (pure USDT, zero THB)
const depositIn = parseUsdtCryptoSlip('รายละเอียดการฝาก\n+250.50 USDT\nNetwork BEP20\nAddress 0x8f4a9cd1209b3ee7741abc9012ce28bb45123456', { isThaiSlipQr: false });
assert.equal(depositIn.isUsdtSlip, true);
assert.equal(depositIn.direction, 'IN');
assert.equal(depositIn.usdtAmount, 250.5);
assert.equal(depositIn.network, 'BEP20');

const inCard = buildUsdtIncomingSlipCard({
  id: '#CE-2026-A099',
  roomLabel: '❤️',
  usdtAmount: 250.5,
  network: 'BEP20',
  toAddress: '0x8f4a9cd1209b3ee7741abc9012ce28bb45123456',
  slipTime: '3 ธ.ค. 69 15:45 น.',
});
validateTelegramHtml(inCard.text, 'buildUsdtIncomingSlipCard');

// 1) Exact match (ส่งครบพอดี 0 USDT)
const outExact = buildUsdtOutgoingSettledCard({
  roomLabel: '❤️',
  usdtAmount: 139,
  rate: 34.34,
  network: 'TRC20',
  toAddress: 'TP7AQVzD7v5QZxEvhjnBBbezwyjVsupRFe',
  settledIds: ['#CE-2026-A001'],
  shouldSendUsdt: 139,
  todaySentUsdt: 139,
  netPendingUsdt: 0,
  isPendingChain: true,
  slipTime: '3 ธ.ค. 69 15:42 น.',
});
validateTelegramHtml(outExact.text, 'buildUsdtOutgoingSettledCard:exact');
assert.ok(outExact.text.includes('-139 USDT'));
assert.ok(outExact.text.includes('ส่งครบพอดี'));

// 2) Shortfall (ส่งขาดอีก 6.6 USDT)
const outShort = buildUsdtOutgoingSettledCard({
  roomLabel: 'CE12',
  usdtAmount: 139,
  rate: 34.34,
  network: 'TRC20',
  settledIds: [],
  shortIds: ['#CE-2026-A002'],
  shouldSendUsdt: 145.6,
  todaySentUsdt: 139,
  netPendingUsdt: 6.6,
  slipTime: '3 ธ.ค. 69 15:43 น.',
});
validateTelegramHtml(outShort.text, 'buildUsdtOutgoingSettledCard:short');
assert.ok(outShort.text.includes('ส่งขาดอีก'));
assert.ok(outShort.text.includes('6.6'));

// 3) Overpaid (ส่งเกินไป +7.96 USDT)
const outOver = buildUsdtOutgoingSettledCard({
  roomLabel: 'CE12',
  usdtAmount: 139,
  rate: 34.34,
  network: 'TRC20',
  settledIds: ['#CE-2026-A003'],
  shouldSendUsdt: 131.04,
  todaySentUsdt: 139,
  netPendingUsdt: -7.96,
  slipTime: '3 ธ.ค. 69 15:44 น.',
});
validateTelegramHtml(outOver.text, 'buildUsdtOutgoingSettledCard:over');
assert.ok(outOver.text.includes('ส่งเกินไป'));
assert.ok(outOver.text.includes('7.96'));

// Quick commands THB vs USDT + signed short/over verdicts
const qcUsdt = parseQuickCommand('-139u');
assert.equal(qcUsdt.currency, 'USDT');
assert.equal(qcUsdt.sign, -1);
assert.equal(qcUsdt.amount, 139);
const qcThb = parseQuickCommand('+5000');
assert.equal(qcThb.currency, 'THB');
assert.equal(qcThb.sign, 1);
assert.equal(qcThb.amount, 5000);

const qcPreviewOver = buildQuickAdjustConfirmCard({
  actionId: 'QTEST1',
  room: '❤️',
  rate: 34.34,
  operatorName: 'RAZEN',
  parsed: qcUsdt,
  equivalentAmount: 4773,
  projectedRemainingUsdt: -7.96,
});
validateTelegramHtml(qcPreviewOver.text, 'buildQuickAdjustConfirmCard:over');
validateKeyboard(qcPreviewOver.reply_markup, 'buildQuickAdjustConfirmCard:over');
assert.ok(qcPreviewOver.text.includes('ส่งเกินไป'));

const qcCommitShort = buildQuickAdjustCommittedText(
  {
    actionId: 'QTEST2',
    room: '❤️',
    rate: 34.34,
    operatorName: 'RAZEN',
    parsed: qcUsdt,
    equivalentAmount: 4773,
  },
  6.6
);
validateTelegramHtml(qcCommitShort, 'buildQuickAdjustCommittedText:short');
assert.ok(qcCommitShort.includes('ส่งขาดอีก'));

// Auto-restore PIN & Room Rate from Telegram pinned_message (formatted card, raw admin pin, and non-bank ignore)
const formattedPinHtml = formatPinCard({
  code: 'SCB',
  thaiBank: 'ไทยพาณิชย์',
  account: '307-4-08788-4',
  holder: 'นาย ศักดิ์ดา อุบลภาพ',
  limitThb: 500000,
  rate: 34.8,
  room: '❤️',
}).text;
const restoredFormatted = parsePinnedCardForRestore(formattedPinHtml);
assert.ok(restoredFormatted);
assert.equal(restoredFormatted.code, 'SCB');
assert.equal(restoredFormatted.account, '307-4-08788-4');
assert.equal(restoredFormatted.holder, 'นาย ศักดิ์ดา อุบลภาพ');
assert.equal(restoredFormatted.limitThb, 500000);
assert.equal(restoredFormatted.rate, 34.8);

const restoredRaw = parsePinnedCardForRestore('กสิกรไทย 0912345678 น.ส. พิมพ์ชนก วงเงิน 300,000 เรทห้อง 34.55');
assert.ok(restoredRaw);
assert.equal(restoredRaw.code, 'KBANK');
assert.equal(restoredRaw.account, '0912345678');
assert.equal(restoredRaw.limitThb, 300000);
assert.equal(restoredRaw.rate, 34.55);

assert.equal(parsePinnedCardForRestore('📢 ประกาศวันหยุดร้านแลกเปลี่ยน'), null);

// Official Link Hub (/links), welcomeKeyboard button, and sanitizeCustomHubLinks
const linksHtmlPath = path.join(ROOT, 'artifacts/ce-vault/public/links.html');
assert.ok(fs.existsSync(linksHtmlPath), 'links.html must exist');
const linksHtmlContent = fs.readFileSync(linksHtmlPath, 'utf8');
assert.ok(linksHtmlContent.includes('/api/links-config'));
assert.ok(linksHtmlContent.includes('link-vip-register'));
assert.ok(linksHtmlContent.includes('Razen_7xbot'));

const wk = welcomeKeyboard('https://ce-vault-2026.vercel.app', 'CE45');
const flatWk = wk.inline_keyboard.flat();
assert.ok(flatWk.some((b) => b.url && b.url.includes('/links?lock=vip&room=CE45')));

const cleanedLinks = sanitizeCustomHubLinks([
  { title: 'LINE Official', url: 'https://lin.ee/example', badge: 'VIP', desc: 'แชทไลน์ 24 ชม.' },
  { title: 'Unsafe Script', url: 'javascript:alert(1)' },
  { title: '', url: 'https://example.com' },
]);
assert.equal(cleanedLinks.length, 1);
assert.equal(cleanedLinks[0].title, 'LINE Official');
assert.equal(cleanedLinks[0].badge, 'VIP');

// OCR O/0 confusion in crypto USDT slips (+150.O0 USDT & -1,O00.O5 USDT without corrupting Address)
const ocrConfusedIn = parseUsdtCryptoSlip('Deposit Successful\n+150.O0 USDT\nNetwork: TRC20\nAddress: TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE');
assert.equal(ocrConfusedIn.isUsdtSlip, true);
assert.equal(ocrConfusedIn.direction, 'IN');
assert.equal(ocrConfusedIn.usdtAmount, 150);
assert.equal(ocrConfusedIn.toAddress, 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE');

const ocrConfusedOut = parseUsdtCryptoSlip('Withdrawal Completed\n-1,O00.O5 U5DT\nNetwork: BEP20');
assert.equal(ocrConfusedOut.isUsdtSlip, true);
assert.equal(ocrConfusedOut.direction, 'OUT');
assert.equal(ocrConfusedOut.usdtAmount, 1000.05);

console.log(`✅ [unit-tests] All ${requiredFiles.length} files, 40+ HTML templates, 64-byte keyboards, THB vs USDT separation, Short/Over/Exact math, Mini-QR CRC-16, Auto-PIN Restore, Official Link Hub (/links), /pending, /closecycle & /setwallet contracts verified with ZERO bugs!`);


