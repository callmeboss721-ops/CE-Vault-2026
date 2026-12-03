/**
 * CE VAULT · Central Telegram Sender & Status Keyboards (v2.4)
 * - รองรับ sendAnimation (พร้อม in-memory file_id cache สำหรับ media/*.mp4)
 * - รองรับ sendPhoto (ทั้งไฟล์ path และ Buffer จาก sharp renderPinnedAccountCard)
 * - Fallback อัตโนมัติเป็น sendMessage เมื่อส่งสื่อไม่สำเร็จ
 * - รองรับ editMessageCaption, editMessageReplyMarkup, answerCallbackQuery, pinChatMessage
 * - กำหนด parse_mode: "HTML" ทุกเมธอดเสมอ
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TelegramCardPayload, VaultMediaKey } from "../../ce-vault/src/ce-vault-messages";

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface TelegramSendResult {
  ok: boolean;
  messageId?: number | null;
  chatTitle?: string;
  status?: number;
  latencyMs: number;
  method?: "sendAnimation" | "sendPhoto" | "sendMessage";
  media?: string;
  cached?: boolean;
  description?: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_MEDIA_DIR = path.join(__dirname, "..", "..", "..", "media");
const FALLBACK_ANIM_DIR = path.join(__dirname, "..", "assets", "animations");

// In-memory file_id caches so repeat sends of media/*.mp4 and static banners are instant
const ANIMATION_FILE_ID_CACHE = new Map<string, string>();
const PHOTO_FILE_ID_CACHE = new Map<string, string>();

export {
  DEFAULT_DESK_URL,
  safeCallback,
  rateAndSummaryKeyboard,
  reviewKeyboard,
  alertMismatchKeyboard,
  readyOrWaitKeyboard,
  shortRecoveryKeyboard,
  settledKeyboard,
  keyboardForStatus,
} from "./ce-vault-keyboards";

function resolveMediaMp4(mediaKey: string): { fileName: string; fullPath: string | null } {
  const clean = String(mediaKey || "")
    .trim()
    .replace(/^media\//i, "")
    .replace(/\.mp4$/i, "");
  const fileName = `${clean}.mp4`;
  const p1 = path.join(ROOT_MEDIA_DIR, fileName);
  if (fs.existsSync(p1)) return { fileName, fullPath: p1 };
  const p2 = path.join(FALLBACK_ANIM_DIR, fileName);
  if (fs.existsSync(p2)) return { fileName, fullPath: p2 };
  return { fileName, fullPath: null };
}

export function safeHtmlCaption(rawCaption: string, maxVisible = 1020): { caption: string; parseMode: "HTML" | null } {
  const html = String(rawCaption || "");
  const plain = html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
  if (plain.length <= maxVisible) {
    return { caption: html, parseMode: "HTML" };
  }
  return { caption: `${plain.slice(0, maxVisible - 1)}…`, parseMode: null };
}

/**
 * ส่งข้อความตัวอักษรปกติ (parse_mode: "HTML" เสมอ)
 */
export async function sendMessage(opts: {
  token: string;
  chatId: string;
  text: string;
  replyMarkup?: InlineKeyboardMarkup | Record<string, unknown>;
  effectId?: string;
}): Promise<TelegramSendResult> {
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!token || !chatId) {
    return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };
  }
  try {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text: String(opts.text || ""),
      parse_mode: "HTML",
    };
    if (opts.replyMarkup) body.reply_markup = opts.replyMarkup;
    if (opts.effectId && /^\d+$/.test(chatId)) body.message_effect_id = opts.effectId;

    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    const latencyMs = Date.now() - t0;
    if (!r.ok || !j.ok) {
      return { ok: false, status: r.status, latencyMs, description: j.description || `HTTP ${r.status}` };
    }
    return {
      ok: true,
      method: "sendMessage",
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || chatId,
      status: r.status,
      latencyMs,
    };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, description: String((err as Error)?.message || err) };
  }
}

/**
 * ส่งไฟล์แอนิเมชัน MP4 จาก media/*.mp4 พร้อม in-memory file_id cache และ fallback เป็น sendMessage (HTML)
 */
export async function sendAnimation(opts: {
  token: string;
  chatId: string;
  media: VaultMediaKey | string;
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  effectId?: string;
  width?: number;
  height?: number;
}): Promise<TelegramSendResult> {
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!token || !chatId) {
    return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };
  }

  const { fileName, fullPath } = resolveMediaMp4(opts.media);
  if (!fullPath) {
    return sendMessage({
      token,
      chatId,
      text: opts.caption,
      replyMarkup: opts.replyMarkup,
      effectId: opts.effectId,
    });
  }

  const statSize = fs.statSync(fullPath).size;
  const cacheKey = `${token.slice(-8)}:${fileName}:${statSize}`;
  const cachedId = ANIMATION_FILE_ID_CACHE.get(cacheKey);
  const safeAnimCap = safeHtmlCaption(opts.caption);

  const uploadOnce = async () => {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", safeAnimCap.caption);
    if (safeAnimCap.parseMode) form.append("parse_mode", safeAnimCap.parseMode);
    form.append("width", String(opts.width || 960));
    form.append("height", String(opts.height || 540));
    if (opts.replyMarkup) form.append("reply_markup", JSON.stringify(opts.replyMarkup));
    if (opts.effectId && /^\d+$/.test(chatId)) form.append("message_effect_id", opts.effectId);
    form.append("animation", new Blob([fs.readFileSync(fullPath)], { type: "video/mp4" }), fileName);
    return fetch(`https://api.telegram.org/bot${token}/sendAnimation`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  };

  try {
    let r: Response;
    let usedCache = false;
    if (cachedId) {
      const payload: Record<string, unknown> = {
        chat_id: chatId,
        animation: cachedId,
        caption: safeAnimCap.caption,
        ...(safeAnimCap.parseMode ? { parse_mode: safeAnimCap.parseMode } : {}),
        width: Number(opts.width || 960),
        height: Number(opts.height || 540),
      };
      if (opts.replyMarkup) payload.reply_markup = opts.replyMarkup;
      if (opts.effectId && /^\d+$/.test(chatId)) payload.message_effect_id = opts.effectId;
      r = await fetch(`https://api.telegram.org/bot${token}/sendAnimation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      usedCache = true;
    } else {
      r = await uploadOnce();
    }

    let j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if ((!r.ok || !j.ok) && usedCache) {
      ANIMATION_FILE_ID_CACHE.delete(cacheKey);
      usedCache = false;
      r = await uploadOnce();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
    }

    if (!r.ok || !j.ok) {
      ANIMATION_FILE_ID_CACHE.delete(cacheKey);
      return sendMessage({
        token,
        chatId,
        text: opts.caption,
        replyMarkup: opts.replyMarkup,
        effectId: opts.effectId,
      });
    }

    const fileId = j.result?.animation?.file_id || j.result?.document?.file_id;
    if (fileId) ANIMATION_FILE_ID_CACHE.set(cacheKey, fileId);

    return {
      ok: true,
      method: "sendAnimation",
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || chatId,
      status: r.status,
      latencyMs: Date.now() - t0,
      media: fileName,
      cached: usedCache,
    };
  } catch {
    return sendMessage({
      token,
      chatId,
      text: opts.caption,
      replyMarkup: opts.replyMarkup,
      effectId: opts.effectId,
    });
  }
}

/**
 * ส่งรูปภาพ (รองรับทั้ง Buffer จาก renderPinnedAccountCard และไฟล์ path เช่น summary-banner.png)
 * พร้อม parse_mode: "HTML" และ fallback เป็น sendMessage
 */
export async function sendPhoto(opts: {
  token: string;
  chatId: string;
  photo: Buffer | string;
  filename?: string;
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  effectId?: string;
}): Promise<TelegramSendResult> {
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!token || !chatId) {
    return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };
  }

  const isBuffer = Buffer.isBuffer(opts.photo);
  const filePath = !isBuffer ? String(opts.photo || "") : "";
  if (!isBuffer && (!filePath || !fs.existsSync(filePath))) {
    return sendMessage({
      token,
      chatId,
      text: opts.caption,
      replyMarkup: opts.replyMarkup,
      effectId: opts.effectId,
    });
  }

  const isJpegBuf = isBuffer && (opts.photo as Buffer)[0] === 0xff && (opts.photo as Buffer)[1] === 0xd8;
  const rawName = isBuffer ? opts.filename || (isJpegBuf ? "pin-card.jpg" : "pin-card.png") : path.basename(filePath);
  const baseName = isJpegBuf && /\.png$/i.test(rawName) ? rawName.replace(/\.png$/i, ".jpg") : rawName;
  const statSize = isBuffer ? 0 : fs.statSync(filePath).size;
  const cacheKey = !isBuffer ? `${token.slice(-8)}:${baseName}:${statSize}` : "";
  const cachedId = cacheKey ? PHOTO_FILE_ID_CACHE.get(cacheKey) : undefined;
  const safePhotoCap = safeHtmlCaption(opts.caption);

  const uploadOnce = async () => {
    const raw = isBuffer ? (opts.photo as Buffer) : fs.readFileSync(filePath);
    const mime = isJpegBuf || /\.jpe?g$/i.test(baseName) ? "image/jpeg" : "image/png";
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", safePhotoCap.caption);
    if (safePhotoCap.parseMode) form.append("parse_mode", safePhotoCap.parseMode);
    if (opts.replyMarkup) form.append("reply_markup", JSON.stringify(opts.replyMarkup));
    if (opts.effectId && /^\d+$/.test(chatId)) form.append("message_effect_id", opts.effectId);
    form.append("photo", new Blob([new Uint8Array(raw)], { type: mime }), baseName);
    return fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  };

  try {
    let r: Response;
    let usedCache = false;
    if (cachedId) {
      const payload: Record<string, unknown> = {
        chat_id: chatId,
        photo: cachedId,
        caption: safePhotoCap.caption,
        ...(safePhotoCap.parseMode ? { parse_mode: safePhotoCap.parseMode } : {}),
      };
      if (opts.replyMarkup) payload.reply_markup = opts.replyMarkup;
      if (opts.effectId && /^\d+$/.test(chatId)) payload.message_effect_id = opts.effectId;
      r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      usedCache = true;
    } else {
      r = await uploadOnce();
    }

    let j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if ((!r.ok || !j.ok) && usedCache) {
      if (cacheKey) PHOTO_FILE_ID_CACHE.delete(cacheKey);
      usedCache = false;
      r = await uploadOnce();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
    }

    if (!r.ok || !j.ok) {
      if (cacheKey) PHOTO_FILE_ID_CACHE.delete(cacheKey);
      return sendMessage({
        token,
        chatId,
        text: opts.caption,
        replyMarkup: opts.replyMarkup,
        effectId: opts.effectId,
      });
    }

    const photos = Array.isArray(j.result?.photo) ? j.result.photo : [];
    const fileId = photos.length > 0 ? photos[photos.length - 1]?.file_id : undefined;
    if (cacheKey && fileId) PHOTO_FILE_ID_CACHE.set(cacheKey, fileId);

    return {
      ok: true,
      method: "sendPhoto",
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || chatId,
      status: r.status,
      latencyMs: Date.now() - t0,
      media: baseName,
      cached: usedCache,
    };
  } catch {
    return sendMessage({
      token,
      chatId,
      text: opts.caption,
      replyMarkup: opts.replyMarkup,
      effectId: opts.effectId,
    });
  }
}

/**
 * ตัวช่วยกลางส่ง TelegramCardPayload (เลือก sendPhoto / sendAnimation / sendMessage อัตโนมัติ)
 */
export async function sendTelegramCard(opts: {
  token: string;
  chatId: string;
  payload: TelegramCardPayload;
  photo?: Buffer | string;
  filename?: string;
  replyMarkup?: InlineKeyboardMarkup;
  effectId?: string;
}): Promise<TelegramSendResult> {
  if (opts.photo) {
    return sendPhoto({
      token: opts.token,
      chatId: opts.chatId,
      photo: opts.photo,
      filename: opts.filename,
      caption: opts.payload.text,
      replyMarkup: opts.replyMarkup,
      effectId: opts.effectId,
    });
  }
  if (opts.payload.media) {
    return sendAnimation({
      token: opts.token,
      chatId: opts.chatId,
      media: opts.payload.media,
      caption: opts.payload.text,
      replyMarkup: opts.replyMarkup,
      effectId: opts.effectId,
    });
  }
  return sendMessage({
    token: opts.token,
    chatId: opts.chatId,
    text: opts.payload.text,
    replyMarkup: opts.replyMarkup,
    effectId: opts.effectId,
  });
}

/**
 * อัปเดตแคปชันของการ์ดเดิม (parse_mode: "HTML" เสมอ; fallback editMessageText หากเป็นการ์ดข้อความล้วน)
 */
export async function editMessageCaption(opts: {
  token: string;
  chatId: string;
  messageId: number;
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  preferText?: boolean;
}): Promise<{ ok: boolean; description?: string }> {
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  if (!token || !chatId || !opts.messageId) return { ok: false, description: "missing_params" };

  const editAsText = async () => {
    const textBody: Record<string, unknown> = {
      chat_id: chatId,
      message_id: Number(opts.messageId),
      text: String(opts.caption || ""),
      parse_mode: "HTML",
    };
    if (opts.replyMarkup) textBody.reply_markup = opts.replyMarkup;
    let r2 = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(textBody),
      signal: AbortSignal.timeout(10000),
    });
    let j2 = (await r2.json().catch(() => ({}))) as Record<string, any>;
    let desc2 = String(j2.description || "");
    if ((!r2.ok || !j2.ok) && /can't parse entities/i.test(desc2)) {
      r2 = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: Number(opts.messageId),
          text: String(opts.caption || "").replace(/<[^>]+>/g, ""),
          ...(opts.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      j2 = (await r2.json().catch(() => ({}))) as Record<string, any>;
      desc2 = String(j2.description || "");
    }
    if ((r2.ok && j2.ok) || /message is not modified/i.test(desc2)) {
      return { ok: true };
    }
    return { ok: false, description: desc2 || `HTTP ${r2.status}` };
  };

  try {
    if (opts.preferText) return await editAsText();
    const safeCap = safeHtmlCaption(opts.caption);
    const body: Record<string, unknown> = {
      chat_id: chatId,
      message_id: Number(opts.messageId),
      caption: safeCap.caption,
      ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
    };
    if (opts.replyMarkup) body.reply_markup = opts.replyMarkup;

    const r = await fetch(`https://api.telegram.org/bot${token}/editMessageCaption`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    const desc = String(j.description || "");
    if (r.ok && j.ok) return { ok: true };
    if (/message is not modified/i.test(desc)) return { ok: true };

    if (/there is no caption/i.test(desc)) {
      return await editAsText();
    }
    return { ok: false, description: desc || `HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, description: String((err as Error)?.message || err) };
  }
}

/**
 * อัปเดตปุ่ม Inline Keyboard ของการ์ดเดิม
 */
/**
 * อัปเดตมีเดีย (MP4 animation) + แคปชัน + ปุ่ม บน message_id เดิม ด้วย editMessageMedia
 * - ใช้ file_id จาก cache ถ้ามี, ไม่งั้นอัปโหลดไฟล์ผ่าน attach://
 * - ถ้าไม่สำเร็จ fallback เป็น editMessageCaption เพื่อให้การ์ดเดิมยังอัปเดตข้อความได้เสมอ
 */
export async function editMessageMedia(opts: {
  token: string;
  chatId: string;
  messageId: number;
  media: string;
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  width?: number;
  height?: number;
}): Promise<{ ok: boolean; method?: string; media?: string; cached?: boolean; description?: string }> {
  const { token, chatId, messageId, media, caption, replyMarkup, width, height } = opts;
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: 'missing_params' };

  const { fileName, fullPath } = resolveMediaMp4(media);
  if (!fullPath) return editMessageCaption({ token: cleanToken, chatId: cleanChatId, messageId, caption, replyMarkup });

  const statSize = fs.statSync(fullPath).size;
  const cacheKey = `${cleanToken.slice(-8)}:${fileName}:${statSize}`;
  const cachedId = ANIMATION_FILE_ID_CACHE.get(cacheKey);
  const safeMediaCap = safeHtmlCaption(caption);
  const mediaObj = (ref: string | undefined) => ({
    type: 'animation',
    media: ref,
    caption: safeMediaCap.caption,
    ...(safeMediaCap.parseMode ? { parse_mode: safeMediaCap.parseMode } : {}),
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
    let r: Response = usedCache ? await viaFileId() : await viaUpload();
    let j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if ((!r.ok || !j.ok) && usedCache && !/not modified/i.test(String(j.description || ''))) {
      ANIMATION_FILE_ID_CACHE.delete(cacheKey);
      usedCache = false;
      r = await viaUpload();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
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

export async function editMessageReplyMarkup(opts: {
  token: string;
  chatId: string;
  messageId: number;
  replyMarkup: InlineKeyboardMarkup;
}): Promise<{ ok: boolean; description?: string }> {
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  if (!token || !chatId || !opts.messageId) return { ok: false, description: "missing_params" };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/editMessageReplyMarkup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: Number(opts.messageId),
        reply_markup: opts.replyMarkup,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if ((r.ok && j.ok) || /message is not modified/i.test(String(j.description || ""))) {
      return { ok: true };
    }
    return { ok: false, description: j.description || `HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, description: String((err as Error)?.message || err) };
  }
}

/**
 * ตอบกลับปุ่มกด callback_query
 */
export async function answerCallbackQuery(opts: {
  token: string;
  callbackQueryId: string;
  text?: string;
  showAlert?: boolean;
}): Promise<{ ok: boolean }> {
  const token = String(opts.token || "").trim();
  if (!token || !opts.callbackQueryId) return { ok: false };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: opts.callbackQueryId,
        text: opts.text || "✅ ดำเนินการแล้ว",
        show_alert: Boolean(opts.showAlert),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    return { ok: Boolean(r.ok && j.ok) };
  } catch {
    return { ok: false };
  }
}

/**
 * ปักหมุดข้อความในห้องแชท Telegram
 */
export async function pinChatMessage(opts: {
  token: string;
  chatId: string;
  messageId: number;
  disableNotification?: boolean;
}): Promise<{ ok: boolean; messageId?: number; description?: string }> {
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  if (!token || !chatId || !opts.messageId) return { ok: false, description: "missing_params" };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/pinChatMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: Number(opts.messageId),
        disable_notification: Boolean(opts.disableNotification),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if (!r.ok || !j.ok) return { ok: false, description: j.description || `HTTP ${r.status}` };
    return { ok: true, messageId: Number(opts.messageId) };
  } catch (err) {
    return { ok: false, description: String((err as Error)?.message || err) };
  }
}

/**
 * Live Data Banner (ce-vault-live-banner) — ส่งภาพ/คลิปที่เรนเดอร์ตัวเลขจริง
 * - format "mp4" → sendAnimation, format "png" → sendPhoto
 * - ถ้ามี fileId (จาก liveBannerCache) ส่งด้วย file_id ทันที; ถ้าใช้ไม่ได้ อัปโหลด buffer ใหม่
 * - คืนค่า fileId ให้ผู้เรียกเก็บลง liveBannerCache คู่กับ cacheKey
 * - ล้มเหลวทั้งหมด → fallback sendMessage (parse_mode: "HTML")
 */
export interface LiveBannerSendOpts {
  token: string;
  chatId: string;
  buffer?: Buffer;
  fileId?: string | null;
  format?: "mp4" | "png";
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  effectId?: string;
  width?: number;
  height?: number;
}

function liveFileIdFromResult(result: Record<string, any> | undefined, format: "mp4" | "png"): string | null {
  if (!result) return null;
  if (format === "mp4") return result.animation?.file_id || result.document?.file_id || result.video?.file_id || null;
  const photos = Array.isArray(result.photo) ? result.photo : [];
  return photos.length > 0 ? photos[photos.length - 1]?.file_id || null : null;
}

export async function sendLiveBanner(
  opts: LiveBannerSendOpts
): Promise<TelegramSendResult & { fileId?: string | null }> {
  const { buffer, fileId, format = "png", caption, replyMarkup, effectId, width, height } = opts;
  const cleanToken = String(opts.token || "").trim();
  const cleanChatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };
  }
  const isMp4 = format === "mp4";
  const method = isMp4 ? "sendAnimation" : "sendPhoto";
  const field = isMp4 ? "animation" : "photo";
  const safeLiveCap = safeHtmlCaption(caption);
  const withEffect = Boolean(effectId && /^\d+$/.test(cleanChatId));

  const viaFileId = () => {
    const body: Record<string, unknown> = {
      chat_id: cleanChatId,
      [field]: fileId,
      caption: safeLiveCap.caption,
      ...(safeLiveCap.parseMode ? { parse_mode: safeLiveCap.parseMode } : {}),
    };
    if (isMp4) {
      body.width = Number(width || 960);
      body.height = Number(height || 540);
    }
    if (replyMarkup) body.reply_markup = replyMarkup;
    if (withEffect) body.message_effect_id = effectId;
    return fetch(`https://api.telegram.org/bot${cleanToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  };
  const viaUpload = () => {
    const form = new FormData();
    form.append("chat_id", cleanChatId);
    form.append("caption", safeLiveCap.caption);
    if (safeLiveCap.parseMode) form.append("parse_mode", safeLiveCap.parseMode);
    if (isMp4) {
      form.append("width", String(Number(width || 960)));
      form.append("height", String(Number(height || 540)));
    }
    if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));
    if (withEffect) form.append("message_effect_id", String(effectId));
    const isJpeg = !isMp4 && Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8;
    form.append(
      field,
      new Blob([new Uint8Array(buffer as Buffer)], { type: isMp4 ? "video/mp4" : isJpeg ? "image/jpeg" : "image/png" }),
      isMp4 ? "ce-live-banner.mp4" : isJpeg ? "ce-live-banner.jpg" : "ce-live-banner.png"
    );
    return fetch(`https://api.telegram.org/bot${cleanToken}/${method}`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25000),
    });
  };

  try {
    let usedCache = Boolean(fileId);
    let r: Response | null = null;
    let j: Record<string, any> = {};
    if (usedCache) {
      r = await viaFileId();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
    }
    if ((!r || !r.ok || !j.ok) && buffer) {
      usedCache = false;
      r = await viaUpload();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
    }
    if (r && r.ok && j.ok) {
      return {
        ok: true,
        method,
        messageId: j.result?.message_id ?? null,
        chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || cleanChatId,
        status: r.status,
        latencyMs: Date.now() - t0,
        media: `live-banner.${isMp4 ? "mp4" : "png"}`,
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
export async function editLiveBannerMedia(
  opts: Omit<LiveBannerSendOpts, "effectId"> & { messageId: number }
): Promise<{ ok: boolean; method?: string; media?: string; cached?: boolean; fileId?: string | null; description?: string }> {
  const { messageId, buffer, fileId, format = "png", caption, replyMarkup, width, height } = opts;
  const cleanToken = String(opts.token || "").trim();
  const cleanChatId = String(opts.chatId || "").trim();
  if (!cleanToken || !cleanChatId || !messageId) return { ok: false, description: "missing_params" };
  const isMp4 = format === "mp4";
  const safeEditLiveCap = safeHtmlCaption(caption);
  const mediaObj = (ref: string | null | undefined) => ({
    type: isMp4 ? "animation" : "photo",
    media: ref,
    caption: safeEditLiveCap.caption,
    ...(safeEditLiveCap.parseMode ? { parse_mode: safeEditLiveCap.parseMode } : {}),
    ...(isMp4 ? { width: Number(width || 960), height: Number(height || 540) } : {}),
  });
  const viaFileId = () =>
    fetch(`https://api.telegram.org/bot${cleanToken}/editMessageMedia`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    form.append("chat_id", cleanChatId);
    form.append("message_id", String(Number(messageId)));
    form.append("media", JSON.stringify(mediaObj("attach://live")));
    if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));
    const isJpeg = !isMp4 && Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8;
    form.append(
      "live",
      new Blob([new Uint8Array(buffer as Buffer)], { type: isMp4 ? "video/mp4" : isJpeg ? "image/jpeg" : "image/png" }),
      isMp4 ? "ce-live-banner.mp4" : isJpeg ? "ce-live-banner.jpg" : "ce-live-banner.png"
    );
    return fetch(`https://api.telegram.org/bot${cleanToken}/editMessageMedia`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25000),
    });
  };
  try {
    let usedCache = Boolean(fileId);
    let r: Response | null = null;
    let j: Record<string, any> = {};
    if (usedCache) {
      r = await viaFileId();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
    }
    const notModified = () => /message is not modified/i.test(String(j.description || ""));
    if ((!r || !r.ok || !j.ok) && !notModified() && buffer) {
      usedCache = false;
      r = await viaUpload();
      j = (await r.json().catch(() => ({}))) as Record<string, any>;
    }
    if ((r && r.ok && j.ok) || notModified()) {
      return {
        ok: true,
        method: "editMessageMedia",
        media: `live-banner.${isMp4 ? "mp4" : "png"}`,
        cached: usedCache,
        fileId: liveFileIdFromResult(j.result, format) || (usedCache ? fileId : null),
      };
    }
  } catch {
    /* fall through to caption edit */
  }
  return editMessageCaption({ token: cleanToken, chatId: cleanChatId, messageId, caption, replyMarkup });
}
