import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import QRCode from 'qrcode';

dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}
import {
  loadAutoConfig,
  saveRuntimeSettings,
  publicConfig,
  maskSecret,
  fetchMarketRate,
  verifyTelegramBot,
  bindTelegramWebhook,
  detectTelegramChats,
  sendTelegramDetailed,
  sendTelegram,
  sendTelegramAnimation,
  sendTelegramPayload,
  sendTelegramPhoto,
  editTelegramCaption,
  editTelegramMedia,
  editTelegramReplyMarkup,
  welcomeKeyboard,
  rateAndSummaryKeyboard,
  keyboardForStatus,
  answerCallbackQuery,
  TG_EFFECTS,
  sendSmoothChatAction,
  pinTelegramMessage,
  sendTelegramLiveBanner,
  editTelegramLiveBanner,
} from './autoconfig.mjs';
import {
  renderPinnedAccountCard,
  renderPinnedAccountMp4,
  getSummaryBannerPath,
} from './render-pin-card.mjs';
import {
  findBankMeta,
  parseSmartPinText,
  parsePinnedCardForRestore,
  formatSmartPinCard,
  formatCeTransactionCard,
  formatThaiSlipDateTime,
} from './smartPin.mjs';
import {
  escapeHtml,
  fmtNum,
  formatPinCard,
  formatTxCard,
  buildDailyTotalsLines,
  CE_TEMPLATES,
} from './ce-vault-messages.mjs';
import { formatBatchCard, SlipBatchCollector } from './ce-vault-batch-cards.mjs';
import {
  renderLiveBannerMp4,
  renderLiveBannerPng,
  renderGiantTxBannerMp4,
  renderGiantTxBannerPng,
  renderUsdtSlipOcrMp4,
  renderUsdtSlipOcrBanner,
  liveBannerCache,
  makeBannerCacheKey,
} from './ce-vault-live-banner.mjs';
import {
  formatSlaDuration,
  StalledBillMonitor,
  buildSlipGuardKey,
  CrossRoomSlipGuard,
  buildEditThbPrompt,
  applyEditedThbReply,
} from './ce-vault-ops-modules.mjs';
import {
  parseQuickCommand,
  buildQuickAdjustConfirmCard,
  buildQuickAdjustCommittedText,
} from './ce-vault-quick-commands.mjs';
import {
  PinLimitWatcher,
  extractTronTxHash,
  verifyTronTrc20Transfer,
  StalledEscalationTracker,
} from './ce-vault-auto-ops.mjs';
import {
  BankRotationMonitor,
  buildRotatedPinPayload,
  maskBankAccount,
  renderCustomerReceiptPng,
} from './ce-vault-rotation-receipt.mjs';
import {
  detectWalletChain,
  MultiChainWalletWatcher,
  buildAutoWalletTransferCard,
} from './ce-vault-wallet-watcher.mjs';
import {
  normalizeAdminEntry,
  checkTelegramAdminAccess,
  clearAdminCacheForChat,
  parseCustomerWalletInput,
  buildCustomerWalletStatusCard,
  buildCustomerWalletPendingCard,
  buildCustomerWalletBoundCard,
  buildAdminListCard,
} from './ce-vault-admin-wallet.mjs';
import {
  decodeSlipQrFromImageBuffer,
  buildCloseCycleConfirmCard,
  buildPendingQueueCard,
  buildWalletQuickCopyCard,
} from './ce-vault-thai-qr.mjs';
import {
  hasCryptoSlipIndicators,
  parseUsdtCryptoSlip,
  buildUsdtOutgoingSettledCard,
  buildUsdtIncomingSlipCard,
} from './ce-vault-usdt-slip.mjs';
import {
  loadBotFleet,
  saveBotFleet,
  sanitizeBot,
  summarizeFleet,
} from './botFleet.mjs';
import {
  runOpenThaiOcrBuffer,
  parseThaiSlipText,
  renderDynamicScanMp4,
  warmupOcrEngine,
} from './slipOcr.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.CE_DATA_DIR || path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'vault-state.json');
// API_PORT for dev (behind Vite proxy); PORT for single-process production (serves web + API).
const PORT = Number(process.env.API_PORT || process.env.PORT || 3001);
const STATIC_DIR = path.join(__dirname, '..', '..', 'ce-vault', 'dist', 'public');
const SERVE_STATIC = process.env.CE_SERVE_STATIC === '1' && fs.existsSync(STATIC_DIR);
const CFG = loadAutoConfig(DATA_DIR);
let botFleet = loadBotFleet(DATA_DIR);
const market = {
  rate: null,
  source: 'Binance TH',
  bid: null,
  ask: null,
  high24h: null,
  low24h: null,
  changePercent: null,
  updatedAt: null,
};

const DEFAULT_STATE = {
  cycle: 'CE44',
  limitThb: 500000,
  rate: 43.0,
  marketRate: 42.65,
  pinnedBank: {
    code: 'BBL',
    name: 'ธนาคารกรุงเทพ (BBL)',
    account: '097-0-28xxx-x',
    holder: 'บจก. ซีอี เอ็มไพร์ โฮลดิ้ง',
    updatedAt: '14:00 น.',
  },
  banks: [
    { code: 'BBL', name: 'ธนาคารกรุงเทพ (BBL)', account: '097-0-28xxx-x', holder: 'บจก. ซีอี เอ็มไพร์ โฮลดิ้ง' },
    { code: 'KBank', name: 'กสิกรไทย (KBank)', account: 'xxx-3855-x', holder: 'นาย สมชาย ใจดี' },
    { code: 'SCB', name: 'ไทยพาณิชย์ (SCB)', account: '412-0-91xxx-x', holder: 'บจก. ซีอี เอ็มไพร์ โฮลดิ้ง' },
    { code: 'KTB', name: 'กรุงไทย (KTB)', account: 'xxx-x-x7413-x', holder: 'บัญชีสำรอง KTB Desk' },
    { code: 'TTB', name: 'ทหารไทยธนชาต (TTB)', account: 'xxx-x7413', holder: 'บจก. ซีอี เอ็มไพร์ โฮลดิ้ง' },
  ],
  transactions: [
    {
      id: '#CE-2026-A045',
      thb: 10000,
      usdtExpected: 232.56,
      usdtSent: 0,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'นาย สมชาย ใจดี',
      time: '14:48',
      status: 'READY',
      confidence: 98.7,
      fingerprint: 'FP-A045-10000-BBL',
      settlements: [],
      notes: 'OCR ✓, Bank Match ✓, Limit ✓',
    },
    {
      id: '#CE-2026-A044',
      thb: 10000,
      usdtExpected: 232.56,
      usdtSent: 114.0,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'น.ส. กานดา สุขใจ',
      time: '14:42',
      status: 'PENDING',
      confidence: 99.1,
      fingerprint: 'FP-A044-10000-BBL',
      settlements: [{ id: 'SE-001', usdt: 114.0, time: '14:44' }],
      notes: 'รอส่ง USDT ส่วนที่เหลือ 118.56 USDT',
    },
    {
      id: '#CE-2026-A043',
      thb: 10000,
      usdtExpected: 232.56,
      usdtSent: 230.0,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'นาย วิทยา วัฒนา',
      time: '14:38',
      status: 'SHORT',
      confidence: 97.4,
      fingerprint: 'FP-A043-10000-BBL',
      settlements: [{ id: 'SE-001', usdt: 230.0, time: '14:40' }],
      notes: 'ส่งขาด ▼ 2.56 USDT — รอส่งเพิ่ม',
    },
    {
      id: '#CE-2026-A042',
      thb: 15000,
      usdtExpected: 348.84,
      usdtSent: 0,
      rate: 43.0,
      bank: 'KTB',
      account: 'xxx-x-x7413-x',
      sender: 'นาย ประเสริฐ มั่งมี',
      time: '14:36',
      status: 'MISMATCH',
      confidence: 96.2,
      fingerprint: 'FP-A042-15000-KTB',
      settlements: [],
      notes: 'บัญชีในสลิป KTB ≠ บัญชี PIN วันนี้ BBL',
    },
    {
      id: '#CE-2026-A041',
      thb: 10000,
      usdtExpected: 232.56,
      usdtSent: 232.56,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'นาย สมชาย ใจดี',
      time: '14:35',
      status: 'SETTLED',
      confidence: 98.7,
      fingerprint: 'FP-A041-10000-BBL',
      settlements: [{ id: 'SE-001', usdt: 232.56, time: '14:35' }],
      notes: 'Settlement สำเร็จครบจำนวน',
    },
    {
      id: '#CE-2026-A040',
      thb: 8500,
      usdtExpected: 197.67,
      usdtSent: 0,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'นาย สม...ย ใจดี',
      time: '14:29',
      status: 'REVIEW',
      confidence: 72.0,
      fingerprint: 'FP-A040-8500-BBL',
      settlements: [],
      notes: 'OCR ความแม่นยำต่ำ (72%) — ต้องตรวจสอบก่อนยืนยัน',
    },
    {
      id: '#CE-2026-A039',
      thb: 120000,
      usdtExpected: 2790.7,
      usdtSent: 2790.7,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'บจก. อัลฟ่า เทรดดิ้ง',
      time: '14:15',
      status: 'SETTLED',
      confidence: 99.5,
      fingerprint: 'FP-A039-120000-BBL',
      settlements: [{ id: 'SE-001', usdt: 2790.7, time: '14:18' }],
      notes: 'Settlement สำเร็จ',
    },
    {
      id: '#CE-2026-A038',
      thb: 167450,
      usdtExpected: 3894.19,
      usdtSent: 3894.19,
      rate: 43.0,
      bank: 'BBL',
      account: '097-0-28xxx-x',
      sender: 'นาย ธนากร ศรีสวัสดิ์',
      time: '13:52',
      status: 'SETTLED',
      confidence: 99.2,
      fingerprint: 'FP-A038-167450-BBL',
      settlements: [{ id: 'SE-001', usdt: 3894.19, time: '13:55' }],
      notes: 'Settlement สำเร็จ',
    },
  ],
  cycleHistory: [
    { cycle: 'CE43', closedAt: '12 ก.ย. 69 · 23:55', receivedThb: 482000, sentUsdt: 11209.3, profitThb: 9120.5, settledCount: 38 },
  ],
};

const DEMO_MODE = process.env.CE_DEMO === '1';
const NO_PIN = { code: '', name: 'ยังไม่ได้ตั้งบัญชี (No PIN)', account: '', holder: '', updatedAt: '' };

function nextCycleName(prev) {
  const n = Number(String(prev || '').match(/(\d+)$/)?.[1]);
  return Number.isFinite(n) && n > 0 ? `CE${n + 1}` : 'CE1';
}

// Real-use ledger: no sample transactions, no fake accounts. Operator sets PIN via Smart PIN.
function freshLiveState(prev) {
  return {
    cycle: prev ? nextCycleName(prev.cycle) : 'CE1',
    limitThb: 500000,
    rate: Number(prev?.rate) || 34.4,
    marketRate: Number(prev?.marketRate) || 34.1,
    rateMode: 'auto',
    autoRateSeeded: true,
    live: true,
    pinnedBank: { ...NO_PIN },
    banks: [],
    transactions: [],
    cycleHistory: [],
    txSeq: 0,
  };
}

function loadState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(STATE_FILE)) {
      const initial = DEMO_MODE ? structuredClone(DEFAULT_STATE) : freshLiveState(null);
      fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return DEMO_MODE ? structuredClone(DEFAULT_STATE) : freshLiveState(null);
  }
}

let pendingStateSnapshot = null;
let stateSaveTimer = null;
let stateSaveInFlight = false;

async function flushStateAsync() {
  if (stateSaveInFlight || !pendingStateSnapshot) return;
  stateSaveInFlight = true;
  const payload = pendingStateSnapshot;
  pendingStateSnapshot = null;
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${STATE_FILE}.tmp`;
    await fs.promises.writeFile(tmpPath, payload);
    await fs.promises.rename(tmpPath, STATE_FILE);
  } catch {
    try {
      fs.writeFileSync(STATE_FILE, payload);
    } catch {}
  } finally {
    stateSaveInFlight = false;
    if (pendingStateSnapshot) void flushStateAsync();
  }
}

function saveState(nextState) {
  pendingStateSnapshot = JSON.stringify(nextState);
  if (stateSaveTimer) return;
  stateSaveTimer = setTimeout(() => {
    stateSaveTimer = null;
    void flushStateAsync();
  }, 60);
  if (stateSaveTimer.unref) stateSaveTimer.unref();
}

function flushStateSyncOnExit() {
  if (pendingStateSnapshot) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, pendingStateSnapshot);
      pendingStateSnapshot = null;
    } catch {}
  }
}

process.once('exit', flushStateSyncOnExit);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    flushStateSyncOnExit();
    process.exit(0);
  });
}


// Visual 5-step progress rail embedded inside every Telegram step caption!
function stepRail(active) {
  const steps = ['1·OCR', '2·MATCH', '3·IN', '4·WAIT', '5·DONE'];
  return '<code>' + steps.map((label, idx) => {
    const n = idx + 1;
    if (n < active) return '✓' + label.slice(2);
    if (n === active) return '[' + label + ']';
    return label;
  }).join(' › ') + '</code>';
}


// Compute per-room / cycle summary payload using CE_TEMPLATES.SUMMARY & CE_TEMPLATES.CYCLE_SUMMARY
function buildRoomSummaryPayload(state, chatId, mode = 'summary') {
  const key = String(chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '');
  const room = key ? getRoom(state, key) : { rate: state.rate, limitThb: state.limitThb, title: state.cycle };

  const roomTxs = state.transactions.filter((t) => {
    if (t.status === 'REJECTED' || t.status === 'REVERSED') return false;
    if (!key) return true;
    if (t.chatId) return String(t.chatId) === key;
    return isMainOps;
  });

  const activeInStatuses = new Set(['READY', 'PENDING', 'SETTLED', 'SHORT']);
  let usedThb = 0;
  let sentUsdt = 0;
  let pendingUsdt = 0;
  let shortUsdt = 0;

  for (const t of roomTxs) {
    if (activeInStatuses.has(t.status)) {
      usedThb += Number(t.thb || 0);
    }
    sentUsdt += Number(t.usdtSent || 0);
    if (t.status === 'READY' || t.status === 'PENDING') {
      pendingUsdt += Math.max(0, Number(t.usdtExpected || 0) - Number(t.usdtSent || 0));
    }
    if (t.status === 'SHORT') {
      shortUsdt += Math.max(0, Number(t.usdtExpected || 0) - Number(t.usdtSent || 0));
    }
  }

  const limitThb = Number(room?.limitThb || state.limitThb || 500000);
  const remainingThb = Math.max(0, limitThb - usedThb);
  const sellRate = Number(room?.rate || state.rate || 34);
  const mktRate = Number(market.rate || state.marketRate || sellRate - 0.35);
  const spreadPerUsdt = Math.max(0.15, sellRate - mktRate);
  const profitThb = Number((sentUsdt * spreadPerUsdt).toFixed(2));
  const cycleLabel = isMainOps ? state.cycle : (room?.title ? `${state.cycle} · ${room.title}` : state.cycle);
  // Live Data Banner (TODAY_LEDGER) — ตัวเลขจริงชุดเดียวกับแคปชัน (เก็บเครื่องหมายลบเมื่อส่งเกิน!)
  const ledgerActive = roomTxs.filter((t) => activeInStatuses.has(t.status));
  const ledgerInBills = ledgerActive.filter((t) => !t.isOutgoingPayout);
  const ledgerShould = ledgerActive.reduce((sum, t) => sum + Number(t.usdtExpected || 0), 0);
  const signedNetRemaining = Number((ledgerShould - sentUsdt).toFixed(2));
  const hideProfit = !isMainOps;
  const liveBanner = {
    kind: 'TODAY_LEDGER',
    room: liveRoomTag(isMainOps ? state.cycle : room?.title || state.cycle),
    totalInThb: Math.round(usedThb),
    totalOutUsdt: Number(sentUsdt.toFixed(2)),
    netProfitThb: Math.round(profitThb),
    hideProfit,
    remainingUsdt: signedNetRemaining,
    sellRate,
    txCount: ledgerInBills.length,
    updatedAt: nowHHMM(),
  };

  if (mode === 'summary') {
    const activeTxs = roomTxs.filter((t) => activeInStatuses.has(t.status));
    const inBillsOnly = activeTxs.filter(
      (t) => !t.isOutgoingPayout && (Number(t.thb || 0) !== 0 || Number(t.usdtExpected || 0) !== 0)
    );
    const shouldSendUsdt = Number(
      activeTxs.reduce((sum, t) => sum + Number(t.usdtExpected || 0), 0).toFixed(2)
    );
    const remainingUsdt = Math.max(0, Number((shouldSendUsdt - sentUsdt).toFixed(2)));
    const remainingUsdtThb = Math.round(remainingUsdt * sellRate);
    const incomingItems = inBillsOnly.slice(0, 5).map((t) => ({
      time: t.time || nowHHMM(),
      thb: Number(t.thb || 0),
      usdt: Number(t.usdtExpected || 0),
      statusLabel: t.status === 'SETTLED' ? 'Settled' : t.status === 'SHORT' ? 'Short' : t.status === 'PENDING' ? 'Wait' : 'Ready',
      duration:
        t.duration ||
        (t.status === 'SETTLED' && t.createdAtMs && t.settledAtMs
          ? formatSlaDuration(t.createdAtMs, t.settledAtMs)
          : undefined),
    }));
    const outgoingItems = [];
    for (const t of activeTxs) {
      for (const se of t.settlements || []) {
        outgoingItems.push({
          time: se.time || t.time || nowHHMM(),
          thb: Math.round(Number(se.usdt || 0) * sellRate),
          usdt: Number(se.usdt || 0),
          statusLabel: 'Sent',
        });
      }
    }
    const opMap = new Map();
    for (const t of activeTxs) {
      const name = String(t.operator || '').trim() || 'OPERATOR';
      const cur = opMap.get(name) || { name, count: 0, netThb: 0 };
      cur.count += 1;
      cur.netThb += Number((Number(t.usdtSent || 0) * spreadPerUsdt).toFixed(2));
      opMap.set(name, cur);
    }
    const operators = [...opMap.values()].sort((a, b) => b.count - a.count || b.netThb - a.netThb).slice(0, 3);
    return withLiveBanner(liveBanner, CE_TEMPLATES.TODAY_SUMMARY({
      room: cycleLabel,
      timestamp: formatThaiSlipDateTime(),
      incomingCount: inBillsOnly.length,
      incomingItems,
      outgoingCount: outgoingItems.length,
      outgoingItems: outgoingItems.slice(0, 5),
      totalInThb: usedThb,
      sellRate,
      shouldSendUsdt,
      sentUsdt: Number(sentUsdt.toFixed(2)),
      remainingUsdt,
      remainingThb: remainingUsdtThb,
      netProfitThb: profitThb,
      hideProfit,
      operators,
    }));
  }

  if (mode === 'cycle' || roomTxs.length > 0) {
    return withLiveBanner(liveBanner, CE_TEMPLATES.CYCLE_SUMMARY({
      cycle_current: cycleLabel,
      thb: usedThb,
      used: usedThb,
      limit: limitThb,
      usdt: Number(sentUsdt.toFixed(2)),
      usdt_expected: Number((pendingUsdt + shortUsdt).toFixed(2)),
      usdt_short: Number(shortUsdt.toFixed(2)),
      profit: profitThb,
      hideProfit,
      rate: sellRate,
    }));
  }

  return withLiveBanner(liveBanner, CE_TEMPLATES.SUMMARY({
    cycle_current: cycleLabel,
    limit: limitThb,
    used: usedThb,
    remaining: remainingThb,
    rate: sellRate,
  }));
}

// ── Live Data Banner (ce-vault-live-banner) ───────────────────────────────────
// OCR_RESULT · TODAY_LEDGER · LIVE_RATE · BATCH_RESULT · TX_SETTLED → เรนเดอร์ตัวเลขจริงลงแบนเนอร์
// CE_LIVE_BANNER_MODE = png (ค่าเริ่มต้นความเร็วสูง ~35ms · คมชัดระดับ 4:4:4) | mp4 (ffmpeg แอนิเมชัน) | off
const LIVE_BANNER_MODE = String(process.env.CE_LIVE_BANNER_MODE || 'png').trim().toLowerCase();
const LIVE_MEDIA_DIR = path.join(__dirname, '..', '..', '..', 'media');
const LIVE_POSTER_DIR = path.join(__dirname, '..', 'assets', 'live-posters');
const LIVE_POSTER_FOR = {
  OCR_RESULT: 'ocr.jpg',
  TODAY_LEDGER: 'ledger.jpg',
  LIVE_RATE: 'rate.jpg',
  BATCH_RESULT: 'batch.jpg',
  TX_SETTLED: 'settled.jpg',
  TX_WAIT: 'wait.jpg',
};

// หา ffmpeg: PATH → imageio-ffmpeg ใน .venv (ติดตั้งโดย scripts/install-ocr.sh) → ไม่มี = ใช้ PNG
(function resolveLiveFfmpeg() {
  if (process.env.FFMPEG_PATH || LIVE_BANNER_MODE !== 'mp4') return;
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (dirs.some((d) => fs.existsSync(path.join(d, 'ffmpeg')))) return;
  const venvPy = path.resolve(__dirname, '..', '..', '..', '.venv', 'bin', 'python3');
  if (!fs.existsSync(venvPy)) return;
  try {
    const exe = execFileSync(venvPy, ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'], {
      timeout: 8000,
      encoding: 'utf8',
    }).trim();
    if (exe && fs.existsSync(exe)) process.env.FFMPEG_PATH = exe;
  } catch {
    /* no ffmpeg → PNG fallback */
  }
})();

function liveRoomTag(label) {
  const s = String(label || 'CE VAULT').replace(/\s+/g, ' ').trim();
  return s.length > 22 ? `${s.slice(0, 21)}…` : s;
}

function withLiveBanner(liveBanner, payload) {
  // ไม่ส่งออกไป Telegram — ใช้ภายในเพื่อเรนเดอร์แบนเนอร์จากตัวเลขชุดเดียวกับแคปชัน
  Object.defineProperty(payload, 'liveBanner', { value: liveBanner, enumerable: false });
  return payload;
}

function livePosterPath(kind) {
  const p = path.join(LIVE_POSTER_DIR, LIVE_POSTER_FOR[kind] || '');
  return LIVE_POSTER_FOR[kind] && fs.existsSync(p) ? p : getSummaryBannerPath();
}

function getRoomDailyTotals(chatId) {
  const key = String(chatId || CFG.integrations.telegram.chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '');
  const activeInStatuses = new Set(['READY', 'PENDING', 'SETTLED', 'SHORT']);
  let todayInThb = 0;
  let shouldSendUsdt = 0;
  let todaySentUsdt = 0;

  for (const t of state.transactions) {
    if (t.status === 'REJECTED' || t.status === 'REVERSED') continue;
    if (t.clearedAt) continue; // ล้างยอดแล้ว — เก็บบิลไว้แต่ไม่นับในยอดรวม
    const matchRoom = t.chatId ? String(t.chatId) === key : isMainOps;
    if (!matchRoom) continue;
    if (activeInStatuses.has(t.status)) {
      todayInThb += Number(t.thb || 0);
      shouldSendUsdt += Number(t.usdtExpected || 0);
    }
    todaySentUsdt += Number(t.usdtSent || 0);
  }

  const todayNetPendingUsdt = Number((shouldSendUsdt - todaySentUsdt).toFixed(2));
  return {
    todayInThb: Math.round(todayInThb),
    todayShouldSendUsdt: Number(shouldSendUsdt.toFixed(2)),
    todaySentUsdt: Number(todaySentUsdt.toFixed(2)),
    todayNetPendingUsdt,
  };
}


/** ล้างยอดห้อง: มาร์กบิลทั้งหมดของห้องว่า clearedAt (ไม่ลบประวัติบิล) */
function clearRoomBalance(chatId, actor = 'ADMIN') {
  const key = String(chatId || CFG.integrations.telegram.chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '');
  const before = getRoomDailyTotals(key);
  const now = Date.now();
  let count = 0;
  for (const t of state.transactions) {
    if (t.clearedAt) continue;
    const matchRoom = t.chatId ? String(t.chatId) === key : isMainOps;
    if (!matchRoom) continue;
    t.clearedAt = now;
    t.clearedBy = actor;
    count += 1;
  }
  const room = getRoom(state, key);
  room.balanceClears = [...(room.balanceClears || []).slice(-19), { at: now, by: actor, before, count }];
  saveState(state);
  return { before, after: getRoomDailyTotals(key), count };
}

/** แก้ยอดบิล (กรณีอุบัติเหตุ): THB และ/หรือ USDT ที่ส่งไปแล้ว — คำนวณ THB / เรทห้อง */
function applyTxAmountEdit(tx, { thb, usdtSent, actor = 'ADMIN', reason = '' } = {}) {
  const notes = [];
  if (thb !== undefined && thb !== null && thb !== '') {
    const n = Number(thb);
    if (!Number.isFinite(n) || n <= 0) return { ok: false, error: 'invalid_thb', message: 'ยอด THB ต้องมากกว่า 0' };
    const rate = Number(tx.rate) > 0 ? Number(tx.rate) : getEffectiveRoomRate(state, tx.chatId);
    tx.thb = Math.round(n);
    tx.rate = rate;
    tx.usdtExpected = Number((tx.thb / rate).toFixed(2));
    notes.push(`THB→${fmtNum(tx.thb, 0)}`);
  }
  if (usdtSent !== undefined && usdtSent !== null && usdtSent !== '') {
    const u = Number(usdtSent);
    if (!Number.isFinite(u) || u < 0) return { ok: false, error: 'invalid_usdt', message: 'ยอด USDT ที่ส่งต้องไม่ติดลบ' };
    tx.usdtSent = Number(u.toFixed(2));
    tx.settlements = tx.usdtSent > 0 ? [{ id: 'SE-ADJ', usdt: tx.usdtSent, time: nowHHMM() }] : [];
    notes.push(`USDT ส่ง→${tx.usdtSent.toFixed(2)}`);
  }
  if (!notes.length) return { ok: false, error: 'nothing_to_edit', message: 'ไม่มียอดให้แก้' };
  const diff = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
  if (tx.usdtSent <= 0.005) tx.status = tx.status === 'PENDING' ? 'PENDING' : 'READY';
  else if (diff <= 0.005) { tx.status = 'SETTLED'; tx.settledAtMs = tx.settledAtMs || Date.now(); }
  else tx.status = tx.status === 'PENDING' ? 'PENDING' : 'SHORT';
  tx.operator = actor;
  tx.edits = [...(tx.edits || []).slice(-9), { at: Date.now(), by: actor, reason: String(reason || ''), change: notes.join(' · ') }];
  tx.notes = `แก้ยอด ${notes.join(' · ')} (${tx.status}) · โดย ${actor}${reason ? ` · ${reason}` : ''}`;
  reconcileRoomUsdtPool(tx.chatId || CFG.integrations.telegram.chatId);
  saveState(state);
  return { ok: true, tx };
}

function getRoomCustomerWallet(chatId) {
  const key = String(chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '');
  const room = key && state.rooms?.[key] ? state.rooms[key] : null;
  if (room?.customerWallet?.address) return room.customerWallet;
  if (isMainOps && state.customerWallet?.address) return state.customerWallet;
  return null;
}

function buildPendingQueueForChat(chatId, chatType = '') {
  const key = String(chatId || '').trim();
  const mainOpsId = String(CFG.integrations.telegram.chatId || '').trim();
  const isMainOps = Boolean(key && mainOpsId && key === mainOpsId);
  const isPrivate = String(chatType || '') === 'private';
  const isCrossRoom = isMainOps || isPrivate;
  const scopeLabel = isCrossRoom ? 'รวมทุกห้อง CE1–CE45' : liveRoomTag(liveRoomLabelFor(key));

  const scopedTxs = isCrossRoom
    ? state.transactions
    : state.transactions.filter((t) => String(t.chatId || '') === key);

  const reviewCount = scopedTxs.filter((t) =>
    ['REVIEW', 'MISMATCH', 'OCR'].includes(String(t.status || '').toUpperCase())
  ).length;

  const payableTxs = [...scopedTxs]
    .filter(
      (t) =>
        ['READY', 'PENDING', 'SHORT'].includes(String(t.status || '').toUpperCase()) &&
        Number(t.usdtExpected || 0) - Number(t.usdtSent || 0) > 0.005
    )
    .reverse(); // FIFO: บิลที่รอนานสุดอยู่ลำดับแรก

  const items = payableTxs.map((tx) => {
    const txChatId = tx.chatId || mainOpsId || '';
    const roomLabel = tx.chatId
      ? liveRoomTag(liveRoomLabelFor(tx.chatId))
      : tx.roomTitle
      ? liveRoomTag(tx.roomTitle)
      : state.cycle || 'DESK';
    const usdtRemaining = Math.max(
      0,
      Number((Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0)).toFixed(2))
    );
    const waitMinutes = tx.createdAtMs
      ? Math.max(0, Math.floor((Date.now() - Number(tx.createdAtMs)) / 60000))
      : undefined;
    const cw = getRoomCustomerWallet(txChatId);
    return {
      id: tx.id,
      roomLabel,
      status: String(tx.status || 'READY').toUpperCase(),
      thb: Number(tx.thb || 0),
      usdtRemaining,
      waitMinutes,
      qrVerified: Boolean(tx.qrVerified || tx.transRef),
      customerWallet: cw?.address ? { network: cw.network, address: cw.address } : null,
    };
  });

  return buildPendingQueueCard({
    scopeLabel,
    isCrossRoom,
    items,
    reviewCount,
    updatedAt: nowHHMM(),
  });
}

function withDailyTotalsCard(payload, chatId) {
  if (!payload || typeof payload.text !== 'string') return payload;
  let text = payload.text;
  const cw = getRoomCustomerWallet(chatId);
  if (cw?.address && !text.includes('กระเป๋าลูกค้า')) {
    const cwLine = `💎 กระเป๋าลูกค้า${cw.network ? ` (${escapeHtml(cw.network)})` : ''}: <code>${escapeHtml(cw.address)}</code>`;
    if (text.includes('🏦 บัญชีรับ:')) {
      text = text.replace(/(🏦 บัญชีรับ:[^\n<]*)(<\/blockquote>)/, `$1\n${cwLine}$2`);
    } else if (text.includes('◈ <i>CE VAULT · Automated OTC Desk</i>')) {
      text = text.replace(
        '◈ <i>CE VAULT · Automated OTC Desk</i>',
        `<blockquote>${cwLine}</blockquote>\n◈ <i>CE VAULT · Automated OTC Desk</i>`
      );
    }
  }
  if (text.includes('สรุปยอดสะสมห้องวันนี้') || text.includes('สรุปยอดห้องวันนี้')) {
    return { ...payload, text };
  }
  const totals = getRoomDailyTotals(chatId);
  const block = buildDailyTotalsLines(totals);
  if (block.length === 0) return { ...payload, text };
  const footer = '◈ <i>CE VAULT · Automated OTC Desk</i>';
  if (text.includes(footer)) {
    return { ...payload, text: text.replace(footer, [...block, footer].join('\n')) };
  }
  return { ...payload, text: [text, ...block].join('\n') };
}

function liveTxData(kind, tx, roomLabel, chatId) {
  const totals = getRoomDailyTotals(chatId ?? tx?.chatId);
  return {
    kind,
    room: liveRoomTag(roomLabel),
    txId: tx.id,
    bankCode: String(tx.bank || '').toUpperCase() || undefined,
    thb: Number(tx.thb || 0),
    usdt: Number((kind === 'TX_SETTLED' ? tx.usdtSent || tx.usdtExpected : tx.usdtExpected) || 0),
    rate: Number(tx.rate || 0),
    ...totals,
  };
}

function liveRoomLabelFor(chatId) {
  const key = String(chatId || '').trim();
  if (!key || key === String(CFG.integrations.telegram.chatId || '')) return state.cycle;
  const room = state.rooms?.[key];
  return room?.title || state.cycle;
}

// คืนค่า { buffer, fileId, format, cacheKey, renderMs } — cache hit (file_id) ไม่ต้องเรนเดอร์ซ้ำ
async function prepareLiveBanner(data, { fast = false } = {}) {
  if (!data || LIVE_BANNER_MODE === 'off') return null;
  const wantMp4 = !fast && LIVE_BANNER_MODE !== 'png';
  for (const mode of wantMp4 ? ['mp4', 'png'] : ['png']) {
    const key = makeBannerCacheKey(data, mode);
    const hit = liveBannerCache.get(key);
    if (hit?.fileId) return { buffer: hit.buffer, fileId: hit.fileId, format: mode, cacheKey: key, renderMs: 0 };
  }
  const poster = livePosterPath(data.kind);
  const rendered = wantMp4
    ? await renderLiveBannerMp4(data, LIVE_MEDIA_DIR, poster)
    : await renderLiveBannerPng(data, poster);
  return { ...rendered, fileId: liveBannerCache.get(rendered.cacheKey)?.fileId || null };
}

function rememberLiveBanner(prepared, res) {
  if (!prepared || !res?.fileId) return;
  liveBannerCache.set(prepared.cacheKey, { fileId: res.fileId });
}

// ส่งการ์ดใหม่พร้อม Live Data Banner (mp4 → sendAnimation, png → sendPhoto) + แคปชัน Secure Ledger
async function sendLiveBannerCard(data, payload, { chatId, replyMarkup, event = 'live-banner', effectId, semantic, fast = false } = {}) {
  const targetChat = chatId || CFG.integrations.telegram.chatId;
  if (CFG.integrations.telegram.token && targetChat) {
    void sendSmoothChatAction({
      token: CFG.integrations.telegram.token,
      chatId: targetChat,
      action: !fast && LIVE_BANNER_MODE !== 'png' ? 'upload_video' : 'upload_photo',
    });
  }
  const autoSemantic =
    semantic ||
    (data?.kind === 'TX_SETTLED'
      ? 'settled'
      : data?.kind === 'OCR_RESULT'
      ? 'ocr_ready'
      : 'none');
  let prepared = null;
  try {
    prepared = await prepareLiveBanner(data, { fast });
  } catch (err) {
    console.warn('[live-banner] render failed:', err?.message || err);
  }
  if (!prepared) {
    return sendTelegramPayload(CFG, payload, { event, overrideChatId: chatId, replyMarkup, effectId, semantic: autoSemantic });
  }
  const res = await sendTelegramLiveBanner(CFG, {
    buffer: prepared.buffer,
    fileId: prepared.fileId,
    format: prepared.format,
    caption: payload.text,
    event: `${event}:${data.kind}`,
    overrideChatId: chatId,
    replyMarkup,
    effectId,
    semantic: autoSemantic,
  });
  rememberLiveBanner(prepared, res);
  return { ...res, liveBanner: { kind: data.kind, format: prepared.format, cacheKey: prepared.cacheKey, renderMs: prepared.renderMs } };
}

// อัปเดตการ์ดเดิม (message_id เดิม) ด้วย Live Data Banner — ไม่สร้างข้อความใหม่
const STEP_POSTER_FOR = {
  OCR: 'cinema-ocr.jpg',
  REVIEW: 'cinema-review.jpg',
  IN: 'cinema-in.jpg',
  ALERT: 'cinema-alert.jpg',
  WAIT: 'cinema-wait.jpg',
  OUTGOING: 'cinema-outgoing.jpg',
  SETTLED: 'cinema-settled.jpg',
};

function stepPosterPath(step) {
  const p = path.join(LIVE_POSTER_DIR, STEP_POSTER_FOR[step] || '');
  return STEP_POSTER_FOR[step] && fs.existsSync(p) ? p : getSummaryBannerPath();
}

async function prepareGiantStepBanner(step, tx, roomLabel, slipImageBuffer, chatId) {
  if (!tx || LIVE_BANNER_MODE === 'off') return null;
  const totals = getRoomDailyTotals(chatId ?? tx?.chatId);
  const input = {
    step,
    txId: tx.id,
    room: liveRoomTag(roomLabel),
    thb: Number(tx.thb || 0),
    usdt: Number((step === 'SETTLED' ? tx.usdtSent || tx.usdtExpected : tx.usdtExpected) || 0),
    rate: Number(tx.rate || 0),
    bankCode: String(tx.bank || 'BANK'),
    ...totals,
    slipImageBuffer,
  };
  const poster = stepPosterPath(step);
  if (LIVE_BANNER_MODE === 'png') {
    const buffer = await renderGiantTxBannerPng(input, poster);
    return { buffer, format: 'png', cacheKey: `step-png-${step}-${tx.id}-${tx.thb}` };
  }
  const rendered = await renderGiantTxBannerMp4(input, LIVE_MEDIA_DIR, poster);
  return { ...rendered, fileId: liveBannerCache.get(rendered.cacheKey)?.fileId || null };
}

async function sendGiantStepCard(step, tx, payload, { chatId, replyMarkup, event = 'step-banner', semantic = 'none', slipImageBuffer } = {}) {
  let prepared = null;
  try {
    prepared = await prepareGiantStepBanner(step, tx, liveRoomLabelFor(chatId), slipImageBuffer, chatId);
  } catch (err) {
    console.warn('[giant-step] render failed:', err?.message || err);
  }
  if (!prepared) {
    return sendTelegramPayload(CFG, payload, { event, overrideChatId: chatId, replyMarkup, semantic });
  }
  const res = await sendTelegramLiveBanner(CFG, {
    buffer: prepared.buffer,
    fileId: prepared.fileId,
    format: prepared.format,
    caption: payload.text,
    event: `${event}:${step}`,
    overrideChatId: chatId,
    replyMarkup,
    semantic,
  });
  rememberLiveBanner(prepared, res);
  return res;
}

async function editGiantStepCard(step, tx, caption, { chatId, messageId, replyMarkup } = {}) {
  let prepared = null;
  try {
    prepared = await prepareGiantStepBanner(step, tx, liveRoomLabelFor(chatId), undefined, chatId);
  } catch (err) {
    console.warn('[giant-step] edit render failed:', err?.message || err);
  }
  if (!prepared) {
    const stepMedia = { REVIEW: 'match.mp4', IN: 'in.mp4', ALERT: 'alert.mp4', WAIT: 'wait.mp4', OUTGOING: 'outgoing.mp4', SETTLED: 'settled.mp4' }[step] || 'in.mp4';
    return editTelegramMedia(CFG, { chatId, messageId, media: stepMedia, caption, replyMarkup });
  }
  const res = await editTelegramLiveBanner(CFG, {
    chatId,
    messageId,
    buffer: prepared.buffer,
    fileId: prepared.fileId,
    format: prepared.format,
    caption,
    replyMarkup,
  });
  rememberLiveBanner(prepared, res);
  return res;
}

async function editLiveBannerCard(data, caption, { chatId, messageId, replyMarkup, fast = false } = {}) {
  let prepared = null;
  try {
    prepared = await prepareLiveBanner(data, { fast });
  } catch (err) {
    console.warn('[live-banner] render failed:', err?.message || err);
  }
  if (!prepared) {
    return editTelegramCaption(CFG, { chatId, messageId, caption, replyMarkup });
  }
  const res = await editTelegramLiveBanner(CFG, {
    chatId,
    messageId,
    buffer: prepared.buffer,
    fileId: prepared.fileId,
    format: prepared.format,
    caption,
    replyMarkup,
  });
  rememberLiveBanner(prepared, res);
  return { ...res, liveBanner: { kind: data.kind, format: prepared.format, cacheKey: prepared.cacheKey } };
}

async function syncBillCardInChat(tx) {
  const targetChatId = String(tx?.chatId || CFG.integrations.telegram.chatId || '').trim();
  const msgId = tx?.cardMessageId;
  if (!targetChatId || !msgId || !CFG.integrations.telegram.token) return null;
  try {
    const st = String(tx.status || '').toUpperCase();
    const kb = keyboardForStatus(st, tx.id);
    if (st === 'SETTLED') {
      const card = withDailyTotalsCard(
        CE_TEMPLATES.TX_SETTLED({
          id: tx.id,
          thb: tx.thb,
          rate: tx.rate,
          usdt: tx.usdtSent || tx.usdtExpected,
          bank: tx.bank,
          account: tx.account,
          slip_time: tx.slipDate || formatThaiSlipDateTime(),
        }),
        targetChatId
      );
      if (LIVE_BANNER_MODE !== 'off') {
        return await editLiveBannerCard(
          liveTxData('TX_SETTLED', tx, liveRoomLabelFor(targetChatId), targetChatId),
          card.text,
          { chatId: targetChatId, messageId: msgId, replyMarkup: kb }
        );
      }
      return await editTelegramCaption(CFG, {
        chatId: targetChatId,
        messageId: msgId,
        caption: card.text,
        replyMarkup: kb,
      });
    }
    if (st === 'SHORT') {
      const rem = Math.max(0, Number((Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0)).toFixed(2)));
      const card = withDailyTotalsCard(
        CE_TEMPLATES.TX_SHORT({
          id: tx.id,
          room: liveRoomLabelFor(targetChatId),
          thb: tx.thb,
          rate: tx.rate,
          usdt_expected: tx.usdtExpected,
          usdt_sent: tx.usdtSent,
          usdt_short: rem,
          bank: tx.bank,
          account: tx.account,
          slip_time: tx.slipDate || formatThaiSlipDateTime(),
        }),
        targetChatId
      );
      if (LIVE_BANNER_MODE !== 'off') {
        return await editGiantStepCard('WAIT', tx, card.text, {
          chatId: targetChatId,
          messageId: msgId,
          replyMarkup: kb,
        });
      }
      return await editTelegramCaption(CFG, {
        chatId: targetChatId,
        messageId: msgId,
        caption: card.text,
        replyMarkup: kb,
      });
    }
    if (st === 'PENDING' || st === 'READY') {
      const rem = Math.max(0, Number((Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0)).toFixed(2)));
      const card = withDailyTotalsCard(
        CE_TEMPLATES.OCR_READY({
          id: tx.id,
          room: liveRoomLabelFor(targetChatId),
          thb: tx.thb,
          rate: tx.rate,
          usdt: tx.usdtExpected,
          usdt_sent: tx.usdtSent,
          usdt_outstanding: rem,
          bank: tx.bank,
          account: tx.account,
          slip_time: tx.slipDate || formatThaiSlipDateTime(),
        }),
        targetChatId
      );
      return await editTelegramCaption(CFG, {
        chatId: targetChatId,
        messageId: msgId,
        caption: card.text,
        replyMarkup: kb,
      });
    }
  } catch (err) {
    console.warn('[syncBillCardInChat] non-fatal edit error:', err?.message || err);
  }
  return null;
}

function liveBatchData(batch, items) {
  const real = items.filter((x) => x.status !== 'DUPLICATE' && x.status !== 'FAILED');
  const totalInThb = Math.round(real.reduce((sum, x) => sum + Number(x.thb || 0), 0));
  const totalOutUsdt = Number(real.reduce((sum, x) => sum + Number(x.usdt || 0), 0).toFixed(2));
  const allSettled = real.length > 0 && real.every((x) => x.status === 'SETTLED');
  const roomTag = liveRoomTag(liveRoomLabelFor(batch.chatId));
  if (allSettled) {
    return { kind: 'TX_SETTLED', room: roomTag, txId: batch.id, thb: totalInThb, usdt: totalOutUsdt, rate: Number(batch.rate || 0) };
  }
  return {
    kind: 'BATCH_RESULT',
    room: roomTag,
    txId: batch.id,
    rate: Number(batch.rate || 0),
    batchCount: items.length,
    totalInThb,
    totalOutUsdt,
    readyCount: items.filter((x) => x.status === 'READY').length,
    alertCount: items.filter((x) => !['READY', 'PENDING', 'SETTLED'].includes(x.status)).length,
  };
}

async function sendRoomBanner(state, chatId, event = 'room-banner', _operatorHint = '', mode = 'summary') {
  const targetChat = String(chatId || CFG.integrations.telegram.chatId || '').trim();
  if (!targetChat || !CFG.integrations.telegram.token) return null;
  const summaryPayload = buildRoomSummaryPayload(state, targetChat, mode);
  if (summaryPayload.liveBanner && LIVE_BANNER_MODE !== 'off') {
    // TODAY_LEDGER Live Data Banner (ledger.mp4/ledger poster — ไม่ใช้ settled.mp4 กับการ์ดสรุป)
    return sendLiveBannerCard(summaryPayload.liveBanner, summaryPayload, {
      chatId: targetChat,
      replyMarkup: rateAndSummaryKeyboard(),
      event,
    });
  }
  return sendTelegramPhoto(CFG, {
    photoPath: getSummaryBannerPath(),
    caption: summaryPayload.text,
    event,
    overrideChatId: targetChat,
    replyMarkup: rateAndSummaryKeyboard(),
  });
}

async function sendAndPinAccountCard({
  code,
  thaiBank,
  account,
  holder,
  limitThb,
  rate,
  chatId,
  shouldPin = true,
  replyMarkup,
  event = 'smart-pin',
}) {
  const meta = findBankMeta(code || thaiBank);
  const resolvedCode = (meta?.code || code || 'BANK').toUpperCase();
  const kb = replyMarkup || rateAndSummaryKeyboard();
  const pinPayload = formatPinCard({
    code: resolvedCode,
    thaiBank: thaiBank || meta?.thai,
    account,
    holder,
    limitThb,
    rate,
    notice: CFG.customBotNotice || undefined,
  });

  let sent;
  try {
    const pinInput = {
      bankCode: resolvedCode,
      bankNameTh: meta?.fullThai ? `ธนาคาร${meta.fullThai.replace(/^ธนาคาร/, '')}` : thaiBank,
      account,
      holder,
      limitThb,
      rate,
      room: liveRoomTag(liveRoomLabelFor(chatId || CFG.integrations.telegram.chatId)),
    };
    const pinCacheKey = `pin:${resolvedCode}:${account}:${holder}:${limitThb || 0}:${rate || 0}:${pinInput.room}`;
    const cachedPin = liveBannerCache.get(pinCacheKey);
    if (LIVE_BANNER_MODE !== 'off' && LIVE_BANNER_MODE !== 'png') {
      const animPin = cachedPin?.fileId ? { buffer: null, format: 'mp4' } : await renderPinnedAccountMp4(pinInput);
      sent = await sendTelegramLiveBanner(CFG, {
        buffer: animPin.buffer,
        fileId: cachedPin?.fileId || null,
        format: animPin.format,
        caption: pinPayload.text,
        event,
        overrideChatId: chatId || undefined,
        replyMarkup: kb,
        semantic: 'pin',
      });
      if (sent?.fileId) liveBannerCache.set(pinCacheKey, { fileId: sent.fileId });
    } else {
      const imgBuffer = cachedPin?.fileId ? undefined : await renderPinnedAccountCard(pinInput);
      sent = await sendTelegramLiveBanner(CFG, {
        buffer: imgBuffer,
        fileId: cachedPin?.fileId || null,
        format: 'png',
        caption: pinPayload.text,
        event,
        overrideChatId: chatId || undefined,
        replyMarkup: kb,
        semantic: 'pin',
      });
      if (sent?.fileId) liveBannerCache.set(pinCacheKey, { fileId: sent.fileId });
    }
  } catch {
    sent = await sendTelegramPayload(CFG, pinPayload, {
      event,
      overrideChatId: chatId || undefined,
      replyMarkup: kb,
      semantic: 'pin',
    });
  }

  let pinResult = null;
  if (shouldPin && sent?.ok && sent?.messageId) {
    const targetKey = String(chatId || CFG.integrations.telegram.chatId || '').trim();
    if (targetKey) {
      const r = getRoom(state, targetKey);
      r.pinnedCardMessageId = sent.messageId;
    }
    pinResult = await pinTelegramMessage(CFG, sent.messageId, {
      overrideChatId: chatId || undefined,
    });
  }
  return { telegram: sent, pinResult };
}

// กู้คืนบัญชี /pin + วงเงิน + เรทห้อง จากข้อความที่ปักหมุดอยู่ใน Telegram (pinned_message) อัตโนมัติหลังเซิร์ฟเวอร์รีสตาร์ท
const telegramPinSyncDone = new Set();
const seenTelegramUpdateIds = new Set();

function isDuplicateTelegramUpdate(updateId) {
  const idNum = Number(updateId);
  if (!Number.isInteger(idNum) || idNum <= 0) return false;
  if (seenTelegramUpdateIds.has(idNum)) return true;
  seenTelegramUpdateIds.add(idNum);
  if (seenTelegramUpdateIds.size > 1000) {
    const oldest = seenTelegramUpdateIds.values().next().value;
    seenTelegramUpdateIds.delete(oldest);
  }
  return false;
}

async function restoreRoomPinFromTelegram(chatId, { force = false } = {}) {
  const token = String(CFG.integrations?.telegram?.token || '').trim();
  const key = String(chatId || '').trim();
  if (!token || !key || key === '1') return false;
  if (!force && telegramPinSyncDone.has(key)) return false;
  telegramPinSyncDone.add(key);

  const room = getRoom(state, key);
  if (!force && room?.hasExplicitPin) return false;

  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(4000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || !j?.result) return false;

    if (j.result.title && (!room.title || force)) {
      room.title = j.result.title;
    }
    const pinnedMsg = j.result.pinned_message;
    if (!pinnedMsg) return false;
    if (pinnedMsg.message_id) {
      room.pinnedCardMessageId = pinnedMsg.message_id;
    }
    const rawCaption = String(pinnedMsg.caption || pinnedMsg.text || '').trim();
    const fallbackLimit = room.limitThb || state.limitThb || 500000;
    const parsed =
      parsePinnedCardForRestore(rawCaption, fallbackLimit) ||
      parseSmartPinText(rawCaption, fallbackLimit);
    if (!parsed || !parsed.account) return false;

    const restoredPin = {
      code: parsed.code,
      name: parsed.name || parsed.thaiBank || parsed.code,
      account: parsed.account,
      holder: parsed.holder || '',
      updatedAt: force ? `ซิงก์จากกลุ่ม ${nowHHMM()} น.` : 'กู้คืนอัตโนมัติ',
    };
    room.pinnedBank = restoredPin;
    room.hasExplicitPin = true;
    room.limitThb = parsed.limitThb || fallbackLimit;
    if (parsed.rate && Number.isFinite(parsed.rate) && parsed.rate > 0 && room.rateMode === 'inherit') {
      room.rate = parsed.rate;
      room.rateMode = 'manual';
    }

    const isMainOps = key === String(CFG.integrations.telegram.chatId || '').trim();
    if (isMainOps || !state.pinnedBank?.account) {
      state.pinnedBank = { ...restoredPin };
      state.limitThb = room.limitThb;
      if (isMainOps && parsed.rate && state.rateMode !== 'manual') {
        state.rate = parsed.rate;
        state.rateMode = 'manual';
      }
    }
    const idx = state.banks.findIndex(
      (b) => String(b.code).toUpperCase() === parsed.code.toUpperCase() && b.account === parsed.account
    );
    if (idx >= 0) {
      state.banks[idx] = {
        code: parsed.code,
        name: restoredPin.name,
        account: parsed.account,
        holder: restoredPin.holder,
      };
    } else {
      state.banks.unshift({
        code: parsed.code,
        name: restoredPin.name,
        account: parsed.account,
        holder: restoredPin.holder,
      });
    }
    saveState(state);
    return true;
  } catch {
    return false;
  }
}

// เมื่อแอดมินปรับเรทห้อง (=เรท หรือ /rate) ให้อัปเดตเรทบนแคปชันการ์ดบัญชีที่ปักหมุดอยู่ด้วย เพื่อให้กู้คืนเรทล่าสุดกลับมาได้เสมอ
async function syncRoomPinnedCardRate(chatId) {
  const token = String(CFG.integrations?.telegram?.token || '').trim();
  const key = String(chatId || '').trim();
  if (!token || !key || key === '1') return;
  const room = state.rooms?.[key];
  const activePin = room?.pinnedBank?.account ? room.pinnedBank : null;
  const msgId = room?.pinnedCardMessageId;
  if (!activePin?.account || !msgId) return;
  try {
    const meta = findBankMeta(activePin.code);
    const pinPayload = formatPinCard({
      code: activePin.code,
      thaiBank: meta?.thai,
      account: activePin.account,
      holder: activePin.holder,
      limitThb: room.limitThb || state.limitThb,
      rate: room.rate,
      notice: CFG.customBotNotice || undefined,
    });
    await editTelegramCaption(CFG, {
      chatId: key,
      messageId: msgId,
      caption: pinPayload.text,
      replyMarkup: rateAndSummaryKeyboard(),
    });
  } catch {}
}

// Per-room (Telegram chatId) rate & PIN isolation so each room uses its own rate and PIN!
// rateMode values:
//   'manual'    -> locked room-specific rate set via /rate X or =X (or per-room Desk override)
//   'room-auto' -> explicitly set via /rate auto in this room (floats with market + spread)
//   'inherit'   -> default before /rate is set in this room (follows state.rate whether manual or auto)
function getRoom(state, chatId) {
  if (!state.rooms || typeof state.rooms !== 'object') state.rooms = {};
  const key = String(chatId || '').trim();
  if (!key) {
    return { rate: state.rate, rateMode: state.rateMode || 'auto', pinnedBank: state.pinnedBank, limitThb: state.limitThb };
  }
  if (!state.rooms[key]) {
    state.rooms[key] = {
      rate: Number(state.rate) || 34.0,
      rateMode: 'inherit',
      limitThb: Number(state.limitThb) || 500000,
      pinnedBank: state.pinnedBank ? { ...state.pinnedBank } : { ...NO_PIN },
      title: '',
    };
  }
  const r = state.rooms[key];
  if (r.rateMode === 'room-auto') {
    if (market.rate) r.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
  } else if (r.rateMode === 'inherit' || r.rateMode === 'auto') {
    if (state.rateMode === 'manual') {
      r.rate = Number(state.rate) || r.rate;
    } else if (market.rate) {
      r.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
    }
  }
  return r;
}

function getEffectiveRoomRate(state, chatId) {
  const key = String(chatId || '').trim();
  if (key) {
    const r = getRoom(state, key);
    const rv = Number(r?.rate);
    if (Number.isFinite(rv) && rv > 0) return rv;
  }
  const opsKey = String(CFG.integrations.telegram.chatId || '').trim();
  if (opsKey && state.rooms?.[opsKey]?.rateMode === 'manual') {
    const opsRate = Number(state.rooms[opsKey].rate);
    if (Number.isFinite(opsRate) && opsRate > 0) return opsRate;
  }
  return Number(state.rate) || 34.0;
}

// เมื่อเรทห้องเปลี่ยน ให้คำนวณยอดต้องโอน USDT ใหม่ทันทีสำหรับบิลเงินบาทในห้องนั้นที่ยังไม่ได้โอนเหรียญออก (usdtSent === 0)
function repriceUnpaidRoomBills(chatId, newRate) {
  const rVal = Number(newRate);
  if (!Number.isFinite(rVal) || rVal <= 0) return [];
  const key = String(chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '').trim();
  const unpaidStatuses = new Set(['READY', 'PENDING', 'REVIEW', 'MISMATCH', 'OCR']);
  const repriced = [];
  for (const tx of state.transactions) {
    if (tx.isOutgoingPayout) continue;
    if (!unpaidStatuses.has(tx.status)) continue;
    if (Number(tx.thb || 0) <= 0 || Number(tx.usdtSent || 0) > 0.005) continue;
    const matchRoom = tx.chatId ? String(tx.chatId) === key : isMainOps;
    if (!matchRoom) continue;
    tx.rate = Number(rVal.toFixed(4));
    tx.usdtExpected = Number((Number(tx.thb) / tx.rate).toFixed(2));
    repriced.push(tx);
  }
  if (repriced.length > 0) {
    const poolTouched = reconcileRoomUsdtPool(key || CFG.integrations.telegram.chatId);
    for (const b of poolTouched) {
      if (!repriced.includes(b)) repriced.push(b);
    }
  }
  return repriced;
}

function listActiveRooms() {
  const out = [];
  for (const [cid, r] of Object.entries(state.rooms || {})) {
    if (!r) continue;
    const eff = getRoom(state, cid);
    out.push({
      chatId: cid,
      title: r.title || (cid === String(CFG.integrations.telegram.chatId || '') ? state.cycle : cid),
      rate: Number(eff.rate || state.rate || 34),
      rateMode: eff.rateMode || 'inherit',
    });
  }
  return out;
}

function computeSummary(state) {
  const activeStatuses = new Set(['READY', 'PENDING', 'SETTLED', 'SHORT']);
  let usedThb = 0;
  let receivedThb = 0;
  let sentUsdt = 0;
  let pendingUsdt = 0;
  let shortUsdt = 0;

  const counts = {
    SETTLED: 0,
    READY: 0,
    PENDING: 0,
    SHORT: 0,
    MISMATCH: 0,
    REVIEW: 0,
    OCR: 0,
    DUPLICATE: 0,
    REJECTED: 0,
    REVERSED: 0,
  };

  for (const tx of state.transactions) {
    counts[tx.status] = (counts[tx.status] || 0) + 1;
    if (activeStatuses.has(tx.status)) {
      usedThb += Number(tx.thb || 0);
      if (!tx.clearedAt) receivedThb += Number(tx.thb || 0);
    }
    if (tx.clearedAt) continue; // ล้างยอดแล้ว — ไม่นับในยอดรวม (เก็บบิลไว้)
    if (tx.status !== 'REJECTED' && tx.status !== 'REVERSED') {
      sentUsdt += Number(tx.usdtSent || 0);
    }
    if (tx.status === 'PENDING' || tx.status === 'READY') {
      pendingUsdt += Math.max(0, Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0));
    }
    if (tx.status === 'SHORT') {
      shortUsdt += Math.max(0, Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0));
    }
  }

  const remainingThb = Math.max(0, state.limitThb - usedThb);
  const spreadPerUsdt = Math.max(0.15, Number(state.rate) - Number(state.marketRate || state.rate - 0.35));
  const profitThb = Number((sentUsdt * spreadPerUsdt).toFixed(2));
  const usedPercent = Math.min(100, Number(((usedThb / state.limitThb) * 100).toFixed(1)));

  return {
    cycle: state.cycle,
    limitThb: state.limitThb,
    usedThb,
    remainingThb,
    usedPercent,
    receivedThb,
    sentUsdt: Number(sentUsdt.toFixed(2)),
    pendingUsdt: Number(pendingUsdt.toFixed(2)),
    negativeUsdt: Number((-shortUsdt).toFixed(2)),
    shortUsdt: Number(shortUsdt.toFixed(2)),
    profitThb,
    rate: state.rate,
    marketRate: state.marketRate,
    pinnedBank: state.pinnedBank,
    live: Boolean(state.live),
    counts,
  };
}

function nowHHMM() {
  // Thai time (UTC+7) — same clock as slip timestamps
  return formatThaiSlipDateTime().split(' ')[1];
}

const MAX_JSON_BODY_BYTES = 16 * 1024 * 1024;

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        aborted = true;
        const err = new Error('Payload too large (max 16MB)');
        err.statusCode = 413;
        err.errorCode = 'payload_too_large';
        reject(err);
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (aborted) return;
      if (chunks.length === 0 || totalBytes === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks, totalBytes).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON payload');
        err.statusCode = 400;
        err.errorCode = 'invalid_json';
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key',
  });
  res.end(JSON.stringify(payload));
}

let state = loadState();
const stalledMonitor = new StalledBillMonitor(Number(process.env.CE_STALLED_MINUTES || 5));
const crossRoomGuard = new CrossRoomSlipGuard(Array.isArray(state.slipGuardRecords) ? state.slipGuardRecords : []);
const pendingThbEdits = new Map();
const pendingAmtEdits = new Map();
const pendingQuickCommands = new Map();
const pendingWalletBinds = new Map();
const bankRotationMonitor = new BankRotationMonitor(Number(process.env.CE_ROTATE_WARN_PCT || 85));
const walletWatcher = new MultiChainWalletWatcher(Array.isArray(state.seenWalletHashes) ? state.seenWalletHashes : []);

function listRoomCustomerWallets() {
  const out = [];
  const mainChatId = String(CFG.integrations.telegram.chatId || '').trim();
  if (state.customerWallet?.address) {
    out.push({
      chatId: mainChatId || 'MAIN',
      title: `${state.cycle} (ห้องหลัก Desk)`,
      customerWallet: state.customerWallet,
    });
  }
  for (const [cid, r] of Object.entries(state.rooms || {})) {
    if (mainChatId && cid === mainChatId && state.customerWallet?.address) continue;
    if (r?.customerWallet?.address || r?.title) {
      out.push({
        chatId: cid,
        title: r.title || cid,
        customerWallet: r.customerWallet || null,
      });
    }
  }
  return out;
}

function getActiveWatchedWallets() {
  const fromEnv = String(process.env.CE_WATCH_WALLETS || '')
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const fromState = Array.isArray(state.watchedWallets) ? state.watchedWallets : [];
  const merged = [];
  const seen = new Set();
  for (const w of fromState) {
    if (!w?.address || !w?.chain) continue;
    const k = `${w.chain}:${w.address.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(w);
  }
  for (const raw of fromEnv) {
    const ch = detectWalletChain(raw);
    if (!ch) continue;
    const k = `${ch}:${raw.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push({ chain: ch, address: raw });
  }
  return merged;
}
const stalledEscalator = new StalledEscalationTracker(Number(process.env.CE_ESCALATE_MINUTES || 15));

function buildVaultBankAccounts(chatId) {
  const key = String(chatId || CFG.integrations.telegram.chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '');
  const room = key ? getRoom(state, key) : null;
  const roomLimit = Number(room?.limitThb || state.limitThb || 500000);
  const activeStatuses = new Set(['READY', 'PENDING', 'SETTLED', 'SHORT']);
  const roomTxs = state.transactions.filter(
    (t) => activeStatuses.has(t.status) && (t.chatId ? String(t.chatId) === key : isMainOps)
  );
  const usedByCode = new Map();
  let totalRoomUsed = 0;
  for (const t of roomTxs) {
    const c = String(t.bank || '').toUpperCase();
    const amt = Number(t.thb || 0);
    totalRoomUsed += amt;
    if (c) usedByCode.set(c, (usedByCode.get(c) || 0) + amt);
  }

  const rawList = [
    ...(Array.isArray(state.banks) ? state.banks : []),
    ...(Array.isArray(state.backupPins) ? state.backupPins : []),
  ];
  const seen = new Set();
  const allBanks = [];
  for (const b of rawList) {
    if (!b?.code || !b?.account) continue;
    const dedup = `${String(b.code).toUpperCase()}:${b.account}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    const codeUpper = String(b.code).toUpperCase();
    const meta = findBankMeta(codeUpper);
    allBanks.push({
      code: codeUpper,
      thaiBank: b.thaiBank || meta?.thai || b.name || codeUpper,
      account: String(b.account),
      holder: String(b.holder || ''),
      dailyLimitThb: Number(b.dailyLimitThb || b.limitThb || roomLimit),
      usedThb: usedByCode.get(codeUpper) || 0,
    });
  }

  const roomPin = room?.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
  const pinCode = String(roomPin?.code || '').toUpperCase();
  const pinMeta = findBankMeta(pinCode);
  const currentPin = roomPin?.account
    ? {
        code: pinCode || 'BANK',
        thaiBank: roomPin.thaiBank || pinMeta?.thai || roomPin.name || pinCode,
        account: String(roomPin.account),
        holder: String(roomPin.holder || ''),
        dailyLimitThb: roomLimit,
        usedThb: totalRoomUsed,
      }
    : null;

  return { key, roomLabel: liveRoomLabelFor(key), currentPin, allBanks };
}

function maybeAlertPinLimit(chatId) {
  const { key, roomLabel, currentPin, allBanks } = buildVaultBankAccounts(chatId);
  if (!key || !currentPin || !CFG.integrations.telegram.token) return;
  const rotation = bankRotationMonitor.checkLimit(roomLabel, currentPin, allBanks);
  if (rotation.shouldAlert && rotation.card) {
    void sendTelegramPayload(
      CFG,
      { text: rotation.card.text, parse_mode: 'HTML', media: 'alert.mp4' },
      { event: `bank-rotation-${rotation.usagePercent}`, overrideChatId: key, replyMarkup: rotation.card.reply_markup }
    );
  }
}

function getRoomRemainingUsdt(chatId) {
  return getRoomDailyTotals(chatId).todayNetPendingUsdt;
}

/**
 * ซิงก์ยอดโอนออกเหรียญสะสมที่เกินไว้ล่วงหน้า (isOutgoingPayout) เข้าตัดบิลค้างในห้องอัตโนมัติ (FIFO)
 * เพื่อให้ยอดสุทธิ (ต้องส่ง − ส่งแล้ว) และสถานะบิล (SETTLED / SHORT) ตรงกันเสมอ ไม่ว่าจะส่งสลิปบาทหรือสลิป u ก่อน
 */
function reconcileRoomUsdtPool(chatId) {
  const key = String(chatId || '').trim();
  const isMainOps = !key || key === String(CFG.integrations.telegram.chatId || '');
  const inRoom = (t) => (t.chatId ? String(t.chatId) === key : isMainOps);

  const outPool = state.transactions
    .filter((t) => t.isOutgoingPayout && t.status !== 'REJECTED' && Number(t.usdtSent || 0) > 0.005 && inRoom(t))
    .reverse();
  const openBills = state.transactions
    .filter(
      (t) =>
        !t.isOutgoingPayout &&
        ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
        Number(t.usdtExpected || 0) - Number(t.usdtSent || 0) > 0.005 &&
        inRoom(t)
    )
    .reverse();

  const touched = [];
  for (const outTx of outPool) {
    let avail = Number(outTx.usdtSent || 0);
    for (const bill of openBills) {
      if (avail <= 0.005) break;
      const need = Math.max(0, Number((Number(bill.usdtExpected || 0) - Number(bill.usdtSent || 0)).toFixed(2)));
      if (need <= 0.005) continue;
      const take = Number(Math.min(avail, need).toFixed(2));
      bill.usdtSent = Number((Number(bill.usdtSent || 0) + take).toFixed(2));
      avail = Number((avail - take).toFixed(2));
      outTx.usdtSent = avail;
      bill.settlements = [
        ...(bill.settlements || []),
        { id: `POOL-${Date.now().toString(36).slice(-4).toUpperCase()}`, usdt: take, time: nowHHMM() },
      ];
      if (Number(bill.usdtExpected || 0) - bill.usdtSent <= 0.005) {
        bill.usdtSent = bill.usdtExpected;
        bill.status = 'SETTLED';
        bill.settledAtMs = Date.now();
        stalledMonitor.clearAlert(bill.id);
        stalledEscalator.clear(bill.id);
        bill.notes = `◈ CE VISION ✓ · หักกลบยอดโอนเหรียญในห้องครบสมบูรณ์ (SETTLED)`;
      } else {
        bill.status = 'SHORT';
        const rem = Number((Number(bill.usdtExpected || 0) - bill.usdtSent).toFixed(2));
        bill.notes = `◈ CE VISION ✓ · หักยอดโอนเหรียญแล้วบางส่วน · ส่งขาดอีก ${fmtNum(rem)} USDT`;
      }
      if (!touched.includes(bill)) touched.push(bill);
    }
  }
  state.transactions = state.transactions.filter(
    (t) => !(t.isOutgoingPayout && Number(t.usdtSent || 0) <= 0.005)
  );
  return touched;
}

// ─────────────────────────────────────────────────────────────────────────────
// Slip analysis + Batch Card collector (รวมสลิปที่ส่งติดกันในห้องเดียวกันเป็นการ์ดเดียว)
// ─────────────────────────────────────────────────────────────────────────────
const SLIP_BATCH_WINDOW_MS = Number(process.env.CE_BATCH_WINDOW_MS || 350);
const SLIP_ALBUM_WINDOW_MS = Number(process.env.CE_ALBUM_WINDOW_MS || 750);

async function preDownloadAndOcrSlip(fileId) {
  const tgToken = CFG.integrations.telegram.token;
  if (!tgToken || !fileId) return null;
  try {
    const gf = await fetch(`https://api.telegram.org/bot${tgToken}/getFile?file_id=${encodeURIComponent(fileId)}`, {
      signal: AbortSignal.timeout(10000),
    });
    const gfj = await gf.json();
    const filePath = gfj?.result?.file_path;
    if (!filePath) return { err: true };
    const imgRes = await fetch(`https://api.telegram.org/file/bot${tgToken}/${filePath}`, {
      signal: AbortSignal.timeout(15000),
    });
    const imgBuf = Buffer.from(await imgRes.arrayBuffer());
    const imgGuardKey = buildSlipGuardKey({ imageBuffer: imgBuf });
    if (crossRoomGuard.has(imgGuardKey)) {
      return { filePath, imgBuf, imgGuardKey, isImageDup: true };
    }
    const qrInfo = await decodeSlipQrFromImageBuffer(imgBuf);
    const ocr = await runOpenThaiOcrBuffer(imgBuf, path.extname(filePath) || '.jpg');
    return { filePath, imgBuf, imgGuardKey, qrInfo, ocr };
  } catch {
    return { err: true };
  }
}

// Read + OCR + classify one slip photo. Pure analysis: persists the tx but never sends to Telegram.
async function analyzeSlip({ fileId, chatId, operator, isSenderAdmin, preFetched }) {
  const room = getRoom(state, chatId);
  try {
    const pre = preFetched ? await preFetched : await preDownloadAndOcrSlip(fileId);
    if (!pre || pre.err || !pre.filePath || !pre.imgBuf) {
      return { kind: 'err', card: CE_TEMPLATES.OCR_FAIL(), event: 'webhook-slip-err', note: 'ดึงไฟล์รูปไม่สำเร็จ' };
    }
    const { filePath, imgBuf, imgGuardKey } = pre;
    const roomLabel = liveRoomTag(room?.title && String(chatId) !== String(CFG.integrations.telegram.chatId) ? room.title : state.cycle);
    if (crossRoomGuard.has(imgGuardKey)) {
      const guardDup = crossRoomGuard.checkAndRegister(
        { key: imgGuardKey, txId: '-', room: roomLabel, seenAtText: formatThaiSlipDateTime(), thb: 0, usdt: 0 },
        roomLabel
      );
      if (guardDup.isDuplicate && guardDup.alertCard) {
        return {
          kind: 'dup',
          handled: 'slip-cross-room-dup',
          duplicateOf: guardDup.original?.txId,
          card: guardDup.alertCard,
          event: 'webhook-slip-cross-dup',
          replyMarkup: rateAndSummaryKeyboard(),
          item: {
            id: guardDup.original?.txId || '-',
            thb: guardDup.original?.thb || 0,
            usdt: guardDup.original?.usdt || 0,
            bank: '',
            status: 'DUPLICATE',
          },
        };
      }
    }
    const qrInfo = pre.qrInfo !== undefined ? pre.qrInfo : await decodeSlipQrFromImageBuffer(imgBuf);
    const ocr = pre.ocr || (await runOpenThaiOcrBuffer(imgBuf, path.extname(filePath) || '.jpg'));
    if (!ocr.ok) {
      return { kind: 'fail', handled: 'slip-ocr-fail', card: CE_TEMPLATES.OCR_FAIL(), event: 'webhook-slip-fail', note: 'อ่านสลิปไม่สำเร็จ' };
    }
    if (qrInfo?.rawPayload) {
      ocr.qrPayload = qrInfo.transRef ? `ref:${qrInfo.sendingBankId || ''}:${qrInfo.transRef}` : qrInfo.rawPayload;
    }
    const roomPin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
    const roomRate = Number(room.rate || state.rate || 34.0);
    const ocrRaw = String(ocr.text || '');
    const isMainOpsChat = String(chatId || '') === String(CFG.integrations.telegram.chatId || '');
    const hasOpenRoomBills = state.transactions.some(
      (t) =>
        ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
        (t.chatId ? String(t.chatId) === String(chatId) : isMainOpsChat)
    );
    const cryptoSlip = parseUsdtCryptoSlip(ocrRaw, {
      isThaiSlipQr: Boolean(qrInfo?.isThaiSlipQr),
      hasOpenRoomBills,
      isSenderAdmin: Boolean(isSenderAdmin),
    });

    if (cryptoSlip.isUsdtSlip && cryptoSlip.usdtAmount > 0) {
      const usdtVal = cryptoSlip.usdtAmount;
      const network = cryptoSlip.network;
      const txHash = cryptoSlip.txHash;
      const toAddress = cryptoSlip.toAddress;

      // 1) Outgoing USDT Slip (u) -> ตัดยอดเหรียญตามจริงทุกทศนิยม และคำนวณแจ้งเตือน ส่งขาด / ส่งเกิน / ส่งครบพอดี (ไม่แตะเงินบาท!)
      if (cryptoSlip.direction === 'OUT') {
        if (txHash) {
          const existingHashTx = state.transactions.find(
            (t) => t.status !== 'REJECTED' && (t.txHash === txHash || String(t.fingerprint || '').includes(txHash))
          );
          if (existingHashTx) {
            return {
              kind: 'dup',
              handled: 'usdt-slip-dup',
              duplicateOf: existingHashTx.id,
              card: CE_TEMPLATES.DUPLICATE({
                id: existingHashTx.id,
                thb: 0,
                usdt: usdtVal,
                slip_time: existingHashTx.slipDate || formatThaiSlipDateTime(),
              }),
              event: 'webhook-usdt-slip-dup',
              replyMarkup: rateAndSummaryKeyboard(),
              item: { id: existingHashTx.id, thb: 0, usdt: usdtVal, bank: network, status: 'DUPLICATE' },
            };
          }
        }

        const matchedCustChat = toAddress ? findRoomChatIdByCustomerWallet(toAddress) : null;
        const settleChatId = isMainOpsChat && matchedCustChat ? matchedCustChat : chatId;
        const settleRoom = getRoom(state, settleChatId);
        const settleRate = Number(settleRoom.rate || roomRate || 34.0);
        const isMainSettle = String(settleChatId || '') === String(CFG.integrations.telegram.chatId || '');

        const openBills = state.transactions.filter(
          (t) =>
            !t.isOutgoingPayout &&
            ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
            (t.chatId ? String(t.chatId) === String(settleChatId) : isMainSettle)
        );
        // จับคู่ตรงเป๊ะเฉพาะเมื่อส่วนต่าง <= 0.005 เท่านั้น เพื่อไม่ให้ปัดเศษแอบกินยอดส่งขาด/ส่งเกิน!
        const exact = openBills.find(
          (t) => Math.abs(Number(t.usdtExpected || 0) - Number(t.usdtSent || 0) - usdtVal) <= 0.005
        );
        const targets = exact ? [exact] : [...openBills].reverse();
        let left = usdtVal;
        const settledTxs = [];
        const shortTxs = [];

        for (const tx of targets) {
          if (left <= 0.005) break;
          const need = Math.max(0, Number((Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0)).toFixed(2)));
          if (need <= 0.005) continue;
          const take = Number(Math.min(left, need).toFixed(2));
          tx.usdtSent = Number((Number(tx.usdtSent || 0) + take).toFixed(2));
          if (txHash) tx.txHash = txHash;
          tx.settlements = [
            ...(tx.settlements || []),
            { id: `OUT-${Date.now().toString(36).slice(-4).toUpperCase()}`, usdt: take, time: nowHHMM() },
          ];
          left = Number((left - take).toFixed(2));
          if (Number(tx.usdtExpected || 0) - tx.usdtSent <= 0.005) {
            tx.usdtSent = tx.usdtExpected;
            tx.status = 'SETTLED';
            tx.settledAtMs = Date.now();
            tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
            if (operator) tx.operator = operator;
            stalledMonitor.clearAlert(tx.id);
            stalledEscalator.clear(tx.id);
            tx.notes = `◈ CE VISION ✓ · ตัดบิลด้วยสลิปโอนเหรียญออก (-${fmtNum(take)} USDT · ${network})`;
            settledTxs.push(tx);
          } else {
            tx.status = 'SHORT';
            const shortDiff = Number((Number(tx.usdtExpected || 0) - tx.usdtSent).toFixed(2));
            tx.notes = `◈ CE VISION ✓ · โอนเหรียญยังไม่ครบ (-${fmtNum(take)} USDT) · ส่งขาดอีก ${fmtNum(shortDiff)} USDT`;
            shortTxs.push(tx);
          }
        }

        let outTx = null;
        if (left > 0.005) {
          const maxExisting = state.transactions.reduce((m, t) => {
            const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
            return n > m ? n : m;
          }, state.live ? 0 : 45);
          const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
          state.txSeq = nextNum;
          outTx = {
            id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
            thb: 0,
            usdtExpected: 0,
            usdtSent: left,
            rate: settleRate,
            chatId: settleChatId,
            roomTitle: settleRoom.title,
            operator: operator || settleRoom.title || 'ADMIN',
            bank: network,
            account: toAddress
              ? `${toAddress.slice(0, 6)}…${toAddress.slice(-4)}`
              : txHash
              ? `${txHash.slice(0, 10)}…`
              : '-',
            txHash: txHash || undefined,
            sender: operator || 'ADMIN',
            time: nowHHMM(),
            createdAtMs: Date.now(),
            settledAtMs: Date.now(),
            slipDate: formatThaiSlipDateTime(),
            dateMismatch: false,
            status: 'SETTLED',
            isOutgoingPayout: true,
            confidence: Number(ocr.confidence || 95),
            fingerprint: `USDT-OUT-${usdtVal}-${network}-${txHash || imgGuardKey}`,
            settlements: [{ id: `OUT-${Date.now().toString(36).slice(-4).toUpperCase()}`, usdt: left, time: nowHHMM() }],
            notes: `◈ CE VISION ✓ · ยอดโอนเหรียญเกินสะสม +${fmtNum(left)} USDT (${network})`,
          };
          state.transactions.unshift(outTx);
        }

        const primaryTx = shortTxs[0] || settledTxs[0] || outTx;
        crossRoomGuard.checkAndRegister(
          {
            key: imgGuardKey,
            txId: primaryTx?.id || '-',
            room: roomLabel,
            seenAtText: formatThaiSlipDateTime(),
            thb: 0,
            usdt: usdtVal,
          },
          roomLabel
        );
        state.slipGuardRecords = crossRoomGuard.exportRecords(500);
        saveState(state);

        const totals = getRoomDailyTotals(settleChatId);
        const card = withDailyTotalsCard(
          buildUsdtOutgoingSettledCard({
            roomLabel: liveRoomLabelFor(settleChatId),
            usdtAmount: usdtVal,
            rate: settleRate,
            network,
            toAddress,
            txHash,
            settledIds: settledTxs.map((t) => t.id),
            shortIds: shortTxs.map((t) => t.id),
            shouldSendUsdt: totals.todayShouldSendUsdt,
            todaySentUsdt: totals.todaySentUsdt,
            netPendingUsdt: totals.todayNetPendingUsdt,
            isPendingChain: cryptoSlip.isPendingChain,
            slipTime: formatThaiSlipDateTime(),
          }),
          settleChatId
        );

        return {
          kind: 'ok',
          handled: 'usdt-slip-outgoing',
          isUsdtSlip: true,
          usdtSlip: {
            direction: 'OUT',
            usdt: usdtVal,
            thb: 0,
            rate: settleRate,
            network,
            txHash,
            isPendingChain: cryptoSlip.isPendingChain,
            ...totals,
          },
          imgBuf,
          tx: primaryTx,
          settleChatId,
          touchedBills: [...settledTxs, ...shortTxs],
          card,
          event: 'webhook-usdt-slip-outgoing',
          replyMarkup: shortTxs[0] ? keyboardForStatus('SHORT', shortTxs[0].id) : rateAndSummaryKeyboard(),
        };
      }

      // 2) Explicit Incoming USDT Slip (+USDT / รายละเอียดการฝาก) -> บันทึกเฉพาะยอด USDT ล้วนๆ (thb: 0 ห้ามบวกเงินบาท!)
      const maxExisting = state.transactions.reduce((m, t) => {
        const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
        return n > m ? n : m;
      }, state.live ? 0 : 45);
      const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
      state.txSeq = nextNum;
      const newTx = {
        id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
        thb: 0,
        usdtExpected: usdtVal,
        usdtSent: 0,
        rate: roomRate,
        chatId,
        roomTitle: room.title,
        operator: operator || room.title || '',
        bank: network,
        account: txHash ? `${txHash.slice(0, 12)}…` : toAddress ? `${toAddress.slice(0, 6)}…${toAddress.slice(-4)}` : '-',
        sender: 'CRYPTO',
        time: nowHHMM(),
        createdAtMs: Date.now(),
        slipDate: formatThaiSlipDateTime(),
        dateMismatch: false,
        status: 'READY',
        confidence: Number(ocr.confidence || 95),
        fingerprint: `USDT-IN-${usdtVal}-${network}-${txHash || imgGuardKey}`,
        settlements: [],
        notes: `◈ CE VISION ✓ · รับสลิปเหรียญเข้า +${fmtNum(usdtVal)} USDT (${network})`,
      };
      crossRoomGuard.checkAndRegister(
        { key: imgGuardKey, txId: newTx.id, room: roomLabel, seenAtText: formatThaiSlipDateTime(), thb: 0, usdt: usdtVal },
        roomLabel
      );
      state.slipGuardRecords = crossRoomGuard.exportRecords(500);
      state.transactions.unshift(newTx);
      const poolTouched = reconcileRoomUsdtPool(chatId);
      saveState(state);
      const totals = getRoomDailyTotals(chatId);
      const card = withDailyTotalsCard(
        buildUsdtIncomingSlipCard({
          id: newTx.id,
          roomLabel: liveRoomLabelFor(chatId),
          usdtAmount: usdtVal,
          network,
          txHash,
          toAddress,
          slipTime: newTx.slipDate,
        }),
        chatId
      );
      return {
        kind: 'ok',
        handled: 'usdt-slip-ocr',
        isUsdtSlip: true,
        usdtSlip: { direction: 'IN', usdt: usdtVal, thb: 0, rate: roomRate, network, txHash, ...totals },
        imgBuf,
        tx: newTx,
        touchedBills: poolTouched.filter((t) => t.id !== newTx.id),
        card,
        event: 'webhook-usdt-slip-ocr',
        replyMarkup: keyboardForStatus(newTx.status, newTx.id),
      };
    }

    // ป้องกันสลิปคริปโตที่เบลอไม่ให้หลุดลงไปอ่านเป็นเงินบาท (THB) เด็ดขาด!
    if (hasCryptoSlipIndicators(ocrRaw, Boolean(qrInfo?.isThaiSlipQr))) {
      return {
        kind: 'fail',
        handled: 'crypto-slip-no-amount',
        card: {
          media: 'alert.mp4',
          parse_mode: 'HTML',
          text: [
            `◈ <b>CE VAULT · อ่านยอดเหรียญ USDT ไม่สำเร็จ</b>`,
            `<blockquote>🔴 <b>ตรวจพบสลิปคริปโต แต่ไม่เห็นตัวเลขยอด USDT ชัดเจน</b>\n💡 กรุณาส่งภาพสลิปต้นฉบับที่เห็นยอด USDT ชัดเจน หรือพิมพ์ <code>-ยอดu</code> เพื่อบันทึกด่วน</blockquote>`,
            `◈ <i>CE VAULT · Automated OTC Desk</i>`,
          ].join('\n'),
        },
        event: 'webhook-crypto-slip-no-amount',
        note: 'ไม่พบยอด USDT ในสลิปคริปโต',
      };
    }

    const parsed = parseThaiSlipText(ocr.text, ocr.confidence, roomPin?.code || '');
    if (!parsed.thb || parsed.thb <= 0) {
      return { kind: 'fail', handled: 'slip-no-amount', parsed, card: CE_TEMPLATES.OCR_FAIL(), event: 'webhook-slip-no-amount', note: 'ไม่พบยอดเงินในสลิป' };
    }

    const pinCode = String(roomPin?.code || '').toUpperCase();
    const pinAcct = String(roomPin?.account || '');
    const todayDate = formatThaiSlipDateTime().split(' ')[0];
    const dateMismatch = Boolean(parsed.slipDate) && parsed.slipDate.split(' ')[0] !== todayDate;
    const bankMatch = !pinAcct || parsed.bank.toUpperCase() === pinCode;
    const confOk =
      parsed.confidence >= 88 || Boolean(qrInfo?.isThaiSlipQr && qrInfo.crcValid !== false);
    const qrTampered = Boolean(qrInfo?.rawPayload && qrInfo.crcValid === false);
    const roomLimit = Number(room.limitThb || state.limitThb || 500000);
    const roomUsedThb = state.transactions
      .filter((t) => ['READY', 'PENDING', 'SETTLED', 'SHORT'].includes(t.status) && (t.chatId ? String(t.chatId) === String(chatId) : String(chatId) === String(CFG.integrations.telegram.chatId)))
      .reduce((sum, t) => sum + Number(t.thb || 0), 0);
    const currentSummary = { ...computeSummary(state), usedThb: roomUsedThb };
    const limitExceeded = currentSummary.usedThb + parsed.thb > roomLimit;

    let status = 'READY';
    let alertNote = '';

    if (qrTampered) {
      status = 'REVIEW';
      alertNote = '🚨 ข้อมูล QR บนสลิปไม่ผ่าน CRC-16 (กรุณาตรวจสอบสลิปจริงก่อนยืนยัน)';
    } else if (dateMismatch) {
      status = 'REVIEW';
      alertNote = `วันที่ในสลิป ${parsed.slipDate} ≠ วันนี้ (${todayDate})`;
    } else if (!bankMatch) {
      status = 'MISMATCH';
      alertNote = `สลิปเป็น ${parsed.bank} (${parsed.account || '-'}) ≠ PIN วันนี้ (${pinCode} · ${pinAcct})`;
    } else if (limitExceeded) {
      status = 'REVIEW';
      alertNote = `ยอดรับเกินวงเงินรอบนี้ (+฿${fmtNum(parsed.thb, 0)})`;
    } else if (!confOk) {
      status = 'REVIEW';
      alertNote = 'กรุณาตรวจสอบยอดและผู้โอนก่อนกดยืนยัน';
    }

    const usdtExpected = Number((parsed.thb / roomRate).toFixed(2));
    const qrGuardKey = ocr?.qrPayload ? buildSlipGuardKey({ qrPayload: ocr.qrPayload }) : null;
    if (qrGuardKey && crossRoomGuard.has(qrGuardKey)) {
      const qrDup = crossRoomGuard.checkAndRegister(
        { key: qrGuardKey, txId: '-', room: roomLabel, seenAtText: formatThaiSlipDateTime(), thb: parsed.thb, usdt: usdtExpected },
        roomLabel
      );
      if (qrDup.isDuplicate && qrDup.alertCard) {
        return {
          kind: 'dup',
          handled: 'slip-cross-room-dup',
          duplicateOf: qrDup.original?.txId,
          card: qrDup.alertCard,
          event: 'webhook-slip-cross-dup',
          replyMarkup: rateAndSummaryKeyboard(),
          item: {
            id: qrDup.original?.txId || '-',
            thb: qrDup.original?.thb || parsed.thb,
            usdt: qrDup.original?.usdt || usdtExpected,
            bank: parsed.bank,
            status: 'DUPLICATE',
          },
        };
      }
    }
    const fp = qrInfo?.transRef
      ? `QRREF-${qrInfo.sendingBankId || ''}-${qrInfo.transRef}`
      : `FP-${parsed.thb}-${parsed.bank}-${parsed.sender}-${parsed.slipDate}`;
    const dupTx = state.transactions.find(
      (t) =>
        t.status !== 'REJECTED' &&
        (t.fingerprint === fp || (qrInfo?.transRef && t.transRef === qrInfo.transRef))
    );
    if (dupTx) {
      return {
        kind: 'dup',
        handled: 'slip-duplicate',
        duplicateOf: dupTx.id,
        card: CE_TEMPLATES.DUPLICATE({ id: dupTx.id, thb: parsed.thb, usdt: usdtExpected, slip_time: parsed.slipDate }),
        event: 'webhook-slip-dup',
        replyMarkup: keyboardForStatus(dupTx.status, dupTx.id),
        item: { id: dupTx.id, thb: parsed.thb, usdt: usdtExpected, bank: parsed.bank, status: 'DUPLICATE' },
      };
    }
    const maxExisting = state.transactions.reduce((m, t) => {
      const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
      return n > m ? n : m;
    }, state.live ? 0 : 45);
    const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
    state.txSeq = nextNum;
    const qrVerifyBadge = qrInfo?.transRef && qrInfo.crcValid ? ` · QR Ref ${qrInfo.transRef.slice(-8)} ✓` : '';
    const newTx = {
      id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
      thb: parsed.thb,
      usdtExpected,
      usdtSent: 0,
      rate: roomRate,
      chatId,
      roomTitle: room.title,
      operator: operator || room.title || '',
      bank: parsed.bank,
      account: parsed.account || pinAcct || '-',
      sender: parsed.sender,
      transRef: qrInfo?.transRef || undefined,
      qrVerified: Boolean(qrInfo?.isThaiSlipQr && qrInfo?.crcValid),
      time: nowHHMM(),
      createdAtMs: Date.now(),
      slipDate: parsed.slipDate,
      dateMismatch,
      status,
      confidence: parsed.confidence,
      fingerprint: fp,
      settlements: [],
      notes: alertNote || `◈ CE VISION ✓ · รับสลิปผ่าน Telegram${qrVerifyBadge}`,
    };
    const guardRecord = {
      key: imgGuardKey,
      txId: newTx.id,
      room: roomLabel,
      seenAtText: formatThaiSlipDateTime(),
      thb: newTx.thb,
      usdt: newTx.usdtExpected,
    };
    crossRoomGuard.checkAndRegister(guardRecord, roomLabel);
    if (qrGuardKey) {
      crossRoomGuard.checkAndRegister({ ...guardRecord, key: qrGuardKey }, roomLabel);
    }
    state.slipGuardRecords = crossRoomGuard.exportRecords(500);
    state.transactions.unshift(newTx);
    const poolTouched = newTx.status === 'READY' ? reconcileRoomUsdtPool(chatId) : [];
    saveState(state);
    maybeAlertPinLimit(chatId);

    const remAfterPool = Math.max(0, Number((newTx.usdtExpected - newTx.usdtSent).toFixed(2)));
    const slipCardPayload = dateMismatch
      ? CE_TEMPLATES.SLIP_DATE_MISMATCH({
          id: newTx.id,
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          rate: roomRate,
          usdt: usdtExpected,
          bank: parsed.bank,
          account: newTx.account,
          slip_time: parsed.slipDate,
        })
      : !bankMatch
      ? CE_TEMPLATES.BANK_MISMATCH({
          id: newTx.id,
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          rate: roomRate,
          usdt: usdtExpected,
          bank: parsed.bank,
          account: newTx.account,
          pin_bank: pinCode,
          pin_account: pinAcct,
          slip_time: parsed.slipDate,
        })
      : limitExceeded
      ? CE_TEMPLATES.LIMIT_EXCEEDED({
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          used: currentSummary.usedThb,
          limit: roomLimit,
        })
      : !confOk
      ? CE_TEMPLATES.OCR_LOW_CONFIDENCE({
          id: newTx.id,
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          rate: roomRate,
          usdt: usdtExpected,
          bank: parsed.bank,
          account: newTx.account,
          slip_time: parsed.slipDate,
        })
      : newTx.status === 'SETTLED'
      ? CE_TEMPLATES.TX_SETTLED({
          id: newTx.id,
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          rate: roomRate,
          usdt: newTx.usdtSent,
          bank: parsed.bank,
          account: newTx.account,
          slip_time: parsed.slipDate,
        })
      : newTx.status === 'SHORT'
      ? CE_TEMPLATES.TX_SHORT({
          id: newTx.id,
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          rate: roomRate,
          usdt_expected: usdtExpected,
          usdt_sent: newTx.usdtSent,
          usdt_short: remAfterPool,
          bank: parsed.bank,
          account: newTx.account,
          slip_time: parsed.slipDate,
        })
      : CE_TEMPLATES.OCR_READY({
          id: newTx.id,
          room: liveRoomLabelFor(chatId),
          thb: parsed.thb,
          rate: roomRate,
          usdt: usdtExpected,
          usdt_sent: newTx.usdtSent,
          usdt_outstanding: remAfterPool,
          bank: parsed.bank,
          account: newTx.account,
          slip_time: parsed.slipDate,
        });

    return {
      kind: 'ok',
      handled: 'slip-ocr',
      tx: newTx,
      touchedBills: poolTouched.filter((t) => t.id !== newTx.id),
      imgBuf,
      parsed,
      card: withDailyTotalsCard(slipCardPayload, chatId),
      event: 'webhook-slip-ocr',
      replyMarkup: keyboardForStatus(newTx.status, newTx.id),
    };
  } catch {
    return { kind: 'err', handled: 'slip-ocr-err', card: CE_TEMPLATES.OCR_FAIL(), event: 'webhook-slip-err', note: 'เกิดข้อผิดพลาดระหว่างอ่านสลิป' };
  }
}

// Map a stored tx to the BatchSlipItem shape used by formatBatchCard.
function batchItemFromTx(tx) {
  let status = tx.status;
  if (status === 'REVIEW' && tx.dateMismatch) status = 'DATE_HOLD';
  else if (status === 'SHORT') status = 'PENDING';
  else if (status === 'REJECTED') status = 'FAILED';
  return {
    id: tx.id,
    time: tx.time || nowHHMM(),
    thb: Number(tx.thb || 0),
    usdt: Number(tx.usdtExpected || 0),
    bank: tx.bank,
    status,
    note: tx.status === 'REJECTED' ? 'ปฏิเสธแล้ว' : undefined,
  };
}

// Rebuild batch items from the live ledger so the card always reflects current statuses.
function buildBatchItems(batch) {
  return batch.items.map((it) => {
    if (it.txId) {
      const tx = state.transactions.find((t) => t.id === it.txId);
      if (tx) return batchItemFromTx(tx);
      return { id: it.txId, thb: 0, usdt: 0, bank: '', status: 'FAILED', note: 'ไม่พบรายการ' };
    }
    return it.item;
  });
}

function batchCardFor(batch, phaseOverride) {
  const items = buildBatchItems(batch);
  const real = items.filter((x) => x.status !== 'DUPLICATE' && x.status !== 'FAILED');
  const allSettled = real.length > 0 && real.every((x) => x.status === 'SETTLED');
  const phase = phaseOverride || (allSettled ? 'SETTLED' : 'RESULT');
  const room = batch.chatId ? getRoom(state, batch.chatId) : null;
  const roomLabel = room?.title && String(batch.chatId) !== String(CFG.integrations.telegram.chatId) ? room.title : state.cycle;
  return formatBatchCard({ batchId: batch.id, room: roomLabel, timestamp: formatThaiSlipDateTime(), rate: batch.rate, items, phase });
}

function pruneBatches() {
  const ids = Object.keys(state.batches || {});
  if (ids.length <= 50) return;
  ids
    .sort((a, b) => (state.batches[a].createdAt || 0) - (state.batches[b].createdAt || 0))
    .slice(0, ids.length - 50)
    .forEach((id) => delete state.batches[id]);
}

async function flushSlipBatch(chatId, slips) {
  if (CFG.integrations.telegram.token && chatId) {
    void sendSmoothChatAction({
      token: CFG.integrations.telegram.token,
      chatId,
      action: LIVE_BANNER_MODE === 'png' ? 'upload_photo' : 'upload_video',
    });
  }
  const send = (payload, event, replyMarkup, semantic = 'none') =>
    sendTelegramPayload(CFG, payload, {
      event,
      overrideChatId: chatId,
      replyMarkup,
      semantic: payload.media === 'settled.mp4' ? 'settled' : semantic,
    });

  // 1 ใบ → การ์ดเดี่ยวเหมือนเดิม
  if (slips.length === 1) {
    const o = await analyzeSlip({
      fileId: slips[0].fileId,
      chatId,
      operator: slips[0].operator,
      isSenderAdmin: slips[0].isSenderAdmin,
      preFetched: slips[0].preFetched,
    });
    const syncTouchedAfterSend = async () => {
      if (Array.isArray(o.touchedBills) && o.touchedBills.length > 0) {
        for (const b of o.touchedBills) {
          await syncBillCardInChat(b);
        }
      }
    };
    if (o.kind === 'ok' && o.isUsdtSlip && o.tx && LIVE_BANNER_MODE !== 'off') {
      try {
        const isOut = o.usdtSlip.direction === 'OUT';
        const targetRoomChat = o.settleChatId || chatId;
        const isShortOut = isOut && Number(o.usdtSlip.todayNetPendingUsdt || 0) > 0.005;
        const usdtInput = {
          txId: o.tx.id,
          room: liveRoomTag(liveRoomLabelFor(targetRoomChat)),
          usdt: o.usdtSlip.usdt,
          rate: o.usdtSlip.rate,
          thb: 0,
          network: o.usdtSlip.network,
          txHash: o.usdtSlip.txHash,
          direction: o.usdtSlip.direction,
          todayInThb: o.usdtSlip.todayInThb,
          todayShouldSendUsdt: o.usdtSlip.todayShouldSendUsdt,
          todaySentUsdt: o.usdtSlip.todaySentUsdt,
          todayNetPendingUsdt: o.usdtSlip.todayNetPendingUsdt,
          slipImageBuffer: o.imgBuf,
        };
        const poster = isOut ? stepPosterPath(isShortOut ? 'WAIT' : 'SETTLED') : livePosterPath('OCR_RESULT');
        const rendered =
          LIVE_BANNER_MODE === 'png'
            ? { buffer: await renderUsdtSlipOcrBanner(usdtInput, poster), format: 'png' }
            : await renderUsdtSlipOcrMp4(usdtInput, LIVE_MEDIA_DIR, poster);
        const sent = await sendTelegramLiveBanner(CFG, {
          buffer: rendered.buffer,
          format: rendered.format,
          caption: o.card.text,
          event: isOut ? 'usdt-slip-outgoing' : 'usdt-slip-ocr',
          overrideChatId: chatId,
          replyMarkup: o.replyMarkup ?? rateAndSummaryKeyboard(),
          semantic: isOut && !isShortOut ? 'settled' : 'ocr_ready',
        });
        if (!isOut && o.tx && sent?.messageId) {
          o.tx.cardMessageId = sent.messageId;
          saveState(state);
        }
        await syncTouchedAfterSend();
        return;
      } catch (err) {
        console.warn('[usdt-slip-ocr] render failed:', err?.message || err);
      }
    }
    if (o.kind === 'ok' && o.tx && (o.tx.status === 'READY' || o.tx.status === 'SETTLED')) {
      const bannerKind = o.tx.status === 'SETTLED' ? 'TX_SETTLED' : 'OCR_RESULT';
      const sent = await sendLiveBannerCard(
        { ...liveTxData(bannerKind, o.tx, liveRoomLabelFor(chatId), chatId), slipImageBuffer: o.imgBuf },
        o.card,
        {
          chatId,
          replyMarkup: o.replyMarkup ?? rateAndSummaryKeyboard(),
          event: o.event,
          semantic: o.tx.status === 'SETTLED' ? 'settled' : 'ocr_ready',
        }
      );
      if (sent?.messageId) {
        o.tx.cardMessageId = sent.messageId;
        saveState(state);
      }
      await syncTouchedAfterSend();
      return;
    }
    if (o.kind === 'ok' && o.tx && !o.isUsdtSlip && LIVE_BANNER_MODE !== 'off') {
      const stepKind =
        o.tx.status === 'MISMATCH' ? 'ALERT' : o.tx.status === 'SHORT' ? 'WAIT' : 'REVIEW';
      const sent = await sendGiantStepCard(stepKind, o.tx, o.card, {
        chatId,
        replyMarkup: o.replyMarkup ?? rateAndSummaryKeyboard(),
        event: o.event,
        semantic: 'none',
        slipImageBuffer: o.imgBuf,
      });
      if (sent?.messageId) {
        o.tx.cardMessageId = sent.messageId;
        saveState(state);
      }
      await syncTouchedAfterSend();
      return;
    }
    const sent = await send(o.card, o.event, o.replyMarkup ?? rateAndSummaryKeyboard());
    if (o.tx && !o.tx.isOutgoingPayout && sent?.messageId) {
      o.tx.cardMessageId = sent.messageId;
      saveState(state);
    }
    await syncTouchedAfterSend();
    return;
  }

  // ≥2 ใบ → ส่งการ์ดสแกนครั้งเดียว แล้วอัปเดตบน message_id เดิม
  const room = getRoom(state, chatId);
  const batchId = `B${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 36).toString(36).toUpperCase()}`;
  const rate = Number(room.rate || state.rate || 34.0);
  const placeholders = slips.map((_, i) => ({ id: `#${i + 1}`, thb: 0, usdt: 0, bank: '', status: 'REVIEW' }));
  const scanRoomLabel = room?.title && String(chatId) !== String(CFG.integrations.telegram.chatId) ? room.title : state.cycle;
  const scanning = formatBatchCard({ batchId, room: scanRoomLabel, rate, items: placeholders, phase: 'SCANNING' });
  const scanSent = await send({ media: scanning.media, text: scanning.text, parse_mode: 'HTML' }, 'webhook-batch-scan', scanning.reply_markup);
  const messageId = scanSent?.messageId || null;

  const entries = [];
  const deferredTouchSync = [];
  for (let i = 0; i < slips.length; i++) {
    const o = await analyzeSlip({
      fileId: slips[i].fileId,
      chatId,
      operator: slips[i].operator,
      isSenderAdmin: slips[i].isSenderAdmin,
      preFetched: slips[i].preFetched,
    });
    if (Array.isArray(o.touchedBills) && o.touchedBills.length > 0) {
      for (const b of o.touchedBills) {
        if (!deferredTouchSync.includes(b)) deferredTouchSync.push(b);
      }
    }
    if (o.isUsdtSlip && o.usdtSlip?.direction === 'OUT') {
      entries.push({
        item: {
          id: o.tx?.id || `#OUT-${i + 1}`,
          thb: 0,
          usdt: 0,
          bank: o.usdtSlip.network || 'TRC20',
          status: 'SETTLED',
          note: `โอนเหรียญออก -${fmtNum(o.usdtSlip.usdt)} USDT`,
        },
      });
    } else if (o.tx) entries.push({ txId: o.tx.id });
    else if (o.item) entries.push({ item: o.item });
    else entries.push({ item: { id: `#${i + 1}`, thb: 0, usdt: 0, bank: '', status: 'FAILED', note: o.note || 'อ่านสลิปไม่สำเร็จ' } });
  }

  if (!state.batches || typeof state.batches !== 'object') state.batches = {};
  const batch = { id: batchId, chatId, messageId, rate, items: entries, createdAt: Date.now() };
  state.batches[batchId] = batch;
  pruneBatches();
  saveState(state);

  const result = batchCardFor(batch);
  const liveData = LIVE_BANNER_MODE !== 'off' ? liveBatchData(batch, buildBatchItems(batch)) : null;
  if (messageId) {
    if (liveData) {
      // BATCH_RESULT Live Data Banner บน message_id เดิม (editMessageMedia → fallback editMessageCaption)
      await editLiveBannerCard(liveData, result.text, { chatId, messageId, replyMarkup: result.reply_markup });
    } else {
      // editMessageMedia (คลิป+แคปชัน+ปุ่ม) บนการ์ดเดิม; ถ้าไม่สำเร็จ sender จะ fallback เป็น editMessageCaption
      await editTelegramMedia(CFG, {
        chatId,
        messageId,
        media: result.media,
        caption: result.text,
        replyMarkup: result.reply_markup,
      });
    }
  } else if (liveData) {
    await sendLiveBannerCard(liveData, { text: result.text, parse_mode: 'HTML' }, {
      chatId,
      replyMarkup: result.reply_markup,
      event: 'webhook-batch-result',
    });
  } else {
    await send({ media: result.media, text: result.text, parse_mode: 'HTML' }, 'webhook-batch-result', result.reply_markup);
  }
  for (const b of deferredTouchSync) {
    await syncBillCardInChat(b);
  }
}

const slipCollector = new SlipBatchCollector((chatKey, slips) => {
  flushSlipBatch(chatKey, slips).catch((err) => console.error('[batch] flush failed', err?.message || err));
}, SLIP_BATCH_WINDOW_MS);


// Rebase demo seed to the live market rate once, so numbers are realistic out of the box.
function rebaseSeed(rate) {
  state.rate = rate;
  for (const tx of state.transactions) {
    const oldExpected = tx.usdtExpected || 1;
    const ratio = tx.usdtSent / oldExpected;
    tx.rate = rate;
    tx.usdtExpected = Number((tx.thb / rate).toFixed(2));
    if (tx.status === 'SETTLED') tx.usdtSent = tx.usdtExpected;
    else if (tx.status === 'SHORT') tx.usdtSent = Number(Math.max(0, tx.usdtExpected - 2.56).toFixed(2));
    else tx.usdtSent = Number((tx.usdtExpected * ratio).toFixed(2));
    for (const se of tx.settlements || []) se.usdt = tx.usdtSent / Math.max(1, tx.settlements.length);
  }
  if (state.transactions.find((t) => t.status === 'SHORT')) {
    const s = state.transactions.find((t) => t.status === 'SHORT');
    s.notes = `ส่งขาด ▼ ${(s.usdtExpected - s.usdtSent).toFixed(2)} USDT — รอส่งเพิ่ม`;
  }
}

let lastMarketFetchMs = 0;
let marketRefreshInFlight = null;

async function refreshMarket() {
  if (marketRefreshInFlight) return marketRefreshInFlight;
  marketRefreshInFlight = (async () => {
    try {
      const m = await fetchMarketRate();
      if (!m) return;
      lastMarketFetchMs = Date.now();
      market.rate = m.rate;
      market.source = m.source;
      market.bid = m.bid ?? m.rate;
      market.ask = m.ask ?? m.rate;
      market.high24h = m.high24h ?? m.rate;
      market.low24h = m.low24h ?? m.rate;
      market.changePercent = m.changePercent ?? 0;
      market.updatedAt = new Date().toISOString();
      state.marketRate = m.rate;
      const autoDesk = Number((m.rate + CFG.rateSpread).toFixed(2));
      if (!state.autoRateSeeded) {
        rebaseSeed(autoDesk);
        state.autoRateSeeded = true;
        state.rateMode = 'auto';
      } else if (state.rateMode === 'auto') {
        state.rate = autoDesk;
      }
      if (state.rooms && typeof state.rooms === 'object') {
        for (const r of Object.values(state.rooms)) {
          if (!r) continue;
          if (r.rateMode === 'room-auto') {
            r.rate = autoDesk;
          } else if ((r.rateMode === 'inherit' || r.rateMode === 'auto') && state.rateMode === 'auto') {
            r.rate = autoDesk;
          }
        }
      }
      saveState(state);
    } finally {
      marketRefreshInFlight = null;
    }
  })();
  return marketRefreshInFlight;
}

// ใช้สำหรับคำสั่งแชท (/rate, /calc, summary:show): ตอบทันที 0ms ถ้ามีเรทในหน่วยความจำแล้ว และอัปเดตเบื้องหลังเงียบๆ
async function ensureMarketReady() {
  if (!market.rate) {
    await refreshMarket();
    return;
  }
  if (Date.now() - lastMarketFetchMs > 20000) {
    void refreshMarket();
  }
}

void refreshMarket();
setInterval(refreshMarket, CFG.rateRefreshMs).unref();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webm': 'video/webm',
};
function serveStatic(pathname, res) {
  let file = path.normalize(path.join(STATIC_DIR, pathname));
  if (!file.startsWith(STATIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    const cleanHtml = path.normalize(path.join(STATIC_DIR, `${pathname.replace(/\/+$/, '')}.html`));
    if (cleanHtml.startsWith(STATIC_DIR) && fs.existsSync(cleanHtml) && !fs.statSync(cleanHtml).isDirectory()) {
      file = cleanHtml;
    } else {
      file = path.join(STATIC_DIR, 'index.html');
    }
  }
  const ext = path.extname(file);
  const cacheHeader = pathname.startsWith('/assets/')
    ? 'public, max-age=31536000, immutable'
    : ext === '.html'
      ? 'no-cache'
      : 'public, max-age=86400';
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': cacheHeader,
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (SERVE_STATIC && !pathname.startsWith('/api/')) {
    return serveStatic(pathname, res);
  }

  try {
    // Lightweight SVG QR Code generator for Link Hub / Portal sharing
    if (req.method === 'GET' && pathname === '/api/qr') {
      const text = String(url.searchParams.get('text') || 'https://ce-vault-2026.vercel.app/links').slice(0, 512);
      const svg = await QRCode.toString(text, {
        type: 'svg',
        margin: 1,
        width: 256,
        color: { dark: '#0b0e14', light: '#ffffff' },
      });
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
      });
      return res.end(svg);
    }

    // Health endpoints
    if (req.method === 'GET' && (pathname === '/api/healthz' || pathname === '/api/health')) {
      const summary = computeSummary(state);
      return sendJson(res, 200, {
        status: 'ok',
        service: 'ce-vault-api-server',
        cycle: state.cycle,
        rate: state.rate,
        rateMode: state.rateMode || 'manual',
        marketRate: market.rate,
        pinnedBank: state.pinnedBank.code,
        txCount: state.transactions.length,
        usedPercent: summary.usedPercent,
        timestamp: new Date().toISOString(),
      });
    }

    // Lightweight single-call payload for /links Official Link Hub
    if (req.method === 'GET' && pathname === '/api/links-config') {
      const rooms = Object.entries(state.rooms || {}).map(([chatId, r]) => ({
        chatId,
        title: r?.title || '',
        rate: getEffectiveRoomRate(state, chatId),
      }));
      return sendJson(res, 200, {
        ok: true,
        cycle: state.cycle,
        rate: state.rate,
        pinnedBank: state.pinnedBank?.code || '',
        pinnedBankName: state.pinnedBank?.name || state.pinnedBank?.code || '',
        notice: CFG.customBotNotice || '',
        customLinks: CFG.customHubLinks || [],
        rooms,
      });
    }

    // Auto-configuration status (never exposes secret values)
    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, { ok: true, ...publicConfig(CFG), rateMode: state.rateMode || 'manual' });
    }

    // Full Settings API (API + Telegram Bot + Delivery Log)
    if (req.method === 'GET' && pathname === '/api/settings') {
      return sendJson(res, 200, {
        ok: true,
        engineMode: 'backend-api-server',
        rateSpread: CFG.rateSpread,
        rateMode: state.rateMode || 'manual',
        customBotNotice: CFG.customBotNotice || '',
        customHubLinks: CFG.customHubLinks || [],
        adminWhitelist: CFG.adminWhitelist || [],
        roomWallets: listRoomCustomerWallets(),
        telegram: {
          enabled: CFG.integrations.telegram.enabled,
          hasToken: Boolean(CFG.integrations.telegram.token),
          maskedToken: maskSecret(CFG.integrations.telegram.token),
          chatId: CFG.integrations.telegram.chatId,
          botInfo: CFG.botInfo,
          customBotNotice: CFG.customBotNotice || '',
          adminWhitelist: CFG.adminWhitelist || [],
          notifyEvents: CFG.notifyEvents,
          deliveryLog: CFG.deliveryLog || [],
        },
        integrations: publicConfig(CFG).integrations,
      });
    }

    if (req.method === 'POST' && pathname === '/api/settings') {
      const body = await parseJsonBody(req);
      const updates = {};
      if (typeof body.botToken === 'string' && !body.botToken.includes('••••')) {
        updates.botToken = body.botToken.trim();
        if (!updates.botToken) updates.botInfo = null;
      }
      if (body.clearToken === true) {
        updates.botToken = '';
        updates.botInfo = null;
      }
      if (typeof body.chatId === 'string') {
        updates.chatId = body.chatId.trim();
      }
      if (typeof body.customBotNotice === 'string') {
        updates.customBotNotice = body.customBotNotice.trim().slice(0, 220);
      }
      if (Array.isArray(body.customHubLinks)) {
        updates.customHubLinks = body.customHubLinks;
      }
      if (Array.isArray(body.adminWhitelist)) {
        updates.adminWhitelist = body.adminWhitelist.map(normalizeAdminEntry).filter(Boolean);
        clearAdminCacheForChat();
      }
      if (body.notifyEvents && typeof body.notifyEvents === 'object') {
        updates.notifyEvents = body.notifyEvents;
      }
      if (body.rateSpread !== undefined && !isNaN(Number(body.rateSpread))) {
        updates.rateSpread = Number(body.rateSpread);
      }

      if (updates.botToken) {
        const verified = await verifyTelegramBot(updates.botToken);
        if (verified.ok) {
          updates.botInfo = verified.bot;
        }
      }

      saveRuntimeSettings(CFG, updates);
      if (state.rateMode === 'auto' && market.rate) {
        state.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
        saveState(state);
      }

      return sendJson(res, 200, {
        ok: true,
        rateSpread: CFG.rateSpread,
        customBotNotice: CFG.customBotNotice || '',
        customHubLinks: CFG.customHubLinks || [],
        adminWhitelist: CFG.adminWhitelist || [],
        roomWallets: listRoomCustomerWallets(),
        telegram: {
          enabled: CFG.integrations.telegram.enabled,
          hasToken: Boolean(CFG.integrations.telegram.token),
          maskedToken: maskSecret(CFG.integrations.telegram.token),
          chatId: CFG.integrations.telegram.chatId,
          botInfo: CFG.botInfo,
          customBotNotice: CFG.customBotNotice || '',
          adminWhitelist: CFG.adminWhitelist || [],
          notifyEvents: CFG.notifyEvents,
          deliveryLog: CFG.deliveryLog || [],
        },
      });
    }

    // Manage bound customer wallet per room from Web Operator Desk
    if (req.method === 'POST' && pathname === '/api/dashboard/customer-wallet') {
      const body = await parseJsonBody(req);
      const targetKey = String(body.chatId || CFG.integrations.telegram.chatId || 'MAIN').trim();
      const isMain = !targetKey || targetKey === 'MAIN' || targetKey === String(CFG.integrations.telegram.chatId || '');
      const act = String(body.action || 'set').toLowerCase();

      if (act === 'clear') {
        if (isMain) state.customerWallet = null;
        if (targetKey && targetKey !== 'MAIN' && state.rooms?.[targetKey]) {
          state.rooms[targetKey].customerWallet = null;
        }
        saveState(state);
        return sendJson(res, 200, { ok: true, cleared: true, roomWallets: listRoomCustomerWallets() });
      }

      const parsed = parseCustomerWalletInput(String(body.walletInput || ''));
      if (!parsed.ok || !parsed.address || !parsed.network) {
        return sendJson(res, 400, { ok: false, error: 'invalid_wallet', message: parsed.error || 'รูปแบบกระเป๋าไม่ถูกต้อง' });
      }
      const record = {
        network: parsed.network,
        address: parsed.address,
        isOnChain: Boolean(parsed.isOnChain),
        updatedBy: 'Web Desk',
        updatedAt: `${nowHHMM()} น.`,
      };
      if (isMain) state.customerWallet = record;
      if (targetKey && targetKey !== 'MAIN') {
        const room = getRoom(state, targetKey);
        if (typeof body.roomTitle === 'string' && body.roomTitle.trim()) {
          room.title = body.roomTitle.trim();
        }
        room.customerWallet = record;
      }
      saveState(state);
      return sendJson(res, 200, { ok: true, customerWallet: record, roomWallets: listRoomCustomerWallets() });
    }

    // Verify Telegram Bot Token via real getMe call
    if (req.method === 'POST' && pathname === '/api/telegram/verify') {
      const body = await parseJsonBody(req);
      const tokenToTest =
        typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
          ? body.botToken.trim()
          : CFG.integrations.telegram.token;
      const result = await verifyTelegramBot(tokenToTest);
      if (result.ok && tokenToTest === CFG.integrations.telegram.token) {
        saveRuntimeSettings(CFG, { botInfo: result.bot });
      }
      return sendJson(res, result.ok ? 200 : 400, result);
    }

    // Explicitly bind/heal Telegram Bot Webhook to canonical public server URL
    if (req.method === 'POST' && pathname === '/api/telegram/bind-webhook') {
      const body = await parseJsonBody(req);
      const tokenToBind =
        typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
          ? body.botToken.trim()
          : CFG.integrations.telegram.token;
      const publicBase = String(
        body.publicUrl ||
          process.env.RENDER_EXTERNAL_URL ||
          process.env.CE_PUBLIC_API_URL ||
          'https://ce-vault-operator-desk.onrender.com'
      )
        .trim()
        .replace(/\/+$/, '');
      const targetWebhookUrl = `${publicBase}/api/telegram/webhook`;
      const bound = await bindTelegramWebhook(tokenToBind, targetWebhookUrl);
      if (bound.ok && tokenToBind === CFG.integrations.telegram.token && bound.bot) {
        saveRuntimeSettings(CFG, { botInfo: bound.bot });
      }
      return sendJson(res, bound.ok ? 200 : 400, bound);
    }

    // Auto-detect recent Telegram chats/groups via getUpdates (with known active rooms fallback when webhook is active)
    if (req.method === 'POST' && pathname === '/api/telegram/detect-chats') {
      const body = await parseJsonBody(req);
      const tokenToUse =
        typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
          ? body.botToken.trim()
          : CFG.integrations.telegram.token;
      const result = await detectTelegramChats(tokenToUse);
      if (!result.ok && result.webhookActive) {
        const known = new Map();
        const opsKey = String(CFG.integrations.telegram.chatId || '').trim();
        if (opsKey && opsKey !== '1') {
          known.set(opsKey, {
            id: opsKey,
            title: state.rooms?.[opsKey]?.title || 'ห้องปฏิบัติการหลัก (Main Ops)',
            username: null,
            type: 'supergroup',
          });
        }
        for (const [cid, r] of Object.entries(state.rooms || {})) {
          if (!cid || cid === '1') continue;
          known.set(cid, {
            id: cid,
            title: r?.title || cid,
            username: null,
            type: cid.startsWith('-') ? 'supergroup' : 'private',
          });
        }
        if (known.size > 0) {
          return sendJson(res, 200, {
            ok: true,
            webhookActive: true,
            chats: Array.from(known.values()),
          });
        }
      }
      return sendJson(res, result.ok ? 200 : 400, result);
    }

    // Send a REAL live test or custom message to Telegram
    if (req.method === 'POST' && pathname === '/api/telegram/test') {
      const body = await parseJsonBody(req);
      const overrideToken =
        typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
          ? body.botToken.trim()
          : undefined;
      const overrideChatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : undefined;
      const isCustom = typeof body.text === 'string' && body.text.trim();
      const payload = isCustom
        ? {
            text: body.text.trim(),
            parse_mode: 'HTML',
            media: typeof body.media === 'string' && body.media.trim() ? body.media.trim() : undefined,
          }
        : CE_TEMPLATES.LIVE_BOT_TEST({
            cycle: state.cycle,
            bankCode: state.pinnedBank.code || 'NO PIN',
            account: state.pinnedBank.account || '-',
            rate: state.rate,
          });
      const isSummaryEvent = String(body.event || '').toUpperCase().startsWith('CYC') || String(body.event || '').includes('summary');

      const result = await sendTelegramPayload(CFG, payload, {
        event: body.event || 'live-test',
        overrideToken,
        overrideChatId,
        photo: isSummaryEvent ? getSummaryBannerPath() : undefined,
        replyMarkup: rateAndSummaryKeyboard(),
      });
      return sendJson(res, result.ok ? 200 : 400, {
        ...result,
        deliveryLog: CFG.deliveryLog || [],
      });
    }

    // Live market rate (Binance TH primary)
    if (req.method === 'GET' && pathname === '/api/market') {
      if (url.searchParams.get('refresh') === '1') await refreshMarket();
      return sendJson(res, 200, { ok: true, ...market, deskRate: state.rate, rateMode: state.rateMode || 'manual', spread: CFG.rateSpread });
    }

    // ── CE EMPIRE BOT FLEET (14 BOTS) ──
    if (req.method === 'GET' && pathname === '/api/bots') {
      return sendJson(res, 200, {
        ok: true,
        summary: summarizeFleet(botFleet),
        bots: botFleet.map((b) => sanitizeBot(b, CFG)),
      });
    }

    if (req.method === 'POST' && pathname === '/api/bots/broadcast-fleet') {
      const body = await parseJsonBody(req);
      const fleetSum = summarizeFleet(botFleet);
      const fleetRows = botFleet.map((b) => {
        const icon = b.status === 'active' ? '🟢' : b.status === 'paused' ? '🟡' : b.status === 'error' ? '🔴' : '🔧';
        return `${icon} <b>${escapeHtml(b.name)}</b> <i>(${escapeHtml(b.handle)} · ${escapeHtml(b.status.toUpperCase())})</i>`;
      });
      const lines = [
        `◈ <b>CE VAULT · สถานะบอททั้งระบบ</b> · <code>${fleetSum.active}/${fleetSum.total} ONLINE</code>`,
        `<blockquote>🟢 ออนไลน์: <b>${fleetSum.active} / ${fleetSum.total} บอท</b>\n📈 เรทตลาด: <b>${market.rate ? market.rate.toFixed(2) : state.marketRate.toFixed(2)} THB</b> <i>(เรทโต๊ะ ${state.rate.toFixed(2)})</i>\n📌 บัญชี PIN: <b>${escapeHtml(state.pinnedBank.code)}</b> · <code>${escapeHtml(state.pinnedBank.account)}</code></blockquote>`,
        `<blockquote expandable>${fleetRows.join('\n')}</blockquote>`,
        `◈ <i>CE VAULT · Automated OTC Desk</i>`,
      ];
      const result = await sendTelegramDetailed(CFG, lines.join('\n'), {
        event: 'fleet-broadcast',
        overrideChatId: body.chatId || undefined,
      });
      return sendJson(res, result.ok ? 200 : 400, {
        ...result,
        deliveryLog: CFG.deliveryLog || [],
      });
    }

    const botActionMatch = pathname.match(/^\/api\/bots\/([^/]+)\/(action|config)$/);
    if (req.method === 'POST' && botActionMatch) {
      const slug = decodeURIComponent(botActionMatch[1]);
      const mode = botActionMatch[2];
      const body = await parseJsonBody(req);
      const bot = botFleet.find((b) => b.slug === slug);
      if (!bot) {
        return sendJson(res, 404, { ok: false, error: 'bot_not_found', message: `ไม่พบบอท (Bot Not Found): ${slug}` });
      }

      if (mode === 'config') {
        if (typeof body.customToken === 'string' && !body.customToken.includes('••••')) {
          bot.customToken = body.customToken.trim();
        }
        if (body.clearCustomToken === true) bot.customToken = '';
        if (typeof body.customChatId === 'string') bot.customChatId = body.customChatId.trim();
        if (typeof body.autoNotify === 'boolean') bot.autoNotify = body.autoNotify;
        if (typeof body.handle === 'string' && body.handle.trim()) bot.handle = body.handle.trim();
        saveBotFleet(DATA_DIR, botFleet);
        return sendJson(res, 200, {
          ok: true,
          bot: sanitizeBot(bot, CFG),
          summary: summarizeFleet(botFleet),
          bots: botFleet.map((b) => sanitizeBot(b, CFG)),
        });
      }

      const act = String(body.action || '').toLowerCase();
      let telegram = null;
      if (act === 'start' || act === 'resume') {
        bot.status = 'active';
        bot.latestError = null;
        bot.lastRunAt = new Date().toISOString();
      } else if (act === 'pause') {
        bot.status = 'paused';
      } else if (act === 'maintenance') {
        bot.status = 'maintenance';
      } else if (act === 'retry') {
        bot.status = 'active';
        bot.latestError = null;
        bot.queueDepth = Math.max(0, bot.queueDepth - 1);
        bot.successCount += 1;
        bot.lastRunAt = new Date().toISOString();
      } else if (act === 'dispatch') {
        bot.successCount += 1;
        bot.lastRunAt = new Date().toISOString();
        const text =
          typeof body.text === 'string' && body.text.trim()
            ? body.text.trim()
            : [
                `◈ CE · ${bot.name} (${bot.handle})`,
                `🟢 สถานะ (Status): ${bot.status.toUpperCase()}`,
                `📋 หน้าที่ (Role): ${bot.roleTh}`,
                `📈 เรทตลาด Binance TH: ${market.rate ? market.rate.toFixed(2) : state.marketRate.toFixed(2)} THB · เรทโต๊ะ ${state.rate.toFixed(2)} THB`,
                `📊 งานสำเร็จ (Processed): ${bot.successCount.toLocaleString()} · คิวรอ (Queue): ${bot.queueDepth}`,
                `⏱️ เวลา (Time): ${nowHHMM()} น.`,
              ].join('\n');
        telegram = await sendTelegramDetailed(CFG, text, {
          event: `bot:${bot.slug}`,
          overrideToken: bot.customToken || undefined,
          overrideChatId: bot.customChatId || body.chatId || undefined,
        });
      } else {
        return sendJson(res, 400, { ok: false, error: 'unknown_bot_action' });
      }

      saveBotFleet(DATA_DIR, botFleet);
      return sendJson(res, 200, {
        ok: true,
        bot: sanitizeBot(bot, CFG),
        summary: summarizeFleet(botFleet),
        bots: botFleet.map((b) => sanitizeBot(b, CFG)),
        telegram,
        deliveryLog: CFG.deliveryLog || [],
      });
    }

    // Main vault state endpoint
    if (req.method === 'GET' && (pathname === '/api/dashboard/vault' || pathname === '/api/vault')) {
      return sendJson(res, 200, {
        ok: true,
        summary: computeSummary(state),
        transactions: state.transactions,
        banks: state.banks,
        rooms: listActiveRooms(),
        cycleHistory: state.cycleHistory,
      });
    }

    // OCR real slip image via OpenThai 2.1 OCR Text (CPU)
    if (req.method === 'POST' && pathname === '/api/transactions/scan-image') {
      const body = await parseJsonBody(req);
      const rawB64 = String(body.imageBase64 || '').trim();
      if (!rawB64) {
        return sendJson(res, 400, { ok: false, error: 'missing_image', message: 'กรุณาแนบรูปสลิป (imageBase64 required)' });
      }
      const cleanB64 = rawB64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
      const buf = Buffer.from(cleanB64, 'base64');
      if (!buf.length || buf.length > 10 * 1024 * 1024) {
        return sendJson(res, 400, { ok: false, error: 'invalid_image', message: 'ไฟล์รูปไม่ถูกต้องหรือใหญ่เกิน 10MB' });
      }
      const ext = /\.png$/i.test(String(body.filename || '')) ? '.png' : '.jpg';
      const qrInfo = await decodeSlipQrFromImageBuffer(buf);
      const ocr = await runOpenThaiOcrBuffer(buf, ext);
      if (!ocr.ok) {
        return sendJson(res, 503, { ok: false, error: ocr.error || 'ocr_unavailable', message: 'ระบบสแกนสลิป CE VISION ไม่พร้อมใช้งานชั่วคราว' });
      }
      const reqRoom = body.chatId ? getRoom(state, body.chatId) : null;
      const roomPin = reqRoom?.pinnedBank?.account ? reqRoom.pinnedBank : state.pinnedBank;
      const roomRate = Number(reqRoom?.rate || state.rate);
      const cryptoSlip = !qrInfo ? parseUsdtCryptoSlip(ocr.text) : null;
      if (cryptoSlip?.isUsdtSlip || (!qrInfo && hasCryptoSlipIndicators(ocr.text))) {
        return sendJson(res, 200, {
          ok: true,
          ocr: { engine: 'ce-vision', text: ocr.text, confidence: ocr.confidence, lineCount: ocr.lineCount },
          qr: null,
          isCryptoOnly: true,
          cryptoSlip: cryptoSlip?.isUsdtSlip ? cryptoSlip : null,
          parsed: {
            thb: 0,
            bank: 'USDT',
            account: cryptoSlip?.toAddress || '-',
            sender: cryptoSlip?.direction === 'OUT' ? 'โอนออก USDT' : 'รับเข้า USDT',
            confidence: ocr.confidence,
            slipDate: '',
          },
          roomRate,
        });
      }
      const parsed = parseThaiSlipText(ocr.text, ocr.confidence, roomPin?.code || '');
      return sendJson(res, 200, {
        ok: true,
        ocr: { engine: 'ce-vision', text: ocr.text, confidence: ocr.confidence, lineCount: ocr.lineCount },
        qr: qrInfo || null,
        parsed,
        roomRate,
      });
    }

    // Scan / Intake new slip
    if (req.method === 'POST' && pathname === '/api/transactions/scan') {
      const body = await parseJsonBody(req);
      const thb = Number(body.thb);
      if (!Number.isFinite(thb) || thb <= 0) {
        return sendJson(res, 400, { ok: false, error: 'invalid_amount', message: 'ยอดเงินในสลิปต้องมากกว่า 0 บาท (THB amount must be > 0)' });
      }
      const targetChatId = String(body.chatId || CFG.integrations.telegram.chatId || '').trim();
      const targetRoomObj = targetChatId ? getRoom(state, targetChatId) : null;
      const activePinBank = targetRoomObj?.pinnedBank?.account ? targetRoomObj.pinnedBank : state.pinnedBank;
      const activeLimitThb = Number(targetRoomObj?.limitThb || state.limitThb);
      if (!activePinBank?.account) {
        return sendJson(res, 409, { ok: false, error: 'no_pin', message: 'ยังไม่ได้ตั้งบัญชีรับเงิน กรุณาตั้ง Smart PIN ก่อนรับสลิป (Set PIN account first)' });
      }
      const bank = String(body.bank || activePinBank.code);
      const bankMatchesPin = bank.toUpperCase() === String(activePinBank.code).toUpperCase();
      const account = String(body.account || (bankMatchesPin ? activePinBank.account : '-'));
      const sender = String(body.sender || 'ไม่ระบุชื่อ (Unknown)');
      const confidence = Number(body.confidence ?? 98.7);
      const forceDuplicate = !state.live && Boolean(body.forceDuplicate);
      const slipDate = String(body.slipDate || formatThaiSlipDateTime()).trim();
      const todayThaiDate = formatThaiSlipDateTime().split(' ')[0];
      const slipDatePart = slipDate.split(' ')[0];
      const dateMismatch = Boolean(body.dateMismatch) || (Boolean(slipDatePart) && slipDatePart !== todayThaiDate);
      const activeRoomRate =
        Number(body.rate) > 0
          ? Number(Number(body.rate).toFixed(4))
          : getEffectiveRoomRate(state, targetChatId);
      const baseSummary = computeSummary(state);
      const roomUsedThb = targetChatId
        ? state.transactions
            .filter(
              (t) =>
                ['READY', 'PENDING', 'SETTLED', 'SHORT'].includes(t.status) &&
                !t.isOutgoingPayout &&
                (t.chatId ? String(t.chatId) === String(targetChatId) : String(targetChatId) === String(CFG.integrations.telegram.chatId))
            )
            .reduce((sum, t) => sum + Number(t.thb || 0), 0)
        : baseSummary.usedThb;
      const summary = { ...baseSummary, usedThb: roomUsedThb };
      const usdtExpected = Number((thb / activeRoomRate).toFixed(2));
      const transRef = body.transRef ? String(body.transRef).trim() : '';
      const sendingBankId = body.sendingBankId ? String(body.sendingBankId).trim() : '';
      const sendingBankCode = body.sendingBankCode ? String(body.sendingBankCode).trim() : '';
      const qrPayloadRaw = body.qrPayload ? String(body.qrPayload).trim() : '';
      const qrCrcValid = typeof body.qrCrcValid === 'boolean' ? body.qrCrcValid : undefined;
      const qrVerified = Boolean(body.qrVerified ?? (transRef && qrCrcValid !== false));
      const qrKeyPayload = transRef ? `ref:${sendingBankId}:${transRef}` : qrPayloadRaw;
      const qrGuardKey = qrKeyPayload ? buildSlipGuardKey({ qrPayload: qrKeyPayload }) : null;
      const fingerprint =
        body.fingerprint ||
        (transRef ? `QRREF-${sendingBankId}-${transRef}` : `FP-${thb}-${bank}-${sender}-${slipDate}`);

      // Check unified duplicate across Web Desk + all Telegram rooms (CE1-CE45)
      const existing = state.transactions.find(
        (t) =>
          t.status !== 'REJECTED' &&
          (t.fingerprint === fingerprint || (transRef && t.transRef === transRef))
      );
      let crossDupRecord = null;
      if (!existing && qrGuardKey && crossRoomGuard.has(qrGuardKey)) {
        const probe = crossRoomGuard.checkAndRegister(
          { key: qrGuardKey, txId: '-', room: 'DESK', seenAtText: formatThaiSlipDateTime(), thb, usdt: usdtExpected },
          'DESK'
        );
        if (probe.isDuplicate && probe.original) {
          crossDupRecord = {
            id: probe.original.txId,
            thb: probe.original.thb,
            usdtExpected: probe.original.usdt,
            roomTitle: probe.original.room,
            status: 'SETTLED',
          };
        }
      }
      if (forceDuplicate || existing || crossDupRecord) {
        const dupRef = existing || crossDupRecord || state.transactions[0];
        return sendJson(res, 200, {
          ok: true,
          duplicate: true,
          duplicateRoom: existing?.chatId
            ? liveRoomTag(liveRoomLabelFor(existing.chatId))
            : crossDupRecord?.roomTitle || 'DESK',
          originalTx: dupRef,
          summary: computeSummary(state),
          transactions: state.transactions,
        });
      }

      let status = 'READY';
      const qrBadgeNote = qrVerified && transRef ? ` · 🔐 QR Ref ${transRef.slice(-8)} ✓` : '';
      let notes = `◈ CE VISION ✓ · บัญชีตรง ✓ · วงเงินผ่าน ✓${qrBadgeNote}`;

      if (confidence < 60 && !qrVerified) {
        return sendJson(res, 422, {
          ok: false,
          error: 'ocr_failed',
          message: 'อ่านสลิปไม่สำเร็จ กรุณาถ่ายรูปสลิปใหม่ให้ชัดเจน',
        });
      } else if (qrCrcValid === false) {
        status = 'REVIEW';
        notes = '🚨 ข้อมูล QR บนสลิปไม่ผ่าน CRC-16 มาตรฐานธนาคาร — รอแอดมินตรวจทาน (QR Checksum Invalid)';
      } else if (dateMismatch) {
        status = 'REVIEW';
        notes = `วันที่สลิปไม่ตรง (${slipDate}) — เวลาไม่ตรงกับปัจจุบัน (Slip Date Mismatch)`;
      } else if (confidence < 90) {
        status = 'REVIEW';
        notes = `สลิปไม่ชัดเจน — รอตรวจสอบก่อนยืนยัน (Review Required)${qrBadgeNote}`;
      } else if (!bankMatchesPin) {
        status = 'MISMATCH';
        notes = `บัญชีในสลิป (Slip) ${bank} (${account}) ≠ บัญชี PIN วันนี้ (${activePinBank.code} · ${activePinBank.account})`;
      } else if (summary.usedThb + thb > activeLimitThb) {
        status = 'REVIEW';
        notes = `วงเงินเกินกำหนด (Limit Exceeded +฿${(summary.usedThb + thb - activeLimitThb).toLocaleString()})`;
      }

      // Unique, monotonically increasing ID (count-based IDs repeated after cycle close/removals)
      const maxExisting = state.transactions.reduce((m, t) => {
        const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
        return n > m ? n : m;
      }, state.live ? 0 : 45);
      const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
      state.txSeq = nextNum; // persisted so closed-cycle IDs are never reused
      const newTx = {
        id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
        thb,
        usdtExpected,
        usdtSent: 0,
        rate: activeRoomRate,
        ...(body.chatId ? { chatId: String(body.chatId), roomTitle: targetRoomObj?.title || '' } : {}),
        bank,
        account,
        sender,
        transRef: transRef || undefined,
        sendingBankCode: sendingBankCode || undefined,
        qrVerified,
        qrCrcValid,
        time: nowHHMM(),
        createdAtMs: Date.now(),
        slipDate,
        dateMismatch,
        status,
        confidence,
        fingerprint,
        settlements: [],
        notes,
      };

      if (qrGuardKey) {
        crossRoomGuard.checkAndRegister(
          {
            key: qrGuardKey,
            txId: newTx.id,
            room: state.cycle || 'DESK',
            seenAtText: formatThaiSlipDateTime(),
            thb: newTx.thb,
            usdt: newTx.usdtExpected,
          },
          state.cycle || 'DESK'
        );
        state.slipGuardRecords = crossRoomGuard.exportRecords(500);
      }

      state.transactions.unshift(newTx);
      const deskPoolTouched =
        newTx.status === 'READY' ? reconcileRoomUsdtPool(targetChatId) : [];
      saveState(state);
      for (const touched of deskPoolTouched) {
        if (touched.id !== newTx.id) void syncBillCardInChat(touched);
      }
      maybeAlertPinLimit(targetChatId);
      const shouldNotify =
        newTx.status === 'MISMATCH' || dateMismatch ? CFG.notifyEvents.onMismatch : CFG.notifyEvents.onScan;
      if (shouldNotify) {
        const limitExceeded = summary.usedThb + thb > activeLimitThb;
        const cardPayload = dateMismatch
          ? CE_TEMPLATES.SLIP_DATE_MISMATCH({
              thb,
              rate: activeRoomRate,
              usdt: usdtExpected,
              bank,
              account,
              slip_time: slipDate,
            })
          : newTx.status === 'MISMATCH'
          ? CE_TEMPLATES.BANK_MISMATCH({
              thb,
              rate: activeRoomRate,
              usdt: usdtExpected,
              bank,
              account,
              pin_bank: activePinBank.code,
              pin_account: activePinBank.account,
              slip_time: slipDate,
            })
          : limitExceeded
          ? CE_TEMPLATES.LIMIT_EXCEEDED({
              thb,
              used: summary.usedThb,
              limit: activeLimitThb,
            })
          : newTx.status === 'REVIEW'
          ? CE_TEMPLATES.OCR_LOW_CONFIDENCE({
              thb,
              rate: activeRoomRate,
              usdt: usdtExpected,
              bank,
              account,
              slip_time: slipDate,
            })
          : newTx.status === 'SETTLED'
          ? CE_TEMPLATES.TX_SETTLED({
              id: newTx.id,
              thb,
              rate: activeRoomRate,
              usdt: newTx.usdtSent,
              bank,
              account,
              slip_time: slipDate,
            })
          : newTx.status === 'SHORT'
          ? CE_TEMPLATES.TX_SHORT({
              id: newTx.id,
              thb,
              rate: activeRoomRate,
              usdt_expected: usdtExpected,
              usdt_sent: newTx.usdtSent,
              usdt_short: Math.max(0, Number((usdtExpected - newTx.usdtSent).toFixed(2))),
              bank,
              account,
              slip_time: slipDate,
            })
          : CE_TEMPLATES.OCR_READY({
              thb,
              rate: activeRoomRate,
              usdt: usdtExpected,
              usdt_sent: newTx.usdtSent,
              usdt_outstanding: Math.max(0, Number((usdtExpected - newTx.usdtSent).toFixed(2))),
              bank,
              account,
              slip_time: slipDate,
            });
        void (async () => {
          const enrichedScanCard = withDailyTotalsCard(cardPayload, targetChatId);
          if ((newTx.status === 'READY' || newTx.status === 'SETTLED') && LIVE_BANNER_MODE !== 'off') {
            const bannerKind = newTx.status === 'SETTLED' ? 'TX_SETTLED' : 'OCR_RESULT';
            await sendLiveBannerCard(liveTxData(bannerKind, newTx, liveRoomLabelFor(targetChatId), targetChatId), enrichedScanCard, {
              chatId: targetChatId || undefined,
              replyMarkup: keyboardForStatus(newTx.status, newTx.id),
              event: 'slip-scan',
            });
          } else {
            await sendTelegramPayload(CFG, enrichedScanCard, {
              event: dateMismatch ? 'date-mismatch' : newTx.status === 'MISMATCH' ? 'mismatch-alert' : 'slip-scan',
              overrideChatId: targetChatId || undefined,
              replyMarkup: keyboardForStatus(newTx.status, newTx.id),
            });
          }
          await sendRoomBanner(state, targetChatId, 'banner-after-scan');
        })();
      }

      return sendJson(res, 201, {
        ok: true,
        tx: newTx,
        summary: computeSummary(state),
        transactions: state.transactions,
      });
    }

    // Real-time PIN sync from Telegram group pinned_message: POST /api/pin/sync-telegram
    if (req.method === 'POST' && pathname === '/api/pin/sync-telegram') {
      const body = await parseJsonBody(req);
      const targetChatId = String(body.chatId || CFG.integrations?.telegram?.chatId || '').trim();
      if (!CFG.integrations?.telegram?.token || !targetChatId) {
        return sendJson(res, 400, {
          ok: false,
          error: 'telegram_not_configured',
          message: 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID',
        });
      }
      const updated = await restoreRoomPinFromTelegram(targetChatId, { force: true });
      const syncRoom = getRoom(state, targetChatId);
      const activePin = syncRoom?.pinnedBank?.account ? syncRoom.pinnedBank : state.pinnedBank;
      if (!updated) {
        return sendJson(res, 200, {
          ok: true,
          updated: false,
          chatId: targetChatId,
          pinnedBank: activePin,
          limitThb: syncRoom?.limitThb || state.limitThb,
          message: 'ไม่พบข้อความบัญชีที่ปักหมุดใหม่ในกลุ่ม Telegram (คงบัญชีเดิมไว้)',
        });
      }
      return sendJson(res, 200, {
        ok: true,
        updated: true,
        chatId: targetChatId,
        pinnedBank: activePin,
        limitThb: syncRoom?.limitThb || state.limitThb,
        message: `อัปเดตบัญชีจากกลุ่ม Telegram แล้ว: ${activePin.code} · ${activePin.account}`,
      });
    }

    // Transaction actions: /api/transactions/:id/:action
    const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)\/([a-z-]+)$/);
    if (req.method === 'POST' && txMatch) {
      const txId = decodeURIComponent(txMatch[1]);
      const action = txMatch[2];
      const body = await parseJsonBody(req);
      const tx = state.transactions.find((t) => t.id === txId);
      if (!tx) {
        return sendJson(res, 404, { ok: false, error: 'tx_not_found', message: `ไม่พบรายการ (Transaction Not Found): ${txId}` });
      }

      // Allowed status transitions — blocks invalid flows (e.g. settling a REJECTED slip)
      const ALLOWED_FROM = {
        confirm: ['REVIEW', 'OCR', 'MISMATCH'],
        queue: ['READY', 'REVIEW', 'OCR'],
        override: ['MISMATCH', 'REVIEW', 'OCR'],
        recheck: ['MISMATCH', 'REVIEW', 'OCR'],
        reject: ['READY', 'PENDING', 'REVIEW', 'OCR', 'MISMATCH', 'DUPLICATE'],
        cancel: ['READY', 'PENDING', 'SETTLED', 'SHORT', 'REVIEW', 'OCR', 'MISMATCH'],
        reverse: ['SETTLED', 'SHORT'],
        settle: ['READY', 'PENDING', 'SHORT'],
        'recover-short': ['SHORT'],
        reopen: ['REJECTED', 'REVERSED', 'DUPLICATE'],
        edit: ['READY', 'PENDING', 'SETTLED', 'SHORT', 'REVIEW', 'OCR', 'MISMATCH'],
      };
      const allowed = ALLOWED_FROM[action];
      if (!allowed) {
        return sendJson(res, 400, { ok: false, error: 'unknown_action', message: `ไม่รู้จักคำสั่ง (Unknown action): ${action}` });
      }
      if (!allowed.includes(tx.status)) {
        return sendJson(res, 409, {
          ok: false,
          error: 'invalid_transition',
          message: `ทำรายการนี้ไม่ได้ในสถานะ ${tx.status} (Cannot ${action} a ${tx.status} transaction)`,
        });
      }
      if (action === 'reject' && tx.status === 'PENDING' && tx.usdtSent > 0) {
        return sendJson(res, 409, { ok: false, error: 'invalid_transition', message: 'โอนเหรียญไปแล้วบางส่วน ใช้ "ย้อนกลับ" แทน (Partially settled — reverse instead)' });
      }

      // หากผู้ดูแลระบุเรทห้องใหม่มาด้วย หรือกดยืนยัน/อนุมัติพิเศษ (confirm/override/recheck) บิลเงินบาทที่ยังไม่โอนเหรียญออก
      // ให้คำนวณยอดต้องโอน = ยอดเงินบาท ÷ เรทห้องเวลานั้นๆ ทันที (10,000 / rate room)
      const explicitActionRate = Number(body.rate);
      const hasExplicitRate = Number.isFinite(explicitActionRate) && explicitActionRate > 0;
      let repricedPeerBills = [];
      if (hasExplicitRate && tx.chatId) {
        const txRoom = getRoom(state, tx.chatId);
        txRoom.rate = Number(explicitActionRate.toFixed(4));
        txRoom.rateMode = 'manual';
        repricedPeerBills = repriceUnpaidRoomBills(tx.chatId, txRoom.rate).filter((b) => b.id !== tx.id);
      }
      const syncTxToLiveRoomRate = () => {
        if (tx.isOutgoingPayout || Number(tx.thb || 0) <= 0 || Number(tx.usdtSent || 0) > 0.005) return;
        const liveRoomRate = hasExplicitRate
          ? Number(explicitActionRate.toFixed(4))
          : getEffectiveRoomRate(state, tx.chatId);
        if (Number.isFinite(liveRoomRate) && liveRoomRate > 0) {
          tx.rate = liveRoomRate;
          tx.usdtExpected = Number((Number(tx.thb) / liveRoomRate).toFixed(2));
        }
      };
      if (hasExplicitRate) {
        syncTxToLiveRoomRate();
      }

      if (action === 'edit') {
        const r = applyTxAmountEdit(tx, { thb: body.thb, usdtSent: body.usdtSent, actor: body.operator || 'DESK', reason: body.reason });
        if (!r.ok) return sendJson(res, 400, { ok: false, error: r.error, message: r.message });
      } else if (action === 'cancel') {
        const hadPayout = tx.status === 'SETTLED' || tx.status === 'SHORT' || Number(tx.usdtSent || 0) > 0;
        tx.status = hadPayout ? 'REVERSED' : 'REJECTED';
        tx.usdtSent = 0;
        tx.settlements = [];
        tx.cancelledAt = new Date().toISOString();
        tx.notes = `🚫 ยกเลิกบิล (${body.reason || 'ยกเลิกโดยแอดมิน'})`;
      } else if (action === 'reopen') {
        if (tx.status === 'REVERSED') {
          tx.usdtSent = 0;
          tx.settlements = [];
        }
        tx.status = 'REVIEW';
        tx.notes = 'เปิดรายการใหม่ รอตรวจสอบ (Reopened · REVIEW)';
      } else if (action === 'confirm') {
        syncTxToLiveRoomRate();
        tx.status = body.toPending ? 'PENDING' : 'READY';
        tx.dateMismatch = false;
        tx.notes = body.toPending
          ? 'เข้าคิวรอโอน USDT (Queued · PENDING)'
          : 'ยืนยันสลิปแล้ว พร้อมโอน USDT (Confirmed · READY)';
        reconcileRoomUsdtPool(tx.chatId || CFG.integrations.telegram.chatId);
        if (CFG.notifyEvents.onScan) {
          const confirmPayload = body.toPending
            ? CE_TEMPLATES.TX_QUEUED({
                id: tx.id,
                thb: tx.thb,
                rate: tx.rate,
                usdt: tx.usdtExpected,
                usdt_outstanding: Math.max(0, tx.usdtExpected - tx.usdtSent),
                bank: tx.bank,
                account: tx.account,
                slip_time: tx.slipDate || formatThaiSlipDateTime(),
              })
            : CE_TEMPLATES.TX_READY({
                id: tx.id,
                thb: tx.thb,
                rate: tx.rate,
                usdt: tx.usdtExpected,
                bank: tx.bank,
                account: tx.account,
                slip_time: tx.slipDate || formatThaiSlipDateTime(),
              });
          void sendTelegramPayload(CFG, withDailyTotalsCard(confirmPayload, tx.chatId), {
            event: 'tx-confirm',
            overrideChatId: tx.chatId || undefined,
            replyMarkup: keyboardForStatus(tx.status, tx.id),
          }).then(() => sendRoomBanner(state, tx.chatId || CFG.integrations.telegram.chatId, 'banner-after-confirm'));
        }
      } else if (action === 'queue') {
        tx.status = 'PENDING';
        tx.notes = 'เข้าคิวรอโอน USDT (Queued · PENDING)';
        if (CFG.notifyEvents.onScan) {
          void sendTelegramPayload(
            CFG,
            CE_TEMPLATES.TX_QUEUED({
              id: tx.id,
              thb: tx.thb,
              rate: tx.rate,
              usdt: tx.usdtExpected,
              usdt_sent: tx.usdtSent,
              usdt_outstanding: Math.max(0, tx.usdtExpected - tx.usdtSent),
              bank: tx.bank,
              account: tx.account,
              slip_time: tx.slipDate || formatThaiSlipDateTime(),
            }),
            {
              event: 'queued-wait',
              overrideChatId: tx.chatId || undefined,
              replyMarkup: keyboardForStatus(tx.status, tx.id),
            }
          );
        }
      } else if (action === 'override') {
        syncTxToLiveRoomRate();
        const reason = String(body.reason || 'ยืนยันโดยเจ้าหน้าที่ (Approved by Operator)').trim();
        tx.status = 'READY';
        tx.dateMismatch = false;
        tx.overrideReason = reason;
        tx.notes = `⚡ อนุมัติพิเศษ (OVERRIDE): ${reason}`;
        reconcileRoomUsdtPool(tx.chatId || CFG.integrations.telegram.chatId);
        if (CFG.notifyEvents.onMismatch) {
          void sendTelegramPayload(
            CFG,
            withDailyTotalsCard(
              CE_TEMPLATES.OVERRIDE_SUCCESS({
                room: tx.chatId ? liveRoomLabelFor(tx.chatId) : undefined,
                thb: tx.thb,
                rate: tx.rate,
                usdt: tx.usdtExpected,
                operator: body.operator || 'OPERATOR',
                time: nowHHMM(),
                reason,
              }),
              tx.chatId
            ),
            {
              event: 'override',
              overrideChatId: tx.chatId || undefined,
              replyMarkup: keyboardForStatus(tx.status, tx.id),
            }
          );
        }
      } else if (action === 'recheck') {
        const recheckRoom = tx.chatId ? getRoom(state, tx.chatId) : null;
        const recheckPin = recheckRoom?.pinnedBank?.account ? recheckRoom.pinnedBank : state.pinnedBank;
        if (String(tx.bank).toUpperCase() === String(recheckPin.code).toUpperCase()) {
          syncTxToLiveRoomRate();
          tx.status = 'READY';
          tx.notes = 'ตรวจสอบซ้ำผ่าน ✓ บัญชีตรงกับ PIN ปัจจุบันแล้ว (Recheck Passed)';
          reconcileRoomUsdtPool(tx.chatId || CFG.integrations.telegram.chatId);
          if (CFG.notifyEvents.onMismatch) {
            void sendTelegramPayload(
              CFG,
              withDailyTotalsCard(
                CE_TEMPLATES.MISMATCH_CLEARED({
                  room: tx.chatId ? liveRoomLabelFor(tx.chatId) : undefined,
                  thb: tx.thb,
                  rate: tx.rate,
                  usdt: tx.usdtExpected,
                }),
                tx.chatId
              ),
              {
                event: 'recheck-cleared',
                overrideChatId: tx.chatId || undefined,
                replyMarkup: keyboardForStatus(tx.status, tx.id),
              }
            );
          }
        } else {
          tx.status = 'MISMATCH';
          tx.notes = `ตรวจสอบซ้ำแล้วยังไม่ตรง (Still Mismatched: ${tx.bank} ≠ ${recheckPin.code})`;
          if (CFG.notifyEvents.onMismatch) {
            void sendTelegramPayload(
              CFG,
              CE_TEMPLATES.MISMATCH_STILL({
                bank: tx.bank,
                account: tx.account,
                pin_bank: recheckPin.code,
                pin_account: recheckPin.account,
              }),
              {
                event: 'recheck-still',
                overrideChatId: tx.chatId || undefined,
                replyMarkup: keyboardForStatus(tx.status, tx.id),
              }
            );
          }
        }
      } else if (action === 'reject') {
        tx.status = 'REJECTED';
        tx.notes = body.reason ? `ปฏิเสธ (Rejected): ${body.reason}` : 'ปฏิเสธรายการโดยเจ้าหน้าที่ (Rejected by Operator)';
        if (CFG.notifyEvents.onMismatch) {
          void sendTelegramPayload(
            CFG,
            CE_TEMPLATES.TX_REJECTED({ id: tx.id, thb: tx.thb, reason: body.reason || 'ไม่ผ่านการตรวจสอบ' }),
            {
              event: 'tx-rejected',
              overrideChatId: tx.chatId || undefined,
              replyMarkup: keyboardForStatus(tx.status, tx.id),
            }
          );
        }
      } else if (action === 'reverse') {
        tx.status = 'REVERSED';
        tx.notes = body.reason ? `ย้อนกลับรายการ (Reversed): ${body.reason}` : 'ยกเลิกย้อนกลับโดยผู้ดูแล (Reversed by Admin)';
        if (CFG.notifyEvents.onSettle) {
          void sendTelegramPayload(
            CFG,
            CE_TEMPLATES.TX_REVERSED({
              id: tx.id,
              thb: tx.thb,
              usdt: tx.usdtSent || tx.usdtExpected,
              operator: body.operator || 'ADMIN',
              reason: body.reason || 'ปรับปรุงรายการ',
            }),
            {
              event: 'tx-reversed',
              overrideChatId: tx.chatId || undefined,
              replyMarkup: keyboardForStatus(tx.status, tx.id),
            }
          );
        }
      } else if (action === 'settle') {
        const amountUsdt = Number(body.usdt ?? (tx.usdtExpected - tx.usdtSent));
        if (isNaN(amountUsdt) || amountUsdt <= 0) {
          return sendJson(res, 400, { ok: false, error: 'invalid_amount', message: 'จำนวน USDT ต้องมากกว่า 0 (Amount must be > 0)' });
        }
        const newTotal = Number((tx.usdtSent + amountUsdt).toFixed(2));
        if (newTotal > Number((tx.usdtExpected + 0.01).toFixed(2))) {
          if (CFG.notifyEvents.onSettle) {
            void sendTelegramPayload(
              CFG,
              CE_TEMPLATES.TX_OVERRUN({
                id: tx.id,
                usdt_expected: tx.usdtExpected,
                usdt_sent: newTotal,
              }),
              {
                event: 'tx-overrun',
                overrideChatId: tx.chatId || undefined,
                replyMarkup: keyboardForStatus(tx.status, tx.id),
              }
            );
          }
          return sendJson(res, 422, {
            ok: false,
            error: 'settlement_overrun',
            message: `ยอดส่งรวมเกินกำหนด (Overrun: ${newTotal} > ${tx.usdtExpected} USDT)`,
          });
        }
        tx.usdtSent = newTotal;
        tx.settlements = tx.settlements || [];
        tx.settlements.push({
          id: `SE-00${tx.settlements.length + 1}`,
          usdt: Number(amountUsdt.toFixed(2)),
          time: nowHHMM(),
        });

        const diff = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
        if (diff <= 0.005) {
          tx.usdtSent = tx.usdtExpected;
          tx.status = 'SETTLED';
          tx.settledAtMs = Date.now();
          tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
          stalledMonitor.clearAlert(tx.id);
          stalledEscalator.clear(tx.id);
          tx.notes = 'โอนเหรียญครบสมบูรณ์ (Settlement Completed)';
        } else {
          tx.status = 'SHORT';
          tx.notes = `ส่งขาด (Shortfall) ▼ ${diff.toFixed(2)} USDT — รอส่งเพิ่ม (Pending Top-up)`;
        }
        if (CFG.notifyEvents.onSettle) {
          const settlePayload =
            tx.status === 'SETTLED'
              ? CE_TEMPLATES.TX_SETTLED({
                  id: tx.id,
                  thb: tx.thb,
                  rate: tx.rate,
                  usdt: tx.usdtSent,
                  bank: tx.bank,
                  account: tx.account,
                  slip_time: tx.slipDate || formatThaiSlipDateTime(),
                })
              : CE_TEMPLATES.TX_SHORT({
                  id: tx.id,
                  thb: tx.thb,
                  rate: tx.rate,
                  usdt_expected: tx.usdtExpected,
                  usdt_sent: tx.usdtSent,
                  usdt_short: diff,
                  bank: tx.bank,
                  account: tx.account,
                  slip_time: tx.slipDate || formatThaiSlipDateTime(),
                });
          const settleOpts = {
            event: tx.status === 'SETTLED' ? 'settled' : 'short-settle',
            overrideChatId: tx.chatId || undefined,
            replyMarkup: keyboardForStatus(tx.status, tx.id),
            effectId: tx.status === 'SETTLED' ? TG_EFFECTS.party : undefined,
          };
          const enrichedSettle = withDailyTotalsCard(settlePayload, tx.chatId);
          void (tx.status === 'SETTLED' && LIVE_BANNER_MODE !== 'off'
            ? sendLiveBannerCard(liveTxData('TX_SETTLED', tx, liveRoomLabelFor(tx.chatId), tx.chatId), enrichedSettle, {
                chatId: tx.chatId || undefined,
                replyMarkup: settleOpts.replyMarkup,
                event: settleOpts.event,
                effectId: settleOpts.effectId,
              })
            : sendTelegramPayload(CFG, enrichedSettle, settleOpts)
          ).then(() => sendRoomBanner(state, tx.chatId || CFG.integrations.telegram.chatId, 'banner-after-settle'));
        }
      } else if (action === 'recover-short') {
        const remaining = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
        const sendMore = Number(body.usdt ?? remaining);
        if (!Number.isFinite(sendMore) || sendMore <= 0) {
          return sendJson(res, 400, { ok: false, error: 'invalid_amount', message: 'จำนวน USDT ต้องมากกว่า 0 (Amount must be > 0)' });
        }
        const newTotal = Number((tx.usdtSent + sendMore).toFixed(2));
        if (newTotal > Number((tx.usdtExpected + 0.01).toFixed(2))) {
          if (CFG.notifyEvents.onSettle) {
            void sendTelegramPayload(
              CFG,
              CE_TEMPLATES.TX_OVERRUN({
                id: tx.id,
                usdt_expected: tx.usdtExpected,
                usdt_sent: newTotal,
              }),
              {
                event: 'tx-overrun',
                overrideChatId: tx.chatId || undefined,
                replyMarkup: keyboardForStatus(tx.status, tx.id),
              }
            );
          }
          return sendJson(res, 422, {
            ok: false,
            error: 'settlement_overrun',
            message: `ยอดส่งรวมเกินกำหนด (Overrun: ${newTotal} > ${tx.usdtExpected} USDT)`,
          });
        }
        tx.usdtSent = newTotal;
        tx.settlements = tx.settlements || [];
        tx.settlements.push({
          id: `SE-00${tx.settlements.length + 1}`,
          usdt: Number(sendMore.toFixed(2)),
          time: nowHHMM(),
        });
        const diff = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
        if (diff <= 0.005) {
          tx.usdtSent = tx.usdtExpected;
          tx.status = 'SETTLED';
          tx.settledAtMs = Date.now();
          tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
          stalledMonitor.clearAlert(tx.id);
          stalledEscalator.clear(tx.id);
          tx.notes = 'ส่งเพิ่มครบจำนวนแล้ว (Short Resolved → SETTLED)';
        } else {
          tx.status = 'PENDING';
          tx.notes = `ส่งเพิ่มแล้ว เหลือค้าง ${diff.toFixed(2)} USDT (Remaining Shortfall)`;
        }
        if (CFG.notifyEvents.onSettle) {
          const recPayload =
            tx.status === 'SETTLED'
              ? CE_TEMPLATES.TX_SHORT_RESOLVED({
                  id: tx.id,
                  usdt_sent: tx.usdtSent,
                  usdt_expected: tx.usdtExpected,
                })
              : CE_TEMPLATES.TX_SHORT_RECOVERY({
                  id: tx.id,
                  usdt_expected: tx.usdtExpected,
                  usdt_sent: tx.usdtSent,
                  usdt_short: diff,
                });
          void sendTelegramPayload(CFG, withDailyTotalsCard(recPayload, tx.chatId), {
            event: 'short-recovery',
            overrideChatId: tx.chatId || undefined,
            replyMarkup: keyboardForStatus(tx.status, tx.id),
          }).then(() => sendRoomBanner(state, tx.chatId || CFG.integrations.telegram.chatId, 'banner-after-recover'));
        }
      } else {
        return sendJson(res, 400, { ok: false, error: 'unknown_action' });
      }

      saveState(state);
      void syncBillCardInChat(tx);
      for (const peerBill of repricedPeerBills) {
        void syncBillCardInChat(peerBill);
      }
      return sendJson(res, 200, {
        ok: true,
        tx,
        summary: computeSummary(state),
        transactions: state.transactions,
        rooms: listActiveRooms(),
      });
    }

    // ล้างยอดห้อง (2-step: ต้องส่ง confirm:'CLEAR') — เก็บประวัติบิลไว้
    if (req.method === 'POST' && pathname === '/api/dashboard/clear-balance') {
      const body = await parseJsonBody(req);
      if (String(body.confirm || '') !== 'CLEAR') {
        return sendJson(res, 400, { ok: false, error: 'confirm_required', message: "ต้องยืนยัน confirm:'CLEAR'" });
      }
      const r = clearRoomBalance(body.chatId, body.operator || 'DESK');
      return sendJson(res, 200, { ok: true, ...r, summary: computeSummary(state), transactions: state.transactions });
    }

    // Smart PIN Auto-Parser + Formatter + Auto-Pin in Telegram
    if (req.method === 'POST' && pathname === '/api/dashboard/smart-pin') {
      const body = await parseJsonBody(req);
      const rawText = String(body.rawText || '').trim();
      const parsed = parseSmartPinText(rawText, state.limitThb);
      if (!parsed) {
        return sendJson(res, 400, {
          ok: false,
          error: 'parse_failed',
          message: 'ไม่พบข้อมูลธนาคารหรือเลขบัญชีในข้อความ (เช่น: ธิติ ทองมี 1230004444 กสิกร วงเงิน 50000)',
        });
      }

      const newPinned = {
        code: parsed.code,
        name: parsed.name,
        account: parsed.account,
        holder: parsed.holder,
        updatedAt: `${nowHHMM()} น.`,
      };
      const mainOpsKey = String(CFG.integrations.telegram.chatId || '').trim();
      const smartPinRoomKey = String(body.chatId || mainOpsKey || '').trim();
      const isMainSmartPin = !body.chatId || smartPinRoomKey === mainOpsKey;
      if (isMainSmartPin || !state.pinnedBank?.account) {
        state.pinnedBank = newPinned;
        state.limitThb = parsed.limitThb;
      }
      if (smartPinRoomKey && smartPinRoomKey !== '1') {
        const pr = getRoom(state, smartPinRoomKey);
        pr.pinnedBank = { ...newPinned };
        pr.limitThb = parsed.limitThb;
        pr.hasExplicitPin = true;
      }

      // Upsert into state.banks so it's selectable everywhere
      const existingIdx = state.banks.findIndex(
        (b) => String(b.code).toUpperCase() === parsed.code.toUpperCase() && b.account === parsed.account
      );
      if (existingIdx >= 0) {
        state.banks[existingIdx] = { code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder };
      } else {
        state.banks.unshift({ code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder });
      }
      saveState(state);

      let telegram = null;
      let pinResult = null;
      if (body.sendToTelegram !== false && CFG.integrations.telegram.enabled) {
        const resPin = await sendAndPinAccountCard({
          code: parsed.code,
          thaiBank: parsed.thaiBank,
          account: parsed.account,
          holder: parsed.holder,
          limitThb: parsed.limitThb,
          rate: getEffectiveRoomRate(state, smartPinRoomKey),
          chatId: body.chatId || undefined,
          shouldPin: body.pinInTelegram !== false,
          event: 'smart-pin',
        });
        telegram = resPin.telegram;
        pinResult = resPin.pinResult;
      }

      return sendJson(res, 200, {
        ok: true,
        parsed,
        pinnedBank: isMainSmartPin ? state.pinnedBank : newPinned,
        banks: state.banks,
        rooms: listActiveRooms(),
        summary: computeSummary(state),
        telegram,
        pinned: Boolean(pinResult?.ok),
        pinDetail: pinResult,
        deliveryLog: CFG.deliveryLog || [],
      });
    }

    // Telegram Webhook handler (Smart PIN + CE VISION OCR + Status Keyboards + In-Place Card Editing)
    if (req.method === 'POST' && pathname === '/api/telegram/webhook') {
      const update = await parseJsonBody(req);
      if (isDuplicateTelegramUpdate(update?.update_id)) {
        return sendJson(res, 200, { ok: true, handled: 'duplicate-update-id', updateId: update.update_id });
      }

      const isCbTextOnly = Boolean(
        update?.callback_query?.message?.text && !update?.callback_query?.message?.caption
      );
      const updateCardInPlace = async (targetChatId, messageId, caption, replyMarkup) => {
        const capRes = await editTelegramCaption(CFG, {
          chatId: targetChatId,
          messageId,
          caption,
          replyMarkup,
          preferText: isCbTextOnly,
        });
        if (capRes?.ok) {
          return { captionEdited: true, markupEdited: true };
        }
        const kbRes = replyMarkup
          ? await editTelegramReplyMarkup(CFG, {
              chatId: targetChatId,
              messageId,
              replyMarkup,
            })
          : { ok: true };
        return { captionEdited: false, markupEdited: Boolean(kbRes?.ok) };
      };

      // 0. Handle Interactive Inline Button taps (callback_query)
      const cb = update?.callback_query;
      if (cb?.id && cb?.message?.chat?.id) {
        const cbChatId = String(cb.message.chat.id);
        const cbChatType = String(cb.message.chat.type || '');
        const cbMsgId = cb.message.message_id;
        const origCaption = String(cb.message.caption || cb.message.text || '');
        const data = String(cb.data || '');
        const cbActor = cb?.from?.first_name || cb?.from?.username || 'OPERATOR';
        const room = getRoom(state, cbChatId);
        if (!room.hasExplicitPin) await restoreRoomPinFromTelegram(cbChatId);
        const isMainOpsCb = String(cbChatId) === String(CFG.integrations.telegram.chatId);

        // Customer-allowed read-only buttons; all mutating buttons require Admin Guard
        const isCustomerSafeCb =
          data === 'pin:show' ||
          data === 'pin:sync' ||
          data === 'rate:refresh' ||
          data === 'summary:show' ||
          data === 'status:refresh' ||
          data.startsWith('tx:receipt:');

        if (!isCustomerSafeCb) {
          const adm = await checkTelegramAdminAccess({
            token: CFG.integrations.telegram.token,
            chatId: cbChatId,
            chatType: cbChatType,
            mainOpsChatId: CFG.integrations.telegram.chatId,
            whitelist: CFG.adminWhitelist || [],
            fromUser: cb.from,
          });
          if (!adm.allowed) {
            await answerCallbackQuery(
              CFG,
              cb.id,
              '🔒 เฉพาะแอดมินประจำห้องเท่านั้นที่กดปุ่มจัดการรายการได้ครับ',
              true
            );
            return sendJson(res, 200, { ok: true, handled: 'cb-admin-denied', data });
          }
        }

        // 0-pin-sync. อัปเดตบัญชีรับเงิน (PIN) จากข้อความที่ปักหมุดในกลุ่ม Telegram แบบเรียลไทม์
        if (data === 'pin:sync') {
          const synced = await restoreRoomPinFromTelegram(cbChatId, { force: true });
          const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
          if (!synced || !activePin?.account) {
            await answerCallbackQuery(CFG, cb.id, '⚠️ ไม่พบข้อความบัญชีที่ปักหมุดในกลุ่มนี้', true);
            return sendJson(res, 200, { ok: true, handled: 'cb-pin-sync-empty' });
          }
          await answerCallbackQuery(CFG, cb.id, `🔄 อัปเดต บช แล้ว: ${activePin.code} · ${activePin.account}`);
          const pinMeta = findBankMeta(activePin.code);
          const pinPayload = formatPinCard({
            code: activePin.code,
            thaiBank: pinMeta?.thai,
            account: activePin.account,
            holder: activePin.holder,
            limitThb: room.limitThb || state.limitThb,
            rate: getEffectiveRoomRate(state, cbChatId),
            notice: CFG.customBotNotice || undefined,
          });
          const sent = await sendTelegramPayload(CFG, pinPayload, {
            event: 'cb-pin-sync',
            overrideChatId: cbChatId,
            replyMarkup: rateAndSummaryKeyboard(),
          });
          return sendJson(res, 200, { ok: true, handled: 'cb-pin-sync-ok', pinnedBank: activePin, sent });
        }

        // 0-tx-cancel. ยกเลิกบิล 2-step: tx:cancel:<id> | tx:cancel_ok:<id> | tx:cancel_no:<id> (แอดมินเท่านั้น)
        const txCancelMatch = data.match(/^tx:(cancel|cancel_ok|cancel_no):(.+)$/);
        if (txCancelMatch) {
          const [, cAct, targetTxId] = txCancelMatch;
          const targetTx = state.transactions.find((t) => t.id === targetTxId);
          if (!targetTx) {
            await answerCallbackQuery(CFG, cb.id, `⚠️ ไม่พบบิล ${targetTxId}`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-cancel-missing' });
          }
          if (cAct === 'cancel_no') {
            await answerCallbackQuery(CFG, cb.id, '✕ ไม่ยกเลิกบิล');
            await updateCardInPlace(cbChatId, cbMsgId, `◈ <b>CE VAULT · คงบิลเดิมไว้</b>\n<blockquote>บิล <code>${escapeHtml(targetTx.id)}</code> ยังคงสถานะ <b>${escapeHtml(targetTx.status)}</b></blockquote>`, { inline_keyboard: [] });
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-cancel-no' });
          }
          if (cAct === 'cancel') {
            if (targetTx.status === 'REJECTED' || targetTx.status === 'REVERSED') {
              await answerCallbackQuery(CFG, cb.id, `บิลนี้ถูกยกเลิกไปแล้ว (${targetTx.status})`, true);
              return sendJson(res, 200, { ok: true, handled: 'cb-tx-cancel-already' });
            }
            await answerCallbackQuery(CFG, cb.id, '⚠️ กดยืนยันอีกครั้งเพื่อยกเลิกบิล');
            const confirmText = [
              `◈ <b>CE VAULT · ยืนยันยกเลิกบิล</b>`,
              `<blockquote>🧾 บิล: <code>${escapeHtml(targetTx.id)}</code>`,
              `💵 ยอด: <b>${fmtNum(targetTx.thb, 0)} THB</b> (${fmtNum(targetTx.usdtExpected)} USDT)`,
              `📌 สถานะเดิม: <b>${escapeHtml(targetTx.status)}</b></blockquote>`,
              `<i>กดยืนยันเพื่อหักบิลนี้ออกจากยอดรวมห้องทันที</i>`,
            ].join('\n');
            const sent = await sendTelegramPayload(CFG, { text: confirmText, parse_mode: 'HTML' }, {
              event: 'tx-cancel-confirm',
              overrideChatId: cbChatId,
              replyMarkup: {
                inline_keyboard: [[
                  { text: '✅ ยืนยันยกเลิกบิล', callback_data: safeCallback('tx:cancel_ok', targetTx.id) },
                  { text: '✕ ไม่ยกเลิก', callback_data: safeCallback('tx:cancel_no', targetTx.id) },
                ]],
              },
            });
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-cancel-ask', sent });
          }
          // tx:cancel_ok
          const hadPayout = targetTx.status === 'SETTLED' || targetTx.status === 'SHORT' || Number(targetTx.usdtSent || 0) > 0;
          targetTx.status = hadPayout ? 'REVERSED' : 'REJECTED';
          targetTx.usdtSent = 0;
          targetTx.settlements = [];
          targetTx.cancelledAt = new Date().toISOString();
          targetTx.notes = `🚫 ยกเลิกบิลโดย ${cbActor}`;
          saveState(state);
          const tNow = getRoomDailyTotals(cbChatId);
          await answerCallbackQuery(CFG, cb.id, `🚫 ยกเลิกบิล ${targetTx.id} แล้ว`);
          await updateCardInPlace(
            cbChatId,
            cbMsgId,
            [
              `◈ <b>CE VAULT · ยกเลิกบิลเรียบร้อย</b>`,
              `<blockquote>🚫 บิล <code>${escapeHtml(targetTx.id)}</code> (${fmtNum(targetTx.thb, 0)} THB) → <b>${escapeHtml(targetTx.status)}</b>`,
              `👤 โดย <b>${escapeHtml(cbActor)}</b>`,
              `📊 ยอดห้องล่าสุด: รับ ${fmtNum(tNow.todayInThb, 0)} THB · ส่ง ${fmtNum(tNow.todaySentUsdt)} USDT · ค้าง ${fmtNum(tNow.todayNetPendingUsdt)} USDT</blockquote>`,
            ].join('\n'),
            { inline_keyboard: [] }
          );
          return sendJson(res, 200, { ok: true, handled: 'cb-tx-cancel-ok', txId: targetTx.id, status: targetTx.status });
        }

        // 0-clr. ล้างยอดห้อง 2-step: clr:ask | clr:ok | clr:cancel (แอดมินเท่านั้น)
        const clrMatch = data.match(/^clr:(ask|ok|cancel)$/);
        if (clrMatch) {
          const cAct = clrMatch[1];
          if (cAct === 'cancel') {
            await answerCallbackQuery(CFG, cb.id, '✕ ยกเลิกการล้างยอด');
            await updateCardInPlace(cbChatId, cbMsgId, '◈ <b>CE VAULT · ยกเลิกการล้างยอดแล้ว</b>\n<blockquote>ยอดห้องยังคงเดิม</blockquote>', { inline_keyboard: [] });
            return sendJson(res, 200, { ok: true, handled: 'cb-clr-cancel' });
          }
          if (cAct === 'ask') {
            const t = getRoomDailyTotals(cbChatId);
            await answerCallbackQuery(CFG, cb.id, '⚠️ กดยืนยันอีกครั้งเพื่อล้างยอด');
            const confirmText = `◈ <b>CE VAULT · ยืนยันล้างยอดห้อง</b>\n<blockquote>💵 รับแล้ว: <b>${fmtNum(t.todayInThb, 0)} THB</b>\n💎 ส่งแล้ว: <b>${fmtNum(t.todaySentUsdt)} USDT</b>\n⏳ ค้างโอน: <b>${fmtNum(t.todayNetPendingUsdt)} USDT</b></blockquote>\n<i>ประวัติบิลทั้งหมดยังอยู่ — แค่เริ่มนับยอดใหม่เป็น 0</i>`;
            const sent = await sendTelegramPayload(CFG, { text: confirmText, parse_mode: 'HTML' }, {
              event: 'clear-balance-confirm',
              overrideChatId: cbChatId,
              replyMarkup: { inline_keyboard: [[{ text: '✅ ยืนยันล้างยอด', callback_data: 'clr:ok' }, { text: '✕ ยกเลิก', callback_data: 'clr:cancel' }]] },
            });
            return sendJson(res, 200, { ok: true, handled: 'cb-clr-ask', sent });
          }
          const r = clearRoomBalance(cbChatId, cbActor);
          await answerCallbackQuery(CFG, cb.id, '🧹 ล้างยอดเรียบร้อย');
          await updateCardInPlace(
            cbChatId,
            cbMsgId,
            `◈ <b>CE VAULT · ล้างยอดเรียบร้อย</b>\n<blockquote>🧹 ล้างโดย <b>${escapeHtml(cbActor)}</b> · ${r.count} บิล (ประวัติยังอยู่)\n💵 ก่อนล้าง: ${fmtNum(r.before.todayInThb, 0)} THB · ส่ง ${fmtNum(r.before.todaySentUsdt)} USDT · ค้าง ${fmtNum(r.before.todayNetPendingUsdt)} USDT\n✅ ยอดตอนนี้: 0 THB · 0 USDT</blockquote>`,
            { inline_keyboard: [] }
          );
          return sendJson(res, 200, { ok: true, handled: 'cb-clr-ok', cleared: r.count, before: r.before, after: r.after });
        }

        // 0-wbind. Customer Receiving Wallet 1-Tap Admin Approval: wbind:(ok|cancel):<bindId>
        const wbindMatch = data.match(/^wbind:(ok|cancel):(.+)$/);
        if (wbindMatch) {
          const [, wAct, bindId] = wbindMatch;
          const pending = pendingWalletBinds.get(bindId);
          if (!pending) {
            await answerCallbackQuery(CFG, cb.id, '⚠️ คำขอผูกกระเป๋านี้หมดอายุหรือดำเนินการไปแล้ว', true);
            return sendJson(res, 200, { ok: true, handled: 'cb-wbind-missing' });
          }
          pendingWalletBinds.delete(bindId);
          if (wAct === 'cancel') {
            await answerCallbackQuery(CFG, cb.id, '✕ ปฏิเสธการเปลี่ยนกระเป๋าแล้ว');
            await updateCardInPlace(
              cbChatId,
              cbMsgId,
              `◈ <b>CE VAULT · ปฏิเสธคำขอผูกกระเป๋า</b>\n<blockquote>แอดมิน <b>${escapeHtml(cbActor)}</b> ปฏิเสธคำขอผูกกระเป๋า <code>${escapeHtml(pending.address)}</code></blockquote>`,
              { inline_keyboard: [] }
            );
            return sendJson(res, 200, { ok: true, handled: 'cb-wbind-cancel' });
          }
          const prevAddr = room.customerWallet?.address || (isMainOpsCb ? state.customerWallet?.address : '');
          const record = {
            network: pending.network,
            address: pending.address,
            isOnChain: Boolean(pending.isOnChain),
            updatedBy: cbActor,
            updatedAt: `${nowHHMM()} น.`,
          };
          room.customerWallet = record;
          if (isMainOpsCb) state.customerWallet = record;
          saveState(state);
          const roomLabel = liveRoomTag(liveRoomLabelFor(cbChatId));
          const boundText = buildCustomerWalletBoundCard({
            roomLabel,
            network: record.network,
            address: record.address,
            approvedBy: cbActor,
            previousAddress: prevAddr,
          });
          await answerCallbackQuery(CFG, cb.id, `✅ ยืนยันผูกกระเป๋า ${record.network} เรียบร้อย`);
          const edited = await updateCardInPlace(cbChatId, cbMsgId, boundText, rateAndSummaryKeyboard());
          return sendJson(res, 200, { ok: true, handled: 'cb-wbind-ok', customerWallet: record, edited });
        }

        // 0-cycle-close. 1-Tap Shift / Cycle Close & Executive Summary: cycle:close:<nextCycle> | cycle:cancel
        const cycleCbMatch = data.match(/^cycle:(close|cancel)(?::([A-Za-z0-9_-]+))?$/);
        if (cycleCbMatch) {
          const [, cycAct, requestedNext] = cycleCbMatch;
          if (cycAct === 'cancel') {
            await answerCallbackQuery(CFG, cb.id, '✕ ยกเลิกการปิดรอบงานแล้ว');
            await updateCardInPlace(
              cbChatId,
              cbMsgId,
              `◈ <b>CE VAULT · ยกเลิกการปิดรอบงานแล้ว</b> · <code>${escapeHtml(state.cycle)}</code>\n<blockquote>ยังคงเปิดรับยอดในรอบ <b>${escapeHtml(state.cycle)}</b> ตามปกติ</blockquote>`,
              rateAndSummaryKeyboard()
            );
            return sendJson(res, 200, { ok: true, handled: 'cb-cycle-cancel', cycle: state.cycle });
          }

          const summary = computeSummary(state);
          const oldCycle = state.cycle;
          const numMatch = String(oldCycle || '').match(/\d+/);
          const nextNum = numMatch ? Number(numMatch[0]) + 1 : 45;
          const nextCycle = (requestedNext || `CE${nextNum}`).toUpperCase();

          if (nextCycle === String(oldCycle || '').toUpperCase()) {
            await answerCallbackQuery(CFG, cb.id, `ℹ️ เปิดรอบ ${nextCycle} เรียบร้อยแล้ว`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-cycle-already-opened', cycle: state.cycle });
          }

          const closedCyclePayload = CE_TEMPLATES.CYCLE_SUMMARY({
            cycle_current: oldCycle,
            thb: summary.receivedThb,
            used: summary.usedThb,
            limit: state.limitThb,
            usdt: summary.sentUsdt,
            usdt_expected: summary.pendingUsdt,
            usdt_short: summary.shortUsdt,
            profit: summary.profitThb,
            rate: state.rate,
            hideProfit: false,
          });

          state.cycleHistory.unshift({
            cycle: oldCycle,
            closedAt: `${nowHHMM()} น.`,
            closedBy: cbActor,
            receivedThb: summary.receivedThb,
            sentUsdt: summary.sentUsdt,
            profitThb: summary.profitThb,
            settledCount: summary.counts.SETTLED,
          });

          state.cycle = nextCycle;
          state.transactions = state.transactions.filter(
            (tx) => tx.status === 'PENDING' || tx.status === 'SHORT' || tx.status === 'READY'
          );
          saveState(state);

          const openedPayload = CE_TEMPLATES.NEW_CYCLE_OPENED({
            cycle_new: nextCycle,
            cycle_current: oldCycle,
            limit: state.limitThb,
            rate: state.rate,
          });

          await answerCallbackQuery(CFG, cb.id, `✅ ปิดรอบ ${oldCycle} → เปิดรอบ ${nextCycle} เรียบร้อย`);
          const edited = await updateCardInPlace(cbChatId, cbMsgId, openedPayload.text, rateAndSummaryKeyboard());

          // ส่งรายงานสรุปผู้บริหารพร้อมกำไรสุทธิเข้าห้องแอดมินหลัก (OPS_CHAT_ID) เท่านั้น
          if (CFG.integrations.telegram.chatId && CFG.integrations.telegram.token) {
            void (async () => {
              await sendLiveBannerCard(
                {
                  kind: 'TODAY_LEDGER',
                  room: oldCycle,
                  totalInThb: Math.round(summary.receivedThb),
                  totalOutUsdt: Number(summary.sentUsdt.toFixed(2)),
                  remainingUsdt: Number((summary.pendingUsdt + summary.shortUsdt).toFixed(2)),
                  netProfitThb: Math.round(summary.profitThb),
                  sellRate: state.rate,
                  txCount: summary.counts.SETTLED,
                  updatedAt: nowHHMM(),
                },
                closedCyclePayload,
                {
                  chatId: CFG.integrations.telegram.chatId,
                  replyMarkup: rateAndSummaryKeyboard(),
                  event: 'tg-closecycle-summary',
                  semantic: 'summary',
                }
              );
            })();
          }

          return sendJson(res, 200, {
            ok: true,
            handled: 'cb-cycle-close',
            oldCycle,
            newCycle: nextCycle,
            edited,
          });
        }

        // 0-pending-queue. Cross-Room Pending Queue actions: pending:refresh | pending:settle:<txId> | pending:wallet:<txId>
        const pendingCbMatch = data.match(/^pending:(refresh|settle|wallet)(?::(.+))?$/);
        if (pendingCbMatch) {
          const [, pAct, targetTxId] = pendingCbMatch;

          if (pAct === 'refresh') {
            const qCard = buildPendingQueueForChat(cbChatId, cbChatType);
            await answerCallbackQuery(CFG, cb.id, '🔄 อัปเดตคิวบิลรอโอนล่าสุดแล้ว');
            if (origCaption.includes('คิวบิลค้างโอน')) {
              const edited = await updateCardInPlace(cbChatId, cbMsgId, qCard.text, qCard.reply_markup);
              return sendJson(res, 200, { ok: true, handled: 'cb-pending-refresh', edited });
            }
            const sent = await sendTelegramDetailed(CFG, qCard.text, {
              event: 'cb-pending-open',
              overrideChatId: cbChatId,
              replyMarkup: qCard.reply_markup,
            });
            return sendJson(res, 200, { ok: true, handled: 'cb-pending-open', sent });
          }

          const tx = state.transactions.find((t) => t.id === targetTxId);
          if (!tx) {
            await answerCallbackQuery(CFG, cb.id, `❌ ไม่พบบิล ${targetTxId || ''}`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-pending-missing' });
          }

          if (pAct === 'wallet') {
            const txChatId = tx.chatId || CFG.integrations.telegram.chatId || '';
            const roomLabel = tx.chatId
              ? liveRoomTag(liveRoomLabelFor(tx.chatId))
              : tx.roomTitle
              ? liveRoomTag(tx.roomTitle)
              : state.cycle || 'DESK';
            const usdtRem = Math.max(0, Number((Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0)).toFixed(2)));
            const cw = getRoomCustomerWallet(txChatId);
            const wCard = buildWalletQuickCopyCard({
              id: tx.id,
              roomLabel,
              thb: Number(tx.thb || 0),
              usdtRemaining: usdtRem || Number(tx.usdtExpected || 0),
              qrVerified: Boolean(tx.qrVerified || tx.transRef),
              transRef: tx.transRef,
              customerWallet: cw?.address ? { network: cw.network, address: cw.address } : null,
            });
            await answerCallbackQuery(
              CFG,
              cb.id,
              cw?.address ? `📋 แสดงกระเป๋า ${cw.network} ของห้อง ${roomLabel}` : `ℹ️ ห้อง ${roomLabel} ยังไม่ผูกกระเป๋า`
            );
            const sent = await sendTelegramDetailed(CFG, wCard.text, {
              event: 'cb-pending-wallet-copy',
              overrideChatId: cbChatId,
              replyMarkup: wCard.reply_markup,
            });
            return sendJson(res, 200, { ok: true, handled: 'cb-pending-wallet', txId: tx.id, sent });
          }

          if (pAct === 'settle') {
            if (!['READY', 'PENDING', 'SHORT'].includes(String(tx.status || '').toUpperCase())) {
              await answerCallbackQuery(CFG, cb.id, `ℹ️ บิล ${tx.id} อยู่สถานะ ${tx.status} แล้ว`, true);
              if (origCaption.includes('คิวบิลค้างโอน')) {
                const qCard = buildPendingQueueForChat(cbChatId, cbChatType);
                await updateCardInPlace(cbChatId, cbMsgId, qCard.text, qCard.reply_markup);
              }
              return sendJson(res, 200, { ok: true, handled: 'cb-pending-already-settled', status: tx.status });
            }

            const remain = Math.max(0, Number((Number(tx.usdtExpected || 0) - Number(tx.usdtSent || 0)).toFixed(2)));
            tx.usdtSent = tx.usdtExpected;
            tx.status = 'SETTLED';
            tx.settledAtMs = Date.now();
            tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
            if (cbActor) tx.operator = cbActor;
            stalledMonitor.clearAlert(tx.id);
            stalledEscalator.clear(tx.id);
            if (remain > 0 || !(tx.settlements && tx.settlements.length)) {
              tx.settlements = [
                ...(tx.settlements || []),
                { id: `SE-00${(tx.settlements?.length || 0) + 1}`, usdt: remain || tx.usdtExpected, time: nowHHMM() },
              ];
            }
            tx.notes = `โอนเหรียญครบสมบูรณ์ผ่านคิวรวม /pending โดย ${cbActor || 'Admin'} (SETTLED)`;
            saveState(state);
            void syncBillCardInChat(tx);

            const txRoomLabel = tx.chatId
              ? liveRoomTag(liveRoomLabelFor(tx.chatId))
              : tx.roomTitle
              ? liveRoomTag(tx.roomTitle)
              : state.cycle || 'DESK';

            await answerCallbackQuery(
              CFG,
              cb.id,
              `✅ ตัดบิล ${tx.id} [${txRoomLabel}] · ${fmtNum(tx.usdtSent)} USDT เรียบร้อย!`
            );

            let edited;
            if (origCaption.includes('คิวบิลค้างโอน')) {
              const nextQueueCard = buildPendingQueueForChat(cbChatId, cbChatType);
              edited = await updateCardInPlace(cbChatId, cbMsgId, nextQueueCard.text, nextQueueCard.reply_markup);
            } else {
              edited = await updateCardInPlace(
                cbChatId,
                cbMsgId,
                `◈ <b>CE VAULT · ตัดบิลโอนเหรียญสำเร็จ</b> · <code>${escapeHtml(tx.id)}</code> <b>[${escapeHtml(txRoomLabel)}]</b>\n<blockquote>✅ โอนครบ <b>${fmtNum(tx.usdtSent)} USDT</b> <i>(${fmtNum(tx.thb, 0)} THB)</i>\n🛡️ ดำเนินการโดย: <b>${escapeHtml(cbActor || 'Admin')}</b></blockquote>`,
                {
                  inline_keyboard: [
                    [
                      { text: '🧾 ออกใบเสร็จลูกค้า', callback_data: `tx:receipt:${tx.id}` },
                      { text: '🔄 ดูคิวรอโอนต่อ', callback_data: 'pending:refresh' },
                    ],
                  ],
                }
              );
            }

            // แจ้งเตือนห้องลูกค้าปลายทางอัตโนมัติเมื่อแอดมินกดตัดบิลข้ามห้อง
            if (tx.chatId && String(tx.chatId) !== String(cbChatId) && CFG.integrations.telegram.token) {
              void (async () => {
                const custCard = withDailyTotalsCard(
                  CE_TEMPLATES.TX_SETTLED({
                    id: tx.id,
                    thb: tx.thb,
                    rate: tx.rate,
                    usdt: tx.usdtSent,
                    bank: tx.bank,
                    account: tx.account,
                    slip_time: tx.slipDate || formatThaiSlipDateTime(),
                  }),
                  tx.chatId
                );
                await sendTelegramPayload(CFG, custCard, {
                  event: 'cross-room-settle-notify',
                  overrideChatId: tx.chatId,
                  replyMarkup: keyboardForStatus('SETTLED', tx.id),
                });
              })();
            }

            return sendJson(res, 200, {
              ok: true,
              handled: 'cb-pending-settle',
              txId: tx.id,
              room: txRoomLabel,
              edited,
            });
          }
        }

        // 0-bank-rotate. Auto-Switch Bank Rotation: bank:rotate:<room>:<nextCode>
        const bankRotateMatch = data.match(/^bank:rotate:(.+):([A-Za-z0-9]+)$/);
        if (bankRotateMatch) {
          const [, rotRoom, nextCodeRaw] = bankRotateMatch;
          const nextCode = nextCodeRaw.toUpperCase();
          const { allBanks } = buildVaultBankAccounts(cbChatId);
          const targetBank = allBanks.find((b) => b.code.toUpperCase() === nextCode);
          if (!targetBank) {
            await answerCallbackQuery(CFG, cb.id, `⚠️ ไม่พบบัญชีสำรอง ${nextCode} ในระบบ`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-bank-rotate-missing', nextCode });
          }
          const meta = findBankMeta(targetBank.code);
          const newPinObj = {
            code: targetBank.code,
            name: meta?.fullThai || targetBank.thaiBank || targetBank.code,
            thaiBank: targetBank.thaiBank || meta?.thai || targetBank.code,
            account: targetBank.account,
            holder: targetBank.holder,
            updatedAt: `${nowHHMM()} น.`,
          };
          room.pinnedBank = { ...newPinObj };
          room.hasExplicitPin = true;
          if (targetBank.dailyLimitThb) room.limitThb = Number(targetBank.dailyLimitThb);
          if (isMainOpsCb) {
            state.pinnedBank = { ...newPinObj };
            if (targetBank.dailyLimitThb) state.limitThb = Number(targetBank.dailyLimitThb);
          }
          bankRotationMonitor.resetRoom(rotRoom);
          saveState(state);

          const pinPayload = buildRotatedPinPayload(
            rotRoom || liveRoomLabelFor(cbChatId),
            targetBank,
            room.rate || state.rate
          );
          await answerCallbackQuery(CFG, cb.id, `🔄 สลับไป ${targetBank.code} + ปักหมุดใหม่แล้ว`);

          let sent;
          try {
            const rotInput = {
              bankCode: targetBank.code,
              bankNameTh: meta?.fullThai ? `ธนาคาร${meta.fullThai.replace(/^ธนาคาร/, '')}` : targetBank.thaiBank,
              account: targetBank.account,
              holder: targetBank.holder,
              limitThb: targetBank.dailyLimitThb,
              rate: room.rate || state.rate,
              room: liveRoomTag(liveRoomLabelFor(cbChatId)),
            };
            if (LIVE_BANNER_MODE !== 'off' && LIVE_BANNER_MODE !== 'png') {
              const animPin = await renderPinnedAccountMp4(rotInput);
              sent = await sendTelegramLiveBanner(CFG, {
                buffer: animPin.buffer,
                format: animPin.format,
                caption: pinPayload.text,
                event: 'cb-bank-rotate',
                overrideChatId: cbChatId,
                replyMarkup: rateAndSummaryKeyboard(),
                semantic: 'pin',
              });
            } else {
              const imgBuffer = await renderPinnedAccountCard(rotInput);
              sent = await sendTelegramPhoto(CFG, {
                photoBuffer: imgBuffer,
                filename: `pin-${targetBank.code.toLowerCase()}.png`,
                caption: pinPayload.text,
                event: 'cb-bank-rotate',
                overrideChatId: cbChatId,
                replyMarkup: rateAndSummaryKeyboard(),
                semantic: 'pin',
              });
            }
          } catch {
            sent = await sendTelegramPayload(CFG, pinPayload, {
              event: 'cb-bank-rotate',
              overrideChatId: cbChatId,
              replyMarkup: rateAndSummaryKeyboard(),
              semantic: 'pin',
            });
          }
          let pinRes = null;
          if (sent?.ok && sent?.messageId) {
            room.pinnedCardMessageId = sent.messageId;
            pinRes = await pinTelegramMessage(CFG, sent.messageId, { overrideChatId: cbChatId });
          }
          return sendJson(res, 200, {
            ok: true,
            handled: 'cb-bank-rotate',
            bank: targetBank.code,
            account: targetBank.account,
            pinned: Boolean(pinRes?.ok),
          });
        }

        // 0-pin-rotate. Smart Limit Switch: pin:rotate:<account>
        const pinRotateMatch = data.match(/^pin:rotate:(.+)$/);
        if (pinRotateMatch) {
          const targetAcct = pinRotateMatch[1].trim();
          const backups = Array.isArray(state.backupPins) ? state.backupPins : [];
          const found = backups.find((b) => String(b.account) === targetAcct);
          if (!found) {
            await answerCallbackQuery(CFG, cb.id, '⚠️ ไม่พบบัญชีสำรองนี้ในระบบ', true);
            return sendJson(res, 200, { ok: true, handled: 'cb-pin-rotate-missing' });
          }
          const isMainOpsCb = String(cbChatId) === String(CFG.integrations.telegram.chatId);
          room.pinnedBank = { code: found.code, account: found.account, holder: found.holder };
          room.hasExplicitPin = true;
          if (found.limitThb) room.limitThb = Number(found.limitThb);
          if (isMainOpsCb) {
            state.pinnedBank = { ...room.pinnedBank };
            if (found.limitThb) state.limitThb = Number(found.limitThb);
          }
          saveState(state);
          await answerCallbackQuery(CFG, cb.id, `🔄 สลับเป็น ${found.code} (${found.account.slice(-4)}) แล้ว`);
          await sendAndPinAccountCard({
            code: found.code,
            thaiBank: findBankMeta(found.code)?.thai,
            account: found.account,
            holder: found.holder,
            limitThb: room.limitThb || state.limitThb,
            rate: room.rate || state.rate,
            chatId: cbChatId,
            event: 'cb-pin-rotate',
          });
          return sendJson(res, 200, { ok: true, handled: 'cb-pin-rotate', account: found.account });
        }

        // 0-qcmd. Quick +/- THB & USDT & =rate confirmation: qcmd:(ok|cancel):<actionId>
        const qcmdMatch = data.match(/^qcmd:(ok|cancel):(.+)$/);
        if (qcmdMatch) {
          const [, qAct, actionId] = qcmdMatch;
          const entry = pendingQuickCommands.get(actionId);
          if (!entry) {
            await answerCallbackQuery(CFG, cb.id, '⚠️ คำสั่งนี้หมดอายุหรือดำเนินการไปแล้ว', true);
            return sendJson(res, 200, { ok: true, handled: 'cb-qcmd-missing' });
          }
          pendingQuickCommands.delete(actionId);
          if (qAct === 'cancel') {
            await answerCallbackQuery(CFG, cb.id, '❌ ยกเลิกคำสั่งแล้ว');
            await updateCardInPlace(cbChatId, cbMsgId, '❌ <b>ยกเลิกคำสั่งแล้ว</b>', { inline_keyboard: [] });
            return sendJson(res, 200, { ok: true, handled: 'cb-qcmd-cancel' });
          }

          const { preview } = entry;
          const { parsed } = preview;
          const isMainOpsCb = String(cbChatId) === String(CFG.integrations.telegram.chatId);
          const touchedQcmdBills = [];
          if (parsed.type === 'SET_RATE') {
            room.rate = Number(parsed.amount.toFixed(4));
            room.rateMode = 'manual';
            if (isMainOpsCb) {
              state.rate = room.rate;
              state.rateMode = 'manual';
            }
            const repriced = repriceUnpaidRoomBills(cbChatId, room.rate);
            for (const b of repriced) {
              if (!touchedQcmdBills.includes(b)) touchedQcmdBills.push(b);
            }
            void syncRoomPinnedCardRate(cbChatId);
          } else if (parsed.type === 'ADJUST_USDT' && parsed.sign < 0) {
            // FIFO ตัดยอด / settle บิลค้างในห้องนี้ตามจริง + แจ้งเตือนส่งขาด (SHORT) หรือส่งเกิน (isOutgoingPayout)
            let left = parsed.amount;
            const roomActive = state.transactions
              .filter(
                (t) =>
                  !t.isOutgoingPayout &&
                  ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
                  (t.chatId ? String(t.chatId) === String(cbChatId) : isMainOpsCb)
              )
              .reverse();
            for (const tx of roomActive) {
              if (left <= 0.005) break;
              const need = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
              if (need <= 0.005) continue;
              const take = Number(Math.min(left, need).toFixed(2));
              tx.usdtSent = Number((tx.usdtSent + take).toFixed(2));
              tx.settlements = [...(tx.settlements || []), { id: `SE-Q${Date.now().toString(36).slice(-4)}`, usdt: take, time: nowHHMM() }];
              left = Number((left - take).toFixed(2));
              if (tx.usdtExpected - tx.usdtSent <= 0.005) {
                tx.usdtSent = tx.usdtExpected;
                tx.status = 'SETTLED';
                tx.settledAtMs = Date.now();
                tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
                stalledMonitor.clearAlert(tx.id);
                stalledEscalator.clear(tx.id);
                tx.notes = `ตัดยอดด่วน (-${parsed.amount} USDT) · SETTLED`;
              } else {
                tx.status = 'SHORT';
                const shortRem = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
                tx.notes = `ตัดยอดด่วน (-${take} USDT) · ส่งขาดอีก ${fmtNum(shortRem)} USDT`;
              }
              touchedQcmdBills.push(tx);
            }
            if (left > 0.005) {
              const maxExisting = state.transactions.reduce((m, t) => {
                const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
                return n > m ? n : m;
              }, state.live ? 0 : 45);
              const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
              state.txSeq = nextNum;
              state.transactions.unshift({
                id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
                thb: 0,
                usdtExpected: 0,
                usdtSent: left,
                rate: preview.rate,
                chatId: cbChatId,
                roomTitle: room.title,
                operator: cbActor,
                bank: 'MANUAL',
                account: '-',
                sender: cbActor,
                time: nowHHMM(),
                createdAtMs: Date.now(),
                settledAtMs: Date.now(),
                slipDate: formatThaiSlipDateTime(),
                dateMismatch: false,
                status: 'SETTLED',
                isOutgoingPayout: true,
                confidence: 100,
                fingerprint: `QCMD-${actionId}`,
                settlements: [{ id: `SE-Q${Date.now().toString(36).slice(-4)}`, usdt: left, time: nowHHMM() }],
                notes: `คำสั่งด่วน ${parsed.raw}${parsed.note ? ' · ' + parsed.note : ''}`,
              });
            }
          } else if (parsed.type === 'ADJUST_THB' && parsed.sign < 0) {
            // หัก/ลดยอดเงินบาท (-THB): ลดจากบิลเงินบาทที่ยังเปิดค้างในห้องก่อน (เพื่อให้คิวรอโอนและยอดต้องส่งเหรียญตรงกัน 100%)
            let leftThb = parsed.amount;
            const roomOpenThbBills = state.transactions
              .filter(
                (t) =>
                  !t.isOutgoingPayout &&
                  Number(t.thb || 0) > 0 &&
                  ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
                  (t.chatId ? String(t.chatId) === String(cbChatId) : isMainOpsCb)
              )
              .reverse();
            for (const tx of roomOpenThbBills) {
              if (leftThb <= 0.005) break;
              const txRate = Number(tx.rate || preview.rate || state.rate || 34);
              const paidThbEquiv = Number((Number(tx.usdtSent || 0) * txRate).toFixed(2));
              const reducibleThb = Math.max(0, Number((Number(tx.thb || 0) - paidThbEquiv).toFixed(2)));
              if (reducibleThb <= 0.005) continue;
              const cutThb = Number(Math.min(leftThb, reducibleThb).toFixed(2));
              tx.thb = Math.max(0, Number((Number(tx.thb || 0) - cutThb).toFixed(2)));
              tx.usdtExpected = Number((tx.thb / txRate).toFixed(2));
              leftThb = Number((leftThb - cutThb).toFixed(2));
              if (tx.usdtExpected - Number(tx.usdtSent || 0) <= 0.005) {
                tx.usdtSent = tx.usdtExpected;
                tx.status = 'SETTLED';
                tx.settledAtMs = Date.now();
                stalledMonitor.clearAlert(tx.id);
                stalledEscalator.clear(tx.id);
                tx.notes = `ปรับลดยอดเงินบาท (-${fmtNum(cutThb, 0)} THB) · ครบยอดแล้ว`;
              } else {
                tx.notes = `ปรับลดยอดเงินบาท (-${fmtNum(cutThb, 0)} THB)${parsed.note ? ' · ' + parsed.note : ''}`;
              }
              touchedQcmdBills.push(tx);
            }
            if (leftThb > 0.005) {
              const maxExisting = state.transactions.reduce((m, t) => {
                const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
                return n > m ? n : m;
              }, state.live ? 0 : 45);
              const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
              state.txSeq = nextNum;
              const leftUsdt = Number((leftThb / (preview.rate || state.rate || 34)).toFixed(2));
              state.transactions.unshift({
                id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
                thb: -leftThb,
                usdtExpected: -leftUsdt,
                usdtSent: 0,
                rate: preview.rate,
                chatId: cbChatId,
                roomTitle: room.title,
                operator: cbActor,
                bank: 'MANUAL',
                account: '-',
                sender: cbActor,
                time: nowHHMM(),
                createdAtMs: Date.now(),
                slipDate: formatThaiSlipDateTime(),
                dateMismatch: false,
                status: 'SETTLED',
                confidence: 100,
                fingerprint: `QCMD-${actionId}`,
                settlements: [],
                notes: `คำสั่งด่วน ${parsed.raw}${parsed.note ? ' · ' + parsed.note : ''}`,
              });
            }
          } else {
            const maxExisting = state.transactions.reduce((m, t) => {
              const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
              return n > m ? n : m;
            }, state.live ? 0 : 45);
            const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
            state.txSeq = nextNum;
            const isThb = parsed.type === 'ADJUST_THB';
            const thbAmt = isThb ? parsed.amount : 0;
            const usdtAmt = isThb ? preview.equivalentAmount : parsed.amount;
            // +THB ปรับยอดเงินบาทและยอดต้องส่งเหรียญ · ส่วน +USDT เพิ่มเฉพาะยอดต้องส่งเหรียญ (thb: 0)
            state.transactions.unshift({
              id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
              thb: isThb ? parsed.sign * thbAmt : 0,
              usdtExpected: parsed.sign * usdtAmt,
              usdtSent: 0,
              rate: preview.rate,
              chatId: cbChatId,
              roomTitle: room.title,
              operator: cbActor,
              bank: 'MANUAL',
              account: '-',
              sender: cbActor,
              time: nowHHMM(),
              createdAtMs: Date.now(),
              slipDate: formatThaiSlipDateTime(),
              dateMismatch: false,
              status: parsed.sign > 0 ? 'READY' : 'SETTLED',
              confidence: 100,
              fingerprint: `QCMD-${actionId}`,
              settlements: [],
              notes: `คำสั่งด่วน ${parsed.raw}${parsed.note ? ' · ' + parsed.note : ''}`,
            });
            if (parsed.sign > 0) {
              const poolSynced = reconcileRoomUsdtPool(cbChatId);
              for (const b of poolSynced) {
                if (!touchedQcmdBills.includes(b)) touchedQcmdBills.push(b);
              }
            }
          }
          saveState(state);
          for (const b of touchedQcmdBills) {
            void syncBillCardInChat(b);
          }
          if (parsed.sign > 0 && parsed.type === 'ADJUST_THB') maybeAlertPinLimit(cbChatId);
          const newRemaining = getRoomRemainingUsdt(cbChatId);
          const baseCommitted = buildQuickAdjustCommittedText(preview, newRemaining);
          const committedText =
            parsed.type === 'SET_RATE'
              ? baseCommitted
              : withDailyTotalsCard({ text: baseCommitted, parse_mode: 'HTML' }, cbChatId).text;
          void answerCallbackQuery(CFG, cb.id, '✅ บันทึกสำเร็จ');
          const edited = await updateCardInPlace(cbChatId, cbMsgId, committedText, { inline_keyboard: [] });
          return sendJson(res, 200, { ok: true, handled: 'cb-qcmd-ok', newRemaining, edited });
        }

        // 0-batch. Batch card actions: batch:settle|confirm|recheck:<batchId>
        const batchMatch = data.match(/^batch:(settle|confirm|recheck):(.+)$/);
        if (batchMatch) {
          const bAct = batchMatch[1];
          const batch = state.batches?.[batchMatch[2]];
          if (!batch) {
            await answerCallbackQuery(CFG, cb.id, `❌ ไม่พบชุดสลิป ${batchMatch[2]} (อาจถูกปิดรอบไปแล้ว)`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-batch-missing' });
          }
          const batchTxs = batch.items
            .filter((it) => it.txId)
            .map((it) => state.transactions.find((t) => t.id === it.txId))
            .filter(Boolean);
          const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
          const pinCode = String(activePin?.code || '').toUpperCase();
          let changed = 0;
          let stillBad = 0;
          for (const tx of batchTxs) {
            if (bAct === 'settle' && !tx.isOutgoingPayout && ['READY', 'PENDING', 'SHORT'].includes(tx.status)) {
              const remain = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
              tx.usdtSent = tx.usdtExpected;
              tx.status = 'SETTLED';
              tx.settledAtMs = Date.now();
              tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
              stalledMonitor.clearAlert(tx.id);
          stalledEscalator.clear(tx.id);
              if (remain > 0 || !(tx.settlements && tx.settlements.length)) {
                tx.settlements = [
                  ...(tx.settlements || []),
                  { id: `SE-00${(tx.settlements?.length || 0) + 1}`, usdt: remain || tx.usdtExpected, time: nowHHMM() },
                ];
              }
              tx.notes = 'โอนเหรียญครบสมบูรณ์ (SETTLED) · ปิดทั้งชุด';
              tx.operator = cbActor;
              changed++;
            } else if (bAct === 'confirm' && ['REVIEW', 'OCR'].includes(tx.status)) {
              const liveRate = getEffectiveRoomRate(state, tx.chatId || cbChatId);
              if (!tx.isOutgoingPayout && Number(tx.thb) > 0 && Number(tx.usdtSent || 0) <= 0.005 && liveRate > 0) {
                tx.rate = liveRate;
                tx.usdtExpected = Number((Number(tx.thb) / liveRate).toFixed(2));
              }
              tx.status = 'READY';
              tx.dateMismatch = false;
              tx.notes = 'ยืนยันสลิปทั้งชุดผ่าน Telegram (READY)';
              tx.operator = cbActor;
              changed++;
            } else if (bAct === 'recheck' && tx.status === 'MISMATCH') {
              if (pinCode && String(tx.bank || '').toUpperCase() === pinCode) {
                const liveRate = getEffectiveRoomRate(state, tx.chatId || cbChatId);
                if (!tx.isOutgoingPayout && Number(tx.thb) > 0 && Number(tx.usdtSent || 0) <= 0.005 && liveRate > 0) {
                  tx.rate = liveRate;
                  tx.usdtExpected = Number((Number(tx.thb) / liveRate).toFixed(2));
                }
                tx.status = 'READY';
                tx.notes = `ตรวจสอบซ้ำผ่าน: ตรงกับบัญชี PIN (${pinCode})`;
                tx.operator = cbActor;
                changed++;
              } else {
                tx.notes = `ตรวจสอบซ้ำ: สลิป ${tx.bank} ≠ PIN วันนี้ (${pinCode || '-'})`;
                stillBad++;
              }
            }
          }
          if (!changed) {
            await answerCallbackQuery(
              CFG,
              cb.id,
              stillBad
                ? `🟠 ยังไม่ตรง PIN (${pinCode || 'No PIN'}) ${stillBad} ใบ`
                : 'ℹ️ ไม่มีรายการที่ดำเนินการได้ในชุดนี้แล้ว',
              true
            );
            return sendJson(res, 200, { ok: true, handled: 'cb-batch-stale', stillBad });
          }
          if (bAct === 'confirm' || bAct === 'recheck') {
            reconcileRoomUsdtPool(cbChatId);
          }
          saveState(state);
          const result = batchCardFor(batch);
          const popup =
            bAct === 'settle'
              ? `💎 ปิดยอดแล้ว ${changed} ใบ`
              : bAct === 'confirm'
              ? `✅ ยืนยันแล้ว ${changed} ใบ`
              : `🟢 ตรวจซ้ำผ่าน ${changed} ใบ${stillBad ? ` · ยังไม่ตรง ${stillBad}` : ''}`;
          void answerCallbackQuery(CFG, cb.id, popup);
          const edited = LIVE_BANNER_MODE !== 'off'
            ? await editLiveBannerCard(liveBatchData(batch, buildBatchItems(batch)), result.text, {
                chatId: cbChatId,
                messageId: cbMsgId,
                replyMarkup: result.reply_markup,
              })
            : await editTelegramMedia(CFG, {
                chatId: cbChatId,
                messageId: cbMsgId,
                media: result.media,
                caption: result.text,
                replyMarkup: result.reply_markup,
              });
          return sendJson(res, 200, { ok: true, handled: `cb-batch-${bAct}`, changed, stillBad, edited: Boolean(edited?.ok) });
        }

        // 0a. Mismatch Recheck: mismatch:recheck:<txId>
        const recheckMatch = data.match(/^mismatch:recheck:(.+)$/);
        if (recheckMatch) {
          const txId = recheckMatch[1];
          const tx = state.transactions.find((t) => t.id === txId);
          if (!tx) {
            await answerCallbackQuery(CFG, cb.id, `❌ ไม่พบรายการ ${txId}`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-missing' });
          }
          if (!['MISMATCH', 'REVIEW', 'OCR'].includes(tx.status)) {
            await answerCallbackQuery(CFG, cb.id, `ℹ️ ${tx.id} อยู่สถานะ ${tx.status} แล้ว — ตรวจซ้ำไม่ได้`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-stale', status: tx.status });
          }
          const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
          const pinCode = String(activePin?.code || '').toUpperCase();
          const pinAcct = String(activePin?.account || '');
          const matched = Boolean(pinCode) && String(tx.bank || '').toUpperCase() === pinCode;
          tx.operator = cbActor;
          let cardPayload;
          if (matched) {
            const liveRate = getEffectiveRoomRate(state, tx.chatId || cbChatId);
            if (!tx.isOutgoingPayout && Number(tx.thb) > 0 && Number(tx.usdtSent || 0) <= 0.005 && liveRate > 0) {
              tx.rate = liveRate;
              tx.usdtExpected = Number((Number(tx.thb) / liveRate).toFixed(2));
            }
            tx.status = 'READY';
            tx.notes = `ตรวจสอบซ้ำผ่าน: ตรงกับบัญชี PIN (${pinCode})`;
            reconcileRoomUsdtPool(cbChatId);
            cardPayload = CE_TEMPLATES.MISMATCH_CLEARED({
              room: liveRoomLabelFor(cbChatId),
              thb: tx.thb,
              rate: tx.rate,
              usdt: tx.usdtExpected,
            });
          } else {
            tx.status = 'MISMATCH';
            tx.notes = `ตรวจสอบซ้ำ: สลิป ${tx.bank} ≠ PIN วันนี้ (${pinCode || '-'})`;
            cardPayload = CE_TEMPLATES.MISMATCH_STILL({
              bank: tx.bank,
              account: tx.account,
              pin_bank: pinCode || 'NONE',
              pin_account: pinAcct || '-',
            });
          }
          saveState(state);
          void answerCallbackQuery(
            CFG,
            cb.id,
            matched ? `🟢 ${tx.id} ตรงกับ PIN ปัจจุบันแล้ว` : `🟠 บัญชียังไม่ตรง PIN (${pinCode || 'No PIN'})`
          );
          const enrichedRecheck = withDailyTotalsCard(cardPayload, cbChatId);
          const kb = keyboardForStatus(tx.status, tx.id);
          const edited =
            LIVE_BANNER_MODE !== 'off'
              ? await editGiantStepCard(matched ? 'IN' : 'ALERT', tx, enrichedRecheck.text, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
              : await updateCardInPlace(cbChatId, cbMsgId, enrichedRecheck.text, kb);
          return sendJson(res, 200, { ok: true, handled: 'cb-mismatch-recheck', matched, edited });
        }

        // 0b. Transaction actions: tx:(confirm|reject|override|settle|short|recover|queue|edit_thb|receipt):<txId>
        const txCb = data.match(/^tx:(confirm|reject|override|settle|short|recover|queue|edit_thb|edit_amt|receipt):(.+)$/);
        if (txCb) {
          const [, act, rawTarget] = txCb;
          let txId = rawTarget;
          let customShortSent = null;
          if (act === 'short' && rawTarget.includes(':')) {
            const idx = rawTarget.lastIndexOf(':');
            const maybeNum = Number(rawTarget.slice(idx + 1));
            if (Number.isFinite(maybeNum) && maybeNum >= 0) {
              txId = rawTarget.slice(0, idx);
              customShortSent = maybeNum;
            }
          }

          const tx = state.transactions.find((t) => t.id === txId);
          if (!tx) {
            await answerCallbackQuery(CFG, cb.id, `❌ ไม่พบรายการ ${txId}`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-missing' });
          }
          const CB_ALLOWED_FROM = {
            confirm: ['REVIEW', 'OCR', 'MISMATCH'],
            queue: ['READY', 'REVIEW', 'OCR'],
            override: ['MISMATCH', 'REVIEW', 'OCR'],
            reject: ['READY', 'PENDING', 'REVIEW', 'OCR', 'MISMATCH', 'DUPLICATE'],
            settle: ['READY', 'PENDING', 'SHORT'],
            short: ['READY', 'PENDING'],
            recover: ['SHORT'],
            edit_thb: ['REVIEW', 'OCR', 'MISMATCH', 'READY', 'PENDING'],
            edit_amt: ['READY', 'PENDING', 'SETTLED', 'SHORT', 'REVIEW', 'OCR', 'MISMATCH'],
            receipt: ['SETTLED'],
          };
          const cbAllowed = CB_ALLOWED_FROM[act];
          if (cbAllowed && !cbAllowed.includes(tx.status)) {
            await answerCallbackQuery(CFG, cb.id, `ℹ️ ${tx.id} อยู่สถานะ ${tx.status} แล้ว — ดำเนินการซ้ำไม่ได้`, true);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-stale', status: tx.status });
          }
          if (cbActor) tx.operator = cbActor;

          if (act === 'receipt') {
            void answerCallbackQuery(CFG, cb.id, `🧾 กำลังสร้างใบเสร็จ ${tx.id} สำหรับลูกค้า...`);
            const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
            const rawAcct = tx.account && tx.account !== '-' ? tx.account : activePin?.account || '';
            const maskedAccount = maskBankAccount(rawAcct);
            const txHashMatch = String(tx.notes || '').match(/([a-fA-F0-9]{10,64})/);
            const logoCandidate = path.join(__dirname, '..', 'assets', 'animations', 'ce_bot_thumbsup.jpg');
            const receiptPng = await renderCustomerReceiptPng({
              receiptNo: tx.id,
              thbAmount: Number(tx.thb || 0),
              usdtAmount: Number(tx.usdtSent || tx.usdtExpected || 0),
              rate: Number(tx.rate || room.rate || state.rate || 34),
              bankCode: String(tx.bank || activePin?.code || 'BANK'),
              maskedAccount,
              network: ['TRC20', 'BEP20', 'ERC20'].includes(String(tx.bank || '').toUpperCase())
                ? String(tx.bank).toUpperCase()
                : 'TRC20',
              txHash: tx.txHash || (txHashMatch ? txHashMatch[1] : undefined),
              timestamp: `${tx.slipDate || formatThaiSlipDateTime()} น.`,
              logoPath: fs.existsSync(logoCandidate) ? logoCandidate : undefined,
            });
            const customerCaption = [
              `◈ <b>CE VAULT · ใบเสร็จโอนเหรียญสำเร็จ</b>`,
              `<blockquote>🆔 เลขที่ใบเสร็จ: <code>${escapeHtml(tx.id)}</code>\n💎 ยอดโอนสำเร็จ: <code>${fmtNum(tx.usdtSent || tx.usdtExpected)}</code> <b>USDT</b>\n💵 ยอดเงินบาท: <b>${fmtNum(tx.thb, 0)} THB</b> <i>(เรท ${fmtNum(tx.rate)})</i></blockquote>`,
              `<i>↗ แตะ Forward เพื่อส่งใบเสร็จนี้ให้ลูกค้าได้ทันที</i>`,
            ].join('\n');
            const sent = await sendTelegramPhoto(CFG, {
              photoBuffer: receiptPng,
              filename: `receipt-${tx.id.replace(/[^a-zA-Z0-9_-]/g, '')}.png`,
              caption: customerCaption,
              event: 'tx-customer-receipt',
              overrideChatId: cbChatId,
            });
            return sendJson(res, 200, {
              ok: true,
              handled: 'cb-tx-receipt',
              txId: tx.id,
              sent: Boolean(sent?.ok),
            });
          }

          if (act === 'edit_amt') {
            void answerCallbackQuery(CFG, cb.id, `✏️ พิมพ์ยอดใหม่ของ ${tx.id}`);
            const promptText = `◈ <b>CE VAULT · แก้ยอด ${escapeHtml(tx.id)}</b>\n<blockquote>ปัจจุบัน: <b>${fmtNum(tx.thb, 0)} THB</b> · ส่งแล้ว <b>${fmtNum(tx.usdtSent || 0)} USDT</b></blockquote>\nReply ข้อความนี้ด้วย:\n• <code>18000</code> = แก้ THB (USDT คำนวณ ÷ เรทห้อง)\n• <code>18000 500</code> = แก้ THB + USDT ที่ส่งแล้ว\n• <code>u500</code> = แก้เฉพาะ USDT ที่ส่งแล้ว`;
            const promptSent = await sendTelegramPayload(CFG, { text: promptText, parse_mode: 'HTML' }, {
              event: 'tx-edit-amt-prompt',
              overrideChatId: cbChatId,
              replyMarkup: { force_reply: true, selective: true, input_field_placeholder: '18000 500' },
            });
            if (promptSent?.messageId) {
              const nowMs = Date.now();
              for (const [k, v] of pendingAmtEdits.entries()) {
                if (nowMs - (v?.createdAt || 0) > 30 * 60 * 1000) pendingAmtEdits.delete(k);
              }
              pendingAmtEdits.set(`${cbChatId}:${promptSent.messageId}`, { txId: tx.id, cardMessageId: cbMsgId, createdAt: nowMs });
            }
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-edit-amt', promptMessageId: promptSent?.messageId || null });
          }

          if (act === 'edit_thb') {
            const prompt = buildEditThbPrompt(tx.id, tx.thb);
            void answerCallbackQuery(CFG, cb.id, `✏️ พิมพ์ยอด THB ใหม่สำหรับ ${tx.id}`);
            const promptSent = await sendTelegramPayload(
              CFG,
              { text: prompt.text, parse_mode: 'HTML' },
              {
                event: 'tx-edit-thb-prompt',
                overrideChatId: cbChatId,
                replyMarkup: prompt.reply_markup,
              }
            );
            if (promptSent?.messageId) {
              pendingThbEdits.set(`${cbChatId}:${promptSent.messageId}`, {
                txId: tx.id,
                targetChatId: cbChatId,
                cardMessageId: cbMsgId,
                rate: Number(tx.rate || room.rate || state.rate || 34),
                bank: tx.bank,
                account: tx.account,
                room: liveRoomLabelFor(cbChatId),
                slipTime: tx.slipDate || formatThaiSlipDateTime(),
                createdAt: Date.now(),
              });
            }
            return sendJson(res, 200, {
              ok: true,
              handled: 'cb-tx-edit-thb',
              promptMessageId: promptSent?.messageId || null,
            });
          }

          if (act === 'confirm') {
            const liveRate = getEffectiveRoomRate(state, tx.chatId || cbChatId);
            if (!tx.isOutgoingPayout && Number(tx.thb) > 0 && Number(tx.usdtSent || 0) <= 0.005 && liveRate > 0) {
              tx.rate = liveRate;
              tx.usdtExpected = Number((Number(tx.thb) / liveRate).toFixed(2));
            }
            tx.status = 'READY';
            tx.dateMismatch = false;
            tx.notes = 'ยืนยันสลิปผ่าน Telegram (READY)';
            reconcileRoomUsdtPool(cbChatId);
            saveState(state);
            const card =
              tx.status === 'SETTLED'
                ? CE_TEMPLATES.TX_SETTLED({
                    id: tx.id,
                    thb: tx.thb,
                    rate: tx.rate,
                    usdt: tx.usdtSent,
                    bank: tx.bank,
                    account: tx.account,
                    slip_time: tx.slipDate || formatThaiSlipDateTime(),
                  })
                : tx.status === 'SHORT'
                ? CE_TEMPLATES.TX_SHORT({
                    id: tx.id,
                    thb: tx.thb,
                    rate: tx.rate,
                    usdt_expected: tx.usdtExpected,
                    usdt_sent: tx.usdtSent,
                    usdt_short: Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2))),
                    bank: tx.bank,
                    account: tx.account,
                    slip_time: tx.slipDate || formatThaiSlipDateTime(),
                  })
                : CE_TEMPLATES.TX_READY({
                    id: tx.id,
                    thb: tx.thb,
                    rate: tx.rate,
                    usdt: tx.usdtExpected,
                    bank: tx.bank,
                    account: tx.account,
                    slip_time: tx.slipDate || formatThaiSlipDateTime(),
                  });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedCard = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `✅ ยืนยัน ${tx.id} เรียบร้อย (${tx.status})`);
            const stepForConfirm = tx.status === 'SETTLED' ? 'SETTLED' : tx.status === 'SHORT' ? 'WAIT' : 'IN';
            const edited =
              LIVE_BANNER_MODE !== 'off'
                ? await editGiantStepCard(stepForConfirm, tx, enrichedCard.text, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
                : await updateCardInPlace(cbChatId, cbMsgId, enrichedCard.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-confirm', status: tx.status, edited });
          }

          if (act === 'override') {
            const liveRate = getEffectiveRoomRate(state, tx.chatId || cbChatId);
            if (!tx.isOutgoingPayout && Number(tx.thb) > 0 && Number(tx.usdtSent || 0) <= 0.005 && liveRate > 0) {
              tx.rate = liveRate;
              tx.usdtExpected = Number((Number(tx.thb) / liveRate).toFixed(2));
            }
            tx.status = 'READY';
            tx.dateMismatch = false;
            tx.overrideReason = 'ยืนยันโดยเจ้าหน้าที่ผ่าน Telegram';
            tx.notes = `อนุมัติพิเศษ (Override): ${tx.overrideReason}`;
            reconcileRoomUsdtPool(cbChatId);
            saveState(state);
            const card = CE_TEMPLATES.OVERRIDE_SUCCESS({
              room: liveRoomLabelFor(cbChatId),
              thb: tx.thb,
              rate: tx.rate,
              usdt: tx.usdtExpected,
              operator: cbActor,
              time: nowHHMM(),
              reason: tx.overrideReason,
            });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedCard = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `⚡ อนุมัติพิเศษ ${tx.id} สำเร็จ (${tx.status})`);
            const stepForOverride = tx.status === 'SETTLED' ? 'SETTLED' : tx.status === 'SHORT' ? 'WAIT' : 'IN';
            const edited =
              LIVE_BANNER_MODE !== 'off'
                ? await editGiantStepCard(stepForOverride, tx, enrichedCard.text, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
                : await updateCardInPlace(cbChatId, cbMsgId, enrichedCard.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-override', status: tx.status, edited });
          }

          if (act === 'queue') {
            tx.status = 'PENDING';
            tx.notes = 'เข้าคิวรอโอน USDT (PENDING)';
            saveState(state);
            const card = CE_TEMPLATES.TX_QUEUED({
              id: tx.id,
              thb: tx.thb,
              rate: tx.rate,
              usdt: tx.usdtExpected,
              usdt_sent: tx.usdtSent,
              usdt_outstanding: Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2))),
              bank: tx.bank,
              account: tx.account,
              slip_time: tx.slipDate || formatThaiSlipDateTime(),
            });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedCard = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `⏳ ${tx.id} อยู่ในคิวรอโอน USDT`);
            const edited =
              LIVE_BANNER_MODE !== 'off'
                ? await editGiantStepCard('WAIT', tx, enrichedCard.text, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
                : await updateCardInPlace(cbChatId, cbMsgId, enrichedCard.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-queue', edited });
          }

          if (act === 'settle') {
            const remain = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
            tx.usdtSent = tx.usdtExpected;
            tx.status = 'SETTLED';
            tx.settledAtMs = Date.now();
            tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
            stalledMonitor.clearAlert(tx.id);
          stalledEscalator.clear(tx.id);
            if (remain > 0 || !(tx.settlements && tx.settlements.length)) {
              tx.settlements = [
                ...(tx.settlements || []),
                { id: `SE-00${(tx.settlements?.length || 0) + 1}`, usdt: remain || tx.usdtExpected, time: nowHHMM() },
              ];
            }
            tx.notes = 'โอนเหรียญครบสมบูรณ์ (SETTLED)';
            saveState(state);
            const card = CE_TEMPLATES.TX_SETTLED({
              id: tx.id,
              thb: tx.thb,
              rate: tx.rate,
              usdt: tx.usdtSent,
              bank: tx.bank,
              account: tx.account,
              slip_time: tx.slipDate || formatThaiSlipDateTime(),
            });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedSettleCb = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `🎉 ปิดยอด ${tx.id} ครบสมบูรณ์!`);
            const edited = LIVE_BANNER_MODE !== 'off'
              ? await editLiveBannerCard(liveTxData('TX_SETTLED', tx, liveRoomLabelFor(cbChatId), cbChatId), enrichedSettleCb.text, {
                  chatId: cbChatId,
                  messageId: cbMsgId,
                  replyMarkup: kb,
                })
              : await updateCardInPlace(cbChatId, cbMsgId, enrichedSettleCb.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-settle', edited });
          }

          if (act === 'short') {
            if (customShortSent !== null && customShortSent < tx.usdtExpected) {
              tx.usdtSent = Number(customShortSent.toFixed(2));
            }
            tx.status = 'SHORT';
            const shortDiff = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
            tx.notes = `โอนยังไม่ครบ (SHORT) ▼ ${shortDiff.toFixed(2)} USDT — รอโอนชดเชย`;
            saveState(state);
            const card = CE_TEMPLATES.TX_SHORT({
              id: tx.id,
              thb: tx.thb,
              rate: tx.rate,
              usdt_expected: tx.usdtExpected,
              usdt_sent: tx.usdtSent,
              usdt_short: shortDiff,
              bank: tx.bank,
              account: tx.account,
              slip_time: tx.slipDate || formatThaiSlipDateTime(),
            });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedCard = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `⚠️ บันทึกสถานะโอนขาด -${shortDiff.toFixed(2)} USDT`);
            const edited =
              LIVE_BANNER_MODE !== 'off'
                ? await editGiantStepCard('WAIT', tx, enrichedCard.text, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
                : await updateCardInPlace(cbChatId, cbMsgId, enrichedCard.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-short', shortDiff, edited });
          }

          if (act === 'recover') {
            const diff = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
            tx.usdtSent = tx.usdtExpected;
            tx.status = 'SETTLED';
            tx.settledAtMs = Date.now();
            tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
            stalledMonitor.clearAlert(tx.id);
          stalledEscalator.clear(tx.id);
            if (diff > 0) {
              tx.settlements = [
                ...(tx.settlements || []),
                { id: `SE-00${(tx.settlements?.length || 0) + 1}`, usdt: diff, time: nowHHMM() },
              ];
            }
            tx.notes = 'โอนชดเชยยอดขาดครบสมบูรณ์ (SETTLED)';
            saveState(state);
            const card = CE_TEMPLATES.TX_SHORT_RESOLVED({
              id: tx.id,
              usdt_sent: tx.usdtSent,
              usdt_expected: tx.usdtExpected,
            });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedRecCb = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `💎 โอนชดเชย ${tx.id} ครบแล้ว!`);
            const edited = LIVE_BANNER_MODE !== 'off'
              ? await editLiveBannerCard(liveTxData('TX_SETTLED', tx, liveRoomLabelFor(cbChatId), cbChatId), enrichedRecCb.text, {
                  chatId: cbChatId,
                  messageId: cbMsgId,
                  replyMarkup: kb,
                })
              : await updateCardInPlace(cbChatId, cbMsgId, enrichedRecCb.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-recover', edited });
          }

          if (act === 'reject') {
            if (tx.status === 'PENDING' && tx.usdtSent > 0) {
              await answerCallbackQuery(
                CFG,
                cb.id,
                `⚠️ ปฏิเสธไม่ได้: รายการนี้ส่ง USDT ไปแล้ว ${tx.usdtSent} USDT`,
                true
              );
              return sendJson(res, 200, { ok: true, handled: 'cb-tx-reject-blocked' });
            }
            tx.status = 'REJECTED';
            tx.notes = 'ปฏิเสธสลิปผ่าน Telegram';
            saveState(state);
            const card = CE_TEMPLATES.TX_REJECTED({
              id: tx.id,
              thb: tx.thb,
              reason: 'ปฏิเสธสลิปผ่าน Telegram',
            });
            const kb = keyboardForStatus(tx.status, tx.id);
            const enrichedCard = withDailyTotalsCard(card, cbChatId);
            void answerCallbackQuery(CFG, cb.id, `🚫 ปฏิเสธ ${tx.id} แล้ว`);
            const edited =
              LIVE_BANNER_MODE !== 'off'
                ? await editGiantStepCard('ALERT', tx, enrichedCard.text, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
                : await updateCardInPlace(cbChatId, cbMsgId, enrichedCard.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-tx-reject', edited });
          }
        }

        // 0c. Rate Refresh / Rate Auto: rate:refresh | rate:auto
        if (data === 'rate:auto' || data === 'rate:refresh') {
          await refreshMarket();
          if (data === 'rate:auto') {
            room.rateMode = 'auto';
            if (market.rate) room.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
            if (isMainOpsCb) {
              state.rateMode = 'auto';
              state.rate = room.rate;
            }
            saveState(state);
          } else if (room.rateMode === 'auto' && market.rate) {
            room.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
            if (isMainOpsCb) state.rate = room.rate;
            saveState(state);
          }

          const mkt = market.rate ?? state.marketRate;
          const kb = rateAndSummaryKeyboard();
          let updatedCaption;
          let liveData = null;

          if (origCaption.includes('บัญชีรับเงินวันนี้')) {
            const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
            const pinMeta = findBankMeta(activePin?.code);
            updatedCaption = formatPinCard({
              code: activePin?.code || 'BANK',
              thaiBank: pinMeta?.thai,
              account: activePin?.account || '-',
              holder: activePin?.holder || '-',
              limitThb: room.limitThb || state.limitThb,
              rate: room.rate,
              notice: CFG.customBotNotice || undefined,
            }).text;
          } else if (
            origCaption.includes('สรุปรอบงาน') ||
            origCaption.includes('CE VAULT · รอบ') ||
            origCaption.includes('ยอดวันนี้') ||
            origCaption.includes('สรุปยอดรอบ')
          ) {
            const summaryPayload = buildRoomSummaryPayload(state, cbChatId, 'summary');
            updatedCaption = summaryPayload.text;
            liveData = summaryPayload.liveBanner || null;
          } else {
            const rVal = Number(room.rate || 34);
            const u10k = rVal > 0 ? fmtNum(10000 / rVal) : '0.00';
            const u100k = rVal > 0 ? fmtNum(100000 / rVal) : '0.00';
            const roomTag = liveRoomTag(liveRoomLabelFor(cbChatId));
            liveData = {
              kind: 'LIVE_RATE',
              room: roomTag,
              rate: rVal,
              marketRate: Number(mkt) || undefined,
            };
            updatedCaption = [
              data === 'rate:auto'
                ? `◈ <b>CE VAULT · เรทออโต้ประจำห้อง</b> · <code>${escapeHtml(roomTag)}</code>`
                : `◈ <b>CE VAULT · เรทแลกเปลี่ยนสด</b> · <code>${escapeHtml(roomTag)}</code>`,
              `<blockquote>💱 เรทห้องนี้: <code>${fmtNum(room.rate)}</code> <b>THB/USDT</b> <i>(${room.rateMode === 'auto' ? 'AUTO' : 'VIP FIXED'})</i>\n📈 อ้างอิง Binance TH: <b>${fmtNum(mkt)} THB/USDT</b>\n💵 10,000 THB ≈ <code>${u10k}</code> <b>USDT</b>\n💎 100,000 THB ≈ <code>${u100k}</code> <b>USDT</b></blockquote>`,
              ...(CFG.customBotNotice ? [`<blockquote>📢 <b>${escapeHtml(CFG.customBotNotice)}</b></blockquote>`] : []),
              `🕐 อัปเดต ${nowHHMM()} น. · <i>พิมพ์ <code>/calc 50000</code> ออกใบเสนอราคาด่วน</i>`,
            ].join('\n');
          }

          void answerCallbackQuery(
            CFG,
            cb.id,
            data === 'rate:auto'
              ? `🤖 ตั้งเรทออโต้ ${fmtNum(room.rate)} THB/USDT`
              : `🔄 เรทสด ${fmtNum(room.rate)} THB/USDT`
          );
          const isMediaCard = Boolean(cb.message?.animation || cb.message?.photo || cb.message?.video || cb.message?.document);
          const edited =
            liveData && isMediaCard && LIVE_BANNER_MODE !== 'off'
              ? await editLiveBannerCard(liveData, updatedCaption, { chatId: cbChatId, messageId: cbMsgId, replyMarkup: kb })
              : await updateCardInPlace(cbChatId, cbMsgId, updatedCaption, kb);
          return sendJson(res, 200, { ok: true, handled: `cb-${data}`, rate: room.rate, edited });
        }

        // 0d. Summary Show: summary:show (and legacy status:refresh)
        if (data === 'summary:show' || data === 'status:refresh') {
          void answerCallbackQuery(CFG, cb.id, `📊 สรุปยอดล่าสุดรอบ ${state.cycle}`);
          await ensureMarketReady();
          const isAlreadySummaryCard =
            origCaption.includes('สรุปรอบงาน') ||
            origCaption.includes('CE VAULT · รอบ') ||
            origCaption.includes('ยอดวันนี้') ||
            origCaption.includes('สรุปยอดรอบ');
          if (isAlreadySummaryCard) {
            const summaryPayload = buildRoomSummaryPayload(state, cbChatId, 'summary');
            const kb = rateAndSummaryKeyboard();
            const isMediaCard = Boolean(cb.message?.animation || cb.message?.photo || cb.message?.video || cb.message?.document);
            const edited =
              summaryPayload.liveBanner && isMediaCard && LIVE_BANNER_MODE !== 'off'
                ? await editLiveBannerCard(summaryPayload.liveBanner, summaryPayload.text, {
                    chatId: cbChatId,
                    messageId: cbMsgId,
                    replyMarkup: kb,
                  })
                : await updateCardInPlace(cbChatId, cbMsgId, summaryPayload.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-summary-edited', edited });
          }
          const sent = await sendRoomBanner(state, cbChatId, 'cb-summary-show', cbActor, 'summary');
          return sendJson(res, 200, { ok: true, handled: 'cb-summary-sent', sent });
        }

        // 0e. Pin Show: pin:show
        if (data === 'pin:show') {
          const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
          if (!activePin?.account) {
            void answerCallbackQuery(CFG, cb.id, '⚠️ ห้องนี้ยังไม่ได้ตั้งบัญชีรับเงิน', true);
            const sent = await sendTelegramPayload(
              CFG,
              {
                media: 'alert.mp4',
                parse_mode: 'HTML',
                text: [
                  `◈ <b>CE VAULT · ยังไม่ได้ตั้งบัญชีรับเงิน</b>`,
                  `<blockquote>แอดมินตั้งบัญชีปักหมุดได้ทันที:\n<code>/pin ชื่อ-สกุล เลขบัญชี ธนาคาร วงเงิน</code></blockquote>`,
                ].join('\n'),
              },
              {
                event: 'cb-pin-empty',
                overrideChatId: cbChatId,
                replyMarkup: rateAndSummaryKeyboard(),
              }
            );
            return sendJson(res, 200, { ok: true, handled: 'cb-pin-empty', sent });
          }

          void answerCallbackQuery(CFG, cb.id, `📌 บัญชีรับเงินปัจจุบัน (${activePin.code})`);
          if (origCaption.includes('บัญชีรับเงินวันนี้')) {
            const pinMeta = findBankMeta(activePin.code);
            const pinPayload = formatPinCard({
              code: activePin.code,
              thaiBank: pinMeta?.thai,
              account: activePin.account,
              holder: activePin.holder,
              limitThb: room.limitThb || state.limitThb,
              rate: room.rate,
              notice: CFG.customBotNotice || undefined,
            });
            const kb = rateAndSummaryKeyboard();
            const edited = await updateCardInPlace(cbChatId, cbMsgId, pinPayload.text, kb);
            return sendJson(res, 200, { ok: true, handled: 'cb-pin-edited', edited });
          }

          const pinMeta = findBankMeta(activePin.code);
          const { telegram: sent } = await sendAndPinAccountCard({
            code: activePin.code,
            thaiBank: pinMeta?.thai,
            account: activePin.account,
            holder: activePin.holder,
            limitThb: room.limitThb || state.limitThb,
            rate: room.rate,
            chatId: cbChatId,
            shouldPin: false,
            replyMarkup: rateAndSummaryKeyboard(),
            event: 'cb-pin-show',
          });
          return sendJson(res, 200, { ok: true, handled: 'cb-pin-show', sent });
        }

        await answerCallbackQuery(CFG, cb.id, '✅ รับคำสั่งเรียบร้อย');
        return sendJson(res, 200, { ok: true, handled: 'callback-ack', data });
      }

      const msg =
        update?.message ||
        update?.channel_post ||
        (update?.edited_message?.text ? update.edited_message : null);
      const chatId = msg?.chat?.id ? String(msg.chat.id) : null;
      if (!chatId) return sendJson(res, 200, { ok: true, handled: 'ignored' });
      const room = getRoom(state, chatId);
      if (!room.hasExplicitPin) await restoreRoomPinFromTelegram(chatId);
      room.title = msg?.chat?.title || msg?.chat?.first_name || room.title || chatId;
      const isMainOpsChat = String(chatId) === String(CFG.integrations.telegram.chatId);

      const QUICK_KB = rateAndSummaryKeyboard();

      const sendReply = (text, event, replyMarkup) =>
        sendTelegramDetailed(CFG, text, { event, overrideChatId: chatId, replyMarkup: replyMarkup ?? QUICK_KB });
      const sendCard = (payload, event, extra = {}) =>
        sendTelegramPayload(CFG, payload, {
          event,
          overrideChatId: chatId,
          replyMarkup: extra.replyMarkup ?? QUICK_KB,
          effectId: extra.effectId,
          semantic:
            extra.semantic ??
            (payload.media === 'settled.mp4'
              ? 'settled'
              : String(payload.media || '').startsWith('pin')
              ? 'pin'
              : 'none'),
        });

      // 0. Auto Welcome Banner when new members or the bot join a VIP Vault group
      if (Array.isArray(msg?.new_chat_members) && msg.new_chat_members.length > 0) {
        const names = msg.new_chat_members
          .filter((m) => !m.is_bot || m.username === CFG.botInfo?.username)
          .map((m) => [m.first_name, m.last_name].filter(Boolean).join(' ') || m.username || 'สมาชิก VIP')
          .slice(0, 4);
        if (names.length > 0) {
          const roomLabel = liveRoomLabelFor(chatId);
          const roomTag = liveRoomTag(roomLabel);
          const welcomeText = [
            `◈ <b>CE VAULT · ยินดีต้อนรับ</b> · <code>${escapeHtml(roomTag)}</code>`,
            `สวัสดีคุณ <b>${escapeHtml(names.join(', '))}</b> · โต๊ะแลกเปลี่ยน THB ⇄ USDT อัตโนมัติ`,
            `<blockquote>📌 <code>/pin</code> — ดูบัญชีรับเงินปัจจุบัน\n💱 <code>/rate</code> — เช็กเรทสดอ้างอิงตลาด\n🧮 <code>/calc 50000</code> — คำนวณยอด & ใบเสนอราคา\n👑 <code>/register</code> — สมัครสมาชิก VIP & ผูกบัญชี</blockquote>`,
            `<i>โอนเงินแล้วส่งรูปสลิปในแชทนี้ บอทสแกนยอดและคำนวณเหรียญให้อัตโนมัติทันทีครับ</i>`,
            ...(CFG.customBotNotice ? [`<blockquote>📢 <b>${escapeHtml(CFG.customBotNotice)}</b></blockquote>`] : []),
          ].join('\n');
          const sent = await sendCard(
            { media: 'pin.mp4', parse_mode: 'HTML', text: welcomeText },
            'webhook-welcome-member',
            { semantic: 'settled', replyMarkup: welcomeKeyboard(undefined, roomLabel) }
          );
          return sendJson(res, 200, { ok: true, handled: 'welcome-member', sent });
        }
      }

      const chatType = String(msg?.chat?.type || '');
      let cachedMsgAdmin = null;
      const isMsgAdmin = async () => {
        if (cachedMsgAdmin !== null) return cachedMsgAdmin;
        const r = await checkTelegramAdminAccess({
          token: CFG.integrations.telegram.token,
          chatId,
          chatType,
          mainOpsChatId: CFG.integrations.telegram.chatId,
          whitelist: CFG.adminWhitelist || [],
          fromUser: msg?.from,
          senderChat: msg?.sender_chat,
        });
        cachedMsgAdmin = Boolean(r.allowed);
        return cachedMsgAdmin;
      };

      // 1. Auto-format & re-pin when an admin pins a raw bank message OR sync when an admin re-pins an existing CE Vault PIN card
      const pinnedRaw = msg?.pinned_message?.text || msg?.pinned_message?.caption || '';
      const isStandardPinCard =
        pinnedRaw.includes('บัญชีรับเงินวันนี้') ||
        pinnedRaw.includes('RECEIVING ACCOUNT') ||
        pinnedRaw.includes('ข้อมูลบัญชีรับเงิน');
      const isBotSelfPin = Boolean(msg?.from?.is_bot && Number(msg?.from?.id) !== 1087968824);

      if (pinnedRaw && isStandardPinCard && !isBotSelfPin && (await isMsgAdmin())) {
        const restored = parsePinnedCardForRestore(pinnedRaw, room.limitThb || state.limitThb);
        if (restored && restored.account) {
          const syncedPin = {
            code: restored.code,
            name: restored.name,
            account: restored.account,
            holder: restored.holder,
            updatedAt: `${nowHHMM()} น.`,
          };
          room.pinnedBank = syncedPin;
          room.hasExplicitPin = true;
          room.limitThb = restored.limitThb;
          if (msg.pinned_message.message_id) {
            room.pinnedCardMessageId = msg.pinned_message.message_id;
          }
          if (isMainOpsChat || !state.pinnedBank?.account) {
            state.pinnedBank = { ...syncedPin };
            state.limitThb = restored.limitThb;
          }
          const idx = state.banks.findIndex(
            (b) => String(b.code).toUpperCase() === restored.code.toUpperCase() && b.account === restored.account
          );
          if (idx >= 0) state.banks[idx] = { code: restored.code, name: restored.name, account: restored.account, holder: restored.holder };
          else state.banks.unshift({ code: restored.code, name: restored.name, account: restored.account, holder: restored.holder });
          saveState(state);
          return sendJson(res, 200, { ok: true, handled: 'smart-pin-repinned-sync', restored });
        }
      }

      if (pinnedRaw && !isStandardPinCard && (await isMsgAdmin())) {
        const parsed = parseSmartPinText(pinnedRaw, room.limitThb || state.limitThb);
        if (parsed) {
          const newPin = {
            code: parsed.code,
            name: parsed.name,
            account: parsed.account,
            holder: parsed.holder,
            updatedAt: `${nowHHMM()} น.`,
          };
          room.pinnedBank = newPin;
          room.hasExplicitPin = true;
          room.limitThb = parsed.limitThb;
          if (isMainOpsChat || !state.pinnedBank?.account) {
            state.pinnedBank = { ...newPin };
            state.limitThb = parsed.limitThb;
          }
          const idx = state.banks.findIndex((b) => String(b.code).toUpperCase() === parsed.code.toUpperCase() && b.account === parsed.account);
          if (idx >= 0) state.banks[idx] = { code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder };
          else state.banks.unshift({ code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder });
          saveState(state);

          const { telegram: sent, pinResult: pinRes } = await sendAndPinAccountCard({
            code: parsed.code,
            thaiBank: parsed.thaiBank,
            account: parsed.account,
            holder: parsed.holder,
            limitThb: parsed.limitThb,
            rate: getEffectiveRoomRate(state, chatId),
            chatId,
            shouldPin: true,
            replyMarkup: QUICK_KB,
            event: 'webhook-smart-pin',
          });
          return sendJson(res, 200, { ok: true, handled: 'smart-pin', parsed, sent, pinned: Boolean(pinRes?.ok) });
        }
      }

      // 1b. Auto-OCR slip photo OR uncompressed image document sent in Telegram (◈ CE VISION · Instant Pre-OCR)
      const tgToken = CFG.integrations.telegram.token;
      const docImgFileId =
        msg?.document?.file_id && /^image\//i.test(String(msg?.document?.mime_type || ''))
          ? msg.document.file_id
          : null;
      const photoFileId =
        Array.isArray(msg?.photo) && msg.photo.length > 0
          ? msg.photo[msg.photo.length - 1].file_id
          : docImgFileId;
      if (photoFileId && tgToken) {
        // แสดงสถานะกำลังอัปโหลดและเริ่มดึงรูป + อ่าน QR/OCR ทันทีตั้งแต่วินาทีที่ 0 (ไม่รอรอบรวมสลิป!)
        void sendSmoothChatAction({
          token: tgToken,
          chatId,
          action: LIVE_BANNER_MODE === 'mp4' ? 'upload_video' : 'upload_photo',
        });
        const preFetched = preDownloadAndOcrSlip(photoFileId);
        const senderIsAdmin = await isMsgAdmin();
        const batchWaitMs = msg?.media_group_id ? SLIP_ALBUM_WINDOW_MS : SLIP_BATCH_WINDOW_MS;
        slipCollector.push(
          chatId,
          {
            fileId: photoFileId,
            operator: msg?.from?.first_name || msg?.from?.username || room.title || '',
            isSenderAdmin: senderIsAdmin,
            preFetched,
          },
          batchWaitMs
        );
        return sendJson(res, 200, { ok: true, handled: 'slip-batched' });
      }

      // 1b. Handle ForceReply for 1-Tap Quick Fix (tx:edit_thb:<id>) — Admin only
      const rawText = String(msg?.text || '').trim();
      const replyToId = msg?.reply_to_message?.message_id;
      const editKey = replyToId ? `${chatId}:${replyToId}` : null;
      const editSession = editKey ? pendingThbEdits.get(editKey) : null;
      if (editSession && rawText && !rawText.startsWith('/') && (await isMsgAdmin())) {
        const applied = applyEditedThbReply(rawText, editSession);
        if (!applied.ok) {
          await sendTelegramPayload(
            CFG,
            { text: applied.errorMessage || '⚠️ ยอดไม่ถูกต้อง', parse_mode: 'HTML' },
            { event: 'tx-edit-thb-invalid', overrideChatId: chatId }
          );
          return sendJson(res, 200, { ok: true, handled: 'tx-edit-thb-invalid' });
        }
        pendingThbEdits.delete(editKey);
        const tx = state.transactions.find((t) => t.id === editSession.txId);
        if (tx) {
          tx.thb = applied.newThb;
          tx.usdtExpected = applied.newUsdt;
          tx.status = 'READY';
          tx.dateMismatch = false;
          tx.notes = `แก้ยอดเป็น ฿${fmtNum(applied.newThb, 0)} (READY) · โดย ${msg?.from?.first_name || 'Admin'}`;
          saveState(state);
        }
        const enrichedEditedCard = withDailyTotalsCard(applied.updatedCard, editSession.targetChatId);
        const edited =
          LIVE_BANNER_MODE !== 'off' && tx
            ? await editLiveBannerCard(liveTxData('OCR_RESULT', tx, liveRoomLabelFor(chatId), editSession.targetChatId), enrichedEditedCard.text, {
                chatId: editSession.targetChatId,
                messageId: editSession.cardMessageId,
                replyMarkup: applied.updatedKeyboard,
              })
            : await editTelegramMedia(CFG, {
                chatId: editSession.targetChatId,
                messageId: editSession.cardMessageId,
                media: enrichedEditedCard.media || 'in.mp4',
                caption: enrichedEditedCard.text,
                replyMarkup: applied.updatedKeyboard,
              });
        return sendJson(res, 200, {
          ok: true,
          handled: 'tx-edit-thb-applied',
          txId: editSession.txId,
          newThb: applied.newThb,
          newUsdt: applied.newUsdt,
          edited: Boolean(edited?.ok),
        });
      }

      // 1b-2. ForceReply แก้ยอด (tx:edit_amt) — แอดมินเท่านั้น
      const amtSession = editKey ? pendingAmtEdits.get(editKey) : null;
      if (amtSession && rawText && !rawText.startsWith('/') && (await isMsgAdmin())) {
        const um = rawText.replace(/,/g, '').match(/^\s*u\s*(\d+(?:\.\d+)?)\s*$/i);
        const nums = rawText.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?))?\s*$/);
        const tx = state.transactions.find((t) => t.id === amtSession.txId);
        if (!tx || (!um && !nums)) {
          await sendTelegramPayload(CFG, { text: '⚠️ รูปแบบไม่ถูกต้อง ลอง <code>18000</code> / <code>18000 500</code> / <code>u500</code>', parse_mode: 'HTML' }, { event: 'tx-edit-amt-invalid', overrideChatId: chatId });
          return sendJson(res, 200, { ok: true, handled: 'tx-edit-amt-invalid' });
        }
        const actor = msg?.from?.first_name || 'Admin';
        const r = um
          ? applyTxAmountEdit(tx, { usdtSent: um[1], actor })
          : applyTxAmountEdit(tx, { thb: nums[1], usdtSent: nums[2], actor });
        if (!r.ok) {
          await sendTelegramPayload(CFG, { text: `⚠️ ${escapeHtml(r.message)}`, parse_mode: 'HTML' }, { event: 'tx-edit-amt-invalid', overrideChatId: chatId });
          return sendJson(res, 200, { ok: true, handled: 'tx-edit-amt-invalid' });
        }
        pendingAmtEdits.delete(editKey);
        void syncBillCardInChat(tx);
        const t = getRoomDailyTotals(chatId);
        await sendTelegramPayload(CFG, {
          text: `◈ <b>CE VAULT · แก้ยอดสำเร็จ</b> · <code>${escapeHtml(tx.id)}</code>\n<blockquote>💵 <b>${fmtNum(tx.thb, 0)} THB</b> ÷ ${fmtNum(tx.rate)} = <b>${fmtNum(tx.usdtExpected)} USDT</b>\n💎 ส่งแล้ว: <b>${fmtNum(tx.usdtSent || 0)} USDT</b> · สถานะ <b>${escapeHtml(tx.status)}</b>\n📊 ยอดห้อง: รับ ${fmtNum(t.todayInThb, 0)} THB · ค้าง ${fmtNum(t.todayNetPendingUsdt)} USDT</blockquote>`,
          parse_mode: 'HTML',
        }, { event: 'tx-edit-amt-applied', overrideChatId: chatId });
        return sendJson(res, 200, { ok: true, handled: 'tx-edit-amt-applied', txId: tx.id, thb: tx.thb, usdtExpected: tx.usdtExpected, usdtSent: tx.usdtSent, status: tx.status });
      }

      // 1c. Quick +/- THB & USDT & =rate commands (เฉพาะแอดมินประจำห้องเท่านั้น)
      if (!msg?.from?.is_bot && rawText) {
        const quickParsed = parseQuickCommand(rawText);
        if (quickParsed && (await isMsgAdmin())) {
          const roomRate = Number(room.rate || state.rate || 34);
          const curRemaining = getRoomRemainingUsdt(chatId);
          const equivalentAmount =
            quickParsed.currency === 'USDT'
              ? Number((quickParsed.amount * roomRate).toFixed(0))
              : quickParsed.currency === 'THB'
              ? Number((quickParsed.amount / roomRate).toFixed(2))
              : quickParsed.amount;
          const projectedRemainingUsdt =
            quickParsed.type === 'SET_RATE'
              ? undefined
              : quickParsed.type === 'ADJUST_USDT'
              ? Number((curRemaining + quickParsed.sign * quickParsed.amount).toFixed(2))
              : Number((curRemaining + quickParsed.sign * equivalentAmount).toFixed(2));
          const actionId = `Q${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 36).toString(36).toUpperCase()}`;
          const preview = {
            actionId,
            room: liveRoomLabelFor(chatId),
            rate: roomRate,
            operatorName: msg?.from?.first_name || msg?.from?.username || 'Operator',
            parsed: quickParsed,
            equivalentAmount,
            projectedRemainingUsdt,
          };
          for (const [k, v] of pendingQuickCommands.entries()) {
            if (Date.now() - v.createdAt > 15 * 60 * 1000) pendingQuickCommands.delete(k);
          }
          pendingQuickCommands.set(actionId, { preview, chatId, createdAt: Date.now() });
          const card = buildQuickAdjustConfirmCard(preview);
          let previewText = card.text;
          if (quickParsed.type === 'ADJUST_USDT' && quickParsed.sign < 0) {
            const recentSameOut = state.transactions.find(
              (t) =>
                t.status === 'SETTLED' &&
                (t.chatId ? String(t.chatId) === String(chatId) : isMainOpsChat) &&
                Date.now() - Number(t.settledAtMs || t.createdAtMs || 0) <= 3 * 60 * 1000 &&
                Math.abs(Number(t.usdtSent || 0) - quickParsed.amount) <= 0.01
            );
            if (recentSameOut) {
              previewText = previewText.replace(
                '◈ <i>CE VAULT · Automated OTC Desk</i>',
                `<blockquote>⚠️ <b>พบรายการโอนออก -${fmtNum(quickParsed.amount)} USDT (${escapeHtml(recentSameOut.id)}) เพิ่งบันทึกเมื่อสักครู่</b>\n<i>หากเป็นยอดเดียวกับสลิปที่เพิ่งส่ง กรุณากด <b>✕ ยกเลิก</b> เพื่อป้องกันการตัดยอดซ้ำ</i></blockquote>\n◈ <i>CE VAULT · Automated OTC Desk</i>`
              );
            }
          }
          const sent = await sendTelegramPayload(
            CFG,
            { text: previewText, parse_mode: 'HTML' },
            { event: 'quick-cmd-preview', overrideChatId: chatId, replyMarkup: card.reply_markup }
          );
          return sendJson(res, 200, { ok: true, handled: 'quick-cmd-preview', actionId, type: quickParsed.type, sent });
        }
      }

      // 1d. TRON (TRC20) TxID Auto-Settle: แอดมินวาง TxID หรือลิงก์ TronScan ในห้อง
      if (!msg?.from?.is_bot && rawText) {
        const tronHash = extractTronTxHash(rawText);
        if (tronHash && (await isMsgAdmin())) {
          const v = await verifyTronTrc20Transfer(tronHash);
          if (!v.ok || !v.amountUsdt) {
            await sendTelegramPayload(
              CFG,
              {
                text: `◈ <b>CE VAULT · ตรวจสอบ TxID ไม่สำเร็จ</b>\n<blockquote><code>${escapeHtml(tronHash.slice(0, 16))}…</code>\n${escapeHtml(v.error || 'ไม่พบข้อมูล')}</blockquote>`,
                parse_mode: 'HTML',
              },
              { event: 'tron-verify-fail', overrideChatId: chatId }
            );
            return sendJson(res, 200, { ok: true, handled: 'tron-verify-fail', txHash: tronHash });
          }

          const matchedCustChat = findRoomChatIdByCustomerWallet(v.toAddress) || chatId;
          const settleChatId = isMainOpsChat && matchedCustChat ? matchedCustChat : chatId;
          const settleRoom = getRoom(state, settleChatId);
          const isMainSettle = String(settleChatId) === String(CFG.integrations.telegram.chatId);
          const openBills = state.transactions.filter(
            (t) =>
              !t.isOutgoingPayout &&
              ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
              (t.chatId ? String(t.chatId) === String(settleChatId) : isMainSettle)
          );
          const exact = openBills.find((t) => Math.abs((t.usdtExpected - t.usdtSent) - v.amountUsdt) <= 0.005);
          const targets = exact ? [exact] : [...openBills].reverse();
          let left = v.amountUsdt;
          const settledList = [];
          const shortList = [];
          for (const tx of targets) {
            if (left <= 0.005) break;
            const need = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
            if (need <= 0.005) continue;
            const take = Number(Math.min(left, need).toFixed(2));
            tx.usdtSent = Number((tx.usdtSent + take).toFixed(2));
            tx.settlements = [...(tx.settlements || []), { id: `TRON-${tronHash.slice(0, 6)}`, usdt: take, time: nowHHMM() }];
            left = Number((left - take).toFixed(2));
            if (tx.usdtExpected - tx.usdtSent <= 0.005) {
              tx.usdtSent = tx.usdtExpected;
              tx.status = 'SETTLED';
              tx.settledAtMs = Date.now();
              tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
              stalledMonitor.clearAlert(tx.id);
              stalledEscalator.clear(tx.id);
              tx.notes = `Auto-Settle TRC20 (${tronHash.slice(0, 10)}…)`;
              settledList.push(tx);
            } else {
              tx.status = 'SHORT';
              const shortRem = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
              tx.notes = `โอนบางส่วน TRC20 (-${take} USDT) · ส่งขาดอีก ${fmtNum(shortRem)} USDT`;
              shortList.push(tx);
            }
          }
          if (left > 0.005) {
            const maxExisting = state.transactions.reduce((m, t) => {
              const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
              return n > m ? n : m;
            }, state.live ? 0 : 45);
            const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
            state.txSeq = nextNum;
            state.transactions.unshift({
              id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
              thb: 0,
              usdtExpected: 0,
              usdtSent: left,
              rate: Number(settleRoom.rate || state.rate || 34),
              chatId: settleChatId,
              roomTitle: settleRoom.title,
              operator: msg?.from?.first_name || 'ADMIN',
              bank: 'TRC20',
              account: `${tronHash.slice(0, 10)}…`,
              txHash: tronHash,
              sender: 'TRC20',
              time: nowHHMM(),
              createdAtMs: Date.now(),
              settledAtMs: Date.now(),
              slipDate: formatThaiSlipDateTime(),
              dateMismatch: false,
              status: 'SETTLED',
              isOutgoingPayout: true,
              confidence: 100,
              fingerprint: `TRON-OUT-${tronHash}`,
              settlements: [{ id: `TRON-${tronHash.slice(0, 6)}`, usdt: left, time: nowHHMM() }],
              notes: `Auto-Settle TRC20 ส่งเกินสะสม +${fmtNum(left)} USDT`,
            });
          }
          saveState(state);
          for (const b of [...settledList, ...shortList]) {
            void syncBillCardInChat(b);
          }

          const tronTotals = getRoomDailyTotals(settleChatId);
          const tronNet = tronTotals.todayNetPendingUsdt;
          const tronVerdict =
            tronNet > 0.005
              ? `🟠 แจ้งเตือนยอดสุทธิ: <b>ส่งขาดอีก ${fmtNum(tronNet)} USDT</b>`
              : tronNet < -0.005
              ? `🟣 แจ้งเตือนยอดสุทธิ: <b>ส่งเกินไป +${fmtNum(Math.abs(tronNet))} USDT</b>`
              : `✅ สถานะยอดสุทธิ: <b>ส่งครบพอดี (0 USDT)</b>`;
          const primaryTx = shortList[0] || settledList[0] || targets[0];
          const text = [
            `◈ <b>CE VAULT · ⚡ AUTO-SETTLE TRC20</b>`,
            `<blockquote>💎 ยอดโอนเหรียญจริง: <code>-${fmtNum(v.amountUsdt)}</code> <b>USDT</b>\n🔗 TxID: <code>${escapeHtml(tronHash.slice(0, 18))}…</code>\n${
              settledList.length > 0
                ? `✅ ปิดบิลครบ: <b>${settledList.map((t) => escapeHtml(t.id)).join(', ')}</b>\n`
                : ''
            }${
              shortList.length > 0
                ? `🟠 บิลที่ยังส่งขาด: <b>${shortList.map((t) => escapeHtml(t.id)).join(', ')}</b>\n`
                : ''
            }${tronVerdict}</blockquote>`,
            `◈ <i>CE VAULT · Automated OTC Desk</i>`,
          ].join('\n');

          const enrichedTronPayload = withDailyTotalsCard({ text, parse_mode: 'HTML' }, settleChatId);
          if (primaryTx && settledList.length > 0 && LIVE_BANNER_MODE !== 'off') {
            await sendLiveBannerCard(
              liveTxData('TX_SETTLED', primaryTx, liveRoomLabelFor(settleChatId), settleChatId),
              enrichedTronPayload,
              { chatId: settleChatId, replyMarkup: rateAndSummaryKeyboard(), event: 'tron-auto-settle', effectId: TG_EFFECTS.party }
            );
          } else {
            await sendTelegramPayload(
              CFG,
              { ...enrichedTronPayload, media: settledList.length > 0 ? 'settled.mp4' : 'in.mp4' },
              { event: 'tron-auto-settle', overrideChatId: settleChatId, replyMarkup: rateAndSummaryKeyboard() }
            );
          }
          return sendJson(res, 200, {
            ok: true,
            handled: 'tron-auto-settle',
            txHash: tronHash,
            amountUsdt: v.amountUsdt,
            settledIds: settledList.map((t) => t.id),
          });
        }
      }

      // 2. Parse slash commands (supports /cmd, /cmd@BotName, and multiline arguments)
      const cmdMatch = rawText.match(/^\/([a-zA-Z0-9_]+)(?:@([a-zA-Z0-9_]+))?(?:\s+([\s\S]*))?$/);
      if (cmdMatch && cmdMatch[2] && cmdMatch[2].toLowerCase() !== String(CFG.botInfo?.username || 'Razen_7xbot').toLowerCase()) {
        return sendJson(res, 200, { ok: true, handled: 'ignored-other-bot' });
      }
      if (!cmdMatch) return sendJson(res, 200, { ok: true, handled: 'ignored' });

      const cmd = cmdMatch[1].toLowerCase();
      const arg = (cmdMatch[3] || '').trim();

      if (cmd === 'pin') {
        const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
        if (!arg) {
          if (!activePin?.account) {
            const sent = await sendCard(
              {
                media: 'alert.mp4',
                parse_mode: 'HTML',
                text: [
                  `◈ <b>CE VAULT · ยังไม่ได้ตั้งบัญชีรับเงิน</b>`,
                  `<blockquote>พิมพ์ตั้งบัญชีปักหมุด:\n<code>/pin ชื่อ-สกุล เลขบัญชี ธนาคาร วงเงิน</code></blockquote>`,
                  `<i>เช่น /pin ศักดิ์ดา อุบลภาพ 3074087884 ไทยพาณิชย์ วงเงิน 500000</i>`,
                ].join('\n'),
              },
              'webhook-pin-show'
            );
            return sendJson(res, 200, { ok: true, handled: 'pin-empty', sent });
          }
          const pinMeta = findBankMeta(activePin.code);
          const { telegram: sent } = await sendAndPinAccountCard({
            code: activePin.code,
            thaiBank: pinMeta?.thai,
            account: activePin.account,
            holder: activePin.holder,
            limitThb: room.limitThb || state.limitThb,
            rate: room.rate,
            chatId,
            shouldPin: false,
            replyMarkup: QUICK_KB,
            event: 'webhook-pin-show',
          });
          return sendJson(res, 200, { ok: true, handled: 'pin-show', sent });
        }

        if (!(await isMsgAdmin())) {
          const sent = await sendReply(
            `🔒 <b>เฉพาะแอดมินประจำห้องเท่านั้นที่ตั้งบัญชี PIN ใหม่ได้</b>\n<i>พิมพ์ <code>/pin</code> เพื่อดูบัญชีรับเงินปัจจุบัน</i>`,
            'webhook-pin-denied'
          );
          return sendJson(res, 200, { ok: true, handled: 'pin-denied', sent });
        }

        const parsed = parseSmartPinText(arg, room.limitThb || state.limitThb);
        if (!parsed) {
          const sent = await sendCard(
            {
              media: 'alert.mp4',
              parse_mode: 'HTML',
              text: [
                `◈ <b>CE VAULT · อ่านข้อมูลบัญชีไม่สำเร็จ</b>`,
                `<blockquote>กรุณาระบุชื่อ เลขบัญชี และธนาคารให้ครบถ้วน</blockquote>`,
                `<i>เช่น /pin ศักดิ์ดา อุบลภาพ 3074087884 ไทยพาณิชย์ วงเงิน 500000</i>`,
              ].join('\n'),
            },
            'webhook-pin-error'
          );
          return sendJson(res, 200, { ok: true, handled: 'pin-parse-failed', sent });
        }
        const newPin = {
          code: parsed.code,
          name: parsed.name,
          account: parsed.account,
          holder: parsed.holder,
          updatedAt: `${nowHHMM()} น.`,
        };
        room.pinnedBank = newPin;
        room.hasExplicitPin = true;
        room.limitThb = parsed.limitThb;
        if (isMainOpsChat || !state.pinnedBank?.account) {
          state.pinnedBank = { ...newPin };
          state.limitThb = parsed.limitThb;
        }
        const idx = state.banks.findIndex((b) => String(b.code).toUpperCase() === parsed.code.toUpperCase() && b.account === parsed.account);
        if (idx >= 0) state.banks[idx] = { code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder };
        else state.banks.unshift({ code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder });
        saveState(state);

        const { telegram: sent, pinResult: pinRes } = await sendAndPinAccountCard({
          code: parsed.code,
          thaiBank: parsed.thaiBank,
          account: parsed.account,
          holder: parsed.holder,
          limitThb: parsed.limitThb,
          rate: room.rate,
          chatId,
          shouldPin: true,
          replyMarkup: QUICK_KB,
          event: 'webhook-smart-pin',
        });
        return sendJson(res, 200, { ok: true, handled: 'smart-pin', parsed, sent, pinned: Boolean(pinRes?.ok) });
      }

      if (cmd === 'rate' || cmd === 'price') {
        await ensureMarketReady();
        // LIVE_RATE Live Data Banner — เรทห้องจริง + ราคาตลาด (fallback: rate.mp4 เดิม)
        const sendRateCard = (payload, event) =>
          LIVE_BANNER_MODE !== 'off'
            ? sendLiveBannerCard(
                {
                  kind: 'LIVE_RATE',
                  room: liveRoomTag(liveRoomLabelFor(chatId)),
                  rate: Number(room.rate || 0),
                  marketRate: Number(market.rate ?? state.marketRate) || undefined,
                },
                payload,
                { chatId, replyMarkup: QUICK_KB, event, semantic: 'rate' }
              )
            : sendCard(payload, event);
        const buildLuxuryRateText = (titleLine, modeLabel) => {
          const rVal = Number(room.rate || 34);
          const mktVal = market.rate ?? state.marketRate;
          const u10k = rVal > 0 ? fmtNum(10000 / rVal) : '0.00';
          const u100k = rVal > 0 ? fmtNum(100000 / rVal) : '0.00';
          const roomTag = liveRoomTag(liveRoomLabelFor(chatId));
          return [
            `◈ <b>${titleLine}</b> · <code>${escapeHtml(roomTag)}</code>`,
            `<blockquote>💱 เรทประจำห้อง: <code>${fmtNum(rVal)}</code> <b>THB/USDT</b> <i>(${modeLabel})</i>\n📈 ตลาด Binance TH: <b>${fmtNum(mktVal)} THB/USDT</b>\n💵 10,000 THB ≈ <code>${u10k}</code> <b>USDT</b>\n💎 100,000 THB ≈ <code>${u100k}</code> <b>USDT</b></blockquote>`,
            ...(CFG.customBotNotice ? [`<blockquote>📢 <b>${escapeHtml(CFG.customBotNotice)}</b></blockquote>`] : []),
            `🕐 ${nowHHMM()} น. · <i>พิมพ์ <code>/calc 50000</code> ออกใบเสนอราคาด่วน</i>`,
          ].join('\n');
        };

        if (arg) {
          if (!(await isMsgAdmin())) {
            const sent = await sendReply(
              `🔒 <b>เฉพาะแอดมินประจำห้องเท่านั้นที่ปรับเรทห้องได้</b>\n<i>พิมพ์ <code>/rate</code> เพื่อเช็กเรทปัจจุบัน</i>`,
              'webhook-rate-denied'
            );
            return sendJson(res, 200, { ok: true, handled: 'rate-denied', sent });
          }
        }

        if (arg.toLowerCase() === 'auto') {
          room.rateMode = 'room-auto';
          if (market.rate) room.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
          if (isMainOpsChat) {
            state.rateMode = 'auto';
            state.rate = room.rate;
          }
          const repricedAuto = repriceUnpaidRoomBills(chatId, room.rate);
          saveState(state);
          const sent = await sendRateCard(
            {
              media: 'rate.mp4',
              parse_mode: 'HTML',
              text: buildLuxuryRateText('CE VAULT · เปิดโหมดเรทออโต้', `AUTO +${CFG.rateSpread}`),
            },
            'webhook-rate'
          );
          for (const b of repricedAuto) void syncBillCardInChat(b);
          void syncRoomPinnedCardRate(chatId);
          return sendJson(res, 200, { ok: true, handled: 'rate-auto', sent });
        }
        if (arg) {
          const val = Number(arg.replace(/,/g, ''));
          if (!Number.isFinite(val) || val <= 0) {
            const sent = await sendCard(
              {
                media: 'alert.mp4',
                parse_mode: 'HTML',
                text: `◈ <b>CE VAULT · รูปแบบเรทไม่ถูกต้อง</b>\n<blockquote>พิมพ์เช่น <code>/rate 34.50</code> หรือ <code>/rate auto</code></blockquote>`,
              },
              'webhook-rate-error'
            );
            return sendJson(res, 200, { ok: true, handled: 'rate-invalid', sent });
          }
          room.rate = Number(val.toFixed(4));
          room.rateMode = 'manual';
          if (isMainOpsChat) {
            state.rate = room.rate;
            state.rateMode = 'manual';
          }
          const repricedManual = repriceUnpaidRoomBills(chatId, room.rate);
          saveState(state);
          const sent = await sendRateCard(
            {
              media: 'rate.mp4',
              parse_mode: 'HTML',
              text: buildLuxuryRateText('CE VAULT · อัปเดตเรทประจำห้องแล้ว', 'VIP FIXED'),
            },
            'webhook-rate'
          );
          for (const b of repricedManual) void syncBillCardInChat(b);
          void syncRoomPinnedCardRate(chatId);
          return sendJson(res, 200, { ok: true, handled: 'rate-set', sent, roomRate: room.rate });
        }
        const sent = await sendRateCard(
          {
            media: 'rate.mp4',
            parse_mode: 'HTML',
            text: buildLuxuryRateText('CE VAULT · เรทแลกเปลี่ยนสด', room.rateMode === 'manual' ? 'VIP FIXED' : 'AUTO'),
          },
          'webhook-rate'
        );
        return sendJson(res, 200, { ok: true, handled: 'rate-show', sent, roomRate: room.rate });
      }

      if (cmd === 'calc' || cmd === 'quote') {
        await ensureMarketReady();
        const rVal = Number(room.rate || state.rate || 34);
        const rawClean = String(arg || '').trim().toLowerCase().replace(/,/g, '');
        if (!rawClean) {
          const sent = await sendReply(
            [
              `◈ <b>CE VAULT · เครื่องคิดเลขใบเสนอราคาด่วน</b>`,
              `<blockquote>• คำนวณเงินบาท → เหรียญ: <code>/calc 50000</code>\n• คำนวณเหรียญ → เงินบาท: <code>/calc 1500u</code>\n💱 เรทห้องปัจจุบัน: <b>${fmtNum(rVal)} THB/USDT</b></blockquote>`,
            ].join('\n'),
            'webhook-calc-help'
          );
          return sendJson(res, 200, { ok: true, handled: 'calc-help', sent });
        }
        const isUsdtInput = /(?:u|usdt)$/i.test(rawClean);
        const numVal = Number(rawClean.replace(/[^0-9.]/g, ''));
        if (!Number.isFinite(numVal) || numVal <= 0 || rVal <= 0) {
          const sent = await sendReply(`⚠️ กรุณาระบุตัวเลขที่ถูกต้อง เช่น <code>/calc 50000</code> หรือ <code>/calc 1000u</code>`, 'webhook-calc-invalid');
          return sendJson(res, 200, { ok: true, handled: 'calc-invalid', sent });
        }
        const thbAmount = isUsdtInput ? Math.round(numVal * rVal) : numVal;
        const usdtAmount = isUsdtInput ? numVal : Number((numVal / rVal).toFixed(2));
        const activePin = room.pinnedBank?.account ? room.pinnedBank : state.pinnedBank;
        const pinMeta = activePin?.code ? findBankMeta(activePin.code) : null;
        const roomLabel = liveRoomLabelFor(chatId);
        const quoteLines = [
          `◈ ใบเสนอราคา CE VAULT (${roomLabel})`,
          `💵 ยอดโอนเงินบาท: ${thbAmount.toLocaleString('en-US')} THB`,
          `💱 เรทแลกเปลี่ยน: ${fmtNum(rVal)} THB/USDT`,
          `💎 ยอดรับเหรียญสุทธิ: ${fmtNum(usdtAmount)} USDT`,
          ...(activePin?.account
            ? [
                `🏦 ธนาคาร: ${pinMeta?.thai || activePin.code} (${activePin.code})`,
                `💳 เลขบัญชี: ${activePin.account}`,
                `👤 ชื่อบัญชี: ${activePin.holder || '-'}`,
              ]
            : []),
        ].join('\n');
        const sent = await sendReply(
          [
            `◈ <b>CE VAULT · ใบเสนอราคาด่วน</b> · <code>${escapeHtml(liveRoomTag(roomLabel))}</code>`,
            `<pre>${escapeHtml(quoteLines)}</pre>`,
            `<blockquote>🎯 ยอดเหรียญด่วน: <code>${fmtNum(usdtAmount)}</code> <b>USDT</b> · 💵 <code>${thbAmount}</code> <b>THB</b></blockquote>`,
            `<i>👆 แตะกรอบบนเพื่อคัดลอกใบเสนอราคาส่งให้ลูกค้าได้ทันที</i>`,
          ].join('\n'),
          'webhook-calc-quote'
        );
        return sendJson(res, 200, { ok: true, handled: 'calc', thbAmount, usdtAmount, rate: rVal, sent });
      }

      if (cmd === 'bill' || cmd === 'tx' || cmd === 'check') {
        const q = String(arg || '').trim().toLowerCase();
        const pool = [...(Array.isArray(room.transactions) ? room.transactions : []), ...(Array.isArray(state.transactions) ? state.transactions : [])];
        const seenIds = new Set();
        const uniqueTxs = pool.filter((t) => {
          if (!t?.id || seenIds.has(t.id)) return false;
          seenIds.add(t.id);
          return true;
        });
        if (!q) {
          const recent = uniqueTxs.slice(0, 5);
          const listText =
            recent.length > 0
              ? recent
                  .map((t) => `• <code>${escapeHtml(t.id)}</code> · <b>${Number(t.thb || 0).toLocaleString('en-US')} THB</b> → <code>${fmtNum(t.usdtExpected)}</code> <b>USDT</b> <i>(${escapeHtml(t.status)})</i>`)
                  .join('\n')
              : '— ยังไม่มีรายการบิลในรอบนี้ —';
          const sent = await sendReply(
            [
              `◈ <b>CE VAULT · เช็กสถานะบิลล่าสุด</b>`,
              `<blockquote>${listText}</blockquote>`,
              `<i>พิมพ์ <code>/bill &lt;รหัสบิล หรือ ชื่อผู้โอน&gt;</code> เพื่อดูการ์ดเต็ม</i>`,
            ].join('\n'),
            'webhook-bill-list'
          );
          return sendJson(res, 200, { ok: true, handled: 'bill-list', count: recent.length, sent });
        }
        const matched = uniqueTxs.find(
          (t) =>
            String(t.id || '').toLowerCase().includes(q) ||
            String(t.sender || '').toLowerCase().includes(q) ||
            String(t.thb || '') === q.replace(/,/g, '')
        );
        if (!matched) {
          const sent = await sendReply(`🔎 ไม่พบบิลที่ตรงกับ <code>${escapeHtml(arg)}</code> ในรอบปัจจุบันครับ`, 'webhook-bill-notfound');
          return sendJson(res, 200, { ok: true, handled: 'bill-notfound', sent });
        }
        const stUpper = String(matched.status || 'PENDING').toUpperCase();
        const stLabel =
          stUpper === 'SETTLED'
            ? '✅ โอนเหรียญครบสมบูรณ์'
            : stUpper === 'READY'
            ? '🟢 สลิปถูกต้อง · พร้อมโอนเหรียญ'
            : stUpper === 'SHORT'
            ? '🟠 โอนบางส่วน · รอส่งยอดที่เหลือ'
            : stUpper === 'MISMATCH'
            ? '🚨 บัญชีไม่ตรง PIN · รอตรวจสอบ'
            : `⏳ สถานะปัจจุบัน: ${stUpper}`;
        const card = withDailyTotalsCard(
          formatTxCard({
            id: matched.id,
            room: liveRoomLabelFor(chatId),
            statusLine: stLabel,
            thb: matched.thb,
            rate: matched.rate,
            usdtExpected: matched.usdtExpected,
            usdtSent: matched.usdtSent,
            bank: matched.bank,
            account: matched.account,
            slipTime: matched.slipDate || matched.time,
          }),
          chatId
        );
        const sent = await sendTelegramDetailed(CFG, card.text, {
          event: 'webhook-bill-detail',
          overrideChatId: chatId,
          replyMarkup: keyboardForStatus(stUpper, matched.id),
        });
        return sendJson(res, 200, { ok: true, handled: 'bill-detail', id: matched.id, sent });
      }

      if (cmd === 'status' || cmd === 'summary' || cmd === 'vault') {
        const mode = cmd === 'summary' ? 'cycle' : 'summary';
        const banner = await sendRoomBanner(state, chatId, `webhook-${cmd}`, msg?.from?.first_name || '', mode);
        return sendJson(res, 200, { ok: true, handled: cmd, sent: banner });
      }

      if (cmd === 'pending' || cmd === 'queue' || cmd === 'q') {
        if (!(await isMsgAdmin())) {
          const sent = await sendReply(
            '🔒 <b>เฉพาะแอดมินเท่านั้นที่เรียกดูคิวบิลค้างโอนและตัดบิลข้ามห้องได้</b>',
            'webhook-pending-denied'
          );
          return sendJson(res, 200, { ok: true, handled: 'pending-denied', sent });
        }
        const qCard = buildPendingQueueForChat(chatId, msg?.chat?.type || '');
        const sent = await sendTelegramDetailed(CFG, qCard.text, {
          event: 'webhook-pending-queue',
          overrideChatId: chatId,
          replyMarkup: qCard.reply_markup,
        });
        return sendJson(res, 200, { ok: true, handled: 'pending-queue', sent });
      }

      if (cmd === 'clearbal' || cmd === 'clearbalance' || cmd === 'ล้างยอด') {
        if (!(await isMsgAdmin())) {
          const sent = await sendReply('🔒 <b>เฉพาะแอดมินเท่านั้นที่ล้างยอดได้</b>', 'webhook-clearbal-denied');
          return sendJson(res, 200, { ok: true, handled: 'clearbal-denied', sent });
        }
        const t = getRoomDailyTotals(chatId);
        const sent = await sendTelegramPayload(CFG, {
          text: `◈ <b>CE VAULT · ล้างยอดห้อง?</b>\n<blockquote>💵 รับแล้ว: <b>${fmtNum(t.todayInThb, 0)} THB</b>\n💎 ส่งแล้ว: <b>${fmtNum(t.todaySentUsdt)} USDT</b>\n⏳ ค้างโอน: <b>${fmtNum(t.todayNetPendingUsdt)} USDT</b></blockquote>\n<i>ประวัติบิลยังอยู่ — กดปุ่มด้านล่างเพื่อล้างยอด</i>`,
          parse_mode: 'HTML',
        }, {
          event: 'webhook-clearbal-ask',
          overrideChatId: chatId,
          replyMarkup: { inline_keyboard: [[{ text: '🧹 ล้างยอด', callback_data: 'clr:ask' }, { text: '✕ ยกเลิก', callback_data: 'clr:cancel' }]] },
        });
        return sendJson(res, 200, { ok: true, handled: 'clearbal-ask', sent });
      }

      if (cmd === 'closecycle' || cmd === 'newcycle') {
        if (!(await isMsgAdmin())) {
          const sent = await sendReply(
            '🔒 <b>เฉพาะแอดมินเท่านั้นที่สั่งปิดกะ / เปิดรอบงานใหม่ได้</b>',
            'webhook-closecycle-denied'
          );
          return sendJson(res, 200, { ok: true, handled: 'closecycle-denied', sent });
        }
        const summary = computeSummary(state);
        const currentCycle = state.cycle || 'CE45';
        const numMatch = String(currentCycle).match(/\d+/);
        const nextNum = numMatch ? Number(numMatch[0]) + 1 : 45;
        const cleanArg = String(arg || '').trim().toUpperCase();
        const nextCycle = /^[A-Z0-9_-]{2,16}$/.test(cleanArg) && cleanArg !== currentCycle.toUpperCase()
          ? cleanArg
          : `CE${nextNum}`;
        const pendingCount = (summary.counts.PENDING || 0) + (summary.counts.READY || 0) + (summary.counts.SHORT || 0);
        const confirmCard = buildCloseCycleConfirmCard({
          currentCycle,
          nextCycle,
          receivedThb: summary.receivedThb,
          sentUsdt: summary.sentUsdt,
          pendingUsdt: Number((summary.pendingUsdt + summary.shortUsdt).toFixed(2)),
          pendingCount,
          settledCount: summary.counts.SETTLED || 0,
          rate: state.rate,
        });
        const sent = await sendTelegramDetailed(CFG, confirmCard.text, {
          event: 'webhook-closecycle-confirm',
          overrideChatId: chatId,
          replyMarkup: confirmCard.reply_markup,
        });
        return sendJson(res, 200, { ok: true, handled: 'closecycle-confirm', currentCycle, nextCycle, sent });
      }

      if (cmd === 'setwallet' || cmd === 'cwallet' || cmd === 'mywallet') {
        const roomLabel = liveRoomTag(liveRoomLabelFor(chatId));
        const curCw = getRoomCustomerWallet(chatId);
        if (!arg) {
          const sent = await sendReply(buildCustomerWalletStatusCard(roomLabel, curCw), 'webhook-setwallet-status');
          return sendJson(res, 200, { ok: true, handled: 'setwallet-status', customerWallet: curCw, sent });
        }

        const cleanArg = arg.trim();
        if (/^(clear|del|remove|reset)$/i.test(cleanArg)) {
          if (!(await isMsgAdmin())) {
            const sent = await sendReply('🔒 <b>เฉพาะแอดมินประจำห้องเท่านั้นที่ลบกระเป๋าผูกประจำห้องได้</b>', 'webhook-setwallet-denied');
            return sendJson(res, 200, { ok: true, handled: 'setwallet-denied', sent });
          }
          room.customerWallet = null;
          if (isMainOpsChat) state.customerWallet = null;
          saveState(state);
          const sent = await sendReply(
            `◈ <b>CE VAULT · ล้างกระเป๋ารับเหรียญประจำห้องแล้ว</b> · <code>${escapeHtml(roomLabel)}</code>`,
            'webhook-setwallet-clear'
          );
          return sendJson(res, 200, { ok: true, handled: 'setwallet-clear', sent });
        }

        const parsedCw = parseCustomerWalletInput(cleanArg);
        if (!parsedCw.ok || !parsedCw.address || !parsedCw.network) {
          const sent = await sendReply(
            `◈ <b>CE VAULT · รูปแบบกระเป๋าไม่ถูกต้อง</b>\n<blockquote>${escapeHtml(parsedCw.error || 'กรุณาตรวจสอบเลขกระเป๋าอีกครั้ง')}\n• TRC20: <code>/setwallet T...</code>\n• BEP20/ERC20: <code>/setwallet 0x... bep20</code>\n• UID เว็บเทรด: <code>/setwallet binance 123456789</code></blockquote>`,
            'webhook-setwallet-invalid'
          );
          return sendJson(res, 200, { ok: true, handled: 'setwallet-invalid', sent });
        }

        const actorName = [msg?.from?.first_name, msg?.from?.last_name].filter(Boolean).join(' ') || msg?.from?.username || 'Member';
        if (await isMsgAdmin()) {
          const prevAddr = curCw?.address || '';
          const record = {
            network: parsedCw.network,
            address: parsedCw.address,
            isOnChain: Boolean(parsedCw.isOnChain),
            updatedBy: actorName,
            updatedAt: `${nowHHMM()} น.`,
          };
          room.customerWallet = record;
          if (isMainOpsChat) state.customerWallet = record;
          saveState(state);
          const sent = await sendReply(
            buildCustomerWalletBoundCard({
              roomLabel,
              network: record.network,
              address: record.address,
              approvedBy: actorName,
              previousAddress: prevAddr,
            }),
            'webhook-setwallet-bound'
          );
          return sendJson(res, 200, { ok: true, handled: 'setwallet-bound', customerWallet: record, sent });
        }

        // Non-admin customer submission -> require 1-tap Admin Confirmation!
        for (const [k, v] of pendingWalletBinds.entries()) {
          if (Date.now() - v.createdAt > 60 * 60 * 1000) pendingWalletBinds.delete(k);
        }
        const bindId = `W${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 36).toString(36).toUpperCase()}`;
        pendingWalletBinds.set(bindId, {
          chatId,
          network: parsedCw.network,
          address: parsedCw.address,
          isOnChain: Boolean(parsedCw.isOnChain),
          requestedBy: actorName,
          createdAt: Date.now(),
        });
        const pendingCard = buildCustomerWalletPendingCard({
          bindId,
          roomLabel,
          network: parsedCw.network,
          address: parsedCw.address,
          requestedBy: actorName,
          previousAddress: curCw?.address,
        });
        const sent = await sendTelegramDetailed(CFG, pendingCard.text, {
          event: 'webhook-setwallet-pending',
          overrideChatId: chatId,
          replyMarkup: pendingCard.reply_markup,
        });
        return sendJson(res, 200, { ok: true, handled: 'setwallet-pending', bindId, sent });
      }

      if (cmd === 'admin' || cmd === 'admins') {
        const parts = arg.split(/\s+/).filter(Boolean);
        const sub = (parts[0] || '').toLowerCase();
        const callerAdmin = await isMsgAdmin();
        if (!sub || sub === 'list') {
          if (!callerAdmin && !isMainOpsChat && (CFG.adminWhitelist || []).length > 0) {
            const sent = await sendReply(
              `🔒 <b>เฉพาะแอดมินเท่านั้นที่จัดการรายชื่อผู้ดูแลได้</b>\n🆔 ไอดีของคุณ: <code>${escapeHtml(String(msg?.from?.id || '-'))}</code>`,
              'webhook-admin-denied'
            );
            return sendJson(res, 200, { ok: true, handled: 'admin-denied', sent });
          }
          const sent = await sendReply(
            buildAdminListCard(CFG.adminWhitelist || [], msg?.from?.id, msg?.from?.username),
            'webhook-admin-list'
          );
          return sendJson(res, 200, { ok: true, handled: 'admin-list', whitelist: CFG.adminWhitelist || [], sent });
        }

        if (!callerAdmin && !isMainOpsChat) {
          const sent = await sendReply('🔒 <b>เฉพาะแอดมินเท่านั้นที่เพิ่มหรือลบรายชื่อผู้ดูแลได้</b>', 'webhook-admin-denied');
          return sendJson(res, 200, { ok: true, handled: 'admin-denied', sent });
        }

        const targets = parts.slice(1).map(normalizeAdminEntry).filter(Boolean);
        if (targets.length === 0) {
          const sent = await sendReply(
            `⚠️ กรุณาระบุ @username หรือ User ID เช่น <code>/admin add @operator1</code>`,
            'webhook-admin-invalid'
          );
          return sendJson(res, 200, { ok: true, handled: 'admin-invalid', sent });
        }

        const currentSet = new Set((CFG.adminWhitelist || []).map(normalizeAdminEntry).filter(Boolean));
        if (sub === 'add') {
          for (const t of targets) currentSet.add(t);
        } else if (sub === 'del' || sub === 'remove' || sub === 'rm') {
          for (const t of targets) currentSet.delete(t);
        } else {
          const sent = await sendReply(`⚠️ ใช้คำสั่ง <code>/admin add @username</code> หรือ <code>/admin del @username</code>`, 'webhook-admin-invalid');
          return sendJson(res, 200, { ok: true, handled: 'admin-invalid', sent });
        }

        const updatedList = [...currentSet];
        saveRuntimeSettings(CFG, { adminWhitelist: updatedList });
        clearAdminCacheForChat();
        const sent = await sendReply(
          buildAdminListCard(CFG.adminWhitelist || [], msg?.from?.id, msg?.from?.username),
          `webhook-admin-${sub}`
        );
        return sendJson(res, 200, { ok: true, handled: `admin-${sub}`, whitelist: CFG.adminWhitelist, sent });
      }

      if (cmd === 'wallet' || cmd === 'wallets') {
        if (!Array.isArray(state.watchedWallets)) state.watchedWallets = [];
        const parts = arg.split(/\s+/).filter(Boolean);
        if (parts.length > 0 && !(await isMsgAdmin())) {
          const sent = await sendReply('🔒 <b>เฉพาะแอดมินเท่านั้นที่ผูกหรือลบกระเป๋าโอนออกของร้านได้</b>\n<i>สำหรับลูกค้า: ใช้คำสั่ง <code>/setwallet &lt;Address&gt;</code> เพื่อผูกกระเป๋ารับเหรียญครับ</i>', 'webhook-wallet-denied');
          return sendJson(res, 200, { ok: true, handled: 'wallet-denied', sent });
        }
        if (parts[0]?.toLowerCase() === 'del' || parts[0]?.toLowerCase() === 'remove') {
          const target = String(parts[1] || '').trim().toLowerCase();
          const before = state.watchedWallets.length;
          state.watchedWallets = state.watchedWallets.filter((w) => !String(w.address).toLowerCase().includes(target));
          saveState(state);
          const sent = await sendReply(
            before !== state.watchedWallets.length
              ? `🗑 ลบกระเป๋าที่ผูกไว้เรียบร้อยแล้ว`
              : `⚠️ ไม่พบกระเป๋าที่ต้องการลบ`,
            'webhook-wallet-del'
          );
          return sendJson(res, 200, { ok: true, handled: 'wallet-del', sent });
        }
        if (parts.length > 0) {
          let added = 0;
          for (const raw of parts) {
            const chain = detectWalletChain(raw);
            if (!chain) continue;
            const exists = state.watchedWallets.some((w) => w.chain === chain && w.address.toLowerCase() === raw.toLowerCase());
            if (!exists) {
              state.watchedWallets.push({ chain, address: raw, chatId });
              added++;
            }
          }
          if (added === 0) {
            const sent = await sendReply(
              `◈ <b>CE VAULT · รูปแบบ Public Address ไม่ถูกต้องหรือผูกไว้แล้ว</b>\n<blockquote>รองรับเฉพาะ Public Address (ห้ามใส่ Private Key):\n• TRC20: <code>T...</code> (34 ตัว)\n• Solana: Base58 (43-44 ตัว)\n• BEP20: <code>0x...</code> (42 ตัว)</blockquote>`,
              'webhook-wallet-invalid'
            );
            return sendJson(res, 200, { ok: true, handled: 'wallet-invalid', sent });
          }
          saveState(state);
        }
        const activeList = getActiveWatchedWallets();
        const lines = [
          `◈ <b>CE VAULT · กระเป๋าตัดบิลโอนเหรียญออโต้ (${activeList.length})</b>`,
          activeList.length > 0
            ? `<blockquote>` +
              activeList
                .map((w, idx) => `${idx + 1}. <b>${escapeHtml(w.chain)}</b> · <code>${escapeHtml(w.address)}</code>`)
                .join('\n') +
              `</blockquote>`
            : `<blockquote>ยังไม่ได้ผูกกระเป๋า พิมพ์ <code>/wallet &lt;Public_Address&gt;</code></blockquote>`,
          `<i>โอน USDT/USDC ออกจากกระเป๋านี้ บอทตัดบิลและส่งการ์ดยืนยันเข้ากลุ่มอัตโนมัติ</i>`,
        ].join('\n');
        const sent = await sendReply(lines, 'webhook-wallet-list');
        return sendJson(res, 200, { ok: true, handled: 'wallet-list', count: activeList.length, sent });
      }

      if (cmd === 'register' || cmd === 'idcard') {
        const portalBase = (process.env.CE_WEB_URL || 'https://ce-vault-2026.vercel.app').replace(/\/+$/, '');
        const roomLabel = liveRoomLabelFor(chatId);
        const regUrl = `${portalBase}/register.html?room=${encodeURIComponent(roomLabel)}`;
        const isPrivate = msg?.chat?.type === 'private';
        const text = [
          `◈ <b>CE VAULT · สมัครสมาชิก VIP & ออกบัตรประจำตัว</b> · <code>${escapeHtml(liveRoomTag(roomLabel))}</code>`,
          `<blockquote>👤 ข้อมูลครบใน 2 ขั้นตอน (ชื่อ, บัตร ปปช, เบอร์, อีเมล, PIN, ธนาคาร)\n🪪 รับบัตรสมาชิก VIP Black-Gold 960×580 PNG ทันที\n📋 ส่งข้อมูลเข้าห้องพร้อมกรอบคัดลอกทั้งชุดในแตะเดียว\n🏦 ผูกบัญชีธนาคารเข้าระบบรับยอดอัตโนมัติ</blockquote>`,
        ].join('\n');
        const rows = isPrivate
          ? [
              [{ text: '👑 กรอกสมัคร VIP (เปิดในแชททันที)', web_app: { url: regUrl } }],
              [
                { text: '🔗 ลิงก์ส่งลูกค้า', url: regUrl },
                { text: '↗ เปิด Desk', url: `${portalBase}/?tab=register` },
              ],
            ]
          : [
              [
                { text: '👑 สมัครสมาชิก VIP', url: regUrl },
                { text: '↗ เปิดหน้าลงทะเบียน', url: `${portalBase}/?tab=register` },
              ],
            ];
        const sent = await sendTelegramDetailed(CFG, text, {
          event: 'webhook-register',
          overrideChatId: chatId,
          replyMarkup: { inline_keyboard: rows },
        });
        return sendJson(res, 200, { ok: true, handled: 'register', sent });
      }

      if (cmd === 'links' || cmd === 'link' || cmd === 'hub') {
        const portalBase = (process.env.CE_WEB_URL || 'https://ce-vault-2026.vercel.app').replace(/\/+$/, '');
        const roomLabel = liveRoomLabelFor(chatId);
        const roomObj = getRoom(state, chatId);
        const effRate = getEffectiveRoomRate(state, chatId);
        const vipHubUrl = `${portalBase}/links?lock=vip&room=${encodeURIComponent(roomLabel)}`;
        const regUrl = `${portalBase}/register.html?room=${encodeURIComponent(roomLabel)}`;
        const isPrivate = msg?.chat?.type === 'private';
        const extraLines = Array.isArray(CFG.customHubLinks) && CFG.customHubLinks.length > 0
          ? CFG.customHubLinks
              .slice(0, 5)
              .map((l) => `• <a href="${escapeHtml(l.url.startsWith('/') ? portalBase + l.url : l.url)}">${escapeHtml(l.title)}</a>`)
              .join('\n')
          : '';
        const text = [
          `◈ <b>CE EMPIRE · ศูนย์รวมลิงก์อย่างเป็นทางการ</b> · <code>${escapeHtml(liveRoomTag(roomLabel))}</code>`,
          `<blockquote>💱 เรทห้องปัจจุบัน: <b>${effRate.toFixed(2)} THB/USDT</b>\n🏦 บัญชีรับยอด: <b>${escapeHtml(roomObj.pinnedBank?.name || roomObj.pinnedBank?.code || 'พร้อมรับยอด')}</b>\n👑 สมัครสมาชิก VIP · แจ้งสลิป · เช็กเรทสด · บัตรดิจิทัล</blockquote>`,
          ...(extraLines ? [`<blockquote>${extraLines}</blockquote>`] : []),
          ...(CFG.customBotNotice ? [`<blockquote>📢 <b>${escapeHtml(CFG.customBotNotice)}</b></blockquote>`] : []),
        ].join('\n');
        const rows = isPrivate
          ? [
              [{ text: '🔗 เปิดหน้ารวมลิงก์ VIP (ในแชท)', web_app: { url: vipHubUrl } }],
              [
                { text: '👑 สมัครสมาชิก VIP', url: regUrl },
                { text: '↗ เปิด Desk', url: `${portalBase}/` },
              ],
            ]
          : [
              [
                { text: '🔗 หน้ารวมลิงก์ VIP', url: vipHubUrl },
                { text: '👑 สมัครสมาชิก VIP', url: regUrl },
              ],
              [{ text: '↗ เปิด CE Vault Desk', url: `${portalBase}/` }],
            ];
        const sent = await sendTelegramDetailed(CFG, text, {
          event: 'webhook-links',
          overrideChatId: chatId,
          replyMarkup: { inline_keyboard: rows },
        });
        return sendJson(res, 200, { ok: true, handled: 'links', sent });
      }

      if (cmd === 'bots') {
        const fsSummary = summarizeFleet(botFleet);
        const text = [
          `◈ <b>CE VAULT · ระบบบอทอัตโนมัติ</b> · <code>${fsSummary.active}/${fsSummary.total} ONLINE</code>`,
          `<blockquote expandable>` +
            botFleet
              .slice(0, 14)
              .map((b) => `${String(b.status).toUpperCase() === 'ACTIVE' ? '🟢' : '⏸'} <b>${escapeHtml(b.name)}</b> <i>(${escapeHtml(String(b.status).toUpperCase())})</i>`)
              .join('\n') +
            `</blockquote>`,
        ].join('\n');
        const sent = await sendReply(text, 'webhook-bots');
        return sendJson(res, 200, { ok: true, handled: 'bots', sent });
      }

      if (cmd === 'help' || cmd === 'start' || cmd === 'welcome') {
        const roomLabel = liveRoomLabelFor(chatId);
        const roomTag = liveRoomTag(roomLabel);
        const sent = await sendCard(
          {
            media: 'pin.mp4',
            parse_mode: 'HTML',
            text: [
              `◈ <b>CE VAULT · โต๊ะแลกเปลี่ยนอัตโนมัติ</b> · <code>${escapeHtml(roomTag)}</code>`,
              `บริการแลกเปลี่ยน <b>THB ⇄ USDT</b> ตลอด 24 ชม. สะดวก รวดเร็ว ตรวจสอบแม่นยำ`,
              `<blockquote>📌 <code>/pin</code> — บัญชีรับเงินปัจจุบัน\n💱 <code>/rate</code> — เช็กเรทสดประจำห้อง\n🧮 <code>/calc 50000</code> — คำนวณยอด & ออกใบเสนอราคา\n💎 <code>/setwallet</code> — ผูกกระเป๋ารับเหรียญลูกค้าประจำห้อง\n🧾 <code>/bill</code> — เช็กสถานะบิลล่าสุด\n📊 <code>/status</code> — สรุปยอดสะสมวันนี้\n👑 <code>/register</code> — สมัครสมาชิก VIP & ออกบัตร\n🔗 <code>/links</code> — หน้ารวมลิงก์หลักอย่างเป็นทางการ</blockquote>`,
              `<i>👆 โอนเงินแล้วส่งรูปสลิปในแชทนี้ บอทสแกนยอดและแสดงเลขกระเป๋ารับเหรียญให้อัตโนมัติทันที</i>`,
              ...(CFG.customBotNotice ? [`<blockquote>📢 <b>${escapeHtml(CFG.customBotNotice)}</b></blockquote>`] : []),
            ].join('\n'),
          },
          'webhook-welcome-help',
          { semantic: cmd === 'welcome' || cmd === 'start' ? 'settled' : 'none', replyMarkup: welcomeKeyboard(undefined, roomLabel) }
        );
        return sendJson(res, 200, { ok: true, handled: 'welcome-help', sent });
      }

      return sendJson(res, 200, { ok: true, handled: 'unknown-command', cmd });
    }

    // Update pinned bank account
    if (req.method === 'POST' && pathname === '/api/dashboard/pin') {
      const body = await parseJsonBody(req);
      const found = state.banks.find((b) => String(b.code).toUpperCase() === String(body.code || '').toUpperCase());
      if (found) {
        state.pinnedBank = { ...found, updatedAt: `${nowHHMM()} น.` };
      } else if (body.code && body.account) {
        state.pinnedBank = {
          code: String(body.code),
          name: String(body.name || body.code),
          account: String(body.account),
          holder: String(body.holder || ''),
          updatedAt: `${nowHHMM()} น.`,
        };
      }
      if (body.limitThb && Number(body.limitThb) > 0) {
        state.limitThb = Number(body.limitThb);
      }
      const opsPinKey = String(CFG.integrations.telegram.chatId || '').trim();
      if (opsPinKey && opsPinKey !== '1') {
        const opsRoom = getRoom(state, opsPinKey);
        opsRoom.pinnedBank = { ...state.pinnedBank };
        opsRoom.limitThb = state.limitThb;
        opsRoom.hasExplicitPin = true;
      }
      saveState(state);

      let telegram = null;
      let pinResult = null;
      if (body.sendToTelegram && CFG.integrations.telegram.enabled) {
        const meta = findBankMeta(state.pinnedBank.code);
        const resPin = await sendAndPinAccountCard({
          code: state.pinnedBank.code,
          thaiBank: meta?.thai,
          account: state.pinnedBank.account,
          holder: state.pinnedBank.holder,
          limitThb: state.limitThb,
          rate: state.rate,
          shouldPin: body.pinInTelegram !== false,
          event: 'smart-pin',
        });
        telegram = resPin.telegram;
        pinResult = resPin.pinResult;
      }

      return sendJson(res, 200, {
        ok: true,
        pinnedBank: state.pinnedBank,
        summary: computeSummary(state),
        telegram,
        pinned: Boolean(pinResult?.ok),
      });
    }

    // Update Desk Rate (or specific Room Rate when body.chatId is provided)
    if (req.method === 'POST' && pathname === '/api/dashboard/rate') {
      const body = await parseJsonBody(req);
      const targetRoomChatId = body.chatId ? String(body.chatId).trim() : '';
      const mainOpsRateKey = String(CFG.integrations.telegram.chatId || '').trim();
      if (body.auto) {
        await refreshMarket();
        if (targetRoomChatId) {
          const rObj = getRoom(state, targetRoomChatId);
          rObj.rateMode = 'room-auto';
          if (market.rate) rObj.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
          const touched = repriceUnpaidRoomBills(targetRoomChatId, rObj.rate);
          saveState(state);
          void syncRoomPinnedCardRate(targetRoomChatId);
          for (const b of touched) void syncBillCardInChat(b);
          return sendJson(res, 200, {
            ok: true,
            chatId: targetRoomChatId,
            rate: rObj.rate,
            rateMode: 'room-auto',
            rooms: listActiveRooms(),
            transactions: state.transactions,
            summary: computeSummary(state),
          });
        }
        state.rateMode = 'auto';
        if (market.rate) state.rate = Number((market.rate + CFG.rateSpread).toFixed(2));
        if (mainOpsRateKey && state.rooms?.[mainOpsRateKey]) {
          state.rooms[mainOpsRateKey].rateMode = 'inherit';
          state.rooms[mainOpsRateKey].rate = state.rate;
          void syncRoomPinnedCardRate(mainOpsRateKey);
        }
        const touchedAuto = [];
        for (const [cid, r] of Object.entries(state.rooms || {})) {
          if (r && (r.rateMode === 'inherit' || r.rateMode === 'auto')) {
            r.rate = state.rate;
            touchedAuto.push(...repriceUnpaidRoomBills(cid, state.rate));
          }
        }
        touchedAuto.push(...repriceUnpaidRoomBills('', state.rate));
        saveState(state);
        for (const b of [...new Set(touchedAuto)]) void syncBillCardInChat(b);
        return sendJson(res, 200, {
          ok: true,
          rate: state.rate,
          rateMode: 'auto',
          rooms: listActiveRooms(),
          transactions: state.transactions,
          summary: computeSummary(state),
        });
      }
      const nextRate = Number(body.rate);
      if (isNaN(nextRate) || nextRate <= 0) {
        return sendJson(res, 400, { ok: false, error: 'invalid_rate' });
      }
      const cleanRate = Number(nextRate.toFixed(4));
      if (targetRoomChatId) {
        const rObj = getRoom(state, targetRoomChatId);
        rObj.rate = cleanRate;
        rObj.rateMode = 'manual';
        if (targetRoomChatId === mainOpsRateKey) {
          state.rate = cleanRate;
          state.rateMode = 'manual';
        }
        const touchedRoom = repriceUnpaidRoomBills(targetRoomChatId, cleanRate);
        saveState(state);
        void syncRoomPinnedCardRate(targetRoomChatId);
        for (const b of touchedRoom) void syncBillCardInChat(b);
        return sendJson(res, 200, {
          ok: true,
          chatId: targetRoomChatId,
          rate: rObj.rate,
          rateMode: 'manual',
          rooms: listActiveRooms(),
          transactions: state.transactions,
          summary: computeSummary(state),
        });
      }
      state.rate = cleanRate;
      state.rateMode = 'manual';
      if (mainOpsRateKey && state.rooms?.[mainOpsRateKey]) {
        state.rooms[mainOpsRateKey].rate = cleanRate;
        state.rooms[mainOpsRateKey].rateMode = 'manual';
        void syncRoomPinnedCardRate(mainOpsRateKey);
      }
      if (body.marketRate) {
        state.marketRate = Number(Number(body.marketRate).toFixed(4));
      } else if (!market.rate) {
        state.marketRate = Number((state.rate - CFG.rateSpread).toFixed(4));
      }
      const touchedAll = [];
      for (const [cid, r] of Object.entries(state.rooms || {})) {
        if (r && (r.rateMode === 'inherit' || r.rateMode === 'auto')) {
          r.rate = state.rate;
          touchedAll.push(...repriceUnpaidRoomBills(cid, state.rate));
        }
      }
      touchedAll.push(...repriceUnpaidRoomBills('', state.rate));
      saveState(state);
      for (const b of [...new Set(touchedAll)]) void syncBillCardInChat(b);
      return sendJson(res, 200, {
        ok: true,
        rate: state.rate,
        rateMode: 'manual',
        rooms: listActiveRooms(),
        transactions: state.transactions,
        summary: computeSummary(state),
      });
    }

    // Open New Cycle (e.g. CE44 -> CE45)
    if (req.method === 'POST' && pathname === '/api/dashboard/new-cycle') {
      const body = await parseJsonBody(req);
      const summary = computeSummary(state);
      const oldCycle = state.cycle;
      const numMatch = oldCycle.match(/\d+/);
      const nextNum = numMatch ? Number(numMatch[0]) + 1 : 45;
      const newCycle = body.cycle || `CE${nextNum}`;

      const closedCyclePayload = CE_TEMPLATES.CYCLE_SUMMARY({
        cycle_current: oldCycle,
        thb: summary.receivedThb,
        used: summary.usedThb,
        limit: state.limitThb,
        usdt: summary.sentUsdt,
        usdt_expected: summary.pendingUsdt,
        usdt_short: summary.shortUsdt,
        profit: summary.profitThb,
        rate: state.rate,
      });

      state.cycleHistory.unshift({
        cycle: oldCycle,
        closedAt: `${nowHHMM()} น.`,
        receivedThb: summary.receivedThb,
        sentUsdt: summary.sentUsdt,
        profitThb: summary.profitThb,
        settledCount: summary.counts.SETTLED,
      });

      state.cycle = newCycle;
      if (body.keepPending !== false) {
        state.transactions = state.transactions.filter(
          (tx) => tx.status === 'PENDING' || tx.status === 'SHORT' || tx.status === 'READY'
        );
      } else {
        state.transactions = [];
      }

      saveState(state);
      if (CFG.notifyEvents.onNewCycle) {
        void (async () => {
          await sendLiveBannerCard(
            {
              kind: 'TODAY_LEDGER',
              room: oldCycle,
              totalInThb: Math.round(summary.receivedThb),
              totalOutUsdt: Number(summary.sentUsdt.toFixed(2)),
              remainingUsdt: Number((summary.pendingUsdt + summary.shortUsdt).toFixed(2)),
              netProfitThb: Math.round(summary.profitThb),
              sellRate: state.rate,
              txCount: summary.counts.SETTLED,
              updatedAt: nowHHMM(),
            },
            closedCyclePayload,
            { replyMarkup: rateAndSummaryKeyboard(), event: 'cycle-summary', semantic: 'summary' }
          );
          await sendTelegramPayload(
            CFG,
            CE_TEMPLATES.NEW_CYCLE_OPENED({
              cycle_new: newCycle,
              cycle_current: oldCycle,
              limit: state.limitThb,
              rate: state.rate,
            }),
            { event: 'new-cycle', replyMarkup: rateAndSummaryKeyboard() }
          );
        })();
      }
      return sendJson(res, 200, {
        ok: true,
        oldCycle,
        newCycle,
        summary: computeSummary(state),
        transactions: state.transactions,
        cycleHistory: state.cycleHistory,
      });
    }

    // Start real use: wipe demo/test data, open next cycle with empty ledger and no PIN
    if (req.method === 'POST' && pathname === '/api/dashboard/go-live') {
      const body = await parseJsonBody(req).catch(() => ({}));
      if (body.confirm !== 'GO-LIVE') {
        return sendJson(res, 400, { ok: false, error: 'confirm_required', message: 'ต้องยืนยันด้วย confirm: "GO-LIVE"' });
      }
      state = freshLiveState(state);
      await refreshMarket();
      saveState(state);
      return sendJson(res, 200, {
        ok: true,
        summary: computeSummary(state),
        transactions: state.transactions,
        cycleHistory: state.cycleHistory,
      });
    }

    // Reset demo data (only when running with CE_DEMO=1, so real ledgers can't be overwritten)
    if (req.method === 'POST' && pathname === '/api/dashboard/reset-demo') {
      if (!DEMO_MODE) {
        return sendJson(res, 403, { ok: false, error: 'demo_disabled', message: 'โหมดใช้งานจริง ปิดการรีเซ็ตข้อมูลตัวอย่าง (Demo reset disabled in live mode)' });
      }
      state = structuredClone(DEFAULT_STATE);
      await refreshMarket();
      saveState(state);
      return sendJson(res, 200, {
        ok: true,
        summary: computeSummary(state),
        transactions: state.transactions,
      });
    }

    // Pre-Registration & Operator/Partner Official ID Card API
    if (pathname === '/api/dashboard/pre-register' || pathname === '/api/onboarding/pre-register') {
      if (!Array.isArray(state.preRegistrations)) state.preRegistrations = [];

      if (req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          items: state.preRegistrations,
        });
      }

      if (req.method === 'DELETE') {
        const qParams = new URL(req.url || '/', 'http://localhost').searchParams;
        const targetId = String(qParams.get('id') || '').trim();
        if (targetId) {
          state.preRegistrations = state.preRegistrations.filter((item) => item.id !== targetId);
          saveState(state);
        }
        return sendJson(res, 200, { ok: true, items: state.preRegistrations });
      }

      if (req.method === 'POST') {
        const body = await parseJsonBody(req);
        const fullName = String(body.fullName || '').trim().slice(0, 80);
        if (!fullName) {
          return sendJson(res, 400, { ok: false, error: 'missing_name', message: 'กรุณาระบุชื่อ-นามสกุลก่อนบันทึก' });
        }

        const room = String(body.room || state.cycle || 'CE44').trim().toUpperCase().slice(0, 24);
        const nationalId = String(body.nationalId || '').trim().slice(0, 32);
        const pinCode = String(body.pinCode || '').trim().slice(0, 24);
        const startDate = String(body.startDate || '').trim().slice(0, 24);
        const bankCode = String(body.bankCode || 'KBANK').trim().toUpperCase().slice(0, 12);
        const meta = findBankMeta(bankCode);
        const bankName = String(body.bankName || meta?.thai || bankCode).trim().slice(0, 64);

        const rawAcc = String(body.accountNo || '').trim().slice(0, 32);
        const phone = String(body.phone || '').trim().slice(0, 24);
        const email = String(body.email || '').trim().slice(0, 80);
        const tgUserId = String(body.tgUserId || '').trim().slice(0, 24);
        const tgUsername = String(body.tgUsername || '').replace(/^@+/, '').trim().slice(0, 48);
        const cardId = String(body.cardId || `CE-${room}-${Date.now().toString().slice(-4)}`).trim().slice(0, 32);

        const record = {
          id: `prereg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          cardId,
          room,
          fullName,
          nationalId,
          pinCode,
          startDate,
          bankCode,
          bankName,
          accountNo: rawAcc,
          phone,
          email,
          ...(tgUsername ? { tgUsername } : {}),
          createdAt: `${nowHHMM()} น.`,
        };

        state.preRegistrations.unshift(record);
        if (state.preRegistrations.length > 200) {
          state.preRegistrations = state.preRegistrations.slice(0, 200);
        }

        if (body.syncBank !== false && rawAcc) {
          if (!Array.isArray(state.banks)) state.banks = [];
          const bankDisplayName = meta?.name || bankName;
          const idx = state.banks.findIndex(
            (b) => String(b.code).toUpperCase() === bankCode && String(b.account) === rawAcc
          );
          if (idx >= 0) {
            state.banks[idx] = { code: bankCode, name: bankDisplayName, account: rawAcc, holder: fullName };
          } else {
            state.banks.unshift({ code: bankCode, name: bankDisplayName, account: rawAcc, holder: fullName });
          }
        }
        saveState(state);

        let telegram = null;
        if (body.sendToTelegram && CFG.integrations.telegram.token) {
          const copyLines = [
            `👤 ชื่อ-นามสกุล: ${fullName}`,
            `🪪 เลขบัตร ปปช: ${nationalId || '-'}`,
            `📱 เบอร์โทร: ${phone || '-'}`,
            `✉️ อีเมล: ${email || '-'}`,
            `🔐 รหัส PIN: ${pinCode || '-'}`,
            `🏦 ธนาคาร: ${bankCode} (${bankName})`,
            `💳 เลขบัญชี: ${rawAcc || '-'}`,
            `🏷️ รหัสห้อง: ${room}`,
          ];
          if (tgUsername) {
            copyLines.push(`✈️ Telegram: @${tgUsername}`);
          }
          const copyForm = copyLines.join('\n');

          const caption = [
            `◈ <b>CE VAULT · สมัครสมาชิก VIP สำเร็จ</b>`,
            `<code>${escapeHtml(cardId)}</code> · 🟢 <b>VERIFIED VIP MEMBER</b>`,
            `<pre>${escapeHtml(copyForm)}</pre>`,
            `<i>👆 แตะกรอบบนเพื่อคัดลอกข้อมูลสมัครครบทุกช่องในคลิกเดียว</i>`,
          ].join('\n');

          const pngData = String(body.cardPngBase64 || '');
          const base64Match = pngData.match(/^data:image\/png;base64,(.+)$/);
          if (base64Match) {
            const photoBuffer = Buffer.from(base64Match[1], 'base64');
            telegram = await sendTelegramPhoto(CFG, {
              photoBuffer,
              filename: `${cardId}.png`,
              caption,
              event: 'pre-register-card',
              overrideChatId: body.chatId || undefined,
            });
            if (tgUserId && tgUserId !== String(body.chatId || CFG.integrations.telegram.chatId || '')) {
              void sendTelegramPhoto(CFG, {
                photoBuffer,
                filename: `${cardId}.png`,
                caption,
                event: 'pre-register-customer-dm',
                overrideChatId: tgUserId,
              }).catch(() => null);
            }
          } else {
            telegram = await sendTelegramDetailed(CFG, caption, {
              event: 'pre-register-text',
              overrideChatId: body.chatId || undefined,
            });
            if (tgUserId && tgUserId !== String(body.chatId || CFG.integrations.telegram.chatId || '')) {
              void sendTelegramDetailed(CFG, caption, {
                event: 'pre-register-customer-dm',
                overrideChatId: tgUserId,
              }).catch(() => null);
            }
          }
        }

        return sendJson(res, 200, {
          ok: true,
          record,
          items: state.preRegistrations,
          banks: state.banks,
          telegram,
        });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'not_found', path: pathname });
  } catch (err) {
    const statusCode = Number(err?.statusCode) || 500;
    const errorCode = err?.errorCode || 'internal_error';
    return sendJson(res, statusCode, { ok: false, error: errorCode, message: String(err?.message || err) });
  }
});

const STALLED_CHECK_INTERVAL_MS = Number(process.env.CE_STALLED_INTERVAL_MS || 60000);
const stalledTimer = setInterval(() => {
  if (!CFG.integrations.telegram.token) return;
  const bills = state.transactions
    .filter((t) => ['READY', 'PENDING', 'WAIT', 'QUEUED'].includes(String(t.status || '').toUpperCase()))
    .map((t) => ({
      txId: t.id,
      chatId: t.chatId || CFG.integrations.telegram.chatId,
      room: liveRoomLabelFor(t.chatId || CFG.integrations.telegram.chatId),
      status: t.status,
      thb: Number(t.thb || 0),
      usdt: Number(t.usdtExpected || 0),
      createdAtMs: Number(t.createdAtMs || 0),
    }))
    .filter((b) => b.chatId && b.createdAtMs > 0);
  const alerts = stalledMonitor.collectStalledAlerts(bills);
  for (const alert of alerts) {
    void sendTelegramPayload(
      CFG,
      { text: alert.text, parse_mode: 'HTML', media: 'alert.mp4' },
      {
        event: 'stalled-bill-alert',
        overrideChatId: String(alert.chatId),
        replyMarkup: alert.reply_markup,
      }
    );
  }
  const escalateTarget = process.env.CE_ESCALATE_CHAT_ID || CFG.integrations.telegram.chatId;
  const escalations = stalledEscalator.collectEscalations(bills, escalateTarget);
  for (const esc of escalations) {
    void sendTelegramPayload(
      CFG,
      { text: esc.text, parse_mode: 'HTML', media: 'alert.mp4' },
      {
        event: 'stalled-bill-escalation',
        overrideChatId: String(esc.chatId),
        replyMarkup: esc.reply_markup,
      }
    );
  }
}, STALLED_CHECK_INTERVAL_MS);
stalledTimer.unref();

function findRoomChatIdByCustomerWallet(toAddress) {
  const target = String(toAddress || '').trim();
  if (!target) return null;
  const isEvm = target.startsWith('0x');
  const eq = (a, b) => (isEvm ? String(a || '').toLowerCase() === String(b || '').toLowerCase() : String(a || '') === String(b || ''));
  for (const [cid, r] of Object.entries(state.rooms || {})) {
    if (r?.customerWallet?.address && eq(r.customerWallet.address, target)) {
      return cid;
    }
  }
  if (state.customerWallet?.address && eq(state.customerWallet.address, target)) {
    return String(CFG.integrations.telegram.chatId || '').trim() || null;
  }
  return null;
}

const WALLET_POLL_INTERVAL_MS = Number(process.env.CE_WALLET_POLL_MS || 20000);
let walletPollingBusy = false;
const walletTimer = setInterval(async () => {
  if (walletPollingBusy || !CFG.integrations.telegram.token) return;
  const wallets = getActiveWatchedWallets();
  if (wallets.length === 0) return;
  walletPollingBusy = true;
  try {
    const transfers = await walletWatcher.pollAll(wallets);
    if (transfers.length === 0) return;
    state.seenWalletHashes = walletWatcher.exportSeen(300);

    for (const tr of transfers) {
      const matchedCustomerRoom = findRoomChatIdByCustomerWallet(tr.toAddress);
      const matchedWallet = wallets.find((w) => w.address.toLowerCase() === tr.fromAddress.toLowerCase());
      const targetChat = String(matchedCustomerRoom || matchedWallet?.chatId || CFG.integrations.telegram.chatId || '').trim();
      if (!targetChat) continue;
      const isMainOpsTarget = targetChat === String(CFG.integrations.telegram.chatId || '');

      const openBills = state.transactions.filter(
        (t) =>
          !t.isOutgoingPayout &&
          ['READY', 'PENDING', 'SHORT'].includes(t.status) &&
          (t.chatId ? String(t.chatId) === targetChat : isMainOpsTarget)
      );
      const exact = openBills.find((t) => Math.abs((t.usdtExpected - t.usdtSent) - tr.amountUsdt) <= 0.005);
      const targets = exact ? [exact] : [...openBills].reverse();
      let left = tr.amountUsdt;
      const settledList = [];
      const shortList = [];

      for (const tx of targets) {
        if (left <= 0.005) break;
        const need = Math.max(0, Number((tx.usdtExpected - tx.usdtSent).toFixed(2)));
        if (need <= 0.005) continue;
        const take = Number(Math.min(left, need).toFixed(2));
        tx.usdtSent = Number((tx.usdtSent + take).toFixed(2));
        tx.txHash = tr.txHash;
        tx.settlements = [...(tx.settlements || []), { id: `${tr.chain}-${tr.txHash.slice(0, 6)}`, usdt: take, time: nowHHMM() }];
        left = Number((left - take).toFixed(2));
        if (tx.usdtExpected - tx.usdtSent <= 0.005) {
          tx.usdtSent = tx.usdtExpected;
          tx.status = 'SETTLED';
          tx.settledAtMs = Date.now();
          tx.duration = tx.createdAtMs ? formatSlaDuration(tx.createdAtMs, tx.settledAtMs) : undefined;
          stalledMonitor.clearAlert(tx.id);
          stalledEscalator.clear(tx.id);
          tx.notes = `Auto-Wallet (${tr.chain}) ${tr.txHash.slice(0, 10)}…`;
          settledList.push(tx);
        } else {
          tx.status = 'SHORT';
          const shortRem = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
          tx.notes = `Auto-Wallet (-${take} ${tr.symbol}) · ส่งขาดอีก ${fmtNum(shortRem)} USDT`;
          shortList.push(tx);
        }
      }
      if (left > 0.005) {
        const targetRoomObj = getRoom(state, targetChat);
        const maxExisting = state.transactions.reduce((m, t) => {
          const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
          return n > m ? n : m;
        }, state.live ? 0 : 45);
        const nextNum = Math.max(Number(state.txSeq) || 0, maxExisting) + 1;
        state.txSeq = nextNum;
        state.transactions.unshift({
          id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
          thb: 0,
          usdtExpected: 0,
          usdtSent: left,
          rate: Number(targetRoomObj.rate || state.rate || 34),
          chatId: targetChat,
          roomTitle: targetRoomObj.title,
          operator: 'AUTO-WALLET',
          bank: tr.chain,
          account: `${tr.txHash.slice(0, 10)}…`,
          txHash: tr.txHash,
          sender: 'AUTO-WALLET',
          time: nowHHMM(),
          createdAtMs: Date.now(),
          settledAtMs: Date.now(),
          slipDate: formatThaiSlipDateTime(),
          dateMismatch: false,
          status: 'SETTLED',
          isOutgoingPayout: true,
          confidence: 100,
          fingerprint: `WALLET-OUT-${tr.chain}-${tr.txHash}`,
          settlements: [{ id: `${tr.chain}-${tr.txHash.slice(0, 6)}`, usdt: left, time: nowHHMM() }],
          notes: `Auto-Wallet (${tr.chain}) ส่งเกินสะสม +${fmtNum(left)} USDT`,
        });
      }
      saveState(state);
      for (const b of [...settledList, ...shortList]) {
        void syncBillCardInChat(b);
      }

      const roomLabel = liveRoomLabelFor(targetChat);
      const card = buildAutoWalletTransferCard({
        transfer: tr,
        settledTxIds: settledList.map((t) => t.id),
        room: roomLabel,
      });
      const primaryTx = settledList[0] || {
        id: `#${tr.chain}`,
        bank: tr.chain,
        thb: Math.round(tr.amountUsdt * Number(state.rate || 34)),
        usdtSent: tr.amountUsdt,
        usdtExpected: tr.amountUsdt,
        rate: Number(state.rate || 34),
      };

      const enrichedWalletCard = withDailyTotalsCard({ text: card.text, parse_mode: 'HTML' }, targetChat);
      if (LIVE_BANNER_MODE !== 'off') {
        await sendLiveBannerCard(
          liveTxData('TX_SETTLED', primaryTx, roomLabel, targetChat),
          enrichedWalletCard,
          { chatId: targetChat, replyMarkup: card.reply_markup, event: `wallet-auto-${tr.chain.toLowerCase()}`, semantic: 'settled' }
        );
      } else {
        await sendTelegramPayload(
          CFG,
          { ...enrichedWalletCard, media: 'settled.mp4' },
          { event: `wallet-auto-${tr.chain.toLowerCase()}`, overrideChatId: targetChat, replyMarkup: card.reply_markup, semantic: 'settled' }
        );
      }
    }
  } catch (err) {
    console.warn('[wallet-watcher] poll error:', err?.message || err);
  } finally {
    walletPollingBusy = false;
  }
}, WALLET_POLL_INTERVAL_MS);
walletTimer.unref();

async function ensureCanonicalTelegramWebhook(token, currentBotInfo = null) {
  const publicBase = String(process.env.RENDER_EXTERNAL_URL || process.env.CE_PUBLIC_API_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!token || !/^https:\/\//i.test(publicBase)) return currentBotInfo;
  const expectedWebhookUrl = `${publicBase}/api/telegram/webhook`;
  const info = currentBotInfo || (await verifyTelegramBot(token))?.bot || null;
  if (info?.webhookUrl === expectedWebhookUrl) return info;
  const bound = await bindTelegramWebhook(token, expectedWebhookUrl);
  if (bound.ok && bound.bot) {
    saveRuntimeSettings(CFG, { botInfo: bound.bot });
    console.log(`🔗 [Telegram Bot] Auto-healed webhook -> ${expectedWebhookUrl}`);
    return bound.bot;
  }
  return info;
}

async function bootstrapTelegramBotOnStart() {
  const token = String(CFG.integrations?.telegram?.token || '').trim();
  if (!token) return;
  try {
    const verified = await verifyTelegramBot(token);
    let activeBot = verified?.ok ? verified.bot : null;
    if (activeBot) {
      saveRuntimeSettings(CFG, { botInfo: activeBot });
      console.log(`🤖 [Telegram Bot] Verified @${activeBot.username} (webhook: ${activeBot.webhookUrl || 'none'})`);
      activeBot = await ensureCanonicalTelegramWebhook(token, activeBot);
    }
    if (CFG.integrations?.telegram?.chatId) {
      const restored = await restoreRoomPinFromTelegram(CFG.integrations.telegram.chatId);
      if (restored) {
        console.log(`📌 [Telegram Bot] Auto-restored PIN (${state.pinnedBank?.code} · ${state.pinnedBank?.account}) from OPS_CHAT_ID pinned_message`);
      }
    }

    const portalBase = (process.env.CE_WEB_URL || 'https://ce-vault-2026.vercel.app').replace(/\/+$/, '');
    await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands: [
          { command: 'links', description: '🔗 หน้ารวมลิงก์หลัก & ช่องทางติดต่อ VIP' },
          { command: 'register', description: '👑 สมัครสมาชิก VIP & ออกบัตรประจำตัว' },
          { command: 'pin', description: '📌 ขอบัญชีโอนเงิน / ปักหมุดบัญชีใหม่' },
          { command: 'rate', description: '💱 เช็กเรทสด Binance TH / ตั้งเรทห้อง' },
          { command: 'calc', description: '🧮 คำนวณยอดเงิน & ออกใบเสนอราคาด่วน' },
          { command: 'setwallet', description: '💎 ผูกกระเป๋ารับเหรียญลูกค้าประจำห้อง' },
          { command: 'pending', description: '⏳ คิวบิลค้างโอนรวมทุกห้อง & ตัดบิลด่วน' },
          { command: 'bill', description: '🧾 เช็กสถานะบิลล่าสุดในห้อง' },
          { command: 'status', description: '📊 ดูแบนเนอร์สรุปยอดสะสมวันนี้' },
          { command: 'welcome', description: '✨ การ์ดต้อนรับ & ปุ่มเมนูทางลัด' },
          { command: 'wallet', description: '🔐 ผูกกระเป๋าโอนออกของร้านตัดบิลออโต้' },
          { command: 'clearbal', description: '🧹 ล้างยอดสะสมห้อง (ยืนยัน 2 ขั้น · เก็บประวัติบิล)' },
          { command: 'closecycle', description: '🔄 ปิดกะ/เปิดรอบงานใหม่ & ส่งรายงานสรุป' },
          { command: 'admin', description: '🛡️ จัดการรายชื่อแอดมินประจำห้อง' },
          { command: 'bots', description: '🤖 สถานะระบบบอทอัจฉริยะ' },
        ],
      }),
    }).catch(() => null);

    await fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        menu_button: {
          type: 'web_app',
          text: '👑 สมัครสมาชิก',
          web_app: { url: `${portalBase}/register.html` },
        },
      }),
    }).catch(() => null);
  } catch (err) {
    console.warn('[Telegram Bot] startup bootstrap warning:', err?.message || err);
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ [CE-Vault API Server] listening on http://0.0.0.0:${PORT} (/api/healthz)`);
  void bootstrapTelegramBotOnStart();
  setTimeout(() => {
    void warmupOcrEngine();
  }, 1500).unref();
  const renderExternalUrl = String(process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (renderExternalUrl && process.env.CE_DISABLE_KEEPALIVE !== '1') {
    setInterval(() => {
      fetch(`${renderExternalUrl}/api/healthz`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
      const tk = String(CFG.integrations?.telegram?.token || '').trim();
      if (tk) void ensureCanonicalTelegramWebhook(tk);
    }, 10 * 60 * 1000).unref();
  }
});
