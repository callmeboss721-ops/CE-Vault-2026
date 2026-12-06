// Auto-configuration & Runtime Bot/API Settings:
// - Secrets are generated once and persisted to data/.secrets.json (gitignored).
// - Operator settings (Telegram Bot Token, Chat ID, Event Toggles, Rate Spread) persist to data/runtime-settings.json (mode 0600, gitignored).
import dns from 'node:dns';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}
import {
  welcomeKeyboard,
  rateAndSummaryKeyboard,
  keyboardForStatus,
  sendMessage as tgSendMessage,
  sendAnimation as tgSendAnimation,
  sendPhoto as tgSendPhoto,
  sendTelegramCard as tgSendCard,
  editMessageCaption as tgEditCaption,
  editMessageMedia as tgEditMedia,
  editMessageReplyMarkup as tgEditReplyMarkup,
  answerCallbackQuery as tgAnswerCallback,
  pinChatMessage as tgPinMessage,
  sendLiveBanner as tgSendLiveBanner,
  editLiveBannerMedia as tgEditLiveBanner,
} from './telegram-sender.mjs';
import {
  TG_EFFECTS,
  resolveSmoothEffectId,
  sendSmoothChatAction,
  enqueueSmoothChatTask,
} from './ce-vault-message-effects.mjs';

export { TG_EFFECTS, sendSmoothChatAction, enqueueSmoothChatTask };

export { welcomeKeyboard, rateAndSummaryKeyboard, keyboardForStatus };

export function maskSecret(token) {
  const s = String(token || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••••••';
  const colonIdx = s.indexOf(':');
  if (colonIdx > 0) {
    return `${s.slice(0, colonIdx)}:••••••••${s.slice(-4)}`;
  }
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

export function loadAutoConfig(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const secretsFile = path.join(dataDir, '.secrets.json');
  const runtimeFile = path.join(dataDir, 'runtime-settings.json');

  let saved = {};
  try {
    if (fs.existsSync(secretsFile)) saved = JSON.parse(fs.readFileSync(secretsFile, 'utf8'));
  } catch {
    saved = {};
  }

  let runtime = {};
  try {
    if (fs.existsSync(runtimeFile)) runtime = JSON.parse(fs.readFileSync(runtimeFile, 'utf8'));
  } catch {
    runtime = {};
  }

  const gen = (bytes) => crypto.randomBytes(bytes).toString('hex');
  const secrets = {
    SESSION_SECRET: process.env.SESSION_SECRET || saved.SESSION_SECRET || gen(32),
    DASHBOARD_SESSION_SECRET: process.env.DASHBOARD_SESSION_SECRET || saved.DASHBOARD_SESSION_SECRET || gen(32),
    CE_VAULT_PII_ENCRYPTION_KEY: process.env.CE_VAULT_PII_ENCRYPTION_KEY || saved.CE_VAULT_PII_ENCRYPTION_KEY || gen(32),
    API_SECRET: process.env.API_SECRET || saved.API_SECRET || gen(24),
  };

  const toPersist = { ...saved };
  let changed = false;
  for (const [k, v] of Object.entries(secrets)) {
    if (!process.env[k] && saved[k] !== v) {
      toPersist[k] = v;
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(secretsFile, JSON.stringify(toPersist, null, 2), { mode: 0o600 });

  const telegramToken = String(runtime.botToken ?? process.env.BOT_TOKEN ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const opsChatId = String(runtime.chatId ?? process.env.OPS_CHAT_ID ?? '').trim();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const rateSpread = Number(runtime.rateSpread ?? process.env.CE_RATE_SPREAD ?? 0.3);

  const notifyEvents = {
    onScan: runtime.notifyEvents?.onScan ?? true,
    onSettle: runtime.notifyEvents?.onSettle ?? true,
    onMismatch: runtime.notifyEvents?.onMismatch ?? true,
    onNewCycle: runtime.notifyEvents?.onNewCycle ?? true,
  };

  const envAdmins = String(process.env.CE_ADMIN_IDS || process.env.ADMIN_USER_IDS || '')
    .split(/[\s,]+/)
    .map((x) => x.trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean);
  const savedAdmins = Array.isArray(runtime.adminWhitelist)
    ? runtime.adminWhitelist.map((x) => String(x || '').trim().replace(/^@/, '').toLowerCase()).filter(Boolean)
    : [];
  const adminWhitelist = [...new Set([...envAdmins, ...savedAdmins])];

  const customHubLinks = sanitizeCustomHubLinks(runtime.customHubLinks);

  return {
    dataDir,
    runtimeFile,
    secrets,
    rateSpread: Number.isFinite(rateSpread) ? rateSpread : 0.3,
    rateRefreshMs: Number(process.env.CE_RATE_REFRESH_MS || 60000),
    botInfo: runtime.botInfo || null,
    customBotNotice: String(runtime.customBotNotice ?? '').trim().slice(0, 220),
    customHubLinks,
    adminWhitelist,
    notifyEvents,
    deliveryLog: Array.isArray(runtime.deliveryLog) ? runtime.deliveryLog.slice(0, 15) : [],
    integrations: {
      storage: { enabled: true, mode: supabaseUrl && supabaseKey ? 'local-json (supabase detected)' : 'local-json' },
      marketRate: { enabled: true, source: 'Binance TH (USDTTHB) → fallback Bitkub' },
      telegram: { enabled: Boolean(telegramToken && opsChatId), token: telegramToken, chatId: opsChatId },
      supabase: { enabled: Boolean(supabaseUrl && supabaseKey), url: supabaseUrl },
    },
  };
}

export function sanitizeCustomHubLinks(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title || '').trim().slice(0, 80);
    const desc = String(item.desc || '').trim().slice(0, 140);
    const badge = String(item.badge || '').trim().slice(0, 24);
    const url = String(item.url || '').trim().slice(0, 320);
    if (!title || !url) continue;
    if (!/^(https?:\/\/|tg:\/\/|\/)/i.test(url)) continue;
    const id = String(item.id || `lnk-${out.length + 1}`).trim().slice(0, 40);
    out.push({ id, title, desc, badge, url });
    if (out.length >= 12) break;
  }
  return out;
}

export function saveRuntimeSettings(cfg, updates = {}) {
  let existing = {};
  try {
    if (fs.existsSync(cfg.runtimeFile)) existing = JSON.parse(fs.readFileSync(cfg.runtimeFile, 'utf8'));
  } catch {
    existing = {};
  }

  if (updates.botToken !== undefined) {
    const clean = String(updates.botToken).trim();
    existing.botToken = clean;
    cfg.integrations.telegram.token = clean;
  }
  if (updates.chatId !== undefined) {
    const cleanChat = String(updates.chatId).trim();
    existing.chatId = cleanChat;
    cfg.integrations.telegram.chatId = cleanChat;
  }
  if (updates.botInfo !== undefined) {
    existing.botInfo = updates.botInfo;
    cfg.botInfo = updates.botInfo;
  }
  if (updates.customBotNotice !== undefined) {
    const cleanNotice = String(updates.customBotNotice || '').trim().slice(0, 220);
    existing.customBotNotice = cleanNotice;
    cfg.customBotNotice = cleanNotice;
  }
  if (Array.isArray(updates.customHubLinks)) {
    const cleanedLinks = sanitizeCustomHubLinks(updates.customHubLinks);
    existing.customHubLinks = cleanedLinks;
    cfg.customHubLinks = cleanedLinks;
  }
  if (Array.isArray(updates.adminWhitelist)) {
    const cleanedAdmins = [
      ...new Set(
        updates.adminWhitelist
          .map((x) => String(x || '').trim().replace(/^@/, '').toLowerCase())
          .filter(Boolean)
      ),
    ];
    existing.adminWhitelist = cleanedAdmins;
    cfg.adminWhitelist = cleanedAdmins;
  }
  if (updates.rateSpread !== undefined && Number.isFinite(Number(updates.rateSpread))) {
    existing.rateSpread = Number(updates.rateSpread);
    cfg.rateSpread = Number(updates.rateSpread);
  }
  if (updates.notifyEvents && typeof updates.notifyEvents === 'object') {
    existing.notifyEvents = {
      ...cfg.notifyEvents,
      ...updates.notifyEvents,
    };
    cfg.notifyEvents = existing.notifyEvents;
  }
  if (updates.deliveryLog !== undefined) {
    existing.deliveryLog = updates.deliveryLog.slice(0, 15);
    cfg.deliveryLog = existing.deliveryLog;
  }

  cfg.integrations.telegram.enabled = Boolean(cfg.integrations.telegram.token && cfg.integrations.telegram.chatId);
  fs.writeFileSync(cfg.runtimeFile, JSON.stringify(existing, null, 2), { mode: 0o600 });
  return cfg;
}

export function publicConfig(cfg) {
  return {
    autoSecrets: Object.fromEntries(
      Object.keys(cfg.secrets).map((k) => [k, process.env[k] ? 'env' : 'auto-generated'])
    ),
    rateSpread: cfg.rateSpread,
    rateRefreshMs: cfg.rateRefreshMs,
    integrations: {
      storage: cfg.integrations.storage,
      marketRate: cfg.integrations.marketRate,
      telegram: {
        enabled: cfg.integrations.telegram.enabled,
        hasToken: Boolean(cfg.integrations.telegram.token),
        maskedToken: maskSecret(cfg.integrations.telegram.token),
        chatId: cfg.integrations.telegram.chatId,
        botInfo: cfg.botInfo,
      },
      supabase: { enabled: cfg.integrations.supabase.enabled },
    },
  };
}

// Live USDT/THB market rate — fast parallel race across Binance TH & Bitkub (no API key required).
export async function fetchMarketRate() {
  const fetchBinance24h = async () => {
    const r = await fetch('https://api.binance.th/api/v1/ticker/24hr?symbol=USDTTHB', { signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    const last = Number(j?.lastPrice);
    if (!last) throw new Error('binance th 24hr: no price');
    return {
      rate: Number(last.toFixed(2)),
      source: 'Binance TH',
      bid: Number(j.bidPrice || last),
      ask: Number(j.askPrice || last),
      high24h: Number(j.highPrice || last),
      low24h: Number(j.lowPrice || last),
      changePercent: Number(j.priceChangePercent || 0),
    };
  };
  const fetchBitkub = async () => {
    const r = await fetch('https://api.bitkub.com/api/v3/market/ticker?sym=USDT_THB', { signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    const last = Number(Array.isArray(j) ? j[0]?.last : NaN);
    if (!last) throw new Error('bitkub: no price');
    return { rate: Number(last.toFixed(2)), source: 'Bitkub' };
  };
  try {
    return await Promise.any([fetchBinance24h(), fetchBitkub()]);
  } catch {
    try {
      const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=thb', { signal: AbortSignal.timeout(3000) });
      const j = await r.json();
      const p = Number(j?.tether?.thb);
      if (p) return { rate: Number(p.toFixed(2)), source: 'CoinGecko (fallback)' };
    } catch {}
    return null;
  }
}

export async function verifyTelegramBot(token) {
  const clean = String(token || '').trim();
  if (!clean) {
    return { ok: false, error: 'missing_token', description: 'กรุณาระบุ BOT_TOKEN ก่อนตรวจสอบ (Please provide BOT_TOKEN)' };
  }
  const t0 = Date.now();
  try {
    const [meRes, whRes] = await Promise.all([
      fetch(`https://api.telegram.org/bot${clean}/getMe`, { signal: AbortSignal.timeout(8000) }),
      fetch(`https://api.telegram.org/bot${clean}/getWebhookInfo`, { signal: AbortSignal.timeout(8000) }).catch(() => null),
    ]);
    const j = await meRes.json();
    const whJson = whRes ? await whRes.json().catch(() => null) : null;
    const latencyMs = Date.now() - t0;
    if (!meRes.ok || !j.ok) {
      return {
        ok: false,
        status: meRes.status,
        latencyMs,
        description: j.description || `Telegram HTTP ${meRes.status}`,
      };
    }
    return {
      ok: true,
      latencyMs,
      bot: {
        id: j.result.id,
        firstName: j.result.first_name,
        username: j.result.username,
        canJoinGroups: Boolean(j.result.can_join_groups),
        canReadAllGroupMessages: Boolean(j.result.can_read_all_group_messages),
        webhookUrl: whJson?.ok ? whJson.result?.url || '' : '',
        pendingUpdates: whJson?.ok ? Number(whJson.result?.pending_update_count || 0) : 0,
        lastErrorMessage: whJson?.ok ? whJson.result?.last_error_message || '' : '',
      },
    };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}

export async function bindTelegramWebhook(token, webhookUrl) {
  const clean = String(token || '').trim();
  const cleanUrl = String(webhookUrl || '').trim();
  if (!clean || !/^https:\/\//i.test(cleanUrl)) {
    return { ok: false, description: 'ต้องระบุ HTTPS Webhook URL ที่ถูกต้อง' };
  }
  try {
    const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    const payload = {
      url: cleanUrl,
      allowed_updates: ['message', 'edited_message', 'callback_query', 'channel_post'],
      drop_pending_updates: false,
      ...(secret ? { secret_token: secret } : {}),
    };
    const r = await fetch(`https://api.telegram.org/bot${clean}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) {
      return { ok: false, description: j?.description || `setWebhook HTTP ${r.status}` };
    }
    const verified = await verifyTelegramBot(clean);
    return { ok: true, webhookUrl: cleanUrl, bot: verified.bot || null };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}

export async function detectTelegramChats(token) {
  const clean = String(token || '').trim();
  if (!clean) {
    return { ok: false, description: 'กรุณาระบุ BOT_TOKEN ก่อนดึงรายการแชท (Please provide BOT_TOKEN)' };
  }
  try {
    const r = await fetch(`https://api.telegram.org/bot${clean}/getUpdates?limit=30`, {
      signal: AbortSignal.timeout(8000),
    });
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
      return { ok: false, description: j.description || `Telegram HTTP ${r.status}` };
    }
    const seen = new Map();
    for (const upd of j.result || []) {
      const chat =
        upd.message?.chat ||
        upd.channel_post?.chat ||
        upd.my_chat_member?.chat ||
        upd.edited_message?.chat;
      if (chat && chat.id !== undefined) {
        const key = String(chat.id);
        seen.set(key, {
          id: key,
          title: chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || key,
          username: chat.username || null,
          type: chat.type || 'unknown',
        });
      }
    }
    return { ok: true, chats: Array.from(seen.values()) };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}

let deliverySaveTimer = null;
function scheduleDeliverySave(cfg) {
  if (deliverySaveTimer) return;
  deliverySaveTimer = setTimeout(() => {
    deliverySaveTimer = null;
    try {
      saveRuntimeSettings(cfg, { deliveryLog: cfg.deliveryLog });
    } catch {}
  }, 1500);
  if (deliverySaveTimer.unref) deliverySaveTimer.unref();
}

function recordDelivery(cfg, event, chatId, res) {
  const detail = res.ok
    ? `${res.method === 'sendPhoto' ? 'Photo' : res.method === 'sendAnimation' ? 'Animation' : 'Message'} #${res.messageId}${res.cached ? ' (cached)' : ''}`
    : res.description || `HTTP ${res.status || 0}`;
  const entry = {
    id: `TG-${Date.now().toString(36).toUpperCase()}`,
    timestamp: new Date().toISOString(),
    event: res.media ? `${event}:${res.media}` : event,
    chatId,
    ok: Boolean(res.ok),
    messageId: res.messageId || null,
    status: res.status || (res.ok ? 200 : 0),
    latencyMs: res.latencyMs || 0,
    detail,
  };
  cfg.deliveryLog = [entry, ...(cfg.deliveryLog || [])].slice(0, 15);
  scheduleDeliverySave(cfg);
  return entry;
}

export async function sendTelegramDetailed(
  cfg,
  text,
  { event = 'notification', overrideToken, overrideChatId, replyMarkup, effectId, semantic } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return {
      ok: false,
      description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID (Missing Bot Token or Chat ID)',
    };
  }
  const smoothEffect = resolveSmoothEffectId({ chatId, semantic, explicitEffectId: effectId });
  const res = await enqueueSmoothChatTask(chatId, () =>
    tgSendMessage({ token, chatId, text, replyMarkup, effectId: smoothEffect })
  );
  const entry = recordDelivery(cfg, event, chatId, res);
  if (!res.ok) return { ...res, description: entry.detail, entry };
  return { ...res, entry };
}

export async function sendTelegram(cfg, textOrPayload, event = 'notification') {
  if (!cfg.integrations.telegram.enabled) return false;
  const res = await sendTelegramPayload(cfg, textOrPayload, { event });
  return res.ok;
}

export async function sendTelegramAnimation(
  cfg,
  animNameOrFile,
  caption,
  { event = 'animation', overrideToken, overrideChatId, replyMarkup, effectId, semantic, width, height } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID' };
  }
  const smoothEffect = resolveSmoothEffectId({ chatId, semantic, media: animNameOrFile, explicitEffectId: effectId });
  const res = await enqueueSmoothChatTask(chatId, () =>
    tgSendAnimation({
      token,
      chatId,
      media: animNameOrFile,
      caption,
      replyMarkup,
      effectId: smoothEffect,
      width,
      height,
    })
  );
  const entry = recordDelivery(cfg, event, chatId, res);
  if (!res.ok) return { ...res, description: entry.detail, entry };
  return { ...res, entry };
}

export async function sendTelegramPhoto(
  cfg,
  {
    photoBuffer,
    photoPath,
    filename = 'ce-vault-card.png',
    caption = '',
    event = 'photo',
    overrideToken,
    overrideChatId,
    replyMarkup,
    effectId,
    semantic,
    cacheKey,
  } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID' };
  }
  const smoothEffect = resolveSmoothEffectId({ chatId, semantic, media: filename, explicitEffectId: effectId });
  const res = await enqueueSmoothChatTask(chatId, () =>
    tgSendPhoto({
      token,
      chatId,
      photo: photoBuffer || photoPath,
      filename,
      caption,
      replyMarkup,
      effectId: smoothEffect,
      cacheKey,
    })
  );
  const entry = recordDelivery(cfg, event, chatId, res);
  if (!res.ok) return { ...res, description: entry.detail, entry };
  return { ...res, entry };
}

export async function sendTelegramPayload(
  cfg,
  payload,
  { event = 'card', overrideToken, overrideChatId, photo, filename, replyMarkup, effectId, semantic } = {}
) {
  if (!payload) return { ok: false, description: 'empty_payload' };
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID' };
  }
  const card = typeof payload === 'string' ? { text: payload, parse_mode: 'HTML' } : payload;
  const smoothEffect = resolveSmoothEffectId({ chatId, semantic, media: card.media || filename, explicitEffectId: effectId });
  const res = await enqueueSmoothChatTask(chatId, () =>
    tgSendCard({
      token,
      chatId,
      payload: card,
      photo,
      filename,
      replyMarkup,
      effectId: smoothEffect,
    })
  );
  const entry = recordDelivery(cfg, event, chatId, res);
  if (!res.ok) return { ...res, description: entry.detail, entry };
  return { ...res, entry };
}

export async function editTelegramCaption(cfg, { chatId, messageId, caption, replyMarkup, overrideToken, preferText = false } = {}) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const targetChat = String(chatId || cfg.integrations.telegram.chatId || '').trim();
  return tgEditCaption({ token, chatId: targetChat, messageId, caption, replyMarkup, preferText });
}

export async function editTelegramMedia(cfg, { chatId, messageId, media, caption, replyMarkup, overrideToken } = {}) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const targetChat = String(chatId || cfg.integrations.telegram.chatId || '').trim();
  return tgEditMedia({ token, chatId: targetChat, messageId, media, caption, replyMarkup });
}

export async function editTelegramReplyMarkup(cfg, { chatId, messageId, replyMarkup, overrideToken } = {}) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const targetChat = String(chatId || cfg.integrations.telegram.chatId || '').trim();
  return tgEditReplyMarkup({ token, chatId: targetChat, messageId, replyMarkup });
}

export async function answerCallbackQuery(cfg, callbackQueryId, text = '✅ ดำเนินการแล้ว', showAlert = false) {
  const token = String(cfg.integrations.telegram.token || '').trim();
  return tgAnswerCallback({ token, callbackQueryId, text, showAlert });
}

export async function pinTelegramMessage(cfg, messageId, { overrideToken, overrideChatId, disableNotification = false } = {}) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  return tgPinMessage({ token, chatId, messageId, disableNotification });
}

// Live Data Banner (mp4 → sendAnimation, png → sendPhoto) — คืน fileId สำหรับ liveBannerCache
export async function sendTelegramLiveBanner(
  cfg,
  { buffer, fileId, format, caption = '', event = 'live-banner', overrideToken, overrideChatId, replyMarkup, effectId, semantic } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID' };
  }
  const smoothEffect = resolveSmoothEffectId({ chatId, semantic, explicitEffectId: effectId });
  const res = await enqueueSmoothChatTask(chatId, () =>
    tgSendLiveBanner({ token, chatId, buffer, fileId, format, caption, replyMarkup, effectId: smoothEffect })
  );
  const entry = recordDelivery(cfg, event, chatId, res);
  if (!res.ok) return { ...res, description: entry.detail, entry };
  return { ...res, entry };
}

export async function editTelegramLiveBanner(cfg, { chatId, messageId, buffer, fileId, format, caption, replyMarkup, overrideToken } = {}) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const targetChat = String(chatId || cfg.integrations.telegram.chatId || '').trim();
  return tgEditLiveBanner({ token, chatId: targetChat, messageId, buffer, fileId, format, caption, replyMarkup });
}
