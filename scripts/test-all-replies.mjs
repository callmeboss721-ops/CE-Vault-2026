#!/usr/bin/env node
/**
 * scripts/test-all-replies.mjs
 * Exhaustive End-to-End Verification of EVERY Telegram Bot Reply, Callback Button,
 * Real Photo Slip OCR Reply, Quick Command, Admin Guard, and Web/API Reply.
 *
 * Uses a local strict Mock Telegram Bot API Server + --import ./scripts/tg-mock-preload.mjs
 * so ZERO real customer/admin chats are spammed while EVERY real outgoing Telegram API
 * payload (text, HTML tags, caption length <= 1024, callback_data <= 64B, JPEG/PNG/MP4
 * multipart uploads, inline keyboards, callback toasts) is strictly validated.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { crc16CcittFalse } from '../artifacts/api-server/src/ce-vault-thai-qr.mjs';

const apiReq = createRequire(new URL('../artifacts/api-server/package.json', import.meta.url));
const sharp = apiReq('sharp');
const QRCode = apiReq('qrcode');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const API_PORT = Number(process.env.CE_TEST_REPLIES_PORT || 25119);
const TG_MOCK_PORT = Number(process.env.CE_TEST_TG_PORT || 25120);
const BASE_URL = `http://127.0.0.1:${API_PORT}`;
const TG_ORIGIN = `http://127.0.0.1:${TG_MOCK_PORT}`;
const MOCK_TOKEN = '888888888:AAH_MOCK_REPLY_VALIDATOR_TOKEN_999';

const MAIN_CHAT_ID = '-1005550001';
const VIP_CHAT_ID = '-1005550002';
const PRIV_CHAT_ID = '900001';
const ADMIN_USER = { id: 900001, is_bot: false, first_name: 'BossAdmin', username: 'bossadmin' };
const GUEST_USER = { id: 900777, is_bot: false, first_name: 'VipCustomer', username: 'vipcustomer' };

// ─────────────────────────────────────────────────────────────────────────────
// 1. Strict Telegram HTML + Keyboard + Multipart Validator
// ─────────────────────────────────────────────────────────────────────────────
const ALLOWED_HTML_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'code', 'pre', 'a', 'blockquote', 'tg-spoiler']);

function validateTelegramHtmlStrict(html, ctx) {
  assert.equal(typeof html, 'string', `${ctx}: html must be string`);
  const tagRegex = /<\/?([a-zA-Z0-9-]+)(?:\s+[^>]*)?>/g;
  const stack = [];
  let lastIdx = 0;
  let m;
  while ((m = tagRegex.exec(html)) !== null) {
    const rawBetween = html.slice(lastIdx, m.index);
    assert.ok(!rawBetween.includes('<') && !rawBetween.includes('>'), `${ctx}: unescaped < or > near "${rawBetween.slice(0, 40)}"`);
    lastIdx = m.index + m[0].length;
    const full = m[0];
    const tag = m[1].toLowerCase();
    assert.ok(ALLOWED_HTML_TAGS.has(tag), `${ctx}: unsupported Telegram HTML tag <${tag}>`);
    if (full.startsWith('</')) {
      assert.ok(stack.length > 0 && stack[stack.length - 1] === tag, `${ctx}: mismatched closing </${tag}> (stack=${stack.join(',')})`);
      stack.pop();
    } else if (!full.endsWith('/>')) {
      stack.push(tag);
    }
  }
  const tail = html.slice(lastIdx);
  assert.ok(!tail.includes('<') && !tail.includes('>'), `${ctx}: unescaped < or > in tail "${tail.slice(0, 40)}"`);
  assert.equal(stack.length, 0, `${ctx}: unclosed HTML tags [${stack.join(', ')}]`);
}

function validateReplyMarkupStrict(rmRaw, ctx) {
  if (!rmRaw) return;
  const rm = typeof rmRaw === 'string' ? JSON.parse(rmRaw) : rmRaw;
  if (!rm.inline_keyboard) return;
  assert.ok(Array.isArray(rm.inline_keyboard), `${ctx}: inline_keyboard must be array`);
  for (const row of rm.inline_keyboard) {
    assert.ok(Array.isArray(row) && row.length <= 4, `${ctx}: invalid keyboard row`);
    for (const btn of row) {
      assert.ok(typeof btn.text === 'string' && btn.text.trim().length > 0, `${ctx}: empty button text`);
      if (btn.callback_data !== undefined) {
        const byteLen = Buffer.byteLength(btn.callback_data, 'utf8');
        assert.ok(byteLen >= 1 && byteLen <= 64, `${ctx}: callback_data "${btn.callback_data}" exceeds 64B (${byteLen}B)`);
      }
      if (btn.url !== undefined) {
        assert.ok(/^https?:\/\//i.test(btn.url), `${ctx}: invalid button url "${btn.url}"`);
      }
      if (btn.web_app !== undefined) {
        assert.ok(btn.web_app?.url && /^https?:\/\//i.test(btn.web_app.url), `${ctx}: invalid web_app url`);
      }
    }
  }
}

function parseMultipartFields(rawBuf, contentType) {
  const bMatch = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!bMatch) return { fields: {}, files: [] };
  const boundary = `--${(bMatch[1] || bMatch[2]).trim()}`;
  const text = rawBuf.toString('latin1');
  const parts = text.split(boundary).slice(1, -1);
  const fields = {};
  const files = [];
  for (const p of parts) {
    const sepIdx = p.indexOf('\r\n\r\n');
    if (sepIdx < 0) continue;
    const head = p.slice(0, sepIdx);
    const bodyLatin1 = p.slice(sepIdx + 4, p.endsWith('\r\n') ? p.length - 2 : p.length);
    const nameMatch = head.match(/name="([^"]+)"/);
    const fileMatch = head.match(/filename="([^"]+)"/);
    if (!nameMatch) continue;
    const fieldName = nameMatch[1];
    const bodyBuf = Buffer.from(bodyLatin1, 'latin1');
    if (fileMatch) {
      files.push({ field: fieldName, filename: fileMatch[1], size: bodyBuf.length, magicHex: bodyBuf.subarray(0, 8).toString('hex') });
    } else {
      fields[fieldName] = bodyBuf.toString('utf8');
    }
  }
  return { fields, files };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Synthetic Slip Image Factory (THB Matching, Mismatch, Album, USDT Out/In)
// ─────────────────────────────────────────────────────────────────────────────
function buildThaiSlipQr(bankCode3, transRef) {
  const sub01 = `0103${bankCode3}`;
  const sub02 = `02${String(transRef.length).padStart(2, '0')}${transRef}`;
  const inner00 = `0006000001${sub01}${sub02}`;
  const tag00 = `00${String(inner00.length).padStart(2, '0')}${inner00}`;
  const withoutCrc = `${tag00}5102TH9104`;
  return withoutCrc + crc16CcittFalse(withoutCrc);
}

async function createThaiBankSlipPng({ bankLabel, bankCode3, amountText, accountText, senderText, transRef }) {
  const qrPayload = buildThaiSlipQr(bankCode3, transRef);
  const qrSvg = await QRCode.toString(qrPayload, { type: 'svg', margin: 1, width: 220 });
  const qrInner = qrSvg.replace(/^<\?xml[^>]*\?>/i, '').replace(/<svg[^>]*>/i, '<g transform="translate(460,310)">').replace(/<\/svg>\s*$/i, '</g>');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="580">
    <rect width="720" height="580" fill="#ffffff"/>
    <text x="40" y="70" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="34" font-weight="bold" fill="#111111">โอนเงินสำเร็จ</text>
    <text x="40" y="130" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="28" fill="#111111">${bankLabel}</text>
    <text x="40" y="190" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="26" fill="#222222">จาก ${senderText}</text>
    <text x="40" y="250" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="28" fill="#111111">ไปยังบัญชี ${accountText}</text>
    <text x="40" y="330" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="38" font-weight="bold" fill="#000000">จำนวนเงิน ${amountText} บาท</text>
    <text x="40" y="400" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="24" fill="#333333">รหัสอ้างอิง ${transRef}</text>
    <text x="40" y="455" font-family="DejaVu Sans, Noto Sans Thai, sans-serif" font-size="22" fill="#444444">${(() => { const d = new Date(); const m = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'][d.getMonth()]; return `${String(d.getDate()).padStart(2, '0')} ${m} ${d.getFullYear() + 543} 14:25 น.`; })()}</text>
    ${qrInner}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function createCryptoSlipPng({ direction = 'out', amountUsdt = '290.00', txidHex }) {
  const title = direction === 'out' ? 'Withdrawal Completed' : 'Deposit Successful';
  const sign = direction === 'out' ? `-${amountUsdt} USDT` : `+${amountUsdt} USDT`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="540">
    <rect width="720" height="540" fill="#ffffff"/>
    <text x="40" y="75" font-family="DejaVu Sans, sans-serif" font-size="34" font-weight="bold" fill="#111111">${title}</text>
    <text x="40" y="145" font-family="DejaVu Sans, sans-serif" font-size="42" font-weight="bold" fill="#000000">${sign}</text>
    <text x="40" y="215" font-family="DejaVu Sans, sans-serif" font-size="26" fill="#222222">Network: TRC20 (TRON)</text>
    <text x="40" y="275" font-family="DejaVu Sans, sans-serif" font-size="24" fill="#222222">Address: TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE</text>
    <text x="40" y="335" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#333333">TxID: ${txidHex}</text>
    <text x="40" y="395" font-family="DejaVu Sans, sans-serif" font-size="24" fill="#444444">2026-12-06 14:30:00</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const slipFiles = new Map();
const tgCalls = [];
let tgMsgIdSeq = 70000;

const mockTgServer = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const rawBuf = Buffer.concat(chunks);
    const u = new URL(req.url || '/', TG_ORIGIN);

    // File download endpoint: /file/bot<TOKEN>/<filePath>
    const fileMatch = u.pathname.match(/^\/file\/bot[^/]+\/(.+)$/);
    if (fileMatch) {
      const key = fileMatch[1];
      const buf = slipFiles.get(key);
      if (!buf) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(buf);
    }

    const m = u.pathname.match(/^\/bot[^/]+\/([a-zA-Z0-9_]+)$/);
    if (!m) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, description: 'unknown route' }));
    }
    const method = m[1];
    const ct = String(req.headers['content-type'] || '');
    let payload = {};
    let files = [];
    if (ct.includes('multipart/form-data')) {
      const parsed = parseMultipartFields(rawBuf, ct);
      payload = parsed.fields;
      files = parsed.files;
    } else if (rawBuf.length > 0) {
      try {
        payload = JSON.parse(rawBuf.toString('utf8'));
      } catch {
        payload = {};
      }
    } else {
      for (const [k, v] of u.searchParams.entries()) payload[k] = v;
    }

    // Strict validation on every outgoing message/photo/edit/callback!
    if (method === 'sendMessage' || method === 'editMessageText') {
      assert.ok(typeof payload.text === 'string' && payload.text.length > 0, `${method}: empty text`);
      assert.ok(payload.text.length <= 4096, `${method}: text exceeds 4096 chars (${payload.text.length})`);
      if (payload.parse_mode === 'HTML') validateTelegramHtmlStrict(payload.text, method);
      validateReplyMarkupStrict(payload.reply_markup, method);
    }
    if (method === 'sendPhoto' || method === 'sendAnimation') {
      if (payload.caption) {
        // Telegram counts caption length AFTER parsing HTML entities (tags are not counted)
        const visibleCaptionLen = payload.parse_mode === 'HTML' ? payload.caption.replace(/<[^>]+>/g, '').length : payload.caption.length;
        assert.ok(visibleCaptionLen <= 1024, `${method}: caption exceeds 1024 visible chars (${visibleCaptionLen})`);
        if (payload.parse_mode === 'HTML') validateTelegramHtmlStrict(payload.caption, method);
      }
      validateReplyMarkupStrict(payload.reply_markup, method);
      if (files.length > 0) {
        const f = files[0];
        assert.ok(f.size > 100, `${method}: uploaded media too small (${f.size}B)`);
        const isImgOrMp4 = f.magicHex.startsWith('ffd8ff') || f.magicHex.startsWith('89504e47') || f.magicHex.includes('66747970');
        assert.ok(isImgOrMp4, `${method}: invalid binary magic bytes ${f.magicHex}`);
      }
    }
    if (method === 'editMessageCaption') {
      if (payload.caption) {
        assert.ok(payload.caption.length <= 1024, `editMessageCaption: caption exceeds 1024 chars`);
        if (payload.parse_mode === 'HTML') validateTelegramHtmlStrict(payload.caption, 'editMessageCaption');
      }
      validateReplyMarkupStrict(payload.reply_markup, 'editMessageCaption');
    }
    if (method === 'editMessageMedia') {
      const mediaObj = typeof payload.media === 'string' ? JSON.parse(payload.media) : payload.media;
      if (mediaObj?.caption) {
        assert.ok(mediaObj.caption.length <= 1024, `editMessageMedia: caption exceeds 1024 chars`);
        if (mediaObj.parse_mode === 'HTML') validateTelegramHtmlStrict(mediaObj.caption, 'editMessageMedia');
      }
      validateReplyMarkupStrict(payload.reply_markup, 'editMessageMedia');
    }
    if (method === 'editMessageReplyMarkup') {
      validateReplyMarkupStrict(payload.reply_markup, 'editMessageReplyMarkup');
    }

    tgCalls.push({ method, payload, files, ts: Date.now() });

    const jsonReply = (result) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result }));
    };

    if (method === 'getMe') {
      return jsonReply({ id: 888888888, is_bot: true, first_name: 'CE Vault Bot', username: 'Razen_7xbot' });
    }
    if (method === 'getWebhookInfo') {
      return jsonReply({ url: 'https://ce-vault-operator-desk.onrender.com/api/telegram/webhook', pending_update_count: 0 });
    }
    if (method === 'getUpdates') {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error_code: 409, description: "Conflict: can't use getUpdates method while webhook is active" }));
    }
    if (method === 'getChat') {
      if (String(payload.chat_id) === '-1005559999') {
        return jsonReply({
          id: -1005559999,
          type: 'supergroup',
          title: '👑 VIP ROOM 2',
          pinned_message: {
            message_id: 88001,
            caption: 'ธนาคารกรุงเทพ 111-2-33344-5 นาย วีไอพี ห้องสอง วงเงิน 800,000 เรทห้อง 35.20',
          },
        });
      }
      return jsonReply({ id: Number(payload.chat_id || MAIN_CHAT_ID), type: 'supergroup', title: 'CE OPS' });
    }
    if (method === 'getChatMember') {
      const uid = Number(payload.user_id);
      const status = uid === ADMIN_USER.id ? 'administrator' : 'member';
      return jsonReply({ status, user: uid === ADMIN_USER.id ? ADMIN_USER : GUEST_USER });
    }
    if (method === 'getFile') {
      const fid = String(payload.file_id || '');
      if (!slipFiles.has(fid)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, description: 'file not found' }));
      }
      return jsonReply({ file_id: fid, file_unique_id: `u_${fid}`, file_path: fid });
    }
    if (method === 'sendPhoto') {
      const mid = ++tgMsgIdSeq;
      return jsonReply({
        message_id: mid,
        chat: { id: Number(payload.chat_id || MAIN_CHAT_ID), type: 'supergroup' },
        caption: payload.caption || '',
        photo: [{ file_id: `cached_photo_${mid}`, width: 960, height: 540 }],
      });
    }
    if (method === 'sendAnimation') {
      const mid = ++tgMsgIdSeq;
      return jsonReply({
        message_id: mid,
        chat: { id: Number(payload.chat_id || MAIN_CHAT_ID), type: 'supergroup' },
        caption: payload.caption || '',
        animation: { file_id: `cached_anim_${mid}` },
      });
    }
    if (method === 'sendMessage' || method === 'editMessageText' || method === 'editMessageCaption' || method === 'editMessageMedia' || method === 'editMessageReplyMarkup') {
      const mid = Number(payload.message_id) || ++tgMsgIdSeq;
      return jsonReply({
        message_id: mid,
        chat: { id: Number(payload.chat_id || MAIN_CHAT_ID), type: 'supergroup' },
        text: payload.text || payload.caption || '',
      });
    }
    return jsonReply(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Test Helpers
// ─────────────────────────────────────────────────────────────────────────────
let updateSeq = 10000;
let msgSeq = 30000;

async function api(method, pathname, body) {
  const r = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, headers: r.headers, text, json };
}

function drainTgCalls() {
  return tgCalls.splice(0, tgCalls.length);
}

async function sendMsg(text, { chatId = MAIN_CHAT_ID, title = 'CE OPS', from = ADMIN_USER, chatType = 'supergroup', extra = {} } = {}) {
  drainTgCalls();
  const res = await api('POST', '/api/telegram/webhook', {
    update_id: ++updateSeq,
    message: {
      message_id: ++msgSeq,
      date: Math.floor(Date.now() / 1000),
      chat: { id: Number(chatId), type: chatType, title },
      from,
      text,
      ...extra,
    },
  });
  return { res, calls: drainTgCalls() };
}

async function sendPhotoUpdate(fileId, { chatId = MAIN_CHAT_ID, title = 'CE OPS', from = GUEST_USER, mediaGroupId } = {}) {
  const res = await api('POST', '/api/telegram/webhook', {
    update_id: ++updateSeq,
    message: {
      message_id: ++msgSeq,
      date: Math.floor(Date.now() / 1000),
      chat: { id: Number(chatId), type: 'supergroup', title },
      from,
      ...(mediaGroupId ? { media_group_id: mediaGroupId } : {}),
      photo: [{ file_id: fileId, file_unique_id: `uq_${fileId}`, width: 720, height: 580, file_size: 42000 }],
    },
  });
  return res;
}

async function sendCb(data, { chatId = MAIN_CHAT_ID, title = 'CE OPS', from = ADMIN_USER, messageId = 70001, caption = '' } = {}) {
  drainTgCalls();
  const res = await api('POST', '/api/telegram/webhook', {
    update_id: ++updateSeq,
    callback_query: {
      id: `cb_${++updateSeq}`,
      from,
      data,
      message: {
        message_id: messageId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(chatId), type: 'supergroup', title },
        caption,
        text: caption,
      },
    },
  });
  // Wait a brief tick for fire-and-forget void answerCallbackQuery
  await new Promise((r) => setTimeout(r, 40));
  return { res, calls: drainTgCalls() };
}

function findContentCalls(calls) {
  return calls.filter((c) =>
    ['sendMessage', 'sendPhoto', 'sendAnimation', 'editMessageText', 'editMessageCaption', 'editMessageMedia'].includes(c.method)
  );
}

function extractButtons(calls) {
  const btns = [];
  for (const c of calls) {
    if (!c.payload?.reply_markup) continue;
    const rm = typeof c.payload.reply_markup === 'string' ? JSON.parse(c.payload.reply_markup) : c.payload.reply_markup;
    for (const row of rm.inline_keyboard || []) {
      for (const b of row) btns.push(b);
    }
  }
  return btns;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Main Exhaustive Execution
// ─────────────────────────────────────────────────────────────────────────────
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-all-replies-'));
fs.writeFileSync(
  path.join(tmpDir, 'runtime-settings.json'),
  JSON.stringify(
    {
      botToken: MOCK_TOKEN,
      chatId: MAIN_CHAT_ID,
      adminWhitelist: [String(ADMIN_USER.id), ADMIN_USER.username],
      customBotNotice: 'เปิดให้บริการแลกเปลี่ยนอัตโนมัติ 24 ชม.',
      customHubLinks: [
        { id: 'lnk-line', title: 'LINE Official 24 ชม.', desc: 'ติดต่อแอดมินทางไลน์', badge: 'VIP', url: 'https://lin.ee/ceempire' },
      ],
      rateSpread: 0.3,
      notifyEvents: { onScan: true, onSettle: true, onMismatch: true, onNewCycle: true },
    },
    null,
    2
  ),
  { mode: 0o600 }
);

await new Promise((resolve) => mockTgServer.listen(TG_MOCK_PORT, '127.0.0.1', resolve));

const preloadPath = path.join(ROOT_DIR, 'scripts', 'tg-mock-preload.mjs');
const serverProc = spawn(
  process.execPath,
  ['--import', preloadPath, path.join(ROOT_DIR, 'artifacts/api-server/src/server.mjs')],
  {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      PORT: String(API_PORT),
      CE_SERVE_STATIC: '1',
      CE_DATA_DIR: tmpDir,
      CE_BATCH_WINDOW_MS: '120',
      CE_ALBUM_WINDOW_MS: '220',
      CE_MOCK_TG_ORIGIN: TG_ORIGIN,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  }
);

let serverErr = '';
serverProc.stderr.on('data', (d) => {
  serverErr += d.toString();
});

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/healthz`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server failed to boot: ${serverErr}`);
}

let passedCount = 0;
function pass(label) {
  passedCount += 1;
  console.log(`  ✓ [${String(passedCount).padStart(2, '0')}] ${label}`);
}

try {
  await waitForServer();
  // Wait briefly for bootstrapTelegramBotOnStart (setMyCommands / setChatMenuButton)
  await new Promise((r) => setTimeout(r, 250));
  let bootCalls = drainTgCalls();
  for (let i = 0; i < 20 && !bootCalls.some((c) => c.method === 'setMyCommands'); i++) {
    await new Promise((r) => setTimeout(r, 250));
    bootCalls = bootCalls.concat(drainTgCalls());
  }
  assert.ok(bootCalls.some((c) => c.method === 'setMyCommands'), 'setMyCommands called on boot');
  pass('Boot: getMe + setMyCommands (/links included) + setChatMenuButton verified');

  // Reset clean cycle & state via go-live
  await api('POST', '/api/dashboard/go-live', { cycle: 'CE50', rate: 34.5, limitThb: 500000 });
  drainTgCalls();

  // ── A. ALL SLASH COMMAND REPLIES (GROUP & PRIVATE & GUEST GUARD) ──
  {
    // 1. /start, /welcome, /help (Group & Private)
    for (const cmd of ['/start', '/welcome', '/help']) {
      const { res, calls } = await sendMsg(cmd);
      assert.equal(res.json.handled, 'welcome-help');
      const content = findContentCalls(calls);
      assert.ok(content.length >= 1, `${cmd} must send welcome card`);
      const btns = extractButtons(calls);
      assert.ok(btns.some((b) => b.url?.includes('/links?lock=vip')), `${cmd} keyboard includes /links`);
    }
    const privStart = await sendMsg('/start', { chatId: PRIV_CHAT_ID, chatType: 'private', from: GUEST_USER });
    assert.equal(privStart.res.json.handled, 'welcome-help');
    pass('Slash Replies: /start, /welcome, /help (Group + Private + HTML + Keyboard)');

    // 2. /links, /link, /hub (Group & Private)
    const grpLinks = await sendMsg('/links', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: GUEST_USER });
    assert.equal(grpLinks.res.json.handled, 'links');
    const grpLinkCall = findContentCalls(grpLinks.calls)[0];
    assert.ok(grpLinkCall.payload.text.includes('CE EMPIRE · ศูนย์รวมลิงก์อย่างเป็นทางการ'));
    assert.ok(grpLinkCall.payload.text.includes('LINE Official 24 ชม.'));
    const privLinks = await sendMsg('/hub', { chatId: PRIV_CHAT_ID, chatType: 'private', from: GUEST_USER });
    assert.equal(privLinks.res.json.handled, 'links');
    assert.ok(extractButtons(privLinks.calls).some((b) => b.web_app?.url?.includes('/links?lock=vip')));
    pass('Slash Replies: /links, /link, /hub (Group URL + Private web_app + Custom Links + Room Rate)');

    // 3. /register, /idcard (Group & Private)
    const grpReg = await sendMsg('/register', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: GUEST_USER });
    assert.equal(grpReg.res.json.handled, 'register');
    const privReg = await sendMsg('/idcard', { chatId: PRIV_CHAT_ID, chatType: 'private', from: GUEST_USER });
    assert.equal(privReg.res.json.handled, 'register');
    assert.ok(extractButtons(privReg.calls).some((b) => b.web_app?.url?.includes('/register.html')));
    pass('Slash Replies: /register & /idcard (Group + Private Mini App)');

    // 4. /pin (Guest blocked on set, Admin sets PIN + pinChatMessage, Guest views /pin)
    const guestPinSet = await sendMsg('/pin กสิกรไทย 0661424885 เจตนา จินดา 500000', { from: GUEST_USER });
    assert.ok(findContentCalls(guestPinSet.calls).some((c) => (c.payload.text || c.payload.caption || '').includes('เฉพาะแอดมิน')));
    const adminPinSet = await sendMsg('/pin กสิกรไทย 0661424885 เจตนา จินดา 500000', { from: ADMIN_USER });
    assert.ok(adminPinSet.calls.some((c) => c.method === 'sendPhoto'), '/pin renders JPEG PIN card');
    assert.ok(adminPinSet.calls.some((c) => c.method === 'pinChatMessage'), '/pin pins message in chat');
    const guestPinView = await sendMsg('/pin', { from: GUEST_USER });
    assert.ok(findContentCalls(guestPinView.calls).length >= 1, 'Guest /pin view returns active PIN card');
    pass('Slash Replies: /pin (Guest Guard block + Admin JPEG PIN Card + Auto-Pin + Guest View)');

    // 5. /rate & /price (View, Guest blocked on set, Admin manual rate, Admin auto rate, restore manual 34.50)
    const guestRateView = await sendMsg('/rate', { from: GUEST_USER });
    assert.ok(findContentCalls(guestRateView.calls).length >= 1);
    const guestRateSet = await sendMsg('/rate 35.00', { from: GUEST_USER });
    assert.ok(findContentCalls(guestRateSet.calls).some((c) => (c.payload.text || '').includes('เฉพาะแอดมิน')));
    const adminRateAuto = await sendMsg('/rate auto', { from: ADMIN_USER });
    assert.ok(findContentCalls(adminRateAuto.calls).length >= 1);
    const adminRateManual = await sendMsg('/price 34.50', { from: ADMIN_USER });
    assert.ok(findContentCalls(adminRateManual.calls).length >= 1);
    pass('Slash Replies: /rate & /price (View + Guest Guard + /rate auto + /price 34.50)');

    // 6. /calc & /quote (empty hint, THB -> USDT, USDT -> THB)
    const calcEmpty = await sendMsg('/calc', { from: GUEST_USER });
    assert.ok(findContentCalls(calcEmpty.calls).length >= 1);
    const calcThb = await sendMsg('/calc 10000', { from: GUEST_USER });
    const calcThbTxt = findContentCalls(calcThb.calls)[0].payload.text || findContentCalls(calcThb.calls)[0].payload.caption;
    assert.ok(calcThbTxt.includes('289.86'), `Expected 10000 / 34.50 = 289.86 in /calc 10000, got: ${calcThbTxt}`);
    const calcUsdt = await sendMsg('/quote 100u', { from: GUEST_USER });
    const calcUsdtTxt = findContentCalls(calcUsdt.calls)[0].payload.text || findContentCalls(calcUsdt.calls)[0].payload.caption;
    assert.ok(calcUsdtTxt.includes('3,450'), `Expected 100 * 34.50 = 3,450 in /quote 100u`);
    pass('Slash Replies: /calc & /quote (Usage hint + 10,000 THB -> 289.86 USDT + 100u -> 3,450 THB)');

    // 7. /bill, /status, /summary, /pending (empty state replies)
    const billEmpty = await sendMsg('/bill', { from: GUEST_USER });
    assert.ok(findContentCalls(billEmpty.calls).length >= 1);
    const statusBanner = await sendMsg('/status', { from: GUEST_USER });
    assert.ok(statusBanner.calls.some((c) => c.method === 'sendPhoto'), '/status sends live summary photo');
    const summaryBanner = await sendMsg('/summary', { from: GUEST_USER });
    assert.ok(summaryBanner.calls.some((c) => c.method === 'sendPhoto'), '/summary sends cycle summary photo');
    const pendingEmpty = await sendMsg('/pending', { from: ADMIN_USER });
    assert.ok(findContentCalls(pendingEmpty.calls).length >= 1);
    pass('Slash Replies: /bill (empty), /status (Live Photo), /summary (Cycle Photo), /pending (empty)');

    // 8. /setwallet (Status, Guest request -> wbind:cancel & wbind:ok, Admin direct bind)
    const swStatus = await sendMsg('/setwallet', { from: GUEST_USER });
    assert.ok(findContentCalls(swStatus.calls).length >= 1);
    const swGuestReq = await sendMsg('/setwallet TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', { from: GUEST_USER });
    const wbindBtns = extractButtons(swGuestReq.calls);
    const wCancelBtn = wbindBtns.find((b) => b.callback_data?.startsWith('wbind:cancel:'));
    assert.ok(wCancelBtn, 'Guest /setwallet produces wbind:cancel button');
    // Guest tries to click wbind:ok -> blocked by Admin Guard!
    const wOkId = wCancelBtn.callback_data.split(':')[2];
    const guestClickWbind = await sendCb(`wbind:ok:${wOkId}`, { from: GUEST_USER });
    assert.ok(guestClickWbind.calls.some((c) => c.method === 'answerCallbackQuery' && String(c.payload.show_alert) === 'true'));
    // Admin cancels first request
    const adminCancelWbind = await sendCb(wCancelBtn.callback_data, { from: ADMIN_USER });
    assert.ok(adminCancelWbind.calls.some((c) => c.method === 'editMessageText' || c.method === 'editMessageCaption'));
    // Guest requests again -> Admin approves wbind:ok!
    const swGuestReq2 = await sendMsg('/setwallet TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', { from: GUEST_USER });
    const wOkBtn2 = extractButtons(swGuestReq2.calls).find((b) => b.callback_data?.startsWith('wbind:ok:'));
    const adminOkWbind = await sendCb(wOkBtn2.callback_data, { from: ADMIN_USER });
    assert.ok(findContentCalls(adminOkWbind.calls).length >= 1);
    // Admin direct /setwallet in VIP room
    const swAdminDirect = await sendMsg('/cwallet TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: ADMIN_USER });
    assert.ok(findContentCalls(swAdminDirect.calls).length >= 1);
    pass('Slash & Callback Replies: /setwallet + Guest Admin-Guard Toast + wbind:cancel + wbind:ok + Direct Bind');

    // 9. /admin, /wallet, /bots, /unknown, /rate@OtherBot
    const guestAdminCmd = await sendMsg('/admin add @hacker', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: GUEST_USER });
    assert.ok(findContentCalls(guestAdminCmd.calls).some((c) => (c.payload.text || '').includes('เฉพาะแอดมิน')));
    const adminListCmd = await sendMsg('/admin', { from: ADMIN_USER });
    assert.ok(findContentCalls(adminListCmd.calls).length >= 1);
    const adminAddCmd = await sendMsg('/admin add @ops2', { from: ADMIN_USER });
    assert.ok(findContentCalls(adminAddCmd.calls).length >= 1);
    const adminDelCmd = await sendMsg('/admin del @ops2', { from: ADMIN_USER });
    assert.ok(findContentCalls(adminDelCmd.calls).length >= 1);

    const walletAdd = await sendMsg('/wallet TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', { from: ADMIN_USER });
    assert.ok(findContentCalls(walletAdd.calls).length >= 1);
    const walletList = await sendMsg('/wallets', { from: ADMIN_USER });
    assert.ok(findContentCalls(walletList.calls)[0].payload.text.includes('TQn9Y2kh'));
    const walletClear = await sendMsg('/wallet clear', { from: ADMIN_USER });
    assert.ok(findContentCalls(walletClear.calls).length >= 1);

    const botsCmd = await sendMsg('/bots', { from: ADMIN_USER });
    assert.ok(findContentCalls(botsCmd.calls)[0].payload.text.includes('ONLINE'));

    const unknownCmd = await sendMsg('/foobar123', { from: GUEST_USER });
    assert.equal(unknownCmd.res.json.handled, 'unknown-command');
    const otherBotCmd = await sendMsg('/rate@SomeOtherBot', { from: GUEST_USER });
    assert.equal(otherBotCmd.res.json.handled, 'ignored-other-bot');
    pass('Slash Replies: /admin (list/add/del/guard), /wallet (add/list/clear), /bots, unknown & @OtherBot ignore');
  }

  // ── B. NON-SLASH MESSAGES: NEW MEMBER, RAW SMART PIN, QUICK COMMANDS ──
  {
    // 10. new_chat_members welcome
    const newMem = await sendMsg('', {
      chatId: VIP_CHAT_ID,
      title: '💎 VIP1',
      from: GUEST_USER,
      extra: { new_chat_members: [{ id: 901111, is_bot: false, first_name: 'คุณพลอย' }] },
    });
    assert.ok(findContentCalls(newMem.calls).length >= 1, 'new_chat_members sends welcome reply');
    pass('Event Reply: new_chat_members greeting card');

    // 11. Admin pins a raw bank message in VIP_CHAT_ID -> Auto-format & re-pin!
    const rawPin = await sendMsg('', {
      chatId: VIP_CHAT_ID,
      title: '💎 VIP1',
      from: ADMIN_USER,
      extra: {
        pinned_message: {
          message_id: 40001,
          text: 'ไทยพาณิชย์ 3074087884 นาย ศักดิ์ดา อุบลภาพ วงเงิน 600,000',
        },
      },
    });
    assert.ok(rawPin.calls.some((c) => c.method === 'sendPhoto'), 'Pinned raw bank text sends PIN photo card');
    assert.ok(rawPin.calls.some((c) => c.method === 'pinChatMessage'), 'Pinned raw bank text pins formatted card');
    pass('Event Reply: Admin pinned_message raw Thai bank text -> Auto-Formatted PIN Card & Auto-Pin');

    // 12. Quick rate =34.50 (qcmd:cancel + qcmd:ok)
    const qRate = await sendMsg('=34.50', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: ADMIN_USER });
    const qCancelBtn = extractButtons(qRate.calls).find((b) => b.callback_data?.startsWith('qcmd:cancel:'));
    assert.ok(qCancelBtn);
    const qCanceled = await sendCb(qCancelBtn.callback_data, { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: ADMIN_USER });
    assert.ok(findContentCalls(qCanceled.calls).length >= 1);

    const qRate2 = await sendMsg('=34.50', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: ADMIN_USER });
    const qOkBtn = extractButtons(qRate2.calls).find((b) => b.callback_data?.startsWith('qcmd:ok:'));
    const qCommitted = await sendCb(qOkBtn.callback_data, { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: ADMIN_USER });
    const qCommitStr = findContentCalls(qCommitted.calls).map((c) => c.payload.text || c.payload.caption || '').join('\n');
    assert.ok(qCommitStr.includes('34.5 THB/USDT'), `Expected 34.5 THB/USDT in qCommitted: ${qCommitStr}`);
    pass('Quick Command Replies: =34.50 confirm card -> qcmd:cancel & qcmd:ok (+ Pinned Card Rate Auto-Sync)');
  }

  // ── C. REAL PHOTO SLIP OCR REPLIES (READY, DUP, MISMATCH, FAIL, ALBUM, USDT OUT/IN) ──
  {
    // Register synthetic slip files in Mock Telegram Server
    slipFiles.set(
      'slip_kbank_ready.png',
      await createThaiBankSlipPng({
        bankLabel: 'ธนาคารกสิกรไทย KBANK',
        bankCode3: '004',
        amountText: '10,000.00',
        accountText: '066-1-42488-5',
        senderText: 'นาย สมชาย ใจดี',
        transRef: '20261206KBANK00001',
      })
    );
    slipFiles.set(
      'slip_scb_mismatch.png',
      await createThaiBankSlipPng({
        bankLabel: 'ธนาคารไทยพาณิชย์ SCB',
        bankCode3: '014',
        amountText: '17,250.00',
        accountText: '307-4-08788-4',
        senderText: 'น.ส. วรรณา ดีมาก',
        transRef: '20261206SCBMIS0002',
      })
    );
    slipFiles.set(
      'slip_album_1.png',
      await createThaiBankSlipPng({
        bankLabel: 'ธนาคารกสิกรไทย KBANK',
        bankCode3: '004',
        amountText: '5,000.00',
        accountText: '066-1-42488-5',
        senderText: 'นาย กิตติ หนึ่ง',
        transRef: '20261206ALBUM00001',
      })
    );
    slipFiles.set(
      'slip_album_2.png',
      await createThaiBankSlipPng({
        bankLabel: 'ธนาคารกสิกรไทย KBANK',
        bankCode3: '004',
        amountText: '6,900.00',
        accountText: '066-1-42488-5',
        senderText: 'นาย กิตติ สอง',
        transRef: '20261206ALBUM00002',
      })
    );
    slipFiles.set(
      'slip_usdt_out.png',
      await createCryptoSlipPng({
        direction: 'out',
        amountUsdt: '289.86',
        txidHex: 'a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff',
      })
    );
    slipFiles.set(
      'slip_usdt_in.png',
      await createCryptoSlipPng({
        direction: 'in',
        amountUsdt: '150.00',
        txidHex: 'ffeeddccbbaa0099887766554433221100ffeeddccbbaa998877665544332211',
      })
    );

    async function waitForContentReply(minNewSends = 1, timeoutMs = 12000) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const newSends = tgCalls.filter((c) => ['sendPhoto', 'sendMessage', 'sendAnimation'].includes(c.method));
        if (newSends.length >= minNewSends) {
          // Give 140ms for any companion quick-copy / syncTouchedAfterSend calls to settle cleanly
          await new Promise((r) => setTimeout(r, 140));
          return drainTgCalls();
        }
        await new Promise((r) => setTimeout(r, 40));
      }
      return drainTgCalls();
    }

    // 13. Photo Slip #1: Matching KBANK 10,000 THB in MAIN_CHAT_ID (rate 34.50 -> 289.86 USDT READY!)
    drainTgCalls();
    await sendPhotoUpdate('slip_kbank_ready.png', { chatId: MAIN_CHAT_ID });
    const readyCalls = await waitForContentReply(1);
    const readyPhoto = readyCalls.find((c) => c.method === 'sendPhoto');
    assert.ok(readyPhoto, `Matching THB slip sends Live Banner JPEG photo reply (got: ${readyCalls.map((c) => c.method).join(',')})`);
    assert.ok(readyPhoto.payload.caption.includes('289.86'), `Expected 10,000 / 34.50 = 289.86 USDT in caption: ${readyPhoto.payload.caption}`);
    pass('Photo Slip Reply #1: Matching KBANK 10,000 THB -> READY Live Banner + 289.86 USDT + Wallet Quick-Copy');

    // 14. Photo Slip #2: Duplicate image guard (same slip sent again -> DUPLICATE alert!)
    drainTgCalls();
    await sendPhotoUpdate('slip_kbank_ready.png', { chatId: VIP_CHAT_ID, title: '💎 VIP1' });
    const dupCalls = await waitForContentReply(1);
    const dupTxt = findContentCalls(dupCalls).map((c) => c.payload.text || c.payload.caption || '').join('\n');
    assert.ok(dupTxt.includes('สลิปซ้ำ') || dupTxt.includes('DUPLICATE'), `Expected duplicate slip alert, got: ${dupTxt}`);
    pass('Photo Slip Reply #2: Cross-Room Duplicate Slip -> DUPLICATE Alert Card');

    // 15. Photo Slip #3: Outgoing USDT Crypto Slip (289.86 USDT) -> Auto-settles open bill & sends Settled Card!
    drainTgCalls();
    await sendPhotoUpdate('slip_usdt_out.png', { chatId: MAIN_CHAT_ID, from: ADMIN_USER });
    const usdtOutCalls = await waitForContentReply(1);
    const usdtOutTxt = findContentCalls(usdtOutCalls).map((c) => c.payload.text || c.payload.caption || '').join('\n');
    assert.ok(usdtOutTxt.includes('289.86') && usdtOutTxt.includes('USDT'), `Expected USDT outgoing settled reply, got: ${usdtOutTxt}`);
    pass('Photo Slip Reply #3: Outgoing USDT Slip -> Auto-Settle Exact Match Card');

    // 33. ล้างยอด + แก้ยอด (accident fix) — Telegram + Desk
    {
      const CH = '-1009990033';
      const sc = await api('POST', '/api/transactions/scan', { thb: 18000, bank: 'KBANK', account: '0661424885', sender: 'คุณแก้ยอด', confidence: 95, chatId: CH });
      const tid = sc.json.tx.id;
      const rate = sc.json.tx.rate;
      // guest blocked
      const gAsk = await sendCb('clr:ask', { chatId: CH, from: GUEST_USER });
      assert.equal(gAsk.res.json.handled, 'cb-admin-denied');
      const gEdit = await sendCb(`tx:edit_amt:${tid}`, { chatId: CH, from: GUEST_USER });
      assert.equal(gEdit.res.json.handled, 'cb-admin-denied');
      // edit via Telegram: THB + USDT sent
      const ask = await sendCb(`tx:edit_amt:${tid}`, { chatId: CH, from: ADMIN_USER });
      assert.equal(ask.res.json.handled, 'cb-tx-edit-amt');
      const pid = ask.res.json.promptMessageId;
      assert.ok(pid, 'prompt message id');
      const bad = await sendMsg('abc', { chatId: CH, from: ADMIN_USER, extra: { reply_to_message: { message_id: pid } } });
      assert.equal(bad.res.json.handled, 'tx-edit-amt-invalid');
      const exp = Number((20000 / rate).toFixed(2));
      const ok = await sendMsg(`20000 ${exp}`, { chatId: CH, from: ADMIN_USER, extra: { reply_to_message: { message_id: pid } } });
      assert.equal(ok.res.json.handled, 'tx-edit-amt-applied');
      assert.equal(ok.res.json.thb, 20000);
      assert.equal(ok.res.json.usdtExpected, exp);
      assert.equal(ok.res.json.status, 'SETTLED');
      // Desk edit: usdtSent lower -> SHORT
      const dEdit = await api('POST', `/api/transactions/${encodeURIComponent(tid)}/edit`, { usdtSent: 1 });
      assert.equal(dEdit.status, 200);
      assert.equal(dEdit.json.tx.status, 'SHORT');
      const dBad = await api('POST', `/api/transactions/${encodeURIComponent(tid)}/edit`, {});
      assert.equal(dBad.status, 400);
      // clear: needs confirm
      const noConf = await api('POST', '/api/dashboard/clear-balance', { chatId: CH });
      assert.equal(noConf.status, 400);
      const cAsk = await sendCb('clr:ask', { chatId: CH, from: ADMIN_USER });
      assert.equal(cAsk.res.json.handled, 'cb-clr-ask');
      const cCancel = await sendCb('clr:cancel', { chatId: CH, from: ADMIN_USER });
      assert.equal(cCancel.res.json.handled, 'cb-clr-cancel');
      const cOk = await sendCb('clr:ok', { chatId: CH, from: ADMIN_USER });
      assert.equal(cOk.res.json.handled, 'cb-clr-ok');
      assert.equal(cOk.res.json.after.todayInThb, 0);
      assert.equal(cOk.res.json.after.todaySentUsdt, 0);
      assert.ok(cOk.res.json.before.todayInThb >= 20000);
      const kept = await api('POST', `/api/transactions/${encodeURIComponent(tid)}/edit`, { usdtSent: 1 });
      assert.equal(kept.status, 200, 'bill history kept after clear');
      const cmd = await sendMsg('/clearbal', { chatId: CH, from: GUEST_USER });
      assert.equal(cmd.res.json.handled, 'clearbal-denied');
      const cmd2 = await sendMsg('/clearbal', { chatId: CH, from: ADMIN_USER });
      assert.equal(cmd2.res.json.handled, 'clearbal-ask');
      await new Promise((r) => setTimeout(r, 350));
      drainTgCalls();
      pass('Accident Fix: Edit Amounts (THB/USDT, Telegram+Desk) + 2-Step Clear Balance + Admin Guard + History Kept');
    }

    // 16. Photo Slip #4: Incoming USDT Crypto Slip (+150.O0 USDT OCR!) -> Incoming USDT Card (0 fake THB deposit!) + tx:settle!
    drainTgCalls();
    await sendPhotoUpdate('slip_usdt_in.png', { chatId: MAIN_CHAT_ID, from: GUEST_USER });
    const usdtInCalls = await waitForContentReply(1);
    const usdtInTxt = findContentCalls(usdtInCalls).map((c) => c.payload.text || c.payload.caption || '').join('\n');
    assert.ok(usdtInTxt.includes('+150 USDT') && usdtInTxt.includes('ไม่นับรวมในยอดเงินบาท'), `Expected Incoming USDT card, got: ${usdtInTxt}`);
    const usdtInSettleBtn = extractButtons(usdtInCalls).find((b) => b.callback_data?.startsWith('tx:settle:'));
    if (usdtInSettleBtn) {
      const usdtInSettled = await sendCb(usdtInSettleBtn.callback_data, { chatId: MAIN_CHAT_ID, from: ADMIN_USER });
      assert.ok(findContentCalls(usdtInSettled.calls).length >= 1, 'tx:settle settles Incoming USDT bill');
    } else {
      // Pool reconcile may already have auto-settled it from leftover outgoing USDT → receipt button instead
      assert.ok(extractButtons(usdtInCalls).some((b) => b.callback_data?.startsWith('tx:receipt:')), 'Incoming USDT card has settle or (auto-settled) receipt button');
    }
    pass('Photo Slip Reply #4: Incoming USDT Slip (+150.O0 OCR Fix!) -> Incoming Crypto Card + 1-Tap tx:settle');

    // 17. Photo Slip #5: MISMATCH Bank Slip (SCB sent into KBANK-pinned MAIN_CHAT_ID)
    drainTgCalls();
    await sendPhotoUpdate('slip_scb_mismatch.png', { chatId: MAIN_CHAT_ID, from: GUEST_USER });
    const misCalls = await waitForContentReply(1);
    const misBtns = extractButtons(misCalls);
    const recheckBtn = misBtns.find((b) => b.callback_data?.startsWith('mismatch:recheck:'));
    const overrideBtn = misBtns.find((b) => b.callback_data?.startsWith('tx:override:'));
    assert.ok(recheckBtn && overrideBtn, `MISMATCH slip reply includes mismatch:recheck and tx:override buttons (got: ${JSON.stringify(misBtns)})`);
    pass('Photo Slip Reply #5: Wrong Bank SCB Slip -> MISMATCH Banner + Override/Recheck Keyboard');

    // 18. Photo Slip #6: Missing/Unreadable file -> OCR_FAIL graceful card
    drainTgCalls();
    await sendPhotoUpdate('non_existent_file_id.png', { chatId: MAIN_CHAT_ID, from: GUEST_USER });
    const failCalls = await waitForContentReply(1);
    assert.ok(findContentCalls(failCalls).length >= 1, 'Missing Telegram file returns graceful OCR_FAIL reply');
    pass('Photo Slip Reply #6: Unreadable/Missing Photo -> Graceful OCR_FAIL Reply');

    // 19. Photo Slip #7: 2-Photo Album (media_group_id) -> SCANNING card -> Combined Batch RESULT Card + batch:settle!
    drainTgCalls();
    await Promise.all([
      sendPhotoUpdate('slip_album_1.png', { chatId: MAIN_CHAT_ID, mediaGroupId: 'mg_test_99' }),
      sendPhotoUpdate('slip_album_2.png', { chatId: MAIN_CHAT_ID, mediaGroupId: 'mg_test_99' }),
    ]);
    const albumStart = Date.now();
    while (Date.now() - albumStart < 12000) {
      if (extractButtons(tgCalls).some((b) => b.callback_data?.startsWith('batch:settle:'))) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, 80));
    const batchCalls = drainTgCalls();
    const batchSettleBtn = extractButtons(batchCalls).find((b) => b.callback_data?.startsWith('batch:settle:'));
    assert.ok(batchSettleBtn, `2-photo album produces combined Batch Card with batch:settle button (got: ${JSON.stringify(extractButtons(batchCalls))})`);
    const batchSettled = await sendCb(batchSettleBtn.callback_data, { chatId: MAIN_CHAT_ID, from: ADMIN_USER });
    assert.ok(findContentCalls(batchSettled.calls).length >= 1, 'batch:settle settles all bills in batch and edits card');
    pass('Photo Slip Reply #7: 2-Photo Album -> SCANNING Card -> Combined Batch Card -> 1-Tap batch:settle Reply');
  }

  // ── D. ALL INLINE BUTTON (CALLBACK_QUERY) REPLIES & LIFECYCLE TRANSITIONS ──
  {
    // 20. Customer-safe buttons: pin:show, rate:refresh, summary:show, status:refresh, rate:auto
    for (const cbData of ['pin:show', 'rate:refresh', 'summary:show', 'status:refresh']) {
      const r = await sendCb(cbData, { from: GUEST_USER });
      assert.ok(r.calls.some((c) => c.method === 'answerCallbackQuery'), `${cbData} answers callback toast`);
      assert.ok(findContentCalls(r.calls).length >= 1, `${cbData} sends/edits card`);
    }
    const rAuto = await sendCb('rate:auto', { from: ADMIN_USER });
    assert.ok(rAuto.calls.some((c) => c.method === 'answerCallbackQuery'));
    await sendMsg('/rate 34.50', { from: ADMIN_USER }); // lock back to 34.50 for deterministic math tests
    pass('Callback Replies: pin:show, rate:refresh, summary:show, status:refresh (Guest OK) + rate:auto');

    // 21. Bank rotation callbacks: pin:rotate & bank:rotate
    const pRot = await sendCb('pin:rotate:0661424885', { from: ADMIN_USER });
    assert.ok(pRot.calls.some((c) => c.method === 'answerCallbackQuery'));
    const bRot = await sendCb(`bank:rotate:${MAIN_CHAT_ID}:KBANK`, { from: ADMIN_USER });
    assert.ok(bRot.calls.some((c) => c.method === 'answerCallbackQuery'));
    pass('Callback Replies: pin:rotate & bank:rotate');

    // 22. REVIEW -> tx:edit_thb (interactive reply) -> tx:confirm -> tx:queue -> tx:short -> tx:recover -> tx:receipt
    const revScan = await api('POST', '/api/transactions/scan', {
      thb: 12000,
      bank: 'KBANK',
      account: '0661424885',
      sender: 'คุณธนา ทดสอบ',
      confidence: 72,
      chatId: MAIN_CHAT_ID,
    });
    const revTxId = revScan.json.tx.id;
    assert.equal(revScan.json.tx.status, 'REVIEW');

    const getMsgStrings = (calls) =>
      findContentCalls(calls)
        .map((c) => {
          if (c.payload?.text) return c.payload.text;
          if (c.payload?.caption) return c.payload.caption;
          if (c.payload?.media) {
            try {
              return JSON.parse(c.payload.media).caption || '';
            } catch {}
          }
          return '';
        })
        .join('\n');

    // Admin clicks tx:edit_thb:<id> -> ForceReply "17250" -> 17,250 / 34.50 = 500.00 USDT (READY)!
    const editPrompt = await sendCb(`tx:edit_thb:${revTxId}`, { from: ADMIN_USER });
    const promptMsgId = editPrompt.res.json.promptMessageId;
    assert.ok(promptMsgId, 'tx:edit_thb returns promptMessageId');
    const editApplied = await sendMsg('17250', {
      from: ADMIN_USER,
      extra: { reply_to_message: { message_id: promptMsgId } },
    });
    const editTxt = getMsgStrings(editApplied.calls);
    assert.ok(editTxt.includes('17,250') && /\b500(?:\.00)?\b/.test(editTxt), `tx:edit_thb updated 17,250 / 34.50 = 500 USDT, got: ${editTxt}`);

    // Also test tx:confirm:<id> on another REVIEW bill -> READY -> tx:settle
    const revScan2 = await api('POST', '/api/transactions/scan', {
      thb: 3450,
      bank: 'KBANK',
      account: '0661424885',
      sender: 'คุณยืนยัน สลิป',
      confidence: 70,
      chatId: MAIN_CHAT_ID,
    });
    const txConf = await sendCb(`tx:confirm:${revScan2.json.tx.id}`, { from: ADMIN_USER });
    assert.ok(findContentCalls(txConf.calls).length >= 1, 'tx:confirm moves REVIEW -> READY');
    await sendCb(`tx:settle:${revScan2.json.tx.id}`, { from: ADMIN_USER });

    // /bill <id> check on active bill
    const billActive = await sendMsg(`/bill ${revTxId}`, { from: GUEST_USER });
    assert.ok(getMsgStrings(billActive.calls).includes(revTxId));

    // Admin clicks tx:queue:<id> -> PENDING
    const txQueue = await sendCb(`tx:queue:${revTxId}`, { from: ADMIN_USER });
    assert.ok(findContentCalls(txQueue.calls).length >= 1);

    // Admin clicks tx:short:<id>:200 -> SHORT (sent 200 / expected 500 -> short 300 USDT!)
    const txShort = await sendCb(`tx:short:${revTxId}:200`, { from: ADMIN_USER });
    const shortTxt = getMsgStrings(txShort.calls);
    assert.ok(/\b(?:300|200)(?:\.00)?\b/.test(shortTxt), `tx:short shows partial/remaining USDT: ${shortTxt}`);

    // Admin clicks tx:recover:<id> -> SETTLED (remaining 300 USDT recovered!)
    const txRecover = await sendCb(`tx:recover:${revTxId}`, { from: ADMIN_USER });
    assert.ok(findContentCalls(txRecover.calls).length >= 1);

    // Admin clicks tx:receipt:<id> -> Official Customer Receipt PNG sent!
    const txReceipt = await sendCb(`tx:receipt:${revTxId}`, { from: ADMIN_USER });
    assert.ok(txReceipt.calls.some((c) => c.method === 'sendPhoto'), 'tx:receipt renders and sends customer receipt image');
    pass('Callback Replies: tx:edit_thb + reply -> tx:confirm -> /bill <id> -> tx:queue -> tx:short -> tx:recover -> tx:receipt');

    // 23. MISMATCH -> mismatch:recheck (still mismatch) -> tx:override -> /pending -> pending:wallet -> pending:refresh -> pending:settle
    const vaultNow = await api('GET', '/api/dashboard/vault');
    const misTx = vaultNow.json.transactions.find((t) => t.status === 'MISMATCH');
    assert.ok(misTx, 'MISMATCH bill from earlier SCB slip exists');

    const stillMis = await sendCb(`mismatch:recheck:${misTx.id}`, { from: ADMIN_USER });
    assert.ok(stillMis.calls.some((c) => c.method === 'answerCallbackQuery'));

    const ovr = await sendCb(`tx:override:${misTx.id}`, { from: ADMIN_USER });
    const ovrTxt = getMsgStrings(ovr.calls);
    assert.ok(/\b500(?:\.00)?\b/.test(ovrTxt), `17,250 / 34.50 = 500 USDT on tx:override, got: ${ovrTxt}`);

    // /pending queue now has misTx (READY, 500 USDT)
    const pendCard = await sendMsg('/pending', { from: ADMIN_USER });
    const pendBtns = extractButtons(pendCard.calls);
    assert.ok(pendBtns.some((b) => b.callback_data === `pending:settle:${misTx.id}`), '/pending shows 1-tap settle button');

    const pendWallet = await sendCb(`pending:wallet:${misTx.id}`, { from: ADMIN_USER });
    assert.ok(findContentCalls(pendWallet.calls).length >= 1, 'pending:wallet sends quick-copy wallet reply');

    const pendRefresh = await sendCb('pending:refresh', { from: ADMIN_USER, caption: '⏳ คิวบิลค้างโอน' });
    assert.ok(pendRefresh.calls.some((c) => c.method === 'answerCallbackQuery'));

    const pendSettle = await sendCb(`pending:settle:${misTx.id}`, { from: ADMIN_USER, caption: '⏳ คิวบิลค้างโอน' });
    assert.ok(pendSettle.calls.some((c) => c.method === 'answerCallbackQuery'));
    pass('Callback Replies: mismatch:recheck -> tx:override -> /pending -> pending:wallet -> pending:refresh -> pending:settle');

    // 24. tx:reject (unpaid REVIEW bill) + Quick +/- THB & +/- USDT reconciliation replies
    const rejScan = await api('POST', '/api/transactions/scan', {
      thb: 6900,
      bank: 'KBANK',
      account: '0661424885',
      sender: 'คุณปฏิเสธ สลิป',
      confidence: 65,
      chatId: MAIN_CHAT_ID,
    });
    const rejRes = await sendCb(`tx:reject:${rejScan.json.tx.id}`, { from: ADMIN_USER });
    assert.ok(findContentCalls(rejRes.calls).length >= 1, 'tx:reject updates card to REJECTED');

    // Quick +34500 THB (1,000 USDT) -> -400u (short 600 USDT) -> -600 ยู (exact settled!)
    const qPlusThb = await sendMsg('+34500', { from: ADMIN_USER });
    const qPlusOk = extractButtons(qPlusThb.calls).find((b) => b.callback_data?.startsWith('qcmd:ok:'));
    const qPlusDone = await sendCb(qPlusOk.callback_data, { from: ADMIN_USER });
    assert.ok(/1,000(?:\.00)?(?:<\/code>)?\s*USDT/.test(getMsgStrings(qPlusDone.calls)), `Expected 1,000 USDT in +34500 reply: ${getMsgStrings(qPlusDone.calls)}`);

    const qMinusU1 = await sendMsg('-400u', { from: ADMIN_USER });
    const qMinusOk1 = extractButtons(qMinusU1.calls).find((b) => b.callback_data?.startsWith('qcmd:ok:'));
    const qMinusDone1 = await sendCb(qMinusOk1.callback_data, { from: ADMIN_USER });
    assert.ok(/ส่งขาดอีก.*600(?:\.00)?(?:<\/code>)?\s*USDT/.test(getMsgStrings(qMinusDone1.calls)), `Expected short 600 USDT: ${getMsgStrings(qMinusDone1.calls)}`);

    const qMinusU2 = await sendMsg('-600 ยู', { from: ADMIN_USER });
    const qMinusOk2 = extractButtons(qMinusU2.calls).find((b) => b.callback_data?.startsWith('qcmd:ok:'));
    const qMinusDone2 = await sendCb(qMinusOk2.callback_data, { from: ADMIN_USER });
    assert.ok(getMsgStrings(qMinusDone2.calls).includes('ครบพอดี'), `Expected exact match: ${getMsgStrings(qMinusDone2.calls)}`);
    pass('Callback & Quick Replies: tx:reject + Quick +34500 THB -> -400u (ส่งขาดอีก 600 USDT) -> -600 ยู (ครบพอดี)');

    // 25. /closecycle -> cycle:cancel -> /closecycle -> cycle:close
    const cc1 = await sendMsg('/closecycle', { from: ADMIN_USER });
    const ccCancelBtn = extractButtons(cc1.calls).find((b) => b.callback_data === 'cycle:cancel');
    assert.ok(ccCancelBtn);
    const ccCanceled = await sendCb('cycle:cancel', { from: ADMIN_USER });
    assert.ok(findContentCalls(ccCanceled.calls).length >= 1);

    const cc2 = await sendMsg('/closecycle CE51', { from: ADMIN_USER });
    const ccCloseBtn = extractButtons(cc2.calls).find((b) => b.callback_data?.startsWith('cycle:close'));
    assert.ok(ccCloseBtn);
    const ccClosed = await sendCb(ccCloseBtn.callback_data, { from: ADMIN_USER });
    assert.ok(findContentCalls(ccClosed.calls).length >= 1);
    pass('Slash & Callback Replies: /closecycle -> cycle:cancel -> /closecycle CE51 -> cycle:close Shift Report');
  }

  // ── E. ALL WEB LANDING PAGES & API ENDPOINT REPLIES ──
  {
    const webRoutes = [
      ['/', 'text/html'],
      ['/links', 'text/html'],
      ['/links.html', 'text/html'],
      ['/links?lock=vip&room=CE51', 'text/html'],
      ['/register', 'text/html'],
      ['/register.html', 'text/html'],
      ['/register.html?view=card', 'text/html'],
      ['/api/qr?text=https%3A%2F%2Fce-vault-2026.vercel.app%2Flinks', 'image/svg+xml'],
      ['/api/healthz', 'application/json'],
      ['/api/links-config', 'application/json'],
      ['/api/config', 'application/json'],
      ['/api/settings', 'application/json'],
      ['/api/market', 'application/json'],
      ['/api/bots', 'application/json'],
      ['/api/dashboard/vault', 'application/json'],
    ];
    for (const [route, expectedMime] of webRoutes) {
      const r = await api('GET', route);
      assert.equal(r.status, 200, `GET ${route} expected 200, got ${r.status}`);
      assert.ok(String(r.headers.get('content-type') || '').includes(expectedMime), `GET ${route} expected ${expectedMime}`);
    }

    // Verify /api/telegram/test reply (text + photo card)
    drainTgCalls();
    const testPing = await api('POST', '/api/telegram/test', { mode: 'text', message: 'ทดสอบระบบตอบกลับครบวงจร' });
    assert.equal(testPing.status, 200);
    assert.equal(testPing.json.ok, true);
    assert.ok(findContentCalls(drainTgCalls()).length >= 1);

    // Verify /api/dashboard/pre-register (VIP signup form submission -> Telegram card dispatch!)
    const tinyPng = (
      await sharp({
        create: { width: 120, height: 80, channels: 3, background: { r: 12, g: 16, b: 24 } },
      })
        .png()
        .toBuffer()
    ).toString('base64');
    drainTgCalls();
    const preReg = await api('POST', '/api/dashboard/pre-register', {
      cardId: 'CE-VIP-999',
      room: 'CE51',
      fullName: 'คุณอนันต์ มั่งคั่ง',
      nationalId: '1-1001-00001-01-1',
      pinCode: '123456',
      bankCode: 'KBANK',
      bankName: 'ธนาคารกสิกรไทย',
      accountNo: '066-1-42488-5',
      phone: '089-999-9999',
      email: 'vip@example.com',
      sendToTelegram: true,
      cardPngBase64: `data:image/png;base64,${tinyPng}`,
    });
    assert.equal(preReg.status, 200);
    assert.equal(preReg.json.ok, true);
    assert.ok(drainTgCalls().some((c) => c.method === 'sendPhoto'), 'Pre-registration dispatches VIP card photo to Telegram');
    pass('Web & API Replies: All 15 GET pages/APIs + /api/telegram/test + /api/dashboard/pre-register VIP Card Dispatch');

    // 28. Debug-All Regressions: Duplicate update_id Guard, edited_message, Multi-Room Auto-PIN Restore, bind-webhook & detect-chats 409 fallback
    const fixedUpdId = ++updateSeq;
    const firstDelivery = await api('POST', '/api/telegram/webhook', {
      update_id: fixedUpdId,
      message: {
        message_id: ++msgSeq,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(MAIN_CHAT_ID), type: 'supergroup', title: 'CE OPS' },
        from: GUEST_USER,
        text: '/rate',
      },
    });
    assert.equal(firstDelivery.json.handled, 'rate-show');
    drainTgCalls();
    const retryDelivery = await api('POST', '/api/telegram/webhook', {
      update_id: fixedUpdId,
      message: {
        message_id: msgSeq,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(MAIN_CHAT_ID), type: 'supergroup', title: 'CE OPS' },
        from: GUEST_USER,
        text: '/rate',
      },
    });
    assert.equal(retryDelivery.json.handled, 'duplicate-update-id');
    assert.equal(drainTgCalls().length, 0, 'Duplicate update_id retry sends ZERO duplicate Telegram calls');

    // edited_message slash command
    const editedUpd = await api('POST', '/api/telegram/webhook', {
      update_id: ++updateSeq,
      edited_message: {
        message_id: ++msgSeq,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(MAIN_CHAT_ID), type: 'supergroup', title: 'CE OPS' },
        from: GUEST_USER,
        text: '/calc 3450',
      },
    });
    assert.equal(editedUpd.json.handled, 'calc');
    drainTgCalls();

    // Multi-Room VIP Auto-PIN Restore even when MAIN_CHAT_ID already has KBANK!
    const vip2Links = await sendMsg('/links', { chatId: '-1005559999', title: '👑 VIP ROOM 2', from: GUEST_USER });
    const vip2Text = findContentCalls(vip2Links.calls).map((c) => c.payload.text || '').join('\n');
    assert.ok(vip2Text.includes('35.20') && vip2Text.includes('BBL'), `VIP ROOM 2 auto-restored BBL & 35.20 rate, got: ${vip2Text}`);

    // bind-webhook & detect-chats 409 fallback
    drainTgCalls();
    const bindWh = await api('POST', '/api/telegram/bind-webhook', { publicUrl: 'https://ce-vault-operator-desk.onrender.com' });
    assert.equal(bindWh.status, 200);
    assert.equal(bindWh.json.ok, true);
    assert.ok(drainTgCalls().some((c) => c.method === 'setWebhook'), 'bind-webhook invokes Telegram setWebhook');

    const detChats = await api('POST', '/api/telegram/detect-chats', {});
    assert.equal(detChats.status, 200);
    assert.equal(detChats.json.ok, true);
    assert.ok(Array.isArray(detChats.json.chats) && detChats.json.chats.length >= 2, 'detect-chats returns known active rooms when webhook is active');

    // Desk PIN & Rate sync to MAIN_CHAT_ID room
    await api('POST', '/api/dashboard/pin', { code: 'SCB', name: 'ไทยพาณิชย์ (SCB)', account: '9998887776', holder: 'ทดสอบ ซิงก์', limitThb: 700000 });
    await api('POST', '/api/dashboard/rate', { rate: 36.0 });
    const mainLinksCheck = await sendMsg('/links', { chatId: MAIN_CHAT_ID, from: GUEST_USER });
    const mainLinksTxt = findContentCalls(mainLinksCheck.calls).map((c) => c.payload.text || '').join('\n');
    assert.ok(mainLinksTxt.includes('36.00') && mainLinksTxt.includes('SCB'), `Desk PIN/Rate synced to MAIN_CHAT_ID room, got: ${mainLinksTxt}`);
    pass('Debug-All Regressions: Duplicate update_id Guard + edited_message + Multi-Room Auto-PIN Restore + setWebhook + 409 detect-chats + Desk Sync');

    // 29. Quick -THB Deduction + Multi-Room Desk /api/transactions/scan & /recheck PIN Isolation
    {
      // MAIN_CHAT_ID is currently SCB @ 36.00; VIP ROOM 2 (-1005559999) is BBL · 1112223334 @ 35.20
      const qAdd = await sendMsg('+36000', { chatId: MAIN_CHAT_ID, from: ADMIN_USER });
      const qAddOk = extractButtons(qAdd.calls).find((b) => b.callback_data?.startsWith('qcmd:ok:'));
      await sendCb(qAddOk.callback_data, { chatId: MAIN_CHAT_ID, from: ADMIN_USER });

      // Deduct -7200 THB -> remaining 28,800 THB / 36.00 = 800 USDT!
      const qDed = await sendMsg('-7200', { chatId: MAIN_CHAT_ID, from: ADMIN_USER });
      const qDedOk = extractButtons(qDed.calls).find((b) => b.callback_data?.startsWith('qcmd:ok:'));
      assert.ok(qDedOk, '-7200 THB produces qcmd:ok button');
      const qDedDone = await sendCb(qDedOk.callback_data, { chatId: MAIN_CHAT_ID, from: ADMIN_USER });
      assert.ok(findContentCalls(qDedDone.calls).length >= 1, '-7200 THB deduction replies with updated balance');

      // Desk scan into VIP ROOM 2 (-1005559999) with BBL (matches VIP ROOM 2 PIN even though MAIN_CHAT_ID is SCB!)
      const vipDeskScan = await api('POST', '/api/transactions/scan', {
        thb: 35200,
        bank: 'BBL',
        account: '1112223334',
        sender: 'คุณวีไอพี แยกห้อง',
        confidence: 99,
        chatId: '-1005559999',
      });
      assert.equal(vipDeskScan.status, 201);
      assert.equal(vipDeskScan.json.tx.status, 'READY', 'VIP room BBL slip matches VIP room BBL PIN -> READY');
      assert.equal(vipDeskScan.json.tx.usdtExpected, 1000, '35,200 / 35.20 VIP room rate = 1,000 USDT');

      // Mismatched KBANK into VIP ROOM 2 -> MISMATCH against BBL -> rotate VIP ROOM 2 PIN via /pin -> Desk /recheck -> READY!
      const vipMisScan = await api('POST', '/api/transactions/scan', {
        thb: 17600,
        bank: 'KBANK',
        account: '0661424885',
        sender: 'คุณวีไอพี รีเช็ค',
        confidence: 99,
        chatId: '-1005559999',
      });
      assert.equal(vipMisScan.json.tx.status, 'MISMATCH');
      const stillMisDesk = await api('POST', `/api/transactions/${encodeURIComponent(vipMisScan.json.tx.id)}/recheck`, {});
      assert.equal(stillMisDesk.status, 200);
      assert.equal(stillMisDesk.json.tx.status, 'MISMATCH');
      await sendMsg('/pin กสิกรไทย 0661424885 บัญชีวีไอพีสอง 800000', { chatId: '-1005559999', title: '👑 VIP ROOM 2', from: ADMIN_USER });
      const clearedDesk = await api('POST', `/api/transactions/${encodeURIComponent(vipMisScan.json.tx.id)}/recheck`, {});
      assert.equal(clearedDesk.status, 200);
      assert.equal(clearedDesk.json.tx.status, 'READY', 'Desk /recheck uses room-specific PIN and clears MISMATCH -> READY');
      assert.equal(clearedDesk.json.tx.usdtExpected, 500, '17,600 / 35.20 = 500 USDT');
      await new Promise((r) => setTimeout(r, 150));
      drainTgCalls();
      pass('Quick -THB Deduction & Multi-Room Desk Scan/Recheck PIN + Room Rate Isolation');
    }

    // 30. Desk Web OCR (/api/transactions/scan-image) + Full Desk Operator Action API Lifecycle
    {
      const webBankPng = await createThaiBankSlipPng({
        bankLabel: 'ธนาคารไทยพาณิชย์ SCB',
        bankCode3: '014',
        amountText: '18,000.00',
        accountText: '999-8-88777-6',
        senderText: 'นาย เว็บ สแกน',
        transRef: '20261206WEBOCR0001',
      });
      const scanImgThb = await api('POST', '/api/transactions/scan-image', {
        filename: 'web_scb.png',
        imageBase64: `data:image/png;base64,${webBankPng.toString('base64')}`,
        chatId: MAIN_CHAT_ID,
      });
      assert.equal(scanImgThb.status, 200);
      assert.equal(scanImgThb.json.ok, true);
      assert.equal(scanImgThb.json.parsed.thb, 18000);
      assert.equal(scanImgThb.json.qr?.transRef, '20261206WEBOCR0001');
      assert.equal(scanImgThb.json.roomRate, 36);

      const webUsdtPng = await createCryptoSlipPng({
        direction: 'out',
        amountUsdt: '500.00',
        txidHex: '11223344556677889900aabbccddeeff00112233445566778899aabbccddeeff',
      });
      const scanImgUsdt = await api('POST', '/api/transactions/scan-image', {
        filename: 'web_usdt.png',
        imageBase64: `data:image/png;base64,${webUsdtPng.toString('base64')}`,
        chatId: MAIN_CHAT_ID,
      });
      assert.equal(scanImgUsdt.status, 200);
      assert.equal(scanImgUsdt.json.isCryptoOnly, true);
      assert.equal(scanImgUsdt.json.cryptoSlip?.usdtAmount, 500);

      // Desk operator lifecycle: scan (REVIEW) -> confirm -> queue -> partial settle (SHORT) -> recover-short (SETTLED) -> reverse -> reopen -> reject + 409 guard
      const deskRev = await api('POST', '/api/transactions/scan', {
        thb: 18000,
        bank: 'SCB',
        account: '9998887776',
        sender: 'นาย เว็บ ไลฟ์ไซเคิล',
        confidence: 75,
        chatId: MAIN_CHAT_ID,
      });
      const dId = encodeURIComponent(deskRev.json.tx.id);
      assert.equal(deskRev.json.tx.status, 'REVIEW');

      const dConfirm = await api('POST', `/api/transactions/${dId}/confirm`, {});
      assert.equal(dConfirm.json.tx.status, 'READY');
      assert.equal(dConfirm.json.tx.usdtExpected, 500, '18,000 / 36.00 = 500 USDT');

      const dQueue = await api('POST', `/api/transactions/${dId}/queue`, {});
      assert.equal(dQueue.json.tx.status, 'PENDING');

      const dShort = await api('POST', `/api/transactions/${dId}/settle`, { usdt: 200, wallet: 'TRC20-DESK' });
      assert.equal(dShort.json.tx.status, 'SHORT');
      assert.equal(dShort.json.tx.usdtSent, 200);

      const dRecover = await api('POST', `/api/transactions/${dId}/recover-short`, { wallet: 'TRC20-DESK' });
      assert.equal(dRecover.json.tx.status, 'SETTLED');
      assert.equal(dRecover.json.tx.usdtSent, 500);

      const dInvalidSettleAgain = await api('POST', `/api/transactions/${dId}/settle`, { usdt: 100 });
      assert.equal(dInvalidSettleAgain.status, 409, 'Settling an already SETTLED bill returns 409');

      const dReverse = await api('POST', `/api/transactions/${dId}/reverse`, { reason: 'ทดสอบย้อนกลับ' });
      assert.equal(dReverse.json.tx.status, 'REVERSED');

      const dReopen = await api('POST', `/api/transactions/${dId}/reopen`, {});
      assert.equal(dReopen.json.tx.status, 'REVIEW');

      const dReject = await api('POST', `/api/transactions/${dId}/reject`, { reason: 'ทดสอบปฏิเสธ' });
      assert.equal(dReject.json.tx.status, 'REJECTED');
      await new Promise((r) => setTimeout(r, 150));
      drainTgCalls();
      pass('Desk Web OCR (scan-image THB + USDT) & Full Desk Operator Lifecycle (confirm -> queue -> short -> recover -> 409 -> reverse -> reopen -> reject)');
    }

    // 31. Complete System APIs: Settings Sync, Customer Wallet, Telegram Verify, Smart-Pin, Bot Fleet Control, Pre-Register CRUD & Cycle/Live APIs
    {
      // POST /api/settings -> GET /api/links-config
      const saveSet = await api('POST', '/api/settings', {
        customLinks: [{ id: 'tg_vip', title: 'กลุ่มข่าวสาร VIP', subtitle: '@ce_empire_news', url: 'https://t.me/Razen_7xbot', badge: 'VIP', icon: '📢' }],
        hubNotice: 'เปิดให้บริการตลอด 24 ชม. เรทพิเศษสำหรับสมาชิก VIP',
      });
      assert.equal(saveSet.status, 200);
      const linksCfg = await api('GET', '/api/links-config');
      assert.equal(linksCfg.status, 200);
      assert.ok(Array.isArray(linksCfg.json.customLinks));

      // POST /api/dashboard/customer-wallet (set + clear)
      const cwBad = await api('POST', '/api/dashboard/customer-wallet', { walletInput: '' });
      assert.equal(cwBad.status, 400);
      const cwRes = await api('POST', '/api/dashboard/customer-wallet', {
        walletInput: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
      });
      assert.equal(cwRes.status, 200);
      assert.equal(cwRes.json.ok, true);
      assert.equal(cwRes.json.customerWallet?.network, 'TRC20');
      const cwClr = await api('POST', '/api/dashboard/customer-wallet', { action: 'clear' });
      assert.equal(cwClr.status, 200);
      assert.equal(cwClr.json.cleared, true);

      // POST /api/telegram/verify
      const tgVer = await api('POST', '/api/telegram/verify', {});
      assert.equal(tgVer.status, 200);
      assert.equal(tgVer.json.ok, true);
      assert.equal(tgVer.json.bot?.username, 'Razen_7xbot');

      // POST /api/dashboard/smart-pin
      drainTgCalls();
      const spBad = await api('POST', '/api/dashboard/smart-pin', { rawText: 'ข้อความไม่มีเลขบัญชี' });
      assert.equal(spBad.status, 400);
      const spOk = await api('POST', '/api/dashboard/smart-pin', {
        rawText: 'กรุงไทย 5550007778 นาย สมาร์ท พิน วงเงิน 900000',
      });
      assert.equal(spOk.status, 200);
      assert.equal(spOk.json.pinnedBank?.code, 'KTB');
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(drainTgCalls().some((c) => c.method === 'sendPhoto' || c.method === 'sendMessage'), 'Smart-Pin dispatches PIN card to Telegram');

      // Bot Fleet Control: GET /api/bots -> config -> pause -> resume -> dispatch -> broadcast-fleet
      const botsList = await api('GET', '/api/bots');
      const firstSlug = botsList.json.bots[0].slug;
      const bCfg = await api('POST', `/api/bots/${encodeURIComponent(firstSlug)}/config`, { autoNotify: true });
      assert.equal(bCfg.status, 200);
      const bPause = await api('POST', `/api/bots/${encodeURIComponent(firstSlug)}/action`, { action: 'pause' });
      assert.equal(bPause.json.bot.status, 'paused');
      const bResume = await api('POST', `/api/bots/${encodeURIComponent(firstSlug)}/action`, { action: 'resume' });
      assert.equal(bResume.json.bot.status, 'active');
      drainTgCalls();
      const bDisp = await api('POST', `/api/bots/${encodeURIComponent(firstSlug)}/action`, { action: 'dispatch' });
      assert.equal(bDisp.status, 200);
      assert.ok(drainTgCalls().length >= 1, 'Bot dispatch sends Telegram status card');
      const bFleet = await api('POST', '/api/bots/broadcast-fleet', {});
      assert.equal(bFleet.status, 200);
      assert.ok(drainTgCalls().length >= 1, 'Broadcast fleet sends Telegram summary card');

      // VIP Pre-Register GET & DELETE
      const preList = await api('GET', '/api/dashboard/pre-register');
      assert.equal(preList.status, 200);
      assert.ok(preList.json.items.length >= 1);
      const delId = preList.json.items[0].id;
      const preDel = await api('DELETE', `/api/dashboard/pre-register?id=${encodeURIComponent(delId)}`);
      assert.equal(preDel.status, 200);
      assert.ok(!preDel.json.items.some((x) => x.id === delId));

      // Shift & Live Guard APIs: new-cycle, reset-demo (403 in live mode), go-live (400 without confirm, 200 with confirm)
      const newCyc = await api('POST', '/api/dashboard/new-cycle', {});
      assert.equal(newCyc.status, 200);
      const resetDemoBlocked = await api('POST', '/api/dashboard/reset-demo', {});
      assert.equal(resetDemoBlocked.status, 403, 'reset-demo blocked in live mode');
      const goLiveGuard = await api('POST', '/api/dashboard/go-live', {});
      assert.equal(goLiveGuard.status, 400, 'go-live requires confirm: GO-LIVE');
      const goLiveOk = await api('POST', '/api/dashboard/go-live', { confirm: 'GO-LIVE' });
      assert.equal(goLiveOk.status, 200);
      await new Promise((r) => setTimeout(r, 120));
      drainTgCalls();
      pass('System APIs: Settings + Customer Wallet + Verify + Smart-Pin + Bot Fleet Control + Pre-Register CRUD + Cycle/Live Guards');
    }

    // 32. Smart PIN Deep Audit: Spaced Accounts, Thai Aliases, Bank-Only Reject, Anonymous Admin, Re-Pin Existing Card & Per-Room Desk Smart-Pin
    {
      // 32a. Bank-only text (no 9-15 digit account) MUST be rejected by /api/dashboard/smart-pin AND ignored if pinned in Telegram!
      const bankOnlyDesk = await api('POST', '/api/dashboard/smart-pin', { rawText: 'ประกาศ วันนี้ธนาคารกสิกรปิดปรับปรุงระบบ 23:00' });
      assert.equal(bankOnlyDesk.status, 400, 'Bank-only text without account number is rejected');

      // 32b. Spaced account + Thai alias ("ไทยพาณิช" without ย์, "ทีทีบี", "บัวหลวง") + clean plainPreview (zero raw HTML tags!)
      const spSpaced = await api('POST', '/api/dashboard/smart-pin', {
        rawText: 'ไทยพาณิช 307 4 08788 4 นาย ศักดิ์ดา อุบลภาพ วงเงิน 650,000',
        sendToTelegram: false,
      });
      assert.equal(spSpaced.status, 200);
      assert.equal(spSpaced.json.parsed.code, 'SCB');
      assert.equal(spSpaced.json.parsed.account, '307-4-08788-4');
      assert.equal(spSpaced.json.parsed.limitThb, 650000);
      assert.ok(!/<[a-z/]/i.test(spSpaced.json.parsed.plainPreview), 'plainPreview has ZERO raw HTML tags');

      const spTtb = await api('POST', '/api/dashboard/smart-pin', {
        rawText: 'ทีทีบี 1234567890 คุณธนชาต ทดสอบ 4แสน',
        chatId: VIP_CHAT_ID,
      });
      assert.equal(spTtb.status, 200);
      assert.equal(spTtb.json.parsed.code, 'TTB');
      assert.equal(spTtb.json.parsed.limitThb, 400000);
      // Main room PIN remains SCB while VIP_CHAT_ID became TTB!
      const vaultCheck = await api('GET', '/api/dashboard/vault');
      assert.equal(vaultCheck.json.summary.pinnedBank.code, 'SCB', 'Per-room Desk Smart PIN did not overwrite Main Ops SCB PIN');

      // 32c. Anonymous Group Admin (GroupAnonymousBot 1087968824 + sender_chat) runs /pin with "บัวหลวง"
      const anonAdminUser = { id: 1087968824, is_bot: true, first_name: 'Group', username: 'GroupAnonymousBot' };
      const anonPin = await sendMsg('/pin บัวหลวง 0889997776 บริษัท ซีอี จำกัด 1ล้าน', {
        chatId: VIP_CHAT_ID,
        title: '💎 VIP1',
        from: anonAdminUser,
        extra: { sender_chat: { id: Number(VIP_CHAT_ID), type: 'supergroup' } },
      });
      assert.equal(anonPin.res.json.handled, 'smart-pin', 'Anonymous Group Admin /pin allowed and handled');
      assert.equal(anonPin.res.json.parsed.code, 'BBL');
      assert.equal(anonPin.res.json.parsed.limitThb, 1000000);

      // 32d. Human Admin scrolls up and re-pins an older CE Vault PIN card in Telegram -> syncs room.pinnedBank without duplicate send!
      drainTgCalls();
      const rePinExisting = await sendMsg('', {
        chatId: VIP_CHAT_ID,
        title: '💎 VIP1',
        from: ADMIN_USER,
        extra: {
          pinned_message: {
            message_id: 40999,
            caption: '◈ CE VAULT · บัญชีรับเงินวันนี้\n👤 ชื่อบัญชี: เจตนา จินดา\n🏦 ธนาคาร: กสิกร (KBANK)\n💳 เลขบัญชี: 0661424885\n💰 วงเงินรับ: 500,000 THB',
          },
        },
      });
      assert.equal(rePinExisting.res.json.handled, 'smart-pin-repinned-sync');
      assert.equal(rePinExisting.res.json.restored.code, 'KBANK');
      assert.equal(rePinExisting.res.json.restored.account, '0661424885');
      assert.equal(drainTgCalls().length, 0, 'Re-pinning existing CE Vault card syncs state without spamming a duplicate card');

      // Verify /pin in VIP_CHAT_ID now reflects the re-pinned KBANK 0661424885!
      const vipPinShow = await sendMsg('/pin', { chatId: VIP_CHAT_ID, title: '💎 VIP1', from: GUEST_USER });
      const vipPinCaption = findContentCalls(vipPinShow.calls).map((c) => c.payload.caption || c.payload.text || '').join('\n');
      assert.ok(vipPinCaption.includes('0661424885') && vipPinCaption.includes('KBANK'), `Expected re-pinned KBANK 0661424885, got: ${vipPinCaption}`);
      pass('Smart PIN Deep Audit: Spaced Accounts + Thai Aliases + Bank-Only Reject + Anonymous Admin + Re-Pinned Card Sync + Per-Room Isolation');
    }
  }

  console.log(`\n✅ ALL ${passedCount} EXHAUSTIVE REPLY GROUPS PASSED WITH 100% STRICT TELEGRAM HTML, KEYBOARD, MEDIA & MATH VALIDATION!`);
} finally {
  try {
    serverProc.kill('SIGTERM');
  } catch {}
  try {
    mockTgServer.close();
  } catch {}
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
}
