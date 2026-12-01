// Auto-configuration & Runtime Bot/API Settings:
// - Secrets are generated once and persisted to data/.secrets.json (gitignored).
// - Operator settings (Telegram Bot Token, Chat ID, Event Toggles, Rate Spread) persist to data/runtime-settings.json (mode 0600, gitignored).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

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

  return {
    dataDir,
    runtimeFile,
    secrets,
    rateSpread: Number.isFinite(rateSpread) ? rateSpread : 0.3,
    rateRefreshMs: Number(process.env.CE_RATE_REFRESH_MS || 60000),
    botInfo: runtime.botInfo || null,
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

// Live USDT/THB market rate — Binance TH primary (no API key required).
export async function fetchMarketRate() {
  const attempts = [
    async () => {
      const r = await fetch('https://api.binance.th/api/v1/ticker/24hr?symbol=USDTTHB', { signal: AbortSignal.timeout(6000) });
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
    },
    async () => {
      const r = await fetch('https://api.binance.th/api/v1/ticker/price?symbol=USDTTHB', { signal: AbortSignal.timeout(6000) });
      const j = await r.json();
      const p = Number(j?.price);
      if (!p) throw new Error('binance th: no price');
      return { rate: Number(p.toFixed(2)), source: 'Binance TH' };
    },
    async () => {
      const r = await fetch('https://api.bitkub.com/api/v3/market/ticker?sym=USDT_THB', { signal: AbortSignal.timeout(6000) });
      const j = await r.json();
      const last = Number(Array.isArray(j) ? j[0]?.last : NaN);
      if (!last) throw new Error('bitkub: no price');
      return { rate: Number(last.toFixed(2)), source: 'Bitkub (fallback)' };
    },
    async () => {
      const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=thb', { signal: AbortSignal.timeout(6000) });
      const j = await r.json();
      const p = Number(j?.tether?.thb);
      if (!p) throw new Error('coingecko: no price');
      return { rate: Number(p.toFixed(2)), source: 'CoinGecko (fallback)' };
    },
  ];
  for (const fn of attempts) {
    try {
      return await fn();
    } catch {
      /* try next */
    }
  }
  return null;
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
        webhookUrl: whJson?.ok ? whJson.result?.url || '' : '',
        pendingUpdates: whJson?.ok ? Number(whJson.result?.pending_update_count || 0) : 0,
      },
    };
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

export async function sendTelegramDetailed(
  cfg,
  text,
  { event = 'notification', overrideToken, overrideChatId, parseMode = 'HTML', replyMarkup } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return {
      ok: false,
      description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID (Missing Bot Token or Chat ID)',
    };
  }
  const t0 = Date.now();
  try {
    const reqBody = { chat_id: chatId, text: String(text || '') };
    if (parseMode) reqBody.parse_mode = parseMode;
    if (replyMarkup) reqBody.reply_markup = replyMarkup;

    let r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody),
      signal: AbortSignal.timeout(8000),
    });
    let j = await r.json().catch(() => ({}));
    if (!r.ok && parseMode && /can't parse entities/i.test(String(j?.description || ''))) {
      const plainBody = { chat_id: chatId, text: String(text || '').replace(/<[^>]+>/g, '') };
      if (replyMarkup) plainBody.reply_markup = replyMarkup;
      r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plainBody),
        signal: AbortSignal.timeout(8000),
      });
      j = await r.json().catch(() => ({}));
    }
    const latencyMs = Date.now() - t0;
    const entry = {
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
    const nextLog = [entry, ...(cfg.deliveryLog || [])].slice(0, 15);
    saveRuntimeSettings(cfg, { deliveryLog: nextLog });

    if (!r.ok || !j.ok) {
      return { ok: false, status: r.status, latencyMs, description: entry.detail, entry };
    }
    return {
      ok: true,
      latencyMs,
      messageId: j.result.message_id,
      chatTitle: j.result.chat?.title || j.result.chat?.first_name || chatId,
      entry,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const detail = String(err?.message || err);
    const entry = {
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
    const nextLog = [entry, ...(cfg.deliveryLog || [])].slice(0, 15);
    saveRuntimeSettings(cfg, { deliveryLog: nextLog });
    return { ok: false, latencyMs, description: detail, entry };
  }
}

export async function sendTelegram(cfg, textOrPayload, event = 'notification') {
  if (!cfg.integrations.telegram.enabled) return false;
  const res = await sendTelegramPayload(cfg, textOrPayload, { event });
  return res.ok;
}

const SRC_DIR = path.dirname(new URL(import.meta.url).pathname);
const MEDIA_DIR = path.join(SRC_DIR, '..', '..', '..', 'media');
const ANIM_DIR = path.join(SRC_DIR, '..', 'assets', 'animations');

export const TG_EFFECTS = {
  fire: '5104841245755180586',
  party: '5046509860389126442',
  thumbsup: '5107584321108051014',
};

// Cache Telegram animation file_ids per (tokenTail:fileName:fileSize) so repeat sends use file_id immediately
const ANIM_FILE_ID_CACHE = new Map();

function resolveMediaMp4Path(cleanName) {
  const fileName = `${cleanName}.mp4`;
  const fromMediaDir = path.join(MEDIA_DIR, fileName);
  if (fs.existsSync(fromMediaDir)) return fromMediaDir;
  return path.join(ANIM_DIR, fileName);
}

export async function sendTelegramAnimation(
  cfg,
  animNameOrFile,
  caption,
  { event = 'animation', overrideToken, overrideChatId, parseMode = 'HTML', replyMarkup, effectId, customMp4Path, width, height } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID' };
  }
  const cleanName = String(animNameOrFile || '')
    .trim()
    .replace(/^media\//i, '')
    .replace(/\.mp4$/i, '');
  const fileName = `${cleanName}.mp4`;
  const effectiveParseMode = parseMode || 'HTML';

  const isCustom = Boolean(customMp4Path && fs.existsSync(customMp4Path));
  const mp4Path = isCustom ? customMp4Path : resolveMediaMp4Path(cleanName);
  if (!fs.existsSync(mp4Path)) {
    return sendTelegramDetailed(cfg, caption, {
      event,
      overrideToken,
      overrideChatId,
      parseMode: effectiveParseMode,
      replyMarkup,
    });
  }
  const statSize = fs.statSync(mp4Path).size;
  const cacheKey = !isCustom ? `${token.slice(-8)}:${fileName}:${statSize}` : '';
  let cachedFileId = cacheKey ? ANIM_FILE_ID_CACHE.get(cacheKey) : null;

  const uploadMp4Once = async () => {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', String(caption || '').slice(0, 1024));
    form.append('parse_mode', effectiveParseMode);
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    if (effectId && /^\d+$/.test(chatId)) form.append('message_effect_id', effectId);
    form.append('width', String(width || 960));
    form.append('height', String(height || 540));
    form.append('animation', new Blob([fs.readFileSync(mp4Path)], { type: 'video/mp4' }), fileName);
    return fetch(`https://api.telegram.org/bot${token}/sendAnimation`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  };

  const t0 = Date.now();
  try {
    let r;
    let usedCache = false;
    if (cachedFileId) {
      const payload = {
        chat_id: chatId,
        animation: cachedFileId,
        caption: String(caption || '').slice(0, 1024),
        parse_mode: effectiveParseMode,
        width: Number(width || 960),
        height: Number(height || 540),
      };
      if (replyMarkup) payload.reply_markup = replyMarkup;
      if (effectId && /^\d+$/.test(chatId)) payload.message_effect_id = effectId;
      r = await fetch(`https://api.telegram.org/bot${token}/sendAnimation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      usedCache = true;
    } else {
      r = await uploadMp4Once();
    }

    let j = await r.json().catch(() => ({}));
    if ((!r.ok || !j.ok) && usedCache) {
      if (cacheKey) ANIM_FILE_ID_CACHE.delete(cacheKey);
      cachedFileId = null;
      usedCache = false;
      r = await uploadMp4Once();
      j = await r.json().catch(() => ({}));
    }

    const latencyMs = Date.now() - t0;
    if (!r.ok || !j.ok) {
      if (cacheKey) ANIM_FILE_ID_CACHE.delete(cacheKey);
      return sendTelegramDetailed(cfg, caption, {
        event,
        overrideToken,
        overrideChatId,
        parseMode: effectiveParseMode,
        replyMarkup,
      });
    }
    const returnedFileId = j.result?.animation?.file_id || j.result?.document?.file_id;
    if (cacheKey && returnedFileId) {
      ANIM_FILE_ID_CACHE.set(cacheKey, returnedFileId);
    }
    const entry = {
      id: `TG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      event: `${event}:${fileName}`,
      chatId,
      ok: true,
      messageId: j.result.message_id,
      status: r.status,
      latencyMs,
      detail: `Animation #${j.result.message_id}${usedCache ? ' (cached)' : ''}`,
    };
    const nextLog = [entry, ...(cfg.deliveryLog || [])].slice(0, 15);
    saveRuntimeSettings(cfg, { deliveryLog: nextLog });
    return {
      ok: true,
      latencyMs,
      messageId: j.result.message_id,
      chatTitle: j.result.chat?.title || j.result.chat?.first_name || chatId,
      animation: fileName,
      cached: usedCache,
      entry,
    };
  } catch {
    return sendTelegramDetailed(cfg, caption, {
      event,
      overrideToken,
      overrideChatId,
      parseMode: effectiveParseMode,
      replyMarkup,
    });
  }
}

export async function sendTelegramPayload(cfg, payload, opts = {}) {
  if (!payload) return { ok: false, description: 'empty_payload' };
  const card = typeof payload === 'string' ? { text: payload, parse_mode: 'HTML' } : payload;
  const parseMode = card.parse_mode || opts.parseMode || 'HTML';
  if (card.media) {
    return sendTelegramAnimation(cfg, card.media, card.text, { ...opts, parseMode });
  }
  return sendTelegramDetailed(cfg, card.text, { ...opts, parseMode });
}

// Cache Telegram photo file_ids for static banner images (e.g. summary-banner.png)
const PHOTO_FILE_ID_CACHE = new Map();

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
    parseMode = 'HTML',
    replyMarkup,
    effectId,
  } = {}
) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId) {
    return { ok: false, description: 'ยังไม่ได้ตั้งค่า BOT_TOKEN หรือ OPS_CHAT_ID' };
  }
  const effectiveParseMode = parseMode || 'HTML';

  const hasBuffer = Buffer.isBuffer(photoBuffer) && photoBuffer.length > 0;
  const hasPath = !hasBuffer && photoPath && fs.existsSync(photoPath);
  if (!hasBuffer && !hasPath) {
    return sendTelegramDetailed(cfg, caption, {
      event,
      overrideToken,
      overrideChatId,
      parseMode: effectiveParseMode,
      replyMarkup,
    });
  }

  const statSize = hasPath ? fs.statSync(photoPath).size : 0;
  const baseFileName = hasPath ? path.basename(photoPath) : filename;
  const cacheKey = hasPath ? `${token.slice(-8)}:${baseFileName}:${statSize}` : '';
  let cachedFileId = cacheKey ? PHOTO_FILE_ID_CACHE.get(cacheKey) : null;

  const uploadPhotoOnce = async () => {
    const rawBuf = hasBuffer ? photoBuffer : fs.readFileSync(photoPath);
    const mime = /\.jpe?g$/i.test(baseFileName) ? 'image/jpeg' : 'image/png';
    const form = new FormData();
    form.append('chat_id', chatId);
    if (caption) form.append('caption', String(caption).slice(0, 1024));
    form.append('parse_mode', effectiveParseMode);
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    if (effectId && /^\d+$/.test(chatId)) form.append('message_effect_id', effectId);
    form.append('photo', new Blob([rawBuf], { type: mime }), baseFileName);
    return fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  };

  const t0 = Date.now();
  try {
    let r;
    let usedCache = false;
    if (cachedFileId) {
      const payload = {
        chat_id: chatId,
        photo: cachedFileId,
        caption: String(caption || '').slice(0, 1024),
        parse_mode: effectiveParseMode,
      };
      if (replyMarkup) payload.reply_markup = replyMarkup;
      if (effectId && /^\d+$/.test(chatId)) payload.message_effect_id = effectId;
      r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      usedCache = true;
    } else {
      r = await uploadPhotoOnce();
    }

    let j = await r.json().catch(() => ({}));
    if ((!r.ok || !j.ok) && usedCache) {
      if (cacheKey) PHOTO_FILE_ID_CACHE.delete(cacheKey);
      cachedFileId = null;
      usedCache = false;
      r = await uploadPhotoOnce();
      j = await r.json().catch(() => ({}));
    }

    const latencyMs = Date.now() - t0;
    if (!r.ok || !j.ok) {
      if (cacheKey) PHOTO_FILE_ID_CACHE.delete(cacheKey);
      return sendTelegramDetailed(cfg, caption, {
        event,
        overrideToken,
        overrideChatId,
        parseMode: effectiveParseMode,
        replyMarkup,
      });
    }

    const photos = Array.isArray(j.result?.photo) ? j.result.photo : [];
    const returnedFileId = photos.length > 0 ? photos[photos.length - 1]?.file_id : null;
    if (cacheKey && returnedFileId) {
      PHOTO_FILE_ID_CACHE.set(cacheKey, returnedFileId);
    }

    const entry = {
      id: `TG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      event: `${event}:${baseFileName}`,
      chatId,
      ok: true,
      messageId: j.result.message_id,
      status: r.status,
      latencyMs,
      detail: `Photo #${j.result.message_id}${usedCache ? ' (cached)' : ''}`,
    };
    const nextLog = [entry, ...(cfg.deliveryLog || [])].slice(0, 15);
    saveRuntimeSettings(cfg, { deliveryLog: nextLog });
    return {
      ok: true,
      latencyMs,
      messageId: j.result.message_id,
      chatTitle: j.result.chat?.title || j.result.chat?.first_name || chatId,
      photo: baseFileName,
      cached: usedCache,
      entry,
    };
  } catch {
    return sendTelegramDetailed(cfg, caption, {
      event,
      overrideToken,
      overrideChatId,
      parseMode: effectiveParseMode,
      replyMarkup,
    });
  }
}

export async function answerCallbackQuery(cfg, callbackQueryId, text = '✅ ดำเนินการแล้ว') {
  const token = String(cfg.integrations.telegram.token || '').trim();
  if (!token || !callbackQueryId) return { ok: false };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
      signal: AbortSignal.timeout(8000),
    });
    return await r.json();
  } catch {
    return { ok: false };
  }
}

export async function pinTelegramMessage(cfg, messageId, { overrideToken, overrideChatId, disableNotification = false } = {}) {
  const token = String(overrideToken || cfg.integrations.telegram.token || '').trim();
  const chatId = String(overrideChatId || cfg.integrations.telegram.chatId || '').trim();
  if (!token || !chatId || !messageId) {
    return { ok: false, description: 'ข้อมูลไม่ครบสำหรับปักหมุด (Missing token, chatId, or messageId)' };
  }
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/pinChatMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: Number(messageId),
        disable_notification: Boolean(disableNotification),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      return { ok: false, status: r.status, description: j.description || `HTTP ${r.status}` };
    }
    return { ok: true, messageId: Number(messageId) };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}
