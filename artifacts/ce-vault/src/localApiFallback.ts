// Transparent client-side API & real Telegram Bot engine for static hosts (e.g., GitHub Pages).
// Supports connecting to a custom Backend API URL OR running standalone in-browser with real api.telegram.org calls.
import {
  findBankMeta,
  parseSmartPinText,
  formatSmartPinCard,
  formatCeTransactionCard,
  formatThaiSlipDateTime,
} from './utils/smartPin';
import {
  formatPinCard,
  formatTxCard,
  CE_TEMPLATES,
  type TelegramCardPayload,
} from './ce-vault-messages';
import {
  rateAndSummaryKeyboard,
  keyboardForStatus,
  safeHtmlCaption,
  type InlineKeyboardMarkup,
} from './telegram-sender';
import { DEFAULT_BOT_FLEET, StoredBotRecord } from './constants/botFleetSeed';

const STORAGE_KEY = 'ce_vault_state_v1';
const SETTINGS_KEY = 'ce_vault_settings_v1';
const BOT_FLEET_KEY = 'ce_vault_bot_fleet_v1';

interface BotInfo {
  id: number;
  firstName: string;
  username: string;
  canJoinGroups: boolean;
  webhookUrl?: string;
  pendingUpdates?: number;
}

interface DeliveryEntry {
  id: string;
  timestamp: string;
  event: string;
  chatId: string;
  ok: boolean;
  messageId: number | null;
  status: number;
  latencyMs: number;
  detail: string;
}

interface LocalRoomWalletEntry {
  chatId: string;
  title: string;
  customerWallet: {
    network: string;
    address: string;
    isOnChain: boolean;
    updatedBy: string;
    updatedAt: string;
  } | null;
}

export interface CustomHubLink {
  id: string;
  title: string;
  desc?: string;
  badge?: string;
  url: string;
}

interface LocalSettings {
  botToken: string;
  chatId: string;
  botInfo: BotInfo | null;
  rateSpread: number;
  customApiBaseUrl: string;
  customBotNotice: string;
  customHubLinks: CustomHubLink[];
  adminWhitelist: string[];
  roomWallets: LocalRoomWalletEntry[];
  notifyEvents: {
    onScan: boolean;
    onSettle: boolean;
    onMismatch: boolean;
    onNewCycle: boolean;
  };
  deliveryLog: DeliveryEntry[];
}

const DEFAULT_SETTINGS: LocalSettings = {
  botToken: '',
  chatId: '',
  botInfo: null,
  rateSpread: 0.3,
  customApiBaseUrl: '',
  customBotNotice: '',
  customHubLinks: [],
  adminWhitelist: [],
  roomWallets: [],
  notifyEvents: {
    onScan: true,
    onSettle: true,
    onMismatch: true,
    onNewCycle: true,
  },
  deliveryLog: [],
};

const DEFAULT_STATE = {
  cycle: 'CE44',
  limitThb: 500000,
  rate: 43.0,
  marketRate: 42.65,
  rateMode: 'auto',
  autoRateSeeded: false,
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
      settlements: [] as Array<{ id: string; usdt: number; time: string }>,
      notes: 'OCR ✓, Bank Match ✓, Limit ✓',
      overrideReason: undefined as string | undefined,
      slipDate: undefined as string | undefined,
      dateMismatch: false as boolean | undefined,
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
      notes: 'รอส่ง USDT ส่วนที่เหลือ (Remaining) 118.56 USDT',
      overrideReason: undefined as string | undefined,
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
      notes: 'ส่งขาด (Shortfall) ▼ 2.56 USDT — รอส่งเพิ่ม (Pending Top-up)',
      overrideReason: undefined as string | undefined,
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
      notes: 'บัญชีในสลิป (Slip) KTB ≠ บัญชี PIN วันนี้ (BBL)',
      overrideReason: undefined as string | undefined,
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
      notes: 'โอนเหรียญครบสมบูรณ์ (Settlement Completed)',
      overrideReason: undefined as string | undefined,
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
      notes: 'ความแม่นยำ OCR ต่ำ (72% · Low Confidence) — รอตรวจสอบ (Review Required)',
      overrideReason: undefined as string | undefined,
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
      notes: 'โอนเหรียญครบสมบูรณ์ (Settlement Completed)',
      overrideReason: undefined as string | undefined,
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
      notes: 'โอนเหรียญครบสมบูรณ์ (Settlement Completed)',
      overrideReason: undefined as string | undefined,
    },
  ],
  cycleHistory: [
    { cycle: 'CE43', closedAt: '12 ก.ย. 69 · 23:55', receivedThb: 482000, sentUsdt: 11209.3, profitThb: 9120.5, settledCount: 38 },
  ],
  preRegistrations: [] as Array<{
    id: string;
    cardId: string;
    room: string;
    fullName: string;
    nationalId: string;
    pinCode: string;
    startDate: string;
    bankCode: string;
    bankName: string;
    accountNo: string;
    phone: string;
    email: string;
    createdAt: string;
  }>,
};

type VaultState = typeof DEFAULT_STATE;

const origFetch = window.fetch.bind(window);
let staticMode: boolean | null = null;
const market: {
  rate: number | null;
  source: string | null;
  bid: number | null;
  ask: number | null;
  high24h: number | null;
  low24h: number | null;
  changePercent: number | null;
  updatedAt: string | null;
} = {
  rate: null,
  source: 'Binance TH',
  bid: null,
  ask: null,
  high24h: null,
  low24h: null,
  changePercent: null,
  updatedAt: null,
};

function maskSecret(token: string): string {
  const s = String(token || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••••••';
  const colonIdx = s.indexOf(':');
  if (colonIdx > 0) return `${s.slice(0, colonIdx)}:••••••••${s.slice(-4)}`;
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

function loadSettings(): LocalSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        notifyEvents: { ...DEFAULT_SETTINGS.notifyEvents, ...(parsed.notifyEvents || {}) },
        deliveryLog: Array.isArray(parsed.deliveryLog) ? parsed.deliveryLog.slice(0, 15) : [],
      };
    }
  } catch {
    /* ignore */
  }
  return structuredClone(DEFAULT_SETTINGS);
}

function saveSettings(s: LocalSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

function loadState(): VaultState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return structuredClone(DEFAULT_STATE);
}

function saveState(s: VaultState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

function loadBotFleet(): StoredBotRecord[] {
  try {
    const raw = localStorage.getItem(BOT_FLEET_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_BOT_FLEET.map((b) => ({ ...b, lastRunAt: new Date().toISOString() }));
}

function saveBotFleet(bots: StoredBotRecord[]) {
  try {
    localStorage.setItem(BOT_FLEET_KEY, JSON.stringify(bots));
  } catch {
    /* ignore */
  }
}

function sanitizeBrowserBot(bot: StoredBotRecord) {
  const hasCustomToken = Boolean(bot.customToken);
  return {
    slug: bot.slug,
    name: bot.name,
    handle: bot.handle,
    category: bot.category,
    roleTh: bot.roleTh,
    roleEn: bot.roleEn,
    status: bot.status,
    owner: bot.owner,
    queueDepth: bot.queueDepth,
    successCount: bot.successCount,
    failureCount: bot.failureCount,
    modes: bot.modes,
    latestError: bot.latestError,
    autoNotify: Boolean(bot.autoNotify),
    lastRunAt: bot.lastRunAt,
    telegramRoute: {
      usesCustomToken: hasCustomToken,
      maskedToken: hasCustomToken ? maskSecret(bot.customToken) : maskSecret(settings.botToken),
      chatId: bot.customChatId || settings.chatId || '',
      ready: Boolean((bot.customToken || settings.botToken) && (bot.customChatId || settings.chatId)),
    },
  };
}

function summarizeBrowserFleet(bots: StoredBotRecord[]) {
  return {
    total: bots.length,
    active: bots.filter((b) => b.status === 'active').length,
    paused: bots.filter((b) => b.status === 'paused').length,
    maintenance: bots.filter((b) => b.status === 'maintenance').length,
    error: bots.filter((b) => b.status === 'error').length,
    totalQueue: bots.reduce((s, b) => s + Number(b.queueDepth || 0), 0),
    totalSuccess: bots.reduce((s, b) => s + Number(b.successCount || 0), 0),
  };
}

let settings: LocalSettings = loadSettings();
let state: VaultState = loadState();
let botFleet: StoredBotRecord[] = loadBotFleet();

function nowHHMM(): string {
  // Thai time (UTC+7) — same clock as slip timestamps
  return formatThaiSlipDateTime().split(' ')[1];
}

function rebaseSeed(s: VaultState, rate: number) {
  s.rate = rate;
  for (const tx of s.transactions) {
    const oldExpected = tx.usdtExpected || 1;
    const ratio = tx.usdtSent / oldExpected;
    tx.rate = rate;
    tx.usdtExpected = Number((tx.thb / rate).toFixed(2));
    if (tx.status === 'SETTLED') tx.usdtSent = tx.usdtExpected;
    else if (tx.status === 'SHORT') tx.usdtSent = Number(Math.max(0, tx.usdtExpected - 2.56).toFixed(2));
    else tx.usdtSent = Number((tx.usdtExpected * ratio).toFixed(2));
    for (const se of tx.settlements || []) se.usdt = Number((tx.usdtSent / Math.max(1, tx.settlements.length)).toFixed(2));
  }
  const shortTx = s.transactions.find((t) => t.status === 'SHORT');
  if (shortTx) {
    shortTx.notes = `ส่งขาด (Shortfall) ▼ ${(shortTx.usdtExpected - shortTx.usdtSent).toFixed(2)} USDT — รอส่งเพิ่ม (Pending Top-up)`;
  }
}

async function refreshBrowserMarket() {
  const sources: Array<
    () => Promise<{ rate: number; source: string; bid?: number; ask?: number; high24h?: number; low24h?: number; changePercent?: number }>
  > = [
    async () => {
      const r = await origFetch('https://api.binance.th/api/v1/ticker/24hr?symbol=USDTTHB');
      const j = await r.json();
      const last = Number(j?.lastPrice);
      if (!last) throw new Error('no price');
      return {
        rate: Number(last.toFixed(2)),
        source: 'Binance TH',
        bid: Number(j.bidPrice || last),
        ask: Number(j.askPrice || last),
        high24h: Number(j.highPrice || last),
        low24h: Number(j.lowPrice || last),
        changePercent: Number(j.priceChangePercent || 0),
      };
    },
    async () => {
      const r = await origFetch('https://api.binance.th/api/v1/ticker/price?symbol=USDTTHB');
      const j = await r.json();
      const p = Number(j?.price);
      if (!p) throw new Error('no price');
      return { rate: Number(p.toFixed(2)), source: 'Binance TH' };
    },
    async () => {
      const r = await origFetch('https://api.bitkub.com/api/v3/market/ticker?sym=USDT_THB');
      const j = await r.json();
      const last = Number(Array.isArray(j) ? j[0]?.last : NaN);
      if (!last) throw new Error('no price');
      return { rate: Number(last.toFixed(2)), source: 'Bitkub (fallback)' };
    },
    async () => {
      const r = await origFetch('https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=thb');
      const j = await r.json();
      const last = Number(j?.tether?.thb);
      if (!last) throw new Error('no price');
      return { rate: Number(last.toFixed(2)), source: 'CoinGecko (fallback)' };
    },
  ];

  for (const fn of sources) {
    try {
      const m = await fn();
      market.rate = m.rate;
      market.source = m.source;
      market.bid = m.bid ?? m.rate;
      market.ask = m.ask ?? m.rate;
      market.high24h = m.high24h ?? m.rate;
      market.low24h = m.low24h ?? m.rate;
      market.changePercent = m.changePercent ?? 0;
      market.updatedAt = new Date().toISOString();
      state.marketRate = m.rate;
      const autoDesk = Number((m.rate + settings.rateSpread).toFixed(2));
      if (!state.autoRateSeeded) {
        rebaseSeed(state, autoDesk);
        state.autoRateSeeded = true;
        state.rateMode = 'auto';
      } else if (state.rateMode === 'auto') {
        state.rate = autoDesk;
      }
      saveState(state);
      return;
    } catch {
      /* try next */
    }
  }
}

async function browserVerifyBot(token: string) {
  const clean = String(token || '').trim();
  if (!clean) {
    return { ok: false, description: 'กรุณาระบุ BOT_TOKEN ก่อนตรวจสอบ (Please provide BOT_TOKEN)' };
  }
  const t0 = Date.now();
  try {
    const [r, whRes] = await Promise.all([
      origFetch(`https://api.telegram.org/bot${clean}/getMe`),
      origFetch(`https://api.telegram.org/bot${clean}/getWebhookInfo`).catch(() => null),
    ]);
    const j = await r.json();
    const whJson = whRes ? await whRes.json().catch(() => null) : null;
    const latencyMs = Date.now() - t0;
    if (!r.ok || !j.ok) {
      return { ok: false, status: r.status, latencyMs, description: j.description || `HTTP ${r.status}` };
    }
    return {
      ok: true,
      latencyMs,
      bot: {
        id: j.result.id as number,
        firstName: j.result.first_name as string,
        username: j.result.username as string,
        canJoinGroups: Boolean(j.result.can_join_groups),
        webhookUrl: whJson?.ok ? ((whJson.result?.url as string) || '') : '',
        pendingUpdates: whJson?.ok ? Number(whJson.result?.pending_update_count || 0) : 0,
      },
    };
  } catch (err) {
    return { ok: false, description: String(err) };
  }
}

async function browserDetectChats(token: string) {
  const clean = String(token || '').trim();
  if (!clean) {
    return { ok: false, description: 'กรุณาระบุ BOT_TOKEN ก่อนดึงรายการแชท (Please provide BOT_TOKEN)' };
  }
  try {
    const r = await origFetch(`https://api.telegram.org/bot${clean}/getUpdates?limit=30`);
    const j = await r.json();
    if (!r.ok || !j.ok) {
      if (r.status === 409) {
        return {
          ok: false,
          webhookActive: true,
          description:
            'บอทนี้ผูก Webhook ใช้งานจริงอยู่ (Active Webhook Detected) — ระบบจะไม่ลบ Webhook เดิม กรุณากรอก Chat ID โดยตรงเพื่อส่งข้อความ (Enter Chat ID directly)',
        };
      }
      return { ok: false, description: j.description || `HTTP ${r.status}` };
    }
    const seen = new Map<string, { id: string; title: string; username: string | null; type: string }>();
    for (const upd of j.result || []) {
      const chat =
        upd.message?.chat || upd.channel_post?.chat || upd.my_chat_member?.chat || upd.edited_message?.chat;
      if (chat && chat.id !== undefined) {
        const idStr = String(chat.id);
        seen.set(idStr, {
          id: idStr,
          title: chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || idStr,
          username: chat.username || null,
          type: chat.type || 'unknown',
        });
      }
    }
    return { ok: true, chats: Array.from(seen.values()) };
  } catch (err) {
    return { ok: false, description: String(err) };
  }
}

const ANIM_CACHE_KEY = 'ce_vault_tg_anim_cache_v1';
const browserAnimFileIdCache = new Map<string, string>();
try {
  const rawCache = localStorage.getItem(ANIM_CACHE_KEY);
  if (rawCache) {
    for (const [k, v] of Object.entries(JSON.parse(rawCache) as Record<string, string>)) {
      if (v) browserAnimFileIdCache.set(k, v);
    }
  }
} catch {
  /* ignore */
}

function saveBrowserAnimCache() {
  try {
    localStorage.setItem(ANIM_CACHE_KEY, JSON.stringify(Object.fromEntries(browserAnimFileIdCache)));
  } catch {
    /* ignore */
  }
}

async function browserSendTelegram(
  text: string,
  event = 'notification',
  overrideToken?: string,
  overrideChatId?: string,
  parseMode: 'HTML' | '' = 'HTML',
  replyMarkup?: InlineKeyboardMarkup
) {
  const token = String(overrideToken || settings.botToken || '').trim();
  const chatId = String(overrideChatId || settings.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID (Missing Bot Token or Chat ID)' };
  }
  const t0 = Date.now();
  try {
    const reqBody: Record<string, unknown> = { chat_id: chatId, text };
    if (parseMode) reqBody.parse_mode = parseMode;
    if (replyMarkup) reqBody.reply_markup = replyMarkup;
    let r = await origFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody),
    });
    let j = await r.json().catch(() => ({}));
    if (!r.ok && parseMode && /can't parse entities/i.test(String(j?.description || ''))) {
      const fbBody: Record<string, unknown> = { chat_id: chatId, text: text.replace(/<[^>]+>/g, '') };
      if (replyMarkup) fbBody.reply_markup = replyMarkup;
      r = await origFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fbBody),
      });
      j = await r.json().catch(() => ({}));
    }
    const latencyMs = Date.now() - t0;
    const entry: DeliveryEntry = {
      id: `TG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      event,
      chatId,
      ok: Boolean(r.ok && j.ok),
      messageId: j?.result?.message_id || null,
      status: r.status,
      latencyMs,
      detail: r.ok && j.ok ? `Message #${j.result.message_id}` : j.description || `HTTP ${r.status}`,
    };
    settings.deliveryLog = [entry, ...(settings.deliveryLog || [])].slice(0, 15);
    saveSettings(settings);
    if (!r.ok || !j.ok) {
      return { ok: false, status: r.status, latencyMs, description: entry.detail, entry };
    }
    return {
      ok: true,
      latencyMs,
      messageId: j.result.message_id as number,
      chatTitle: (j.result.chat?.title || j.result.chat?.first_name || chatId) as string,
      entry,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const detail = String(err);
    const entry: DeliveryEntry = {
      id: `TG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      event,
      chatId,
      ok: false,
      messageId: null,
      status: 0,
      latencyMs,
      detail,
    };
    settings.deliveryLog = [entry, ...(settings.deliveryLog || [])].slice(0, 15);
    saveSettings(settings);
    return { ok: false, latencyMs, description: detail, entry };
  }
}

async function browserSendTelegramPayload(
  payload: TelegramCardPayload | string,
  event = 'notification',
  overrideToken?: string,
  overrideChatId?: string,
  replyMarkup?: InlineKeyboardMarkup
) {
  const card: TelegramCardPayload =
    typeof payload === 'string' ? { text: payload, parse_mode: 'HTML' } : payload;
  const kb = replyMarkup ?? rateAndSummaryKeyboard();
  if (!card.media) {
    return browserSendTelegram(card.text, event, overrideToken, overrideChatId, card.parse_mode || 'HTML', kb);
  }

  const token = String(overrideToken || settings.botToken || '').trim();
  const chatId = String(overrideChatId || settings.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID (Missing Bot Token or Chat ID)' };
  }

  const fileName = card.media.replace(/^media\//i, '');
  const cacheKey = `${token.slice(-8)}:${fileName}`;
  const cachedFileId = browserAnimFileIdCache.get(cacheKey);
  const t0 = Date.now();

  const safeCap = safeHtmlCaption(card.text);

  const uploadMediaBlob = async () => {
    const baseUrl = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
    const mediaUrl = `${baseUrl.replace(/\/$/, '')}/media/${fileName}`;
    const mediaRes = await origFetch(mediaUrl);
    if (!mediaRes.ok) throw new Error(`media_not_found:${fileName}`);
    const blob = await mediaRes.blob();
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', safeCap.caption);
    if (safeCap.parseMode) form.append('parse_mode', card.parse_mode || safeCap.parseMode);
    form.append('width', '960');
    form.append('height', '540');
    form.append('reply_markup', JSON.stringify(kb));
    form.append('animation', new Blob([blob], { type: 'video/mp4' }), fileName);
    return origFetch(`https://api.telegram.org/bot${token}/sendAnimation`, {
      method: 'POST',
      body: form,
    });
  };

  try {
    let r: Response;
    let usedCache = false;
    if (cachedFileId) {
      r = await origFetch(`https://api.telegram.org/bot${token}/sendAnimation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          animation: cachedFileId,
          caption: safeCap.caption,
          ...(safeCap.parseMode ? { parse_mode: card.parse_mode || safeCap.parseMode } : {}),
          width: 960,
          height: 540,
          reply_markup: kb,
        }),
      });
      usedCache = true;
    } else {
      r = await uploadMediaBlob();
    }

    let j = await r.json().catch(() => ({}));
    if ((!r.ok || !j.ok) && usedCache) {
      browserAnimFileIdCache.delete(cacheKey);
      saveBrowserAnimCache();
      usedCache = false;
      r = await uploadMediaBlob();
      j = await r.json().catch(() => ({}));
    }

    if (!r.ok || !j.ok) {
      return browserSendTelegram(card.text, event, overrideToken, overrideChatId, card.parse_mode || 'HTML', kb);
    }

    const returnedFileId = j.result?.animation?.file_id || j.result?.document?.file_id;
    if (returnedFileId) {
      browserAnimFileIdCache.set(cacheKey, returnedFileId);
      saveBrowserAnimCache();
    }
    const latencyMs = Date.now() - t0;
    const entry: DeliveryEntry = {
      id: `TG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      event: `${event}:${fileName}`,
      chatId,
      ok: true,
      messageId: j.result.message_id as number,
      status: r.status,
      latencyMs,
      detail: `Animation #${j.result.message_id}${usedCache ? ' (cached)' : ''}`,
    };
    settings.deliveryLog = [entry, ...(settings.deliveryLog || [])].slice(0, 15);
    saveSettings(settings);
    return {
      ok: true,
      latencyMs,
      messageId: j.result.message_id as number,
      chatTitle: (j.result.chat?.title || j.result.chat?.first_name || chatId) as string,
      animation: fileName,
      cached: usedCache,
      entry,
    };
  } catch {
    return browserSendTelegram(card.text, event, overrideToken, overrideChatId, card.parse_mode || 'HTML', kb);
  }
}

const BROWSER_BANK_STYLE: Record<string, { th: string; color: string; file: string }> = {
  KBANK: { th: 'ธนาคารกสิกรไทย', color: '#44d895', file: 'assets/banks/kbank.png' },
  SCB: { th: 'ธนาคารไทยพาณิชย์', color: '#c084fc', file: 'assets/banks/scb.png' },
  BBL: { th: 'ธนาคารกรุงเทพ', color: '#60a5fa', file: 'assets/banks/bbl.png' },
  KTB: { th: 'ธนาคารกรุงไทย', color: '#3fe0ff', file: 'assets/banks/ktb.png' },
  BAY: { th: 'ธนาคารกรุงศรีอยุธยา', color: '#f0d77b', file: 'assets/banks/bay.png' },
};

function loadBrowserImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function browserSendDynamicPinPhoto(params: {
  code: string;
  thaiBank?: string;
  account: string;
  holder: string;
  limitThb?: number;
  rate?: number;
  overrideChatId?: string;
}) {
  const pinPayload = formatPinCard({
    code: params.code,
    thaiBank: params.thaiBank,
    account: params.account,
    holder: params.holder,
    limitThb: params.limitThb,
    rate: params.rate,
  });
  const kb = rateAndSummaryKeyboard();
  const token = String(settings.botToken || '').trim();
  const chatId = String(params.overrideChatId || settings.chatId || '').trim();
  if (!token || !chatId) {
    return browserSendTelegramPayload(pinPayload, 'smart-pin', undefined, params.overrideChatId, kb);
  }

  const t0 = Date.now();
  try {
    const baseUrl = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/').replace(/\/$/, '');
    const tplImg = await loadBrowserImg(`${baseUrl}/assets/pin-template.png`);
    const canvas = document.createElement('canvas');
    canvas.width = 1376;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no_2d_ctx');
    ctx.drawImage(tplImg, 0, 0, 1376, 768);

    const upperCode = String(params.code || 'BANK').toUpperCase();
    const bMeta = BROWSER_BANK_STYLE[upperCode];
    const cardX = 104;
    const cardY = 470;
    const iconSize = 120;
    const iconX = cardX + 28;
    const iconY = cardY + Math.round((195 - iconSize) / 2);
    const textX = iconX + iconSize + 24;

    if (bMeta) {
      try {
        const bImg = await loadBrowserImg(`${baseUrl}/${bMeta.file}`);
        ctx.drawImage(bImg, iconX, iconY, iconSize, iconSize);
      } catch {
        /* ignore icon failure */
      }
    }

    const bankTitle = bMeta ? `${bMeta.th} (${upperCode})` : `${params.thaiBank || upperCode} (${upperCode})`;
    ctx.fillStyle = bMeta?.color || '#3fe0ff';
    ctx.font = '700 25px "Noto Sans Thai", "Sarabun", sans-serif';
    ctx.fillText(bankTitle, textX, cardY + 56);

    ctx.fillStyle = '#f4f7fa';
    ctx.font = '800 38px "Space Grotesk", "Noto Sans", sans-serif';
    ctx.fillText(params.account, textX, cardY + 108);

    const subParts = [params.holder];
    if (params.limitThb) subParts.push(`วงเงิน ฿${Number(params.limitThb).toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
    if (params.rate) subParts.push(`เรท ${Number(params.rate).toFixed(2)}`);
    ctx.fillStyle = '#f0d77b';
    ctx.font = '600 22px "Noto Sans Thai", "Sarabun", sans-serif';
    ctx.fillText(subParts.join('  ·  '), textX, cardY + 154);

    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) throw new Error('toBlob_failed');

    const safePinCap = safeHtmlCaption(pinPayload.text);
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', safePinCap.caption);
    if (safePinCap.parseMode) form.append('parse_mode', safePinCap.parseMode);
    form.append('reply_markup', JSON.stringify(kb));
    form.append('photo', pngBlob, `pin-${upperCode.toLowerCase()}.png`);

    const r = await origFetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      return browserSendTelegramPayload(pinPayload, 'smart-pin', undefined, params.overrideChatId, kb);
    }
    const latencyMs = Date.now() - t0;
    const entry: DeliveryEntry = {
      id: `TG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      event: `smart-pin:pin-${upperCode.toLowerCase()}.png`,
      chatId,
      ok: true,
      messageId: j.result.message_id as number,
      status: r.status,
      latencyMs,
      detail: `Photo #${j.result.message_id}`,
    };
    settings.deliveryLog = [entry, ...(settings.deliveryLog || [])].slice(0, 15);
    saveSettings(settings);
    return {
      ok: true,
      latencyMs,
      messageId: j.result.message_id as number,
      chatTitle: (j.result.chat?.title || j.result.chat?.first_name || chatId) as string,
      entry,
    };
  } catch {
    return browserSendTelegramPayload(pinPayload, 'smart-pin', undefined, params.overrideChatId);
  }
}

function computeSummary(s: VaultState) {
  const activeStatuses = new Set(['READY', 'PENDING', 'SETTLED', 'SHORT']);
  let usedThb = 0;
  let receivedThb = 0;
  let sentUsdt = 0;
  let pendingUsdt = 0;
  let shortUsdt = 0;

  const counts: Record<string, number> = {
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

  for (const tx of s.transactions) {
    counts[tx.status] = (counts[tx.status] || 0) + 1;
    if (activeStatuses.has(tx.status)) {
      usedThb += Number(tx.thb || 0);
      if (!(tx as any).clearedAt) receivedThb += Number(tx.thb || 0);
    }
    if ((tx as any).clearedAt) continue; // ล้างยอดแล้ว — ไม่นับในยอดรวม (เก็บบิลไว้)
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

  const remainingThb = Math.max(0, s.limitThb - usedThb);
  const spreadPerUsdt = Math.max(0.15, Number(s.rate) - Number(s.marketRate || s.rate - 0.35));
  const profitThb = Number((sentUsdt * spreadPerUsdt).toFixed(2));
  const usedPercent = Math.min(100, Number(((usedThb / s.limitThb) * 100).toFixed(1)));

  return {
    cycle: s.cycle,
    limitThb: s.limitThb,
    usedThb,
    remainingThb,
    usedPercent,
    receivedThb,
    sentUsdt: Number(sentUsdt.toFixed(2)),
    pendingUsdt: Number(pendingUsdt.toFixed(2)),
    negativeUsdt: Number((-shortUsdt).toFixed(2)),
    shortUsdt: Number(shortUsdt.toFixed(2)),
    profitThb,
    rate: s.rate,
    marketRate: s.marketRate,
    pinnedBank: s.pinnedBank,
    live: Boolean((s as { live?: boolean }).live),
    counts,
  };
}

function jsonRes(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

let marketInitPromise: Promise<void> | null = null;

async function handleLocalApi(pathname: string, searchParams: URLSearchParams, init?: RequestInit): Promise<Response> {
  if (!marketInitPromise) {
    marketInitPromise = refreshBrowserMarket();
  }
  await marketInitPromise;

  const method = (init?.method || 'GET').toUpperCase();
  const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : {};
  const tgEnabled = Boolean(settings.botToken && settings.chatId);

  if (method === 'GET' && (pathname === '/api/healthz' || pathname === '/api/health')) {
    const summary = computeSummary(state);
    return jsonRes(200, {
      status: 'ok',
      service: 'ce-vault-browser-engine',
      cycle: state.cycle,
      rate: state.rate,
      rateMode: state.rateMode || 'auto',
      marketRate: market.rate ?? state.marketRate,
      pinnedBank: state.pinnedBank.code,
      txCount: state.transactions.length,
      usedPercent: summary.usedPercent,
      timestamp: new Date().toISOString(),
    });
  }

  if (method === 'GET' && pathname === '/api/config') {
    return jsonRes(200, {
      ok: true,
      rateSpread: settings.rateSpread,
      rateMode: state.rateMode || 'auto',
      autoSecrets: {
        SESSION_SECRET: 'browser-sandbox',
        CE_VAULT_PII_ENCRYPTION_KEY: 'browser-sandbox',
      },
      integrations: {
        storage: { enabled: true, mode: 'browser-localStorage' },
        marketRate: { enabled: true, source: market.source || 'Bitkub / CoinGecko' },
        telegram: {
          enabled: tgEnabled,
          hasToken: Boolean(settings.botToken),
          maskedToken: maskSecret(settings.botToken),
          chatId: settings.chatId,
          botInfo: settings.botInfo,
        },
        supabase: { enabled: false },
      },
    });
  }

  if (method === 'GET' && pathname === '/api/links-config') {
    return jsonRes(200, {
      ok: true,
      cycle: state.cycle,
      rate: state.rate,
      pinnedBank: state.pinnedBank?.code || '',
      pinnedBankName: state.pinnedBank?.name || state.pinnedBank?.code || '',
      notice: settings.customBotNotice || '',
      customLinks: settings.customHubLinks || [],
      rooms: [],
    });
  }

  if (method === 'GET' && pathname === '/api/settings') {
    return jsonRes(200, {
      ok: true,
      engineMode: 'browser-standalone',
      customApiBaseUrl: settings.customApiBaseUrl,
      customBotNotice: settings.customBotNotice || '',
      customHubLinks: settings.customHubLinks || [],
      adminWhitelist: settings.adminWhitelist || [],
      roomWallets: settings.roomWallets || [],
      rateSpread: settings.rateSpread,
      rateMode: state.rateMode || 'auto',
      telegram: {
        enabled: tgEnabled,
        hasToken: Boolean(settings.botToken),
        maskedToken: maskSecret(settings.botToken),
        chatId: settings.chatId,
        botInfo: settings.botInfo,
        customBotNotice: settings.customBotNotice || '',
        adminWhitelist: settings.adminWhitelist || [],
        notifyEvents: settings.notifyEvents,
        deliveryLog: settings.deliveryLog || [],
      },
      integrations: {
        storage: { enabled: true, mode: 'browser-localStorage' },
        marketRate: { enabled: true, source: market.source || 'Bitkub / CoinGecko' },
        telegram: { enabled: tgEnabled },
        supabase: { enabled: false },
      },
    });
  }

  if (method === 'POST' && pathname === '/api/settings') {
    if (typeof body.botToken === 'string' && !body.botToken.includes('••••')) {
      settings.botToken = body.botToken.trim();
      if (!settings.botToken) settings.botInfo = null;
    }
    if (body.clearToken === true) {
      settings.botToken = '';
      settings.botInfo = null;
    }
    if (typeof body.chatId === 'string') {
      settings.chatId = body.chatId.trim();
    }
    if (typeof body.customBotNotice === 'string') {
      settings.customBotNotice = body.customBotNotice.trim().slice(0, 220);
    }
    if (Array.isArray(body.customHubLinks)) {
      settings.customHubLinks = (body.customHubLinks as CustomHubLink[])
        .filter((x) => x && typeof x.title === 'string' && typeof x.url === 'string' && /^(https?:\/\/|tg:\/\/|\/)/i.test(x.url.trim()))
        .slice(0, 12)
        .map((x, idx) => ({
          id: String(x.id || `lnk-${idx + 1}`).trim().slice(0, 40),
          title: x.title.trim().slice(0, 80),
          desc: String(x.desc || '').trim().slice(0, 140),
          badge: String(x.badge || '').trim().slice(0, 24),
          url: x.url.trim().slice(0, 320),
        }));
    }
    if (Array.isArray(body.adminWhitelist)) {
      const normalizedAdmins: string[] = (body.adminWhitelist as unknown[])
        .map((x) => String(x || '').trim().replace(/^@/, '').toLowerCase())
        .filter(Boolean);
      settings.adminWhitelist = Array.from(new Set<string>(normalizedAdmins));
    }
    if (typeof body.customApiBaseUrl === 'string') {
      settings.customApiBaseUrl = body.customApiBaseUrl.trim().replace(/\/+$/, '');
      if (settings.customApiBaseUrl) staticMode = null;
    }
    if (body.notifyEvents && typeof body.notifyEvents === 'object') {
      settings.notifyEvents = { ...settings.notifyEvents, ...body.notifyEvents };
    }
    if (body.rateSpread !== undefined && !isNaN(Number(body.rateSpread))) {
      settings.rateSpread = Number(body.rateSpread);
      if (state.rateMode === 'auto' && market.rate) {
        state.rate = Number((market.rate + settings.rateSpread).toFixed(2));
        saveState(state);
      }
    }
    if (settings.botToken && !settings.botInfo) {
      const verified = await browserVerifyBot(settings.botToken);
      if (verified.ok && verified.bot) settings.botInfo = verified.bot;
    }
    saveSettings(settings);
    return jsonRes(200, {
      ok: true,
      customApiBaseUrl: settings.customApiBaseUrl,
      customBotNotice: settings.customBotNotice || '',
      customHubLinks: settings.customHubLinks || [],
      adminWhitelist: settings.adminWhitelist || [],
      roomWallets: settings.roomWallets || [],
      rateSpread: settings.rateSpread,
      telegram: {
        enabled: Boolean(settings.botToken && settings.chatId),
        hasToken: Boolean(settings.botToken),
        maskedToken: maskSecret(settings.botToken),
        chatId: settings.chatId,
        botInfo: settings.botInfo,
        customBotNotice: settings.customBotNotice || '',
        adminWhitelist: settings.adminWhitelist || [],
        notifyEvents: settings.notifyEvents,
        deliveryLog: settings.deliveryLog || [],
      },
    });
  }

  if (method === 'POST' && pathname === '/api/dashboard/customer-wallet') {
    const targetKey = String(body.chatId || settings.chatId || 'MAIN').trim();
    const act = String(body.action || 'set').toLowerCase();
    if (!Array.isArray(settings.roomWallets)) settings.roomWallets = [];
    if (act === 'clear') {
      settings.roomWallets = settings.roomWallets.filter((r) => r.chatId !== targetKey);
      saveSettings(settings);
      return jsonRes(200, { ok: true, cleared: true, roomWallets: settings.roomWallets });
    }
    const rawW = String(body.walletInput || '').trim();
    const trc = rawW.match(/\b(T[1-9A-HJ-NP-Za-km-z]{33})\b/);
    const evm = rawW.match(/\b(0x[a-fA-F0-9]{40})\b/);
    const uid = rawW.match(/^(?:(binance|okx|bitkub|bybit)\s*(?:uid)?|uid)?\s*[:#-]?\s*(\d{5,15})$/i);
    const sol = !trc && !evm && !uid ? rawW.match(/\b([1-9A-HJ-NP-Za-km-z]{43,44})\b/) : null;
    if (!trc && !evm && !uid && !sol) {
      return jsonRes(400, { ok: false, message: 'รูปแบบกระเป๋าไม่ถูกต้อง (รองรับ TRC20, BEP20/ERC20, Solana หรือ UID)' });
    }
    const network = trc
      ? 'TRC20'
      : evm
      ? rawW.toLowerCase().includes('erc20')
        ? 'ERC20'
        : 'BEP20/ERC20'
      : uid
      ? `${(uid[1] || 'BINANCE').toUpperCase()} UID`
      : 'SOLANA';
    const address = trc ? trc[1] : evm ? evm[1] : uid ? uid[2] : sol![1];
    const cw = { network, address, isOnChain: !uid, updatedBy: 'Web Desk', updatedAt: nowHHMM() };
    const title = String(body.roomTitle || '').trim() || (targetKey === 'MAIN' ? `${state.cycle} (ห้องหลัก)` : targetKey);
    const idx = settings.roomWallets.findIndex((r) => r.chatId === targetKey);
    if (idx >= 0) settings.roomWallets[idx] = { chatId: targetKey, title, customerWallet: cw };
    else settings.roomWallets.unshift({ chatId: targetKey, title, customerWallet: cw });
    saveSettings(settings);
    return jsonRes(200, { ok: true, customerWallet: cw, roomWallets: settings.roomWallets });
  }

  if (method === 'POST' && pathname === '/api/telegram/bind-webhook') {
    const tokenToBind =
      typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
        ? body.botToken.trim()
        : settings.botToken;
    if (!tokenToBind) return jsonRes(400, { ok: false, description: 'กรุณาระบุ BOT_TOKEN ก่อนผูก Webhook' });
    const publicBase = String(body.publicUrl || 'https://ce-vault-operator-desk.onrender.com').trim().replace(/\/+$/, '');
    const whUrl = `${publicBase}/api/telegram/webhook`;
    try {
      const r = await fetch(`https://api.telegram.org/bot${tokenToBind}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: whUrl, allowed_updates: ['message', 'edited_message', 'callback_query', 'channel_post'] }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) return jsonRes(400, { ok: false, description: j?.description || 'setWebhook failed' });
      const verified = await browserVerifyBot(tokenToBind);
      if (verified.ok && verified.bot) {
        settings.botInfo = verified.bot;
        saveSettings(settings);
      }
      return jsonRes(200, { ok: true, webhookUrl: whUrl, bot: verified.bot || settings.botInfo });
    } catch (e) {
      return jsonRes(400, { ok: false, description: String(e) });
    }
  }

  if (method === 'POST' && pathname === '/api/telegram/verify') {
    const tokenToTest =
      typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
        ? body.botToken.trim()
        : settings.botToken;
    const result = await browserVerifyBot(tokenToTest);
    if (result.ok && result.bot && tokenToTest === settings.botToken) {
      settings.botInfo = result.bot;
      saveSettings(settings);
    }
    return jsonRes(result.ok ? 200 : 400, result);
  }

  if (method === 'POST' && pathname === '/api/telegram/detect-chats') {
    const tokenToUse =
      typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
        ? body.botToken.trim()
        : settings.botToken;
    const result = await browserDetectChats(tokenToUse);
    return jsonRes(result.ok ? 200 : 400, result);
  }

  if (method === 'POST' && pathname === '/api/telegram/test') {
    const overrideToken =
      typeof body.botToken === 'string' && body.botToken.trim() && !body.botToken.includes('••••')
        ? body.botToken.trim()
        : undefined;
    const overrideChatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : undefined;
    const payload: TelegramCardPayload =
      typeof body.text === 'string' && body.text.trim()
        ? {
            text: body.text.trim(),
            parse_mode: 'HTML',
            media: typeof body.media === 'string' && body.media.trim() ? (body.media.trim() as TelegramCardPayload['media']) : undefined,
          }
        : CE_TEMPLATES.LIVE_BOT_TEST({
            cycle: state.cycle,
            bankCode: state.pinnedBank.code || 'NO PIN',
            account: state.pinnedBank.account || '-',
            rate: state.rate,
          });
    const res = await browserSendTelegramPayload(payload, body.event || 'live-test', overrideToken, overrideChatId);
    return jsonRes(res.ok ? 200 : 400, { ...res, deliveryLog: settings.deliveryLog });
  }

  if (method === 'GET' && pathname === '/api/market') {
    if (searchParams.get('refresh') === '1') await refreshBrowserMarket();
    return jsonRes(200, {
      ok: true,
      rate: market.rate ?? state.marketRate,
      source: market.source || 'Binance TH',
      bid: market.bid ?? market.rate ?? state.marketRate,
      ask: market.ask ?? market.rate ?? state.marketRate,
      high24h: market.high24h ?? market.rate ?? state.marketRate,
      low24h: market.low24h ?? market.rate ?? state.marketRate,
      changePercent: market.changePercent ?? 0,
      updatedAt: market.updatedAt || new Date().toISOString(),
      deskRate: state.rate,
      rateMode: state.rateMode || 'auto',
      spread: settings.rateSpread,
    });
  }

  if (method === 'GET' && pathname === '/api/bots') {
    return jsonRes(200, {
      ok: true,
      summary: summarizeBrowserFleet(botFleet),
      bots: botFleet.map(sanitizeBrowserBot),
    });
  }

  if (method === 'POST' && pathname === '/api/bots/broadcast-fleet') {
    const fleetSum = summarizeBrowserFleet(botFleet);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fleetRows = botFleet.map((b) => {
      const icon = b.status === 'active' ? '🟢' : b.status === 'paused' ? '🟡' : b.status === 'error' ? '🔴' : '🔧';
      return `${icon} <b>${esc(b.name)}</b> <i>(${esc(b.handle)} · ${esc(b.status.toUpperCase())})</i>`;
    });
    const lines = [
      `◈ <b>CE VAULT · สถานะบอททั้งระบบ</b> · <code>${fleetSum.active}/${fleetSum.total} ONLINE</code>`,
      `<blockquote>🟢 ออนไลน์: <b>${fleetSum.active} / ${fleetSum.total} บอท</b>\n📈 เรทตลาด: <b>${(market.rate ?? state.marketRate).toFixed(2)} THB</b> <i>(เรทโต๊ะ ${state.rate.toFixed(2)})</i>\n📌 บัญชี PIN: <b>${esc(state.pinnedBank.code)}</b> · <code>${esc(state.pinnedBank.account)}</code></blockquote>`,
      `<blockquote expandable>${fleetRows.join('\n')}</blockquote>`,
      `◈ <i>CE VAULT · Automated OTC Desk</i>`,
    ];
    const res = await browserSendTelegram(lines.join('\n'), 'fleet-broadcast', undefined, body.chatId || undefined, 'HTML');
    return jsonRes(res.ok ? 200 : 400, { ...res, deliveryLog: settings.deliveryLog });
  }

  const botMatch = pathname.match(/^\/api\/bots\/([^/]+)\/(action|config)$/);
  if (method === 'POST' && botMatch) {
    const slug = decodeURIComponent(botMatch[1]);
    const mode = botMatch[2];
    const bot = botFleet.find((b) => b.slug === slug);
    if (!bot) return jsonRes(404, { ok: false, error: 'bot_not_found', message: `ไม่พบบอท: ${slug}` });

    if (mode === 'config') {
      if (typeof body.customToken === 'string' && !body.customToken.includes('••••')) bot.customToken = body.customToken.trim();
      if (body.clearCustomToken === true) bot.customToken = '';
      if (typeof body.customChatId === 'string') bot.customChatId = body.customChatId.trim();
      if (typeof body.autoNotify === 'boolean') bot.autoNotify = body.autoNotify;
      if (typeof body.handle === 'string' && body.handle.trim()) bot.handle = body.handle.trim();
      saveBotFleet(botFleet);
      return jsonRes(200, {
        ok: true,
        bot: sanitizeBrowserBot(bot),
        summary: summarizeBrowserFleet(botFleet),
        bots: botFleet.map(sanitizeBrowserBot),
      });
    }

    const act = String(body.action || '').toLowerCase();
    let telegram: Awaited<ReturnType<typeof browserSendTelegram>> | null = null;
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
              `📈 เรทตลาด Binance TH: ${(market.rate ?? state.marketRate).toFixed(2)} THB · เรทโต๊ะ ${state.rate.toFixed(2)} THB`,
              `📊 งานสำเร็จ (Processed): ${bot.successCount.toLocaleString()} · คิวรอ (Queue): ${bot.queueDepth}`,
              `⏱️ เวลา (Time): ${nowHHMM()} น.`,
            ].join('\n');
      telegram = await browserSendTelegram(
        text,
        `bot:${bot.slug}`,
        bot.customToken || undefined,
        bot.customChatId || body.chatId || undefined
      );
    } else {
      return jsonRes(400, { ok: false, error: 'unknown_bot_action' });
    }

    saveBotFleet(botFleet);
    return jsonRes(200, {
      ok: true,
      bot: sanitizeBrowserBot(bot),
      summary: summarizeBrowserFleet(botFleet),
      bots: botFleet.map(sanitizeBrowserBot),
      telegram,
      deliveryLog: settings.deliveryLog,
    });
  }

  if (method === 'GET' && (pathname === '/api/dashboard/vault' || pathname === '/api/vault')) {
    return jsonRes(200, {
      ok: true,
      summary: computeSummary(state),
      transactions: state.transactions,
      banks: state.banks,
      cycleHistory: state.cycleHistory,
    });
  }

  if (method === 'POST' && pathname === '/api/transactions/scan') {
    const thb = Number(body.thb);
    if (!Number.isFinite(thb) || thb <= 0) {
      return jsonRes(400, { ok: false, error: 'invalid_amount', message: 'ยอดเงินในสลิปต้องมากกว่า 0 บาท (THB amount must be > 0)' });
    }
    if (!state.pinnedBank?.account) {
      return jsonRes(409, { ok: false, error: 'no_pin', message: 'ยังไม่ได้ตั้งบัญชีรับเงิน กรุณาตั้ง Smart PIN ก่อนรับสลิป (Set PIN account first)' });
    }
    const bank = String(body.bank || state.pinnedBank.code);
    const bankMatchesPin = bank.toUpperCase() === state.pinnedBank.code.toUpperCase();
    const account = String(body.account || (bankMatchesPin ? state.pinnedBank.account : 'xxx-x-x7413-x'));
    const sender = String(body.sender || 'นาย สมชาย ใจดี');
    const confidence = Number(body.confidence ?? 98.7);
    const forceDuplicate = !(state as { live?: boolean }).live && Boolean(body.forceDuplicate);
    const slipDate = String(body.slipDate || formatThaiSlipDateTime()).trim();
    const todayThaiDate = formatThaiSlipDateTime().split(' ')[0];
    const slipDatePart = slipDate.split(' ')[0];
    const dateMismatch = Boolean(body.dateMismatch) || (Boolean(slipDatePart) && slipDatePart !== todayThaiDate);

    const summary = computeSummary(state);
    const usdtExpected = Number((thb / state.rate).toFixed(2));
    const transRef = body.transRef ? String(body.transRef).trim() : '';
    const sendingBankId = body.sendingBankId ? String(body.sendingBankId).trim() : '';
    const sendingBankCode = body.sendingBankCode ? String(body.sendingBankCode).trim() : '';
    const qrCrcValid = typeof body.qrCrcValid === 'boolean' ? body.qrCrcValid : undefined;
    const qrVerified = Boolean(body.qrVerified ?? (transRef && qrCrcValid !== false));
    const fingerprint = String(
      body.fingerprint || (transRef ? `QRREF-${sendingBankId}-${transRef}` : `FP-${thb}-${bank}-${sender}-${slipDate}`)
    );

    const existing = state.transactions.find(
      (t: { status?: string; fingerprint?: string; transRef?: string }) =>
        t.status !== 'REJECTED' && (t.fingerprint === fingerprint || (Boolean(transRef) && t.transRef === transRef))
    );
    if (forceDuplicate || existing) {
      return jsonRes(200, {
        ok: true,
        duplicate: true,
        duplicateRoom: 'DESK',
        originalTx: existing || state.transactions[0],
        summary: computeSummary(state),
        transactions: state.transactions,
      });
    }

    if (confidence < 60 && !qrVerified) {
      return jsonRes(422, {
        ok: false,
        error: 'ocr_failed',
        message: 'อ่านสลิปไม่สำเร็จ กรุณาถ่ายรูปสลิปใหม่ให้ชัดเจน',
      });
    }

    let status = 'READY';
    const qrBadgeNote = qrVerified && transRef ? ` · 🔐 QR Ref ${transRef.slice(-8)} ✓` : '';
    let notes = `◈ CE VISION ✓ · บัญชีตรง ✓ · วงเงินผ่าน ✓${qrBadgeNote}`;
    if (qrCrcValid === false) {
      status = 'REVIEW';
      notes = '🚨 ข้อมูล QR บนสลิปไม่ผ่าน CRC-16 มาตรฐานธนาคาร — รอแอดมินตรวจทาน';
    } else if (dateMismatch) {
      status = 'REVIEW';
      notes = `วันที่สลิปไม่ตรง (${slipDate}) — เวลาไม่ตรงกับปัจจุบัน (Slip Date Mismatch)`;
    } else if (confidence < 90) {
      status = 'REVIEW';
      notes = `สลิปไม่ชัดเจน — รอตรวจสอบก่อนยืนยัน (Review Required)${qrBadgeNote}`;
    } else if (!bankMatchesPin) {
      status = 'MISMATCH';
      notes = `บัญชีในสลิป (Slip) ${bank} (${account}) ≠ บัญชี PIN วันนี้ (${state.pinnedBank.code} · ${state.pinnedBank.account})`;
    } else if (summary.usedThb + thb > state.limitThb) {
      status = 'REVIEW';
      notes = `วงเงินเกินกำหนด (Limit Exceeded +฿${(summary.usedThb + thb - state.limitThb).toLocaleString()})`;
    }

    // Unique, monotonically increasing ID (count-based IDs repeated after cycle close/removals)
    const maxExisting = state.transactions.reduce((m: number, t: { id: string }) => {
      const n = Number(String(t.id).match(/(\d+)$/)?.[1] || 0);
      return n > m ? n : m;
    }, (state as { live?: boolean }).live ? 0 : 45);
    const nextNum = Math.max(Number((state as { txSeq?: number }).txSeq) || 0, maxExisting) + 1;
    (state as { txSeq?: number }).txSeq = nextNum; // persisted so closed-cycle IDs are never reused
    const newTx = {
      id: `#CE-2026-A${String(nextNum).padStart(3, '0')}`,
      thb,
      usdtExpected,
      usdtSent: 0,
      rate: state.rate,
      bank,
      account,
      sender,
      transRef: transRef || undefined,
      sendingBankCode: sendingBankCode || undefined,
      qrVerified,
      qrCrcValid,
      time: nowHHMM(),
      slipDate,
      dateMismatch,
      status,
      confidence,
      fingerprint,
      settlements: [],
      notes,
      overrideReason: undefined,
    };

    state.transactions.unshift(newTx);
    saveState(state);

    const shouldNotify = status === 'MISMATCH' || dateMismatch ? settings.notifyEvents.onMismatch : settings.notifyEvents.onScan;
    if (tgEnabled && shouldNotify) {
      const limitExceeded = summary.usedThb + thb > state.limitThb;
      const cardPayload = dateMismatch
        ? CE_TEMPLATES.SLIP_DATE_MISMATCH({
            thb,
            rate: state.rate,
            usdt: usdtExpected,
            bank,
            account,
            slip_time: slipDate,
          })
        : status === 'MISMATCH'
        ? CE_TEMPLATES.BANK_MISMATCH({
            thb,
            rate: state.rate,
            usdt: usdtExpected,
            bank,
            account,
            pin_bank: state.pinnedBank.code,
            pin_account: state.pinnedBank.account,
            slip_time: slipDate,
          })
        : limitExceeded
        ? CE_TEMPLATES.LIMIT_EXCEEDED({
            thb,
            used: summary.usedThb,
            limit: state.limitThb,
          })
        : status === 'REVIEW'
        ? CE_TEMPLATES.OCR_LOW_CONFIDENCE({
            thb,
            rate: state.rate,
            usdt: usdtExpected,
            bank,
            account,
            slip_time: slipDate,
          })
        : CE_TEMPLATES.OCR_READY({
            thb,
            rate: state.rate,
            usdt: usdtExpected,
            usdt_sent: 0,
            usdt_outstanding: usdtExpected,
            bank,
            account,
            slip_time: slipDate,
          });
      void browserSendTelegramPayload(
        cardPayload,
        dateMismatch ? 'date-mismatch' : status === 'MISMATCH' ? 'mismatch-alert' : 'slip-scan',
        undefined,
        undefined,
        keyboardForStatus(newTx.status, newTx.id)
      );
    }

    return jsonRes(201, { ok: true, tx: newTx, summary: computeSummary(state), transactions: state.transactions });
  }

  if (method === 'POST' && pathname === '/api/pin/sync-telegram') {
    return jsonRes(200, {
      ok: true,
      updated: false,
      pinnedBank: state.pinnedBank,
      limitThb: state.limitThb,
      message: `โหมดออฟไลน์: แสดงบัญชีล่าสุด ${state.pinnedBank.code} · ${state.pinnedBank.account}`,
    });
  }

  const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)\/([a-z-]+)$/);
  if (method === 'POST' && txMatch) {
    const txId = decodeURIComponent(txMatch[1]);
    const action = txMatch[2];
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) return jsonRes(404, { ok: false, error: 'tx_not_found', message: `ไม่พบรายการ (Transaction Not Found): ${txId}` });

    // Allowed status transitions — blocks invalid flows (e.g. settling a REJECTED slip)
    const ALLOWED_FROM: Record<string, string[]> = {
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
      return jsonRes(400, { ok: false, error: 'unknown_action', message: `ไม่รู้จักคำสั่ง (Unknown action): ${action}` });
    }
    if (!allowed.includes(tx.status)) {
      return jsonRes(409, {
        ok: false,
        error: 'invalid_transition',
        message: `ทำรายการนี้ไม่ได้ในสถานะ ${tx.status} (Cannot ${action} a ${tx.status} transaction)`,
      });
    }
    if (action === 'reject' && tx.status === 'PENDING' && tx.usdtSent > 0) {
      return jsonRes(409, { ok: false, error: 'invalid_transition', message: 'โอนเหรียญไปแล้วบางส่วน ใช้ "ย้อนกลับ" แทน (Partially settled — reverse instead)' });
    }

    const explicitActionRate = Number(body.rate);
    if (Number.isFinite(explicitActionRate) && explicitActionRate > 0 && tx.thb > 0 && tx.usdtSent <= 0.005) {
      tx.rate = Number(explicitActionRate.toFixed(4));
      tx.usdtExpected = Number((tx.thb / tx.rate).toFixed(2));
    }

    if (action === 'edit') {
      const hasThb = body.thb !== undefined && body.thb !== null && body.thb !== '';
      const hasU = body.usdtSent !== undefined && body.usdtSent !== null && body.usdtSent !== '';
      if (!hasThb && !hasU) return jsonRes(400, { ok: false, error: 'nothing_to_edit', message: 'ไม่มียอดให้แก้' });
      if (hasThb) {
        const n = Number(body.thb);
        if (!Number.isFinite(n) || n <= 0) return jsonRes(400, { ok: false, error: 'invalid_thb', message: 'ยอด THB ต้องมากกว่า 0' });
        const rate = Number(tx.rate) > 0 ? Number(tx.rate) : Number(state.rate) || 34;
        tx.thb = Math.round(n);
        tx.rate = rate;
        tx.usdtExpected = Number((tx.thb / rate).toFixed(2));
      }
      if (hasU) {
        const u = Number(body.usdtSent);
        if (!Number.isFinite(u) || u < 0) return jsonRes(400, { ok: false, error: 'invalid_usdt', message: 'ยอด USDT ที่ส่งต้องไม่ติดลบ' });
        tx.usdtSent = Number(u.toFixed(2));
        tx.settlements = tx.usdtSent > 0 ? [{ id: 'SE-ADJ', usdt: tx.usdtSent, time: nowHHMM() }] : [];
      }
      const diff = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
      if (tx.usdtSent <= 0.005) tx.status = tx.status === 'PENDING' ? 'PENDING' : 'READY';
      else if (diff <= 0.005) tx.status = 'SETTLED';
      else tx.status = tx.status === 'PENDING' ? 'PENDING' : 'SHORT';
      tx.notes = `แก้ยอด (${tx.status}) · โดย DESK${body.reason ? ` · ${body.reason}` : ''}`;
    } else if (action === 'cancel') {
      const hadPayout = tx.status === 'SETTLED' || tx.status === 'SHORT' || Number(tx.usdtSent || 0) > 0;
      tx.status = hadPayout ? 'REVERSED' : 'REJECTED';
      tx.usdtSent = 0;
      tx.settlements = [];
      tx.notes = `🚫 ยกเลิกบิล (${body.reason || 'ยกเลิกจาก Desk'})`;
    } else if (action === 'reopen') {
      if (tx.status === 'REVERSED') {
        tx.usdtSent = 0;
        tx.settlements = [];
      }
      tx.status = 'REVIEW';
      tx.notes = 'เปิดรายการใหม่ รอตรวจสอบ (Reopened · REVIEW)';
    } else if (action === 'confirm') {
      const liveRate = Number(body.rate) > 0 ? Number(Number(body.rate).toFixed(4)) : state.rate;
      if (tx.thb > 0 && tx.usdtSent <= 0.005 && liveRate > 0) {
        tx.rate = liveRate;
        tx.usdtExpected = Number((tx.thb / liveRate).toFixed(2));
      }
      tx.status = body.toPending ? 'PENDING' : 'READY';
      tx.dateMismatch = false;
      tx.notes = body.toPending
        ? 'เข้าคิวรอโอน USDT (Queued · PENDING)'
        : 'ยืนยันสลิปแล้ว พร้อมโอน USDT (Confirmed · READY)';
      if (tgEnabled && settings.notifyEvents.onScan) {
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
        void browserSendTelegramPayload(confirmPayload, 'tx-confirm', undefined, undefined, keyboardForStatus(tx.status, tx.id));
      }
    } else if (action === 'queue') {
      tx.status = 'PENDING';
      tx.notes = 'เข้าคิวรอโอน USDT (Queued · PENDING)';
      if (tgEnabled && settings.notifyEvents.onScan) {
        void browserSendTelegramPayload(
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
          'queued-wait',
          undefined,
          undefined,
          keyboardForStatus(tx.status, tx.id)
        );
      }
    } else if (action === 'override') {
      const liveRate = Number(body.rate) > 0 ? Number(Number(body.rate).toFixed(4)) : state.rate;
      if (tx.thb > 0 && tx.usdtSent <= 0.005 && liveRate > 0) {
        tx.rate = liveRate;
        tx.usdtExpected = Number((tx.thb / liveRate).toFixed(2));
      }
      const reason = String(body.reason || 'ยืนยันโดยเจ้าหน้าที่ (Approved by Operator)').trim();
      tx.status = 'READY';
      tx.dateMismatch = false;
      tx.overrideReason = reason;
      tx.notes = `⚡ อนุมัติพิเศษ (OVERRIDE): ${reason}`;
      if (tgEnabled && settings.notifyEvents.onMismatch) {
        void browserSendTelegramPayload(
          CE_TEMPLATES.OVERRIDE_SUCCESS({
            thb: tx.thb,
            rate: tx.rate,
            usdt: tx.usdtExpected,
            operator: body.operator || 'OPERATOR',
            time: nowHHMM(),
            reason,
          }),
          'override',
          undefined,
          undefined,
          keyboardForStatus(tx.status, tx.id)
        );
      }
    } else if (action === 'recheck') {
      if (tx.bank.toUpperCase() === state.pinnedBank.code.toUpperCase()) {
        const liveRate = Number(body.rate) > 0 ? Number(Number(body.rate).toFixed(4)) : state.rate;
        if (tx.thb > 0 && tx.usdtSent <= 0.005 && liveRate > 0) {
          tx.rate = liveRate;
          tx.usdtExpected = Number((tx.thb / liveRate).toFixed(2));
        }
        tx.status = 'READY';
        tx.notes = 'ตรวจสอบซ้ำผ่าน ✓ บัญชีตรงกับ PIN ปัจจุบันแล้ว (Recheck Passed)';
        if (tgEnabled && settings.notifyEvents.onMismatch) {
          void browserSendTelegramPayload(
            CE_TEMPLATES.MISMATCH_CLEARED({ thb: tx.thb, rate: tx.rate, usdt: tx.usdtExpected }),
            'recheck-cleared',
            undefined,
            undefined,
            keyboardForStatus(tx.status, tx.id)
          );
        }
      } else {
        tx.status = 'MISMATCH';
        tx.notes = `ตรวจสอบซ้ำแล้วยังไม่ตรง (Still Mismatched: ${tx.bank} ≠ ${state.pinnedBank.code})`;
        if (tgEnabled && settings.notifyEvents.onMismatch) {
          void browserSendTelegramPayload(
            CE_TEMPLATES.MISMATCH_STILL({
              bank: tx.bank,
              account: tx.account,
              pin_bank: state.pinnedBank.code,
              pin_account: state.pinnedBank.account,
            }),
            'recheck-still',
            undefined,
            undefined,
            keyboardForStatus(tx.status, tx.id)
          );
        }
      }
    } else if (action === 'reject') {
      tx.status = 'REJECTED';
      tx.notes = body.reason ? `ปฏิเสธ (Rejected): ${body.reason}` : 'ปฏิเสธรายการโดยเจ้าหน้าที่ (Rejected by Operator)';
      if (tgEnabled && settings.notifyEvents.onMismatch) {
        void browserSendTelegramPayload(
          CE_TEMPLATES.TX_REJECTED({ id: tx.id, thb: tx.thb, reason: body.reason || 'ไม่ผ่านการตรวจสอบ' }),
          'tx-rejected',
          undefined,
          undefined,
          keyboardForStatus(tx.status, tx.id)
        );
      }
    } else if (action === 'reverse') {
      tx.status = 'REVERSED';
      tx.notes = body.reason ? `ย้อนกลับรายการ (Reversed): ${body.reason}` : 'ยกเลิกย้อนกลับโดยผู้ดูแล (Reversed by Admin)';
      if (tgEnabled && settings.notifyEvents.onSettle) {
        void browserSendTelegramPayload(
          CE_TEMPLATES.TX_REVERSED({
            id: tx.id,
            thb: tx.thb,
            usdt: tx.usdtSent || tx.usdtExpected,
            operator: body.operator || 'ADMIN',
            reason: body.reason || 'ปรับปรุงรายการ',
          }),
          'tx-reversed',
          undefined,
          undefined,
          keyboardForStatus(tx.status, tx.id)
        );
      }
    } else if (action === 'settle' || action === 'recover-short') {
      const remaining = Number((tx.usdtExpected - tx.usdtSent).toFixed(2));
      const amountUsdt = Number(body.usdt ?? remaining);
      if (isNaN(amountUsdt) || amountUsdt <= 0) {
        return jsonRes(400, { ok: false, error: 'invalid_amount', message: 'จำนวน USDT ต้องมากกว่า 0 (Amount must be > 0)' });
      }
      const newTotal = Number((tx.usdtSent + amountUsdt).toFixed(2));
      if (newTotal > Number((tx.usdtExpected + 0.01).toFixed(2))) {
        return jsonRes(422, {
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
        tx.notes =
          action === 'recover-short'
            ? 'ส่งเพิ่มครบจำนวนแล้ว (Short Resolved → SETTLED)'
            : 'โอนเหรียญครบสมบูรณ์ (Settlement Completed)';
      } else {
        tx.status = action === 'recover-short' ? 'PENDING' : 'SHORT';
        tx.notes =
          action === 'recover-short'
            ? `ส่งเพิ่มแล้ว เหลือค้าง ${diff.toFixed(2)} USDT (Remaining Shortfall)`
            : `ส่งขาด (Shortfall) ▼ ${diff.toFixed(2)} USDT — รอส่งเพิ่ม (Pending Top-up)`;
      }
      if (tgEnabled && settings.notifyEvents.onSettle) {
        const settlePayload =
          action === 'recover-short'
            ? tx.status === 'SETTLED'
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
                })
            : tx.status === 'SETTLED'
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
        void browserSendTelegramPayload(
          settlePayload,
          tx.status === 'SETTLED' ? 'settled' : 'short-settle',
          undefined,
          undefined,
          keyboardForStatus(tx.status, tx.id)
        );
      }
    } else {
      return jsonRes(400, { ok: false, error: 'unknown_action' });
    }

    saveState(state);
    return jsonRes(200, { ok: true, tx, summary: computeSummary(state), transactions: state.transactions });
  }

  if (method === 'POST' && pathname === '/api/dashboard/clear-balance') {
    if (String(body.confirm || '') !== 'CLEAR') {
      return jsonRes(400, { ok: false, error: 'confirm_required', message: "ต้องยืนยัน confirm:'CLEAR'" });
    }
    let count = 0;
    for (const t of state.transactions) {
      if ((t as any).clearedAt) continue;
      (t as any).clearedAt = Date.now();
      count += 1;
    }
    saveState(state);
    return jsonRes(200, { ok: true, count, summary: computeSummary(state), transactions: state.transactions });
  }

  if (method === 'POST' && pathname === '/api/dashboard/smart-pin') {
    const rawText = String(body.rawText || '').trim();
    const parsed = parseSmartPinText(rawText, state.limitThb);
    if (!parsed) {
      return jsonRes(400, {
        ok: false,
        error: 'parse_failed',
        message: 'ไม่พบข้อมูลธนาคารหรือเลขบัญชีในข้อความ (เช่น: ธิติ ทองมี 1230004444 กสิกร วงเงิน 50000)',
      });
    }
    state.pinnedBank = {
      code: parsed.code,
      name: parsed.name,
      account: parsed.account,
      holder: parsed.holder,
      updatedAt: `${nowHHMM()} น.`,
    };
    state.limitThb = parsed.limitThb;
    const existingIdx = state.banks.findIndex(
      (b) => String(b.code).toUpperCase() === parsed.code.toUpperCase() && b.account === parsed.account
    );
    if (existingIdx >= 0) {
      state.banks[existingIdx] = { code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder };
    } else {
      state.banks.unshift({ code: parsed.code, name: parsed.name, account: parsed.account, holder: parsed.holder });
    }
    saveState(state);

    let telegram: Awaited<ReturnType<typeof browserSendDynamicPinPhoto>> | null = null;
    let pinned = false;
    if (body.sendToTelegram !== false && tgEnabled) {
      telegram = await browserSendDynamicPinPhoto({
        code: parsed.code,
        thaiBank: parsed.thaiBank,
        account: parsed.account,
        holder: parsed.holder,
        limitThb: parsed.limitThb,
        rate: state.rate,
        overrideChatId: body.chatId || undefined,
      });
      if (telegram.ok && 'messageId' in telegram && telegram.messageId && body.pinInTelegram !== false) {
        try {
          const pinRes = await origFetch(`https://api.telegram.org/bot${settings.botToken}/pinChatMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: body.chatId || settings.chatId,
              message_id: telegram.messageId,
              disable_notification: false,
            }),
          });
          const pinJson = await pinRes.json().catch(() => ({}));
          pinned = Boolean(pinRes.ok && pinJson.ok);
        } catch {
          pinned = false;
        }
      }
    }

    return jsonRes(200, {
      ok: true,
      parsed,
      pinnedBank: state.pinnedBank,
      banks: state.banks,
      summary: computeSummary(state),
      telegram,
      pinned,
      deliveryLog: settings.deliveryLog,
    });
  }

  if (method === 'POST' && pathname === '/api/dashboard/pin') {
    const found = state.banks.find((b) => String(b.code).toUpperCase() === String(body.code || '').toUpperCase());
    if (found) {
      state.pinnedBank = { ...found, updatedAt: `${nowHHMM()} น.` };
    }
    if (body.limitThb && Number(body.limitThb) > 0) {
      state.limitThb = Number(body.limitThb);
    }
    saveState(state);

    let telegram: Awaited<ReturnType<typeof browserSendDynamicPinPhoto>> | null = null;
    let pinned = false;
    if (body.sendToTelegram && tgEnabled) {
      const meta = findBankMeta(state.pinnedBank.code);
      telegram = await browserSendDynamicPinPhoto({
        code: state.pinnedBank.code,
        thaiBank: meta?.thai,
        account: state.pinnedBank.account,
        holder: state.pinnedBank.holder,
        limitThb: state.limitThb,
        rate: state.rate,
      });
      if (telegram.ok && 'messageId' in telegram && telegram.messageId && body.pinInTelegram !== false) {
        try {
          const pinRes = await origFetch(`https://api.telegram.org/bot${settings.botToken}/pinChatMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: settings.chatId, message_id: telegram.messageId }),
          });
          const pinJson = await pinRes.json().catch(() => ({}));
          pinned = Boolean(pinRes.ok && pinJson.ok);
        } catch {
          pinned = false;
        }
      }
    }

    return jsonRes(200, { ok: true, pinnedBank: state.pinnedBank, summary: computeSummary(state), telegram, pinned });
  }

  if (method === 'POST' && pathname === '/api/dashboard/rate') {
    if (body.auto) {
      state.rateMode = 'auto';
      await refreshBrowserMarket();
      if (market.rate) state.rate = Number((market.rate + settings.rateSpread).toFixed(2));
      saveState(state);
      return jsonRes(200, { ok: true, rate: state.rate, rateMode: 'auto', summary: computeSummary(state) });
    }
    const nextRate = Number(body.rate);
    if (isNaN(nextRate) || nextRate <= 0) return jsonRes(400, { ok: false, error: 'invalid_rate' });
    state.rate = Number(nextRate.toFixed(4));
    state.rateMode = 'manual';
    saveState(state);
    return jsonRes(200, { ok: true, rate: state.rate, rateMode: 'manual', summary: computeSummary(state) });
  }

  if (method === 'POST' && pathname === '/api/dashboard/new-cycle') {
    const summary = computeSummary(state);
    const oldCycle = state.cycle;
    const numMatch = oldCycle.match(/\d+/);
    const nextNum = numMatch ? Number(numMatch[0]) + 1 : 45;
    const newCycle = String(body.cycle || `CE${nextNum}`);

    state.cycleHistory.unshift({
      cycle: oldCycle,
      closedAt: `${nowHHMM()} น.`,
      receivedThb: summary.receivedThb,
      sentUsdt: summary.sentUsdt,
      profitThb: summary.profitThb,
      settledCount: summary.counts.SETTLED,
    });
    state.cycle = newCycle;
    state.transactions =
      body.keepPending !== false
        ? state.transactions.filter((tx) => tx.status === 'PENDING' || tx.status === 'SHORT' || tx.status === 'READY')
        : [];
    saveState(state);

    if (tgEnabled && settings.notifyEvents.onNewCycle) {
      void browserSendTelegramPayload(
        CE_TEMPLATES.NEW_CYCLE_OPENED({
          cycle_new: newCycle,
          cycle_current: oldCycle,
          limit: state.limitThb,
          rate: state.rate,
        }),
        'new-cycle'
      );
    }

    return jsonRes(200, {
      ok: true,
      oldCycle,
      newCycle,
      summary: computeSummary(state),
      transactions: state.transactions,
      cycleHistory: state.cycleHistory,
    });
  }

  if (method === 'POST' && pathname === '/api/dashboard/go-live') {
    if (body.confirm !== 'GO-LIVE') return jsonRes(400, { ok: false, error: 'confirm_required', message: 'ต้องยืนยันด้วย confirm: "GO-LIVE"' });
    const n = Number(String(state.cycle || '').match(/(\d+)$/)?.[1]);
    state = {
      ...state,
      cycle: Number.isFinite(n) && n > 0 ? `CE${n + 1}` : 'CE1',
      limitThb: 500000,
      pinnedBank: { code: '', name: 'ยังไม่ได้ตั้งบัญชี (No PIN)', account: '', holder: '', updatedAt: '' },
      banks: [],
      transactions: [],
      cycleHistory: [],
    };
    Object.assign(state as object, { live: true, txSeq: 0, rateMode: 'auto', autoRateSeeded: true });
    await refreshBrowserMarket();
    saveState(state);
    return jsonRes(200, { ok: true, summary: computeSummary(state), transactions: state.transactions, cycleHistory: state.cycleHistory });
  }

  if (method === 'POST' && pathname === '/api/dashboard/reset-demo') {
    state = structuredClone(DEFAULT_STATE);
    await refreshBrowserMarket();
    saveState(state);
    return jsonRes(200, { ok: true, summary: computeSummary(state), transactions: state.transactions });
  }

  if (pathname === '/api/dashboard/pre-register' || pathname === '/api/onboarding/pre-register') {
    if (!Array.isArray(state.preRegistrations)) state.preRegistrations = [];

    if (method === 'GET') {
      return jsonRes(200, { ok: true, items: state.preRegistrations });
    }

    if (method === 'DELETE') {
      const targetId = String(searchParams.get('id') || '').trim();
      if (targetId) {
        state.preRegistrations = state.preRegistrations.filter((item) => item.id !== targetId);
        saveState(state);
      }
      return jsonRes(200, { ok: true, items: state.preRegistrations });
    }

    if (method === 'POST') {
      const fullName = String(body.fullName || '').trim().slice(0, 80);
      if (!fullName) {
        return jsonRes(400, { ok: false, error: 'missing_name', message: 'กรุณาระบุชื่อ-นามสกุลก่อนบันทึก' });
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
        createdAt: `${nowHHMM()} น.`,
      };

      state.preRegistrations.unshift(record);
      if (state.preRegistrations.length > 200) {
        state.preRegistrations = state.preRegistrations.slice(0, 200);
      }

      if (body.syncBank !== false && rawAcc) {
        const bankDisplayName = meta ? `${meta.fullThai} (${meta.code})` : bankName;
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

      let telegram: unknown = null;
      if (body.sendToTelegram && tgEnabled) {
        const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const copyForm = [
          `👤 ชื่อ-นามสกุล: ${fullName}`,
          `🪪 เลขบัตร ปปช: ${nationalId || '-'}`,
          `📱 เบอร์โทร: ${phone || '-'}`,
          `✉️ อีเมล: ${email || '-'}`,
          `🔐 รหัส PIN: ${pinCode || '-'}`,
          `🏦 ธนาคาร: ${bankCode} (${bankName})`,
          `💳 เลขบัญชี: ${rawAcc || '-'}`,
          `🏷️ รหัสห้อง: ${room}`,
        ].join('\n');
        const caption = [
          `◈ <b>CE VAULT · สมัครสมาชิก VIP สำเร็จ</b>`,
          `<code>${esc(cardId)}</code> · 🟢 <b>VERIFIED VIP MEMBER</b>`,
          `<pre>${esc(copyForm)}</pre>`,
          `<i>👆 แตะกรอบบนเพื่อคัดลอกข้อมูลสมัครครบทุกช่องในคลิกเดียว</i>`,
        ].join('\n');

        const pngData = String(body.cardPngBase64 || '');
        const base64Match = pngData.match(/^data:image\/png;base64,(.+)$/);
        const targetChatId = String(body.chatId || settings.chatId || '').trim();
        if (base64Match && settings.botToken && targetChatId) {
          try {
            const bin = atob(base64Match[1]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const safeRegCap = safeHtmlCaption(caption);
            const form = new FormData();
            form.append('chat_id', targetChatId);
            form.append('caption', safeRegCap.caption);
            if (safeRegCap.parseMode) form.append('parse_mode', safeRegCap.parseMode);
            form.append('photo', new Blob([bytes], { type: 'image/png' }), `${cardId}.png`);
            const r = await origFetch(`https://api.telegram.org/bot${settings.botToken}/sendPhoto`, {
              method: 'POST',
              body: form,
            });
            const j = await r.json().catch(() => ({}));
            telegram = { ok: Boolean(r.ok && j.ok), messageId: j?.result?.message_id || null, description: j?.description };
          } catch (err) {
            telegram = { ok: false, description: String(err) };
          }
        } else {
          telegram = await browserSendTelegram(caption, 'pre-register-text', undefined, targetChatId || undefined, 'HTML');
        }
      }

      return jsonRes(200, {
        ok: true,
        record,
        items: state.preRegistrations,
        banks: state.banks,
        telegram,
      });
    }
  }

  return jsonRes(404, { ok: false, error: 'not_found', path: pathname });
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const u = new URL(rawUrl, window.location.origin);
  const apiIdx = u.pathname.indexOf('/api/');
  if (apiIdx === -1) {
    return origFetch(input, init);
  }
  const apiPath = u.pathname.slice(apiIdx);

  // If operator configured a custom remote backend URL in Settings, route /api/* there (except saving local customApiBaseUrl)
  if (settings.customApiBaseUrl) {
    if (apiPath === '/api/settings' && (init?.method || 'GET').toUpperCase() === 'POST' && typeof init?.body === 'string') {
      try {
        const parsed = JSON.parse(init.body);
        if (typeof parsed.customApiBaseUrl === 'string') {
          settings.customApiBaseUrl = parsed.customApiBaseUrl.trim().replace(/\/+$/, '');
          saveSettings(settings);
          if (!settings.customApiBaseUrl) {
            staticMode = null;
          }
        }
      } catch {
        /* ignore */
      }
    }
    if (settings.customApiBaseUrl) {
      try {
        const remoteTarget = `${settings.customApiBaseUrl}${apiPath}${u.search}`;
        const remoteRes = await origFetch(remoteTarget, init);
        const ct = remoteRes.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          return remoteRes;
        }
      } catch {
        /* fall back if custom backend unreachable */
      }
    }
  }

  if (staticMode === true) {
    return handleLocalApi(apiPath, u.searchParams, init);
  }

  try {
    const res = await origFetch(input, init);
    const ct = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      staticMode = true;
      return handleLocalApi(apiPath, u.searchParams, init);
    }
    staticMode = false;
    return res;
  } catch {
    staticMode = true;
    return handleLocalApi(apiPath, u.searchParams, init);
  }
};
