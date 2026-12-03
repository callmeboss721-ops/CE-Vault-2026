#!/usr/bin/env node
/**
 * CE VAULT · Automated End-to-End All-Processes Test Suite
 * Spawns an isolated instance of artifacts/api-server/src/server.mjs with a temporary
 * CE_DATA_DIR (zero external Telegram traffic) and verifies all 12 operational processes.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  hasCryptoSlipIndicators,
  parseUsdtCryptoSlip,
  buildUsdtOutgoingSettledCard,
  buildUsdtIncomingSlipCard,
} from '../artifacts/api-server/src/ce-vault-usdt-slip.mjs';
import { parseThaiSlipText } from '../artifacts/api-server/src/slipOcr.mjs';
import { renderUsdtSlipOcrBanner } from '../artifacts/api-server/src/ce-vault-live-banner.mjs';
import { getSummaryBannerPath } from '../artifacts/api-server/src/render-pin-card.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.CE_E2E_PORT || 24991);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const MAIN_CHAT_ID = '-100999888777';
const VIP_ROOM_HEART = '-100777001';
const VIP_ROOM_TWO = '-100777002';
const ADMIN_USER = { id: 900001, is_bot: false, first_name: 'BossAdmin', username: 'bossadmin' };
const GUEST_USER = { id: 900999, is_bot: false, first_name: 'CustomerVIP', username: 'vipguest' };

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-vault-e2e-'));
fs.writeFileSync(
  path.join(tmpDir, 'runtime-settings.json'),
  JSON.stringify(
    {
      botToken: '',
      chatId: MAIN_CHAT_ID,
      adminWhitelist: [String(ADMIN_USER.id), ADMIN_USER.username],
      rateSpread: 0.35,
      notifyEvents: { onScan: true, onSettle: true, onMismatch: true, onNewCycle: true },
    },
    null,
    2
  ),
  { mode: 0o600 }
);

let updateSeq = 1000;
let msgSeq = 5000;

async function api(method, pathname, body) {
  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function sendWebhookMsg(text, { chatId = MAIN_CHAT_ID, title = 'CE OPS', from = ADMIN_USER, chatType = 'supergroup' } = {}) {
  const payload = {
    update_id: ++updateSeq,
    message: {
      message_id: ++msgSeq,
      date: Math.floor(Date.now() / 1000),
      chat: { id: Number(chatId), type: chatType, title },
      from,
      text,
    },
  };
  return api('POST', '/api/telegram/webhook', payload);
}

async function sendWebhookCb(data, { chatId = MAIN_CHAT_ID, title = 'CE OPS', from = ADMIN_USER, chatType = 'supergroup', caption = '' } = {}) {
  const payload = {
    update_id: ++updateSeq,
    callback_query: {
      id: `cb-${++updateSeq}`,
      from,
      data,
      message: {
        message_id: ++msgSeq,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(chatId), type: chatType, title },
        caption,
        text: caption,
      },
    },
  };
  return api('POST', '/api/telegram/webhook', payload);
}

async function waitForServer(maxWaitMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    try {
      const r = await fetch(`${BASE_URL}/api/healthz`);
      if (r.ok) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy on ${BASE_URL} within ${maxWaitMs}ms`);
}

let passed = 0;
function okStep(name) {
  passed += 1;
  console.log(`  ✓ [${String(passed).padStart(2, '0')}] ${name}`);
}

const serverProc = spawn('node', ['artifacts/api-server/src/server.mjs'], {
  cwd: ROOT_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    API_PORT: String(PORT),
    CE_DATA_DIR: tmpDir,
    BOT_TOKEN: '',
    TELEGRAM_BOT_TOKEN: '',
    OPS_CHAT_ID: MAIN_CHAT_ID,
    CE_LIVE_BANNER_MODE: 'off',
    CE_STALLED_INTERVAL_MS: '600000',
    CE_WALLET_POLL_MS: '600000',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverStderr = '';
serverProc.stderr.on('data', (d) => {
  serverStderr += d.toString();
});

try {
  console.log('◈ CE VAULT · Starting Isolated End-to-End All-Processes Suite...');
  await waitForServer();

  // =========================================================================
  // PROCESS 1: Health, Market, Settings & Bot Fleet
  // =========================================================================
  {
    const h = await api('GET', '/api/healthz');
    assert.equal(h.status, 200);
    assert.equal(h.json.status, 'ok');

    const s = await api('GET', '/api/settings');
    assert.equal(s.status, 200);
    assert.equal(s.json.ok, true);

    const bots = await api('GET', '/api/bots');
    assert.equal(bots.status, 200);
    assert.ok(Array.isArray(bots.json.bots) && bots.json.bots.length > 0);
    const firstSlug = bots.json.bots[0].slug;
    const pauseRes = await api('POST', `/api/bots/${firstSlug}/action`, { action: 'pause' });
    assert.equal(pauseRes.status, 200);
    assert.equal(String(pauseRes.json.bot.status).toLowerCase(), 'paused');
    const resumeRes = await api('POST', `/api/bots/${firstSlug}/action`, { action: 'resume' });
    assert.equal(resumeRes.status, 200);
    assert.equal(String(resumeRes.json.bot.status).toLowerCase(), 'active');
    okStep('Process 1: Healthz, Settings & Bot Fleet pause/resume');
  }

  // =========================================================================
  // PROCESS 2: Go-Live Clean Slate + Smart PIN + Admin Guard on /pin
  // =========================================================================
  {
    const badLive = await api('POST', '/api/dashboard/go-live', { confirm: 'NOPE' });
    assert.equal(badLive.status, 400);

    const live = await api('POST', '/api/dashboard/go-live', { confirm: 'GO-LIVE' });
    assert.equal(live.status, 200);
    assert.equal(live.json.summary.live, true);
    assert.equal(live.json.transactions.length, 0);

    const pinRes = await api('POST', '/api/dashboard/smart-pin', {
      rawText: 'ศักดิ์ดา อุบลภาพ 3074087884 ไทยพาณิชย์ วงเงิน 500000',
      sendToTelegram: false,
    });
    assert.equal(pinRes.status, 200);
    assert.equal(pinRes.json.pinnedBank.code, 'SCB');
    assert.equal(pinRes.json.summary.limitThb, 500000);

    const guestPin = await sendWebhookMsg('/pin สมชาย ใจดี 1234567890 กสิกร วงเงิน 300000', {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: GUEST_USER,
    });
    assert.equal(guestPin.json.handled, 'pin-denied');

    const showPin = await sendWebhookMsg('/pin', { chatId: VIP_ROOM_HEART, title: '❤️', from: GUEST_USER });
    assert.equal(showPin.json.handled, 'pin-show');
    okStep('Process 2: Go-Live reset, Smart PIN SCB parser & /pin Admin Role Guard');
  }

  // =========================================================================
  // PROCESS 3: Desk Rate, Room Rate, /calc Quote Calculator & Quick =rate
  // =========================================================================
  {
    const deskRate = await api('POST', '/api/dashboard/rate', { rate: 34.34, marketRate: 33.99 });
    assert.equal(deskRate.status, 200);
    assert.equal(deskRate.json.rate, 34.34);

    const guestRate = await sendWebhookMsg('/rate 99.99', {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: GUEST_USER,
    });
    assert.equal(guestRate.json.handled, 'rate-denied');

    const calcThb = await sendWebhookMsg('/calc 50000', { from: GUEST_USER });
    assert.equal(calcThb.status, 200);
    assert.ok(String(calcThb.json.handled).startsWith('calc'));

    const calcUsdt = await sendWebhookMsg('/calc 139u', { from: GUEST_USER });
    assert.equal(calcUsdt.status, 200);
    assert.ok(String(calcUsdt.json.handled).startsWith('calc'));

    // Set VIP ❤️ room rate via Quick Command =34.34
    const qRate = await sendWebhookMsg('=34.34', { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });
    assert.equal(qRate.json.handled, 'quick-cmd-preview');
    const qRateCommit = await sendWebhookCb(`qcmd:ok:${qRate.json.actionId}`, {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: ADMIN_USER,
    });
    assert.equal(qRateCommit.json.handled, 'cb-qcmd-ok');
    okStep('Process 3: Desk Rate, /rate Admin Guard, /calc THB/USDT & Quick =34.34');
  }

  // =========================================================================
  // PROCESS 4: Customer Wallet Binding + 1-Tap Admin Approval + /admin
  // =========================================================================
  {
    const walletAddr = 'TP7AQVzD7v5QZxEvhjnBBbezwyjVsupRFe';
    // Customer proposes wallet -> must require admin confirmation
    const reqBind = await sendWebhookMsg(`/setwallet ${walletAddr}`, {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: GUEST_USER,
    });
    assert.equal(reqBind.status, 200);
    assert.ok(reqBind.json.bindId, 'Expected bindId for non-admin /setwallet');

    // Guest tries to approve their own wallet -> blocked!
    const guestApprove = await sendWebhookCb(`wbind:ok:${reqBind.json.bindId}`, {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: GUEST_USER,
    });
    assert.equal(guestApprove.json.handled, 'cb-admin-denied');

    // Admin approves -> wallet bound!
    const admApprove = await sendWebhookCb(`wbind:ok:${reqBind.json.bindId}`, {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: ADMIN_USER,
    });
    assert.equal(admApprove.json.handled, 'cb-wbind-ok');
    assert.equal(admApprove.json.customerWallet.address, walletAddr);
    assert.equal(admApprove.json.customerWallet.network, 'TRC20');

    // /admin add & list
    const admAdd = await sendWebhookMsg('/admin add @ophelper', { from: ADMIN_USER });
    assert.equal(admAdd.status, 200);
    okStep('Process 4: Customer Wallet non-admin request -> Guest blocked -> Admin 1-tap wbind:ok');
  }

  // =========================================================================
  // PROCESS 5: Web Desk THB Slip Intake + Mini-QR CRC-16 + Duplicate + Mismatch
  // =========================================================================
  let readyDeskTxId = '';
  let reviewDeskTxId = '';
  let mismatchDeskTxId = '';
  {
    // 5a. Valid SCB slip with verified Mini-QR (3,434 THB @ 34.34 = 100.00 USDT)
    const s1 = await api('POST', '/api/transactions/scan', {
      thb: 3434,
      bank: 'SCB',
      account: '3074087884',
      sender: 'คุณ อนันต์ มั่งคั่ง',
      confidence: 99.1,
      transRef: '20261203SCB00001',
      sendingBankId: '014',
      sendingBankCode: 'SCB',
      qrCrcValid: true,
      qrVerified: true,
    });
    assert.equal(s1.status, 201);
    assert.equal(s1.json.tx.status, 'READY');
    assert.equal(s1.json.tx.usdtExpected, 100);
    readyDeskTxId = s1.json.tx.id;

    // 5b. Duplicate transRef -> blocked immediately
    const sDup = await api('POST', '/api/transactions/scan', {
      thb: 3434,
      bank: 'SCB',
      account: '3074087884',
      sender: 'คุณ อนันต์ มั่งคั่ง',
      confidence: 99.1,
      transRef: '20261203SCB00001',
      sendingBankId: '014',
      qrCrcValid: true,
    });
    assert.equal(sDup.status, 200);
    assert.equal(sDup.json.duplicate, true);

    // 5c. Invalid CRC-16 Mini-QR -> flagged as REVIEW
    const sBadCrc = await api('POST', '/api/transactions/scan', {
      thb: 1717,
      bank: 'SCB',
      account: '3074087884',
      sender: 'สลิปต้องสงสัย',
      confidence: 98.0,
      transRef: '20261203BADCRC99',
      sendingBankId: '014',
      qrCrcValid: false,
      qrVerified: false,
    });
    assert.equal(sBadCrc.status, 201);
    assert.equal(sBadCrc.json.tx.status, 'REVIEW');
    assert.ok(sBadCrc.json.tx.notes.includes('CRC-16'));
    reviewDeskTxId = sBadCrc.json.tx.id;

    // 5d. Wrong receiving bank (KBank != pinned SCB) -> flagged as MISMATCH
    const sMis = await api('POST', '/api/transactions/scan', {
      thb: 1717,
      bank: 'KBank',
      account: '099-1-22222-3',
      sender: 'โอนผิดบัญชี',
      confidence: 98.5,
      transRef: '20261203KBANK77',
      sendingBankId: '004',
      qrCrcValid: true,
    });
    assert.equal(sMis.status, 201);
    assert.equal(sMis.json.tx.status, 'MISMATCH');
    mismatchDeskTxId = sMis.json.tx.id;
    okStep('Process 5: Web Desk THB Slip Intake + Duplicate transRef Guard + CRC-16 REVIEW + Bank MISMATCH');
  }

  // =========================================================================
  // PROCESS 6: Crypto USDT Slip vs Thai Bank Slip Strict Separation & Banner Check
  // =========================================================================
  {
    const binanceOutOcr = [
      'Withdrawal Details',
      '-139 USDT',
      'Completed',
      'Network   TRX',
      'Address   TP7AQVzD7v5QZxEvhjnBBb',
      'ezwyjVsupRFe',
      'TxID   8f94c0a496f1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7',
      'Network fee   2 USDT',
      'Date   2026-12-03 15:42:19',
    ].join('\n');

    const outSlip = parseUsdtCryptoSlip(binanceOutOcr);
    assert.equal(outSlip.isUsdtSlip, true);
    assert.equal(outSlip.usdtAmount, 139);
    assert.equal(outSlip.direction, 'OUT');
    assert.equal(outSlip.network, 'TRC20');
    assert.equal(outSlip.toAddress, 'TP7AQVzD7v5QZxEvhjnBBbezwyjVsupRFe');

    const outCard = buildUsdtOutgoingSettledCard({
      roomLabel: 'VIP ❤️',
      usdtAmount: outSlip.usdtAmount,
      network: outSlip.network,
      toAddress: outSlip.toAddress,
      txHash: outSlip.txHash,
      shouldSendUsdt: 145.6,
      todaySentUsdt: 139,
      netPendingUsdt: 6.6,
      rate: 34.34,
      settledIds: [],
      shortIds: ['#CE-2026-A001'],
      isPendingChain: false,
      slipTime: '03/12/2026 15:42',
    });
    assert.ok(outCard.text.includes('ส่งขาดอีก <code>6.6</code> USDT'));
    assert.ok(!outCard.text.includes('4,773'), 'Outgoing USDT card must never display fake THB');

    const bannerPng = await renderUsdtSlipOcrBanner(
      {
        direction: 'OUT',
        txId: '#CE-2026-A001',
        room: '❤️',
        usdt: 139,
        rate: 34.34,
        network: 'TRC20',
        todayInThb: 5000,
        todayShouldSendUsdt: 135.6,
        todaySentUsdt: 139,
        todayNetPendingUsdt: -3.4,
      },
      getSummaryBannerPath()
    );
    assert.ok(Buffer.isBuffer(bannerPng) && bannerPng.length > 5000);

    const blurryCrypto = 'Withdrawal Details\nNetwork TRC20\nTxID 998877\nAmount blurry';
    assert.equal(hasCryptoSlipIndicators(blurryCrypto), true);

    const inCryptoOcr = 'Deposit Successful\n+250.5 USDT\nNetwork BSC\n0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
    const inSlip = parseUsdtCryptoSlip(inCryptoOcr);
    assert.equal(inSlip.isUsdtSlip, true);
    assert.equal(inSlip.direction, 'IN');
    assert.equal(inSlip.usdtAmount, 250.5);
    assert.equal(inSlip.network, 'BEP20');
    const inCard = buildUsdtIncomingSlipCard({
      id: '#CE-2026-A099',
      roomLabel: 'VIP ❤️',
      usdtAmount: inSlip.usdtAmount,
      network: inSlip.network,
      toAddress: inSlip.toAddress,
      slipTime: '03/12/2026 15:45',
    });
    assert.ok(inCard.text.includes('+250.5 USDT'));
    assert.ok(inCard.text.includes('ไม่นับรวมในยอดเงินบาท'));

    const thaiOcr = 'โอนเงินสำเร็จ\nจำนวนเงิน 5,000.00 บาท\nธนาคารไทยพาณิชย์ 307-4-08788-4';
    assert.equal(hasCryptoSlipIndicators(thaiOcr), false);
    assert.equal(parseUsdtCryptoSlip(thaiOcr).isUsdtSlip, false);
    const thaiParsed = parseThaiSlipText(thaiOcr, 96, 'SCB');
    assert.equal(thaiParsed.thb, 5000);
    okStep('Process 6: THB vs USDT OCR strict isolation + Emoji-only room PNG banner + 0 fake THB');
  }

  // =========================================================================
  // PROCESS 7: Quick Commands (+THB / -THB / +u / -u) & Short / Over / Exact Math
  // =========================================================================
  {
    async function runQuick(cmd) {
      const p = await sendWebhookMsg(cmd, { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });
      assert.equal(p.json.handled, 'quick-cmd-preview', `Preview failed for ${cmd}`);
      const c = await sendWebhookCb(`qcmd:ok:${p.json.actionId}`, {
        chatId: VIP_ROOM_HEART,
        title: '❤️',
        from: ADMIN_USER,
      });
      assert.equal(c.json.handled, 'cb-qcmd-ok', `Commit failed for ${cmd}`);
      return c.json;
    }

    // 7a. +5000 THB @ 34.34 -> 145.60 USDT expected
    const r1 = await runQuick('+5000');
    assert.equal(r1.newRemaining, 145.6);

    // 7b. -139u -> partial USDT payout! THB must remain 5000, remaining = +6.60 (SHORT / ส่งขาด)
    const r2 = await runQuick('-139u');
    assert.equal(r2.newRemaining, 6.6);
    let dash = await api('GET', '/api/dashboard/vault');
    const heartBill1 = dash.json.transactions.find((t) => String(t.chatId) === VIP_ROOM_HEART && t.thb === 5000);
    assert.ok(heartBill1);
    assert.equal(heartBill1.status, 'SHORT');
    assert.equal(heartBill1.usdtSent, 139);

    // 7c. -10u -> settles remaining 6.60 on heartBill1 AND records 3.40 overpayment (ส่งเกิน -3.40)
    const r3 = await runQuick('-10u');
    assert.equal(r3.newRemaining, -3.4);
    dash = await api('GET', '/api/dashboard/vault');
    const settledHeart1 = dash.json.transactions.find((t) => t.id === heartBill1.id);
    assert.equal(settledHeart1.status, 'SETTLED');
    assert.equal(settledHeart1.usdtSent, 145.6);

    // 7d. +343.4 THB (= 10.00 USDT) -> reconcileRoomUsdtPool absorbs 3.40 USDT credit automatically!
    const r4 = await runQuick('+343.4');
    assert.equal(r4.newRemaining, 6.6);
    dash = await api('GET', '/api/dashboard/vault');
    const heartBill2 = dash.json.transactions.find((t) => String(t.chatId) === VIP_ROOM_HEART && Math.abs(t.thb - 343.4) < 0.01);
    assert.ok(heartBill2);
    assert.equal(heartBill2.status, 'SHORT');
    assert.equal(heartBill2.usdtSent, 3.4);

    // 7e. -100 THB (negative Baht adjustment = -2.91 USDT) -> reduces THB & usdtExpected, NEVER increases usdtSent!
    const sentBeforeNegThb = dash.json.summary.sentUsdt;
    const r5 = await runQuick('-100 โอนคืนบางส่วน');
    assert.equal(r5.newRemaining, 3.69);
    dash = await api('GET', '/api/dashboard/vault');
    assert.equal(dash.json.summary.sentUsdt, sentBeforeNegThb, '-THB must never inflate sentUsdt');
    const updatedHeart2 = dash.json.transactions.find((t) => t.id === heartBill2.id);
    assert.equal(updatedHeart2.thb, 243.4);
    assert.equal(updatedHeart2.usdtExpected, 7.09);

    // 7f. +5u -> adds +5.00 USDT obligation WITHOUT adding THB!
    const thbBeforePlusU = dash.json.summary.receivedThb;
    const r6 = await runQuick('+5u โบนัสลูกค้า');
    assert.equal(r6.newRemaining, 8.69);
    dash = await api('GET', '/api/dashboard/vault');
    assert.equal(dash.json.summary.receivedThb, thbBeforePlusU, '+u must never change receivedThb');

    // 7g. -8.69u -> exact final settlement -> newRemaining === 0 (ส่งครบพอดี 0 USDT)!
    const r7 = await runQuick('-8.69u');
    assert.equal(r7.newRemaining, 0);
    okStep('Process 7: Quick +/- THB vs +/- USDT + Shortfall (+6.6) / Overpay (-3.4) / Pool Reconcile / Exact (0)');
  }

  // =========================================================================
  // PROCESS 8: Web Desk Transaction Actions + SHORT Settle + REVERSED Math Guard
  // =========================================================================
  {
    // Confirm REVIEW -> READY
    const cRes = await api('POST', `/api/transactions/${encodeURIComponent(reviewDeskTxId)}/confirm`, {});
    assert.equal(cRes.status, 200);
    assert.equal(cRes.json.tx.status, 'READY');

    // Override MISMATCH -> READY, then reject -> REJECTED
    const oRes = await api('POST', `/api/transactions/${encodeURIComponent(mismatchDeskTxId)}/override`, {});
    assert.equal(oRes.status, 200);
    assert.equal(oRes.json.tx.status, 'READY');
    const rejRes = await api('POST', `/api/transactions/${encodeURIComponent(mismatchDeskTxId)}/reject`, { reason: 'โอนผิดบัญชี' });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.json.tx.status, 'REJECTED');

    // Queue READY -> PENDING -> Partial Settle (60 of 100 USDT) -> SHORT -> Settle remaining 40 directly from SHORT!
    const qRes = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/queue`, {});
    assert.equal(qRes.status, 200);
    assert.equal(qRes.json.tx.status, 'PENDING');

    const pSettle = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/settle`, { usdt: 60 });
    assert.equal(pSettle.status, 200);
    assert.equal(pSettle.json.tx.status, 'SHORT');
    assert.equal(pSettle.json.tx.usdtSent, 60);

    const fSettle = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/settle`, {});
    assert.equal(fSettle.status, 200);
    assert.equal(fSettle.json.tx.status, 'SETTLED');
    assert.equal(fSettle.json.tx.usdtSent, 100);
    const sentWithSettled = fSettle.json.summary.sentUsdt;

    // Reverse SETTLED -> REVERSED: sentUsdt MUST drop by 100 immediately!
    const revRes = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/reverse`, { reason: 'ทดสอบย้อนรายการ' });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.json.tx.status, 'REVERSED');
    assert.equal(Number((sentWithSettled - revRes.json.summary.sentUsdt).toFixed(2)), 100);

    // Reopen REVERSED -> REVIEW (usdtSent reset to 0) -> confirm -> READY -> settle cleanly
    const reopRes = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/reopen`, {});
    assert.equal(reopRes.status, 200);
    assert.equal(reopRes.json.tx.status, 'REVIEW');
    assert.equal(reopRes.json.tx.usdtSent, 0);

    const reConfirm = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/confirm`, {});
    assert.equal(reConfirm.status, 200);
    assert.equal(reConfirm.json.tx.status, 'READY');

    const reSettle = await api('POST', `/api/transactions/${encodeURIComponent(readyDeskTxId)}/settle`, {});
    assert.equal(reSettle.status, 200);
    assert.equal(reSettle.json.tx.status, 'SETTLED');
    okStep('Process 8: Web Desk confirm/override/reject/queue/SHORT-settle/reverse-accounting/reopen');
  }

  // =========================================================================
  // PROCESS 9: Cross-Room /pending Queue + Wallet Copy + 1-Tap Cross-Room Settle
  // =========================================================================
  {
    // Add an open bill in VIP_ROOM_TWO (+3434 THB)
    const p = await sendWebhookMsg('+3434', { chatId: VIP_ROOM_TWO, title: 'CE VIP 2', from: ADMIN_USER });
    await sendWebhookCb(`qcmd:ok:${p.json.actionId}`, { chatId: VIP_ROOM_TWO, title: 'CE VIP 2', from: ADMIN_USER });

    const dash = await api('GET', '/api/dashboard/vault');
    const vip2Bill = dash.json.transactions.find((t) => String(t.chatId) === VIP_ROOM_TWO && t.status === 'READY');
    assert.ok(vip2Bill);

    // Non-admin /pending -> denied
    const deniedPending = await sendWebhookMsg('/pending', {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: GUEST_USER,
    });
    assert.equal(deniedPending.json.handled, 'pending-denied');

    // Admin /pending in main ops room -> lists cross-room bills
    const admPending = await sendWebhookMsg('/pending', { from: ADMIN_USER });
    assert.equal(admPending.json.handled, 'pending-queue');

    // 1-Tap wallet lookup & 1-Tap settle from /pending
    const wCopy = await sendWebhookCb(`pending:wallet:${vip2Bill.id}`, { from: ADMIN_USER });
    assert.equal(wCopy.json.handled, 'cb-pending-wallet');

    const pSettle = await sendWebhookCb(`pending:settle:${vip2Bill.id}`, {
      from: ADMIN_USER,
      caption: 'คิวบิลค้างโอน',
    });
    assert.equal(pSettle.json.handled, 'cb-pending-settle');

    const dashAfter = await api('GET', '/api/dashboard/vault');
    const vip2After = dashAfter.json.transactions.find((t) => t.id === vip2Bill.id);
    assert.equal(vip2After.status, 'SETTLED');
    okStep('Process 9: Cross-Room /pending Queue + Admin Guard + pending:wallet + 1-Tap pending:settle');
  }

  // =========================================================================
  // PROCESS 10: Telegram Commands (/status, /summary, /bill, /bots, /help)
  // =========================================================================
  {
    for (const cmd of ['/status', '/summary', '/bill', '/bots', '/help']) {
      const r = await sendWebhookMsg(cmd, { chatId: VIP_ROOM_HEART, title: '❤️', from: GUEST_USER });
      assert.equal(r.status, 200, `Command ${cmd} failed`);
      assert.equal(r.json.ok, true);
    }
    okStep('Process 10: Telegram /status, /summary, /bill, /bots, /help in VIP emoji room');
  }

  // =========================================================================
  // PROCESS 11: VIP Pre-Registration & Member Card CRUD
  // =========================================================================
  {
    const preRes = await api('POST', '/api/onboarding/pre-register', {
      fullName: 'คุณ พิมพ์ชนก วงศ์สวัสดิ์',
      phone: '0891234567',
      bankCode: 'SCB',
      accountNo: '4059988776',
      room: 'CE-VIP-09',
      sendToTelegram: false,
    });
    assert.equal(preRes.status, 200);
    assert.equal(preRes.json.ok, true);
    const recId = preRes.json.record.id;

    const listRes = await api('GET', '/api/onboarding/pre-register');
    assert.equal(listRes.status, 200);
    assert.ok(listRes.json.items.some((x) => x.id === recId));

    const delRes = await api('DELETE', `/api/onboarding/pre-register?id=${encodeURIComponent(recId)}`);
    assert.equal(delRes.status, 200);
    assert.ok(!delRes.json.items.some((x) => x.id === recId));
    okStep('Process 11: VIP Pre-Registration create, list & delete');
  }

  // =========================================================================
  // PROCESS 12: Shift / Cycle Close (/closecycle + cycle:close & /api/dashboard/new-cycle)
  // =========================================================================
  {
    // Leave 1 open READY bill (`reviewDeskTxId`) to verify pending carry-over!
    const deniedClose = await sendWebhookMsg('/closecycle', {
      chatId: VIP_ROOM_HEART,
      title: '❤️',
      from: GUEST_USER,
    });
    assert.equal(deniedClose.json.handled, 'closecycle-denied');

    const confirmClose = await sendWebhookMsg('/closecycle CE88', { from: ADMIN_USER });
    assert.equal(confirmClose.json.handled, 'closecycle-confirm');
    assert.equal(confirmClose.json.nextCycle, 'CE88');

    const doClose = await sendWebhookCb('cycle:close:CE88', { from: ADMIN_USER });
    assert.equal(doClose.json.handled, 'cb-cycle-close');
    assert.equal(doClose.json.newCycle, 'CE88');

    const dash = await api('GET', '/api/dashboard/vault');
    assert.equal(dash.json.summary.cycle, 'CE88');
    assert.ok(dash.json.cycleHistory.length >= 1);
    // Settled & rejected bills were archived; the 1 READY bill carried forward!
    assert.ok(dash.json.transactions.every((t) => ['READY', 'PENDING', 'SHORT'].includes(t.status)));
    assert.ok(dash.json.transactions.some((t) => t.id === reviewDeskTxId));

    // Also test Web Desk POST /api/dashboard/new-cycle
    const webClose = await api('POST', '/api/dashboard/new-cycle', { cycle: 'CE89', keepPending: true });
    assert.equal(webClose.status, 200);
    assert.equal(webClose.json.newCycle, 'CE89');
    okStep('Process 12: /closecycle Admin Guard + 1-Tap cycle:close + Web Desk new-cycle + Carry-over');
  }

  // =========================================================================
  // PROCESS 13: Anti-OOM Concurrent OCR Serialization + Confirm Pool Reconcile + Thai ยู
  // =========================================================================
  {
    // First clear the carried-over reviewDeskTxId so -50ยู creates a clean 50 USDT prepaid pool
    await api('POST', `/api/transactions/${encodeURIComponent(reviewDeskTxId)}/reject`, { reason: 'clear' });

    // 13a. Thai keyboard ยู quick command (-50ยู -> creates 50 USDT prepaid pool in MAIN_CHAT_ID)
    const pThaiU = await sendWebhookMsg('-50ยู', { from: ADMIN_USER });
    assert.equal(pThaiU.json.handled, 'quick-cmd-preview');
    assert.equal(pThaiU.json.type, 'ADJUST_USDT');
    const cThaiU = await sendWebhookCb(`qcmd:ok:${pThaiU.json.actionId}`, { from: ADMIN_USER });
    assert.equal(cThaiU.json.handled, 'cb-qcmd-ok');

    // 13b. Scan a REVIEW bill (100 USDT expected) -> confirm -> must automatically absorb the 50 USDT pool (-> SHORT with usdtSent=50)!
    const revScan = await api('POST', '/api/transactions/scan', {
      thb: 3434,
      bank: 'SCB',
      account: '3074087884',
      sender: 'ทดสอบยืนยันหักพูล',
      confidence: 82.0, // REVIEW (<90%)
      transRef: '20261203POOLCONFIRM01',
      sendingBankId: '014',
      qrCrcValid: true,
    });
    assert.equal(revScan.status, 201);
    assert.equal(revScan.json.tx.status, 'REVIEW');
    const confPool = await api('POST', `/api/transactions/${encodeURIComponent(revScan.json.tx.id)}/confirm`, {});
    assert.equal(confPool.status, 200);
    assert.equal(confPool.json.tx.status, 'SHORT');
    assert.equal(confPool.json.tx.usdtSent, 50);

    // 13c. Concurrent /api/transactions/scan-image stress test (3 simultaneous high-res images)
    const samplePngPath = fs.existsSync('/home/antigravity/Screenshot_20261203-154324.png')
      ? '/home/antigravity/Screenshot_20261203-154324.png'
      : getSummaryBannerPath();
    const b64 = `data:image/png;base64,${fs.readFileSync(samplePngPath).toString('base64')}`;
    const [o1, o2, o3] = await Promise.all([
      api('POST', '/api/transactions/scan-image', { imageBase64: b64, filename: 's1.png' }),
      api('POST', '/api/transactions/scan-image', { imageBase64: b64, filename: 's2.png' }),
      api('POST', '/api/transactions/scan-image', { imageBase64: b64, filename: 's3.png' }),
    ]);
    assert.equal(o1.status, 200);
    assert.equal(o2.status, 200);
    assert.equal(o3.status, 200);
    if (samplePngPath.includes('154324')) {
      assert.equal(o1.json.isCryptoOnly, true);
      assert.equal(o1.json.cryptoSlip.usdtAmount, 139);
      assert.equal(o1.json.parsed.thb, 0);
    }
    okStep('Process 13: Anti-OOM 3x Concurrent OCR Stress + Confirm Pool Reconcile + Thai ยู Quick Cmd');
  }

  // =========================================================================
  // PROCESS 14: Exact Room-Rate Division (10,000 / rate room) & Live Unpaid Bill Repricing
  // =========================================================================
  {
    // 14a. Set VIP_ROOM_HEART rate = 34.34 via quick command, then scan two 10,000 THB MISMATCH slips (KBANK != SCB)
    const setR1 = await sendWebhookMsg('=34.34', { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });
    assert.equal(setR1.json.handled, 'quick-cmd-preview');
    await sendWebhookCb(`qcmd:ok:${setR1.json.actionId}`, { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });

    const m1 = await api('POST', '/api/transactions/scan', {
      thb: 10000,
      bank: 'KBANK',
      account: '0912345678',
      sender: 'ลูกค้าโอนบัญชีสำรอง A',
      confidence: 97.5,
      chatId: VIP_ROOM_HEART,
      roomTitle: '❤️',
      transRef: '20261203ROOMRATE10KA',
      sendingBankId: '004',
      qrCrcValid: true,
    });
    assert.equal(m1.status, 201);
    assert.equal(m1.json.tx.status, 'MISMATCH');
    assert.equal(m1.json.tx.rate, 34.34);
    assert.equal(m1.json.tx.usdtExpected, 291.21); // 10000 / 34.34 = 291.2055 -> 291.21

    const m2 = await api('POST', '/api/transactions/scan', {
      thb: 10000,
      bank: 'KBANK',
      account: '0912345678',
      sender: 'ลูกค้าโอนบัญชีสำรอง B',
      confidence: 97.5,
      chatId: VIP_ROOM_HEART,
      roomTitle: '❤️',
      transRef: '20261203ROOMRATE10KB',
      sendingBankId: '004',
      qrCrcValid: true,
    });
    assert.equal(m2.status, 201);
    assert.equal(m2.json.tx.status, 'MISMATCH');
    assert.equal(m2.json.tx.usdtExpected, 291.21);

    // 14b. Change room rate via =34.50 -> unpaid 10,000 THB bills in VIP_ROOM_HEART immediately reprice to 289.86!
    const setR2 = await sendWebhookMsg('=34.50', { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });
    await sendWebhookCb(`qcmd:ok:${setR2.json.actionId}`, { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });
    let v = await api('GET', '/api/dashboard/vault');
    let txA = v.json.transactions.find((t) => t.id === m1.json.tx.id);
    assert.equal(txA.rate, 34.5);
    assert.equal(txA.usdtExpected, 289.86); // 10000 / 34.50 = 289.855 -> 289.86

    // 14c. Change room rate via /rate 32.00 -> unpaid 10,000 THB bills immediately reprice to 312.50 USDT!
    const cmdRate = await sendWebhookMsg('/rate 32.00', { chatId: VIP_ROOM_HEART, title: '❤️', from: ADMIN_USER });
    assert.equal(cmdRate.json.handled, 'rate-set');
    v = await api('GET', '/api/dashboard/vault');
    txA = v.json.transactions.find((t) => t.id === m1.json.tx.id);
    assert.equal(txA.rate, 32);
    assert.equal(txA.usdtExpected, 312.5); // 10000 / 32.00 = 312.50

    // 14d. Override m1 WITHOUT explicit rate -> uses live room rate 32.00 (312.50 USDT), NEVER stale 34.36 (291.04)!
    const ov1 = await api('POST', `/api/transactions/${encodeURIComponent(m1.json.tx.id)}/override`, {
      reason: 'ลูกค้าโอนเข้าบัญชีสำรอง ยืนยันสลิปถูกต้อง (Verified Backup Account)',
    });
    assert.equal(ov1.status, 200);
    assert.equal(ov1.json.tx.status, 'READY');
    assert.equal(ov1.json.tx.rate, 32);
    assert.equal(ov1.json.tx.usdtExpected, 312.5);

    // 14e. Override m2 WITH explicit room rate 34.80 from Web Desk -> m2 & unpaid peer m1 in VIP_ROOM_HEART both reprice to 287.36!
    const ov2 = await api('POST', `/api/transactions/${encodeURIComponent(m2.json.tx.id)}/override`, {
      reason: 'ลูกค้าโอนเข้าบัญชีสำรอง ยืนยันสลิปถูกต้อง (Verified Backup Account)',
      rate: 34.8,
    });
    assert.equal(ov2.status, 200);
    assert.equal(ov2.json.tx.status, 'READY');
    assert.equal(ov2.json.tx.rate, 34.8);
    assert.equal(ov2.json.tx.usdtExpected, 287.36); // 10000 / 34.80 = 287.356 -> 287.36
    const peerA = ov2.json.transactions.find((t) => t.id === m1.json.tx.id);
    assert.equal(peerA.rate, 34.8);
    assert.equal(peerA.usdtExpected, 287.36);
    const heartRoom = ov2.json.rooms.find((r) => String(r.chatId) === VIP_ROOM_HEART);
    assert.equal(heartRoom.rate, 34.8);
    assert.equal(heartRoom.rateMode, 'manual');

    // 14f. Update Web Desk rate to 36.00 -> fresh 'inherit' room divides 10,000 / 36.00 = 277.78, while manual VIP_ROOM_HEART stays 34.8!
    const deskR = await api('POST', '/api/dashboard/rate', { rate: 36.0 });
    assert.equal(deskR.status, 200);
    const VIP_ROOM_INHERIT = '-1005977409999';
    const mInherit = await api('POST', '/api/transactions/scan', {
      thb: 10000,
      bank: 'SCB',
      account: '3074087884',
      sender: 'ลูกค้าห้องเรทกลาง',
      confidence: 98.0,
      chatId: VIP_ROOM_INHERIT,
      roomTitle: 'VIP Inherit',
      transRef: '20261203ROOMRATEINHERIT',
      sendingBankId: '014',
      qrCrcValid: true,
    });
    assert.equal(mInherit.status, 201);
    assert.equal(mInherit.json.tx.rate, 36);
    assert.equal(mInherit.json.tx.usdtExpected, 277.78); // 10000 / 36.00 = 277.777 -> 277.78
    const vFinal = await api('GET', '/api/dashboard/vault');
    const heartAfterDesk = vFinal.json.rooms.find((r) => String(r.chatId) === VIP_ROOM_HEART);
    assert.equal(heartAfterDesk.rate, 34.8, 'Manual room rate must stay locked when global desk rate changes');
    okStep('Process 14: Exact 10,000 / rate room Division + Live Repricing (=rate, /rate, Override, Inherit vs Manual)');
  }

  console.log(`\n✅ ALL ${passed} END-TO-END PROCESS SUITES PASSED WITH ZERO ERRORS!`);
} catch (err) {
  console.error('\n❌ E2E SUITE FAILED:', err);
  if (serverStderr) console.error('\n--- Server stderr ---\n', serverStderr);
  process.exitCode = 1;
} finally {
  serverProc.kill('SIGTERM');
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
