/**
 * CE VAULT · Central Telegram Sender & Status Keyboards (v2.4 — Node ESM Runtime)
 * - รองรับ sendAnimation (พร้อม in-memory file_id cache สำหรับ media/*.mp4)
 * - รองรับ sendPhoto (รองรับทั้ง Buffer และไฟล์ path)
 * - Fallback อัตโนมัติเป็น sendMessage
 * - รองรับ editMessageCaption, editMessageReplyMarkup, answerCallbackQuery, pinChatMessage
 * - กำหนด parse_mode: "HTML" ทุกเมธอดเสมอ
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_MEDIA_DIR = path.join(__dirname, '..', '..', '..', 'media');
const FALLBACK_ANIM_DIR = path.join(__dirname, '..', 'assets', 'animations');

const ANIMATION_FILE_ID_CACHE = new Map();
const PHOTO_FILE_ID_CACHE = new Map();
export {
  DEFAULT_DESK_URL,
  safeCallback,
  welcomeKeyboard,
  rateAndSummaryKeyboard,
  reviewKeyboard,
  alertMismatchKeyboard,
  readyOrWaitKeyboard,
  shortRecoveryKeyboard,
  settledKeyboard,
  keyboardForStatus,
} from './ce-vault-keyboards.mjs';

function resolveMediaMp4(mediaKey) {
  const clean = String(mediaKey || '')
    .trim()
    .replace(/^media\//i, '')
    .replace(/\.mp4$/i, '');
  const fileName = `${clean}.mp4`;
  const p1 = path.join(ROOT_MEDIA_DIR, fileName);
  if (fs.existsSync(p1)) return { fileName, fullPath: p1 };
  const p2 = path.join(FALLBACK_ANIM_DIR, fileName);
  if (fs.existsSync(p2)) return { fileName, fullPath: p2 };
  return { fileName, fullPath: null };
}

/**
 * Telegram counts caption length (max 1024) AFTER parsing HTML tags & entities.
 * Slicing raw HTML at 1024 bytes breaks closing tags (e.g. </blockquote>) and triggers
 * "400 Bad Request: can't parse entities". Keep full HTML when visible length <= 1020;
 * otherwise strip tags safely so entities are never left unclosed.
 */
export function safeHtmlCaption(rawCaption, maxVisible = 1020) {
  const html = String(rawCaption || '');
  const plain = html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
  if (plain.length <= maxVisible) {
    return { caption: html, parseMode: 'HTML' };
  }
  return { caption: `${plain.slice(0, maxVisible - 1)}…`, parseMode: null };
}

export async function sendMessage({ token, chatId, text, replyMarkup, effectId }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  const t0 = Date.now();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, latencyMs: 0, description: 'Missing BOT_TOKEN or chat_id' };
  }
  try {
    const body = {
      chat_id: cleanChatId,
      text: String(text || ''),
      parse_mode: 'HTML',
    };
    if (replyMarkup) body.reply_markup = replyMarkup;
    if (effectId && /^\d+$/.test(cleanChatId)) body.message_effect_id = effectId;

    let r = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    let j = await r.json().catch(() => ({}));
    if (!r.ok && /can't parse entities/i.test(String(j?.description || ''))) {
      const fallbackBody = {
        chat_id: cleanChatId,
        text: String(text || '').replace(/<[^>]+>/g, ''),
      };
      if (replyMarkup) fallbackBody.reply_markup = replyMarkup;
      r = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fallbackBody),
        signal: AbortSignal.timeout(10000),
      });
      j = await r.json().catch(() => ({}));
    }
    const latencyMs = Date.now() - t0;
    if (!r.ok || !j.ok) {
      return { ok: false, status: r.status, latencyMs, description: j.description || `HTTP ${r.status}` };
    }
    return {
      ok: true,
      method: 'sendMessage',
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || cleanChatId,
      status: r.status,
      latencyMs,
    };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, description: String(err?.message || err) };
  }
}

export async function sendAnimation({ token, chatId, media, caption, replyMarkup, effectId, width, height }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  const t0 = Date.now();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, latencyMs: 0, description: 'Missing BOT_TOKEN or chat_id' };
  }

  const { fileName, fullPath } = resolveMediaMp4(media);
  if (!fullPath) {
    return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
  }

  const statSize = fs.statSync(fullPath).size;
  const cacheKey = `${cleanToken.slice(-8)}:${fileName}:${statSize}`;
  const cachedId = ANIMATION_FILE_ID_CACHE.get(cacheKey);

  const safeCap = safeHtmlCaption(caption);

  const uploadOnce = async () => {
    const form = new FormData();
    form.append('chat_id', cleanChatId);
    form.append('caption', safeCap.caption);
    if (safeCap.parseMode) form.append('parse_mode', safeCap.parseMode);
    form.append('width', String(width || 960));
    form.append('height', String(height || 540));
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    if (effectId && /^\d+$/.test(cleanChatId)) form.append('message_effect_id', effectId);
    form.append('animation', new Blob([fs.readFileSync(fullPath)], { type: 'video/mp4' }), fileName);
    return fetch(`https://api.telegram.org/bot${cleanToken}/sendAnimation`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  };

  try {
    let r;
    let usedCache = false;
    if (cachedId) {
      const payload = {
        chat_id: cleanChatId,
        animation: cachedId,
        caption: safeCap.caption,
        ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
        width: Number(width || 960),
        height: Number(height || 540),
      };
      if (replyMarkup) payload.reply_markup = replyMarkup;
      if (effectId && /^\d+$/.test(cleanChatId)) payload.message_effect_id = effectId;
      r = await fetch(`https://api.telegram.org/bot${cleanToken}/sendAnimation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      usedCache = true;
    } else {
      r = await uploadOnce();
    }

    let j = await r.json().catch(() => ({}));
    if ((!r.ok || !j.ok) && usedCache) {
      ANIMATION_FILE_ID_CACHE.delete(cacheKey);
      usedCache = false;
      r = await uploadOnce();
      j = await r.json().catch(() => ({}));
    }

    if (!r.ok || !j.ok) {
      ANIMATION_FILE_ID_CACHE.delete(cacheKey);
      return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
    }

    const fileId = j.result?.animation?.file_id || j.result?.document?.file_id;
    if (fileId) ANIMATION_FILE_ID_CACHE.set(cacheKey, fileId);

    return {
      ok: true,
      method: 'sendAnimation',
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || cleanChatId,
      status: r.status,
      latencyMs: Date.now() - t0,
      media: fileName,
      animation: fileName,
      cached: usedCache,
    };
  } catch {
    return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
  }
}

export async function sendPhoto({ token, chatId, photo, filename, caption, replyMarkup, effectId, cacheKey: explicitCacheKey }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  const t0 = Date.now();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, latencyMs: 0, description: 'Missing BOT_TOKEN or chat_id' };
  }

  const isBuf = Buffer.isBuffer(photo);
  const filePath = !isBuf ? String(photo || '') : '';
  if (!isBuf && (!filePath || !fs.existsSync(filePath))) {
    return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
  }

  const isJpegBuf = isBuf && photo[0] === 0xff && photo[1] === 0xd8;
  const rawName = isBuf ? filename || (isJpegBuf ? 'pin-card.jpg' : 'pin-card.png') : path.basename(filePath);
  const baseName = isJpegBuf && /\.png$/i.test(rawName) ? rawName.replace(/\.png$/i, '.jpg') : rawName;
  const statSize = isBuf ? 0 : fs.statSync(filePath).size;
  const cacheKey = explicitCacheKey
    ? `${cleanToken.slice(-8)}:${explicitCacheKey}`
    : !isBuf
    ? `${cleanToken.slice(-8)}:${baseName}:${statSize}`
    : '';
  const cachedId = cacheKey ? PHOTO_FILE_ID_CACHE.get(cacheKey) : null;
  const safeCap = safeHtmlCaption(caption);

  const uploadOnce = async () => {
    const raw = isBuf ? photo : fs.readFileSync(filePath);
    const mime = isJpegBuf || /\.jpe?g$/i.test(baseName) ? 'image/jpeg' : 'image/png';
    const form = new FormData();
    form.append('chat_id', cleanChatId);
    form.append('caption', safeCap.caption);
    if (safeCap.parseMode) form.append('parse_mode', safeCap.parseMode);
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    if (effectId && /^\d+$/.test(cleanChatId)) form.append('message_effect_id', effectId);
    form.append('photo', new Blob([raw], { type: mime }), baseName);
    return fetch(`https://api.telegram.org/bot${cleanToken}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  };

  try {
    let r;
    let usedCache = false;
    if (cachedId) {
      const payload = {
        chat_id: cleanChatId,
        photo: cachedId,
        caption: safeCap.caption,
        ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
      };
      if (replyMarkup) payload.reply_markup = replyMarkup;
      if (effectId && /^\d+$/.test(cleanChatId)) payload.message_effect_id = effectId;
      r = await fetch(`https://api.telegram.org/bot${cleanToken}/sendPhoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      usedCache = true;
    } else {
      r = await uploadOnce();
    }

    let j = await r.json().catch(() => ({}));
    if ((!r.ok || !j.ok) && usedCache) {
      if (cacheKey) PHOTO_FILE_ID_CACHE.delete(cacheKey);
      usedCache = false;
      r = await uploadOnce();
      j = await r.json().catch(() => ({}));
    }

    if (!r.ok || !j.ok) {
      if (cacheKey) PHOTO_FILE_ID_CACHE.delete(cacheKey);
      return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
    }

    const photos = Array.isArray(j.result?.photo) ? j.result.photo : [];
    const fileId = photos.length > 0 ? photos[photos.length - 1]?.file_id : null;
    if (cacheKey && fileId) PHOTO_FILE_ID_CACHE.set(cacheKey, fileId);

    return {
      ok: true,
      method: 'sendPhoto',
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || cleanChatId,
      status: r.status,
      latencyMs: Date.now() - t0,
      media: baseName,
      photo: baseName,
      cached: usedCache,
    };
  } catch {
    return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
  }
}

export async function sendTelegramCard({ token, chatId, payload, photo, filename, replyMarkup, effectId }) {
  const card = typeof payload === 'string' ? { text: payload, parse_mode: 'HTML' } : payload;
  if (photo) {
    return sendPhoto({
      token,
      chatId,
      photo,
      filename,
      caption: card.text,
      replyMarkup,
      effectId,
    });
  }
  if (card.media) {
    return sendAnimation({
      token,
      chatId,
      media: card.media,
      caption: card.text,
      replyMarkup,
      effectId,
    });
  }
  return sendMessage({
    token,
    chatId,
    text: card.text,
    replyMarkup,
    effectId,
  });
}

export async function editMessageCaption({ token, chatId, messageId, caption, replyMarkup, preferText = false }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: 'missing_params' };

  const editAsText = async () => {
    const textBody = {
      chat_id: cleanChatId,
      message_id: Number(messageId),
      text: String(caption || ''),
      parse_mode: 'HTML',
    };
    if (replyMarkup) textBody.reply_markup = replyMarkup;
    let r2 = await fetch(`https://api.telegram.org/bot${cleanToken}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(textBody),
      signal: AbortSignal.timeout(10000),
    });
    let j2 = await r2.json().catch(() => ({}));
    let desc2 = String(j2.description || '');
    if ((!r2.ok || !j2.ok) && /can't parse entities/i.test(desc2)) {
      r2 = await fetch(`https://api.telegram.org/bot${cleanToken}/editMessageText`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cleanChatId,
          message_id: Number(messageId),
          text: String(caption || '').replace(/<[^>]+>/g, ''),
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      j2 = await r2.json().catch(() => ({}));
      desc2 = String(j2.description || '');
    }
    if ((r2.ok && j2.ok) || /message is not modified/i.test(desc2)) {
      return { ok: true };
    }
    return { ok: false, description: desc2 || `HTTP ${r2.status}` };
  };

  try {
    if (preferText) {
      return await editAsText();
    }

    const safeCap = safeHtmlCaption(caption);
    const body = {
      chat_id: cleanChatId,
      message_id: Number(messageId),
      caption: safeCap.caption,
      ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
    };
    if (replyMarkup) body.reply_markup = replyMarkup;

    let r = await fetch(`https://api.telegram.org/bot${cleanToken}/editMessageCaption`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    let j = await r.json().catch(() => ({}));
    let desc = String(j.description || '');
    if ((!r.ok || !j.ok) && /can't parse entities/i.test(desc)) {
      const fallbackCaption = String(caption || '').replace(/<[^>]+>/g, '').slice(0, 1020);
      r = await fetch(`https://api.telegram.org/bot${cleanToken}/editMessageCaption`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cleanChatId,
          message_id: Number(messageId),
          caption: fallbackCaption,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      j = await r.json().catch(() => ({}));
      desc = String(j.description || '');
    }
    if ((r.ok && j.ok) || /message is not modified/i.test(desc)) return { ok: true };

    if (/there is no caption/i.test(desc)) {
      return await editAsText();
    }
    return { ok: false, description: desc || `HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}

/**
 * อัปเดตมีเดีย (MP4 animation) + แคปชัน + ปุ่ม บน message_id เดิม ด้วย editMessageMedia
 * - ใช้ file_id จาก cache ถ้ามี, ไม่งั้นอัปโหลดไฟล์ผ่าน attach://
 * - ถ้าไม่สำเร็จ fallback เป็น editMessageCaption เพื่อให้การ์ดเดิมยังอัปเดตข้อความได้เสมอ
 */
export async function editMessageMedia({ token, chatId, messageId, media, caption, replyMarkup, width, height }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: 'missing_params' };

  const { fileName, fullPath } = resolveMediaMp4(media);
  if (!fullPath) return editMessageCaption({ token: cleanToken, chatId: cleanChatId, messageId, caption, replyMarkup });

  const statSize = fs.statSync(fullPath).size;
  const cacheKey = `${cleanToken.slice(-8)}:${fileName}:${statSize}`;
  const cachedId = ANIMATION_FILE_ID_CACHE.get(cacheKey);
  const safeCap = safeHtmlCaption(caption);
  const mediaObj = (ref) => ({
    type: 'animation',
    media: ref,
    caption: safeCap.caption,
    ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
    width: Number(width || 960),
    height: Number(height || 540),
  });

  const viaFileId = () =>
    fetch(`https://api.telegram.org/bot${cleanToken}/editMessageMedia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        message_id: Number(messageId),
        media: mediaObj(cachedId),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
  const viaUpload = () => {
    const form = new FormData();
    form.append('chat_id', cleanChatId);
    form.append('message_id', String(Number(messageId)));
    form.append('media', JSON.stringify(mediaObj('attach://anim')));
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    form.append('anim', new Blob([fs.readFileSync(fullPath)], { type: 'video/mp4' }), fileName);
    return fetch(`https://api.telegram.org/bot${cleanToken}/editMessageMedia`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(20000),
    });
  };

  try {
    let usedCache = Boolean(cachedId);
    let r = usedCache ? await viaFileId() : await viaUpload();
    let j = await r.json().catch(() => ({}));
    if ((!r.ok || !j.ok) && usedCache && !/not modified/i.test(String(j.description || ''))) {
      ANIMATION_FILE_ID_CACHE.delete(cacheKey);
      usedCache = false;
      r = await viaUpload();
      j = await r.json().catch(() => ({}));
    }
    if ((r.ok && j.ok) || /message is not modified/i.test(String(j.description || ''))) {
      const fileId = j.result?.animation?.file_id || j.result?.document?.file_id;
      if (fileId) ANIMATION_FILE_ID_CACHE.set(cacheKey, fileId);
      return { ok: true, method: 'editMessageMedia', media: fileName, cached: usedCache };
    }
  } catch {
    /* fall through to caption edit */
  }
  return editMessageCaption({ token: cleanToken, chatId: cleanChatId, messageId, caption, replyMarkup });
}

export async function editMessageReplyMarkup({ token, chatId, messageId, replyMarkup }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: 'missing_params' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${cleanToken}/editMessageReplyMarkup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        message_id: Number(messageId),
        reply_markup: replyMarkup,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => ({}));
    if ((r.ok && j.ok) || /message is not modified/i.test(String(j.description || ''))) {
      return { ok: true };
    }
    return { ok: false, description: j.description || `HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}

export async function answerCallbackQuery({ token, callbackQueryId, text = '✅ ดำเนินการแล้ว', showAlert = false }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken || !callbackQueryId) return { ok: false };
  try {
    const r = await fetch(`https://api.telegram.org/bot${cleanToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text,
        show_alert: Boolean(showAlert),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: Boolean(r.ok && j.ok) };
  } catch {
    return { ok: false };
  }
}

export async function pinChatMessage({ token, chatId, messageId, disableNotification = false }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: 'missing_params' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${cleanToken}/pinChatMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        message_id: Number(messageId),
        disable_notification: Boolean(disableNotification),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) return { ok: false, description: j.description || `HTTP ${r.status}` };
    return { ok: true, messageId: Number(messageId) };
  } catch (err) {
    return { ok: false, description: String(err?.message || err) };
  }
}

/**
 * Live Data Banner (ce-vault-live-banner) — ส่งภาพ/คลิปที่เรนเดอร์ตัวเลขจริง
 * - format "mp4" → sendAnimation, format "png" → sendPhoto
 * - ถ้ามี fileId (จาก liveBannerCache) ส่งด้วย file_id ทันที; ถ้าใช้ไม่ได้ อัปโหลด buffer ใหม่
 * - คืนค่า fileId ให้ผู้เรียกเก็บลง liveBannerCache คู่กับ cacheKey
 * - ล้มเหลวทั้งหมด → fallback sendMessage (parse_mode: "HTML")
 */
function liveFileIdFromResult(result, format) {
  if (!result) return null;
  if (format === 'mp4') return result.animation?.file_id || result.document?.file_id || result.video?.file_id || null;
  const photos = Array.isArray(result.photo) ? result.photo : [];
  return photos.length > 0 ? photos[photos.length - 1]?.file_id || null : null;
}

export async function sendLiveBanner({ token, chatId, buffer, fileId, format = 'png', caption, replyMarkup, effectId, width, height }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  const t0 = Date.now();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, latencyMs: 0, description: 'Missing BOT_TOKEN or chat_id' };
  }
  const isMp4 = format === 'mp4';
  const method = isMp4 ? 'sendAnimation' : 'sendPhoto';
  const field = isMp4 ? 'animation' : 'photo';
  const safeCap = safeHtmlCaption(caption);
  const withEffect = effectId && /^\d+$/.test(cleanChatId);

  const viaFileId = () => {
    const body = {
      chat_id: cleanChatId,
      [field]: fileId,
      caption: safeCap.caption,
      ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
    };
    if (isMp4) {
      body.width = Number(width || 960);
      body.height = Number(height || 540);
    }
    if (replyMarkup) body.reply_markup = replyMarkup;
    if (withEffect) body.message_effect_id = effectId;
    return fetch(`https://api.telegram.org/bot${cleanToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  };
  const viaUpload = () => {
    const form = new FormData();
    form.append('chat_id', cleanChatId);
    form.append('caption', safeCap.caption);
    if (safeCap.parseMode) form.append('parse_mode', safeCap.parseMode);
    if (isMp4) {
      form.append('width', String(Number(width || 960)));
      form.append('height', String(Number(height || 540)));
    }
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    if (withEffect) form.append('message_effect_id', String(effectId));
    const isJpeg = !isMp4 && Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8;
    form.append(
      field,
      new Blob([buffer], { type: isMp4 ? 'video/mp4' : isJpeg ? 'image/jpeg' : 'image/png' }),
      isMp4 ? 'ce-live-banner.mp4' : isJpeg ? 'ce-live-banner.jpg' : 'ce-live-banner.png'
    );
    return fetch(`https://api.telegram.org/bot${cleanToken}/${method}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(25000),
    });
  };

  try {
    let usedCache = Boolean(fileId);
    let r = null;
    let j = {};
    if (usedCache) {
      r = await viaFileId();
      j = await r.json().catch(() => ({}));
    }
    if ((!r || !r.ok || !j.ok) && buffer) {
      usedCache = false;
      r = await viaUpload();
      j = await r.json().catch(() => ({}));
    }
    if (r && r.ok && j.ok) {
      return {
        ok: true,
        method,
        messageId: j.result?.message_id ?? null,
        chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || cleanChatId,
        status: r.status,
        latencyMs: Date.now() - t0,
        media: `live-banner.${isMp4 ? 'mp4' : 'png'}`,
        cached: usedCache,
        fileId: liveFileIdFromResult(j.result, format) || (usedCache ? fileId : null),
      };
    }
  } catch {
    /* fall through to text */
  }
  return sendMessage({ token: cleanToken, chatId: cleanChatId, text: caption, replyMarkup });
}

/**
 * อัปเดต Live Data Banner บน message_id เดิม (editMessageMedia: animation หรือ photo)
 * ไม่สร้างข้อความใหม่ — ถ้าไม่สำเร็จ fallback เป็น editMessageCaption
 */
export async function editLiveBannerMedia({ token, chatId, messageId, buffer, fileId, format = 'png', caption, replyMarkup, width, height }) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: 'missing_params' };
  const isMp4 = format === 'mp4';
  const safeCap = safeHtmlCaption(caption);
  const mediaObj = (ref) => ({
    type: isMp4 ? 'animation' : 'photo',
    media: ref,
    caption: safeCap.caption,
    ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
    ...(isMp4 ? { width: Number(width || 960), height: Number(height || 540) } : {}),
  });
  const viaFileId = () =>
    fetch(`https://api.telegram.org/bot${cleanToken}/editMessageMedia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        message_id: Number(messageId),
        media: mediaObj(fileId),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
  const viaUpload = () => {
    const form = new FormData();
    form.append('chat_id', cleanChatId);
    form.append('message_id', String(Number(messageId)));
    form.append('media', JSON.stringify(mediaObj('attach://live')));
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    const isJpeg = !isMp4 && Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8;
    form.append(
      'live',
      new Blob([buffer], { type: isMp4 ? 'video/mp4' : isJpeg ? 'image/jpeg' : 'image/png' }),
      isMp4 ? 'ce-live-banner.mp4' : isJpeg ? 'ce-live-banner.jpg' : 'ce-live-banner.png'
    );
    return fetch(`https://api.telegram.org/bot${cleanToken}/editMessageMedia`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(25000),
    });
  };
  try {
    let usedCache = Boolean(fileId);
    let r = null;
    let j = {};
    if (usedCache) {
      r = await viaFileId();
      j = await r.json().catch(() => ({}));
    }
    const notModified = () => /message is not modified/i.test(String(j.description || ''));
    if ((!r || !r.ok || !j.ok) && !notModified() && buffer) {
      usedCache = false;
      r = await viaUpload();
      j = await r.json().catch(() => ({}));
    }
    if ((r && r.ok && j.ok) || notModified()) {
      return {
        ok: true,
        method: 'editMessageMedia',
        media: `live-banner.${isMp4 ? 'mp4' : 'png'}`,
        cached: usedCache,
        fileId: liveFileIdFromResult(j.result, format) || (usedCache ? fileId : null),
      };
    }
  } catch {
    /* fall through to caption edit */
  }
  return editMessageCaption({ token: cleanToken, chatId: cleanChatId, messageId, caption, replyMarkup });
}
