/**
 * CE VAULT · Central Telegram Sender & Status Keyboards (v2.4 — Browser & TypeScript Client)
 * - รองรับ sendAnimation (พร้อม in-memory file_id cache สำหรับ media/*.mp4)
 * - รองรับ sendPhoto (รองรับทั้ง URL path และ Blob/Uint8Array)
 * - Fallback เป็น sendMessage
 * - กำหนด parse_mode: "HTML" ทุกเมธอด
 */

import type { TelegramCardPayload, VaultMediaKey } from "./ce-vault-messages";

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

const ANIMATION_FILE_ID_CACHE = new Map<string, string>();
const PHOTO_FILE_ID_CACHE = new Map<string, string>();
const DEFAULT_DESK_URL = "https://ce-vault-2026.vercel.app";

export function rateAndSummaryKeyboard(deskUrl = DEFAULT_DESK_URL): InlineKeyboardMarkup {
  const cleanBase = deskUrl.replace(/\/$/, "");
  return {
    inline_keyboard: [
      [
        { text: "🔄 เช็กเรทสด", callback_data: "rate:refresh" },
        { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
      ],
      [
        { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
        { text: "🤖 เรทออโต้", callback_data: "rate:auto" },
      ],
      [
        { text: "👑 สมัคร VIP", url: `${cleanBase}/register.html` },
        { text: "↗ เปิด Desk", url: `${cleanBase}/` },
      ],
    ],
  };
}

export function keyboardForStatus(status: string, txId: string): InlineKeyboardMarkup {
  const st = String(status || "").toUpperCase();
  const cleanBase = DEFAULT_DESK_URL.replace(/\/$/, "");
  const txUrl = `${cleanBase}/?tx=${encodeURIComponent(txId)}`;

  if (st === "MISMATCH" || st === "DATE_HOLD") {
    return {
      inline_keyboard: [
        [
          { text: "🔄 ตรวจซ้ำ PIN", callback_data: `mismatch:recheck:${txId}` },
          { text: "⚡ อนุมัติพิเศษ", callback_data: `tx:override:${txId}` },
        ],
        [
          { text: "✕ ปฏิเสธรายการ", callback_data: `tx:reject:${txId}` },
          { text: "↗ เปิดบิล", url: txUrl },
        ],
      ],
    };
  }

  if (st === "REVIEW" || st === "OCR") {
    return {
      inline_keyboard: [
        [
          { text: "✓ ยืนยันพร้อมโอน", callback_data: `tx:confirm:${txId}` },
          { text: "✕ ปฏิเสธสลิป", callback_data: `tx:reject:${txId}` },
        ],
        [
          { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
          { text: "↗ เปิดบิล", url: txUrl },
        ],
      ],
    };
  }

  if (st === "READY" || st === "PENDING") {
    return {
      inline_keyboard: [
        [
          { text: "✓ โอนครบแล้ว", callback_data: `tx:settle:${txId}` },
          { text: "◐ โอนบางส่วน", callback_data: `tx:short:${txId}` },
        ],
        [
          { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
          { text: "↗ เปิดบิล", url: txUrl },
        ],
      ],
    };
  }

  if (st === "SHORT") {
    return {
      inline_keyboard: [
        [
          { text: "✓ โอนส่วนที่เหลือครบ", callback_data: `tx:recover:${txId}` },
          { text: "↗ เปิดบิล", url: txUrl },
        ],
      ],
    };
  }

  return {
    inline_keyboard: [
      [
        { text: "🧾 ออกใบเสร็จ", callback_data: `tx:receipt:${txId}` },
        { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
      ],
      [
        { text: "📌 บัญชีโอนเงิน", callback_data: "pin:show" },
        { text: "↗ ดูบิลใน Desk", url: txUrl },
      ],
    ],
  };
}

export async function sendMessage(opts: {
  token: string;
  chatId: string;
  text: string;
  replyMarkup?: InlineKeyboardMarkup;
  fetchFn?: typeof fetch;
}): Promise<TelegramSendResult> {
  const fx = opts.fetchFn || fetch;
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!token || !chatId) return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };
  try {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text: opts.text,
      parse_mode: "HTML",
    };
    if (opts.replyMarkup) body.reply_markup = opts.replyMarkup;
    const r = await fx(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    const latencyMs = Date.now() - t0;
    if (!r.ok || !j.ok) return { ok: false, status: r.status, latencyMs, description: j.description || `HTTP ${r.status}` };
    return {
      ok: true,
      method: "sendMessage",
      messageId: j.result?.message_id ?? null,
      chatTitle: j.result?.chat?.title || j.result?.chat?.first_name || chatId,
      status: r.status,
      latencyMs,
    };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, description: String(err) };
  }
}

export function safeHtmlCaption(rawCaption: string, maxVisible = 1020): { caption: string; parseMode: "HTML" | null } {
  const html = String(rawCaption || "");
  const plain = html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
  if (plain.length <= maxVisible) return { caption: html, parseMode: "HTML" };
  return { caption: `${plain.slice(0, maxVisible - 1)}…`, parseMode: null };
}

export async function sendAnimation(opts: {
  token: string;
  chatId: string;
  media: VaultMediaKey | string;
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  fetchFn?: typeof fetch;
}): Promise<TelegramSendResult> {
  const fx = opts.fetchFn || fetch;
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!token || !chatId) return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };

  const fileName = `${String(opts.media || "").replace(/^media\//i, "").replace(/\.mp4$/i, "")}.mp4`;
  const cacheKey = `${token.slice(-8)}:${fileName}`;
  const cachedId = ANIMATION_FILE_ID_CACHE.get(cacheKey);
  const safeCap = safeHtmlCaption(opts.caption);

  const uploadOnce = async () => {
    const baseUrl = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || "/").replace(/\/$/, "");
    const mediaRes = await fx(`${baseUrl}/media/${fileName}`);
    if (!mediaRes.ok) throw new Error(`media_not_found:${fileName}`);
    const blob = await mediaRes.blob();
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", safeCap.caption);
    if (safeCap.parseMode) form.append("parse_mode", safeCap.parseMode);
    form.append("width", "960");
    form.append("height", "540");
    if (opts.replyMarkup) form.append("reply_markup", JSON.stringify(opts.replyMarkup));
    form.append("animation", new Blob([blob], { type: "video/mp4" }), fileName);
    return fx(`https://api.telegram.org/bot${token}/sendAnimation`, { method: "POST", body: form });
  };

  try {
    let r: Response;
    let usedCache = false;
    if (cachedId) {
      const payload: Record<string, unknown> = {
        chat_id: chatId,
        animation: cachedId,
        caption: safeCap.caption,
        ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
        width: 960,
        height: 540,
      };
      if (opts.replyMarkup) payload.reply_markup = opts.replyMarkup;
      r = await fx(`https://api.telegram.org/bot${token}/sendAnimation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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
      return sendMessage({ token, chatId, text: opts.caption, replyMarkup: opts.replyMarkup, fetchFn: fx });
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
    return sendMessage({ token, chatId, text: opts.caption, replyMarkup: opts.replyMarkup, fetchFn: fx });
  }
}

export async function sendPhoto(opts: {
  token: string;
  chatId: string;
  photo: Blob | Uint8Array | string;
  filename?: string;
  caption: string;
  replyMarkup?: InlineKeyboardMarkup;
  fetchFn?: typeof fetch;
}): Promise<TelegramSendResult> {
  const fx = opts.fetchFn || fetch;
  const token = String(opts.token || "").trim();
  const chatId = String(opts.chatId || "").trim();
  const t0 = Date.now();
  if (!token || !chatId) return { ok: false, latencyMs: 0, description: "Missing BOT_TOKEN or chat_id" };

  const isStringUrl = typeof opts.photo === "string";
  const fileName = opts.filename || (isStringUrl ? String(opts.photo).split("/").pop() || "banner.png" : "pin-card.png");
  const cacheKey = isStringUrl ? `${token.slice(-8)}:${fileName}` : "";
  const cachedId = cacheKey ? PHOTO_FILE_ID_CACHE.get(cacheKey) : undefined;
  const safeCap = safeHtmlCaption(opts.caption);

  const uploadOnce = async () => {
    let blob: Blob;
    if (typeof opts.photo === "string") {
      const pRes = await fx(opts.photo);
      if (!pRes.ok) throw new Error(`photo_not_found:${opts.photo}`);
      blob = await pRes.blob();
    } else if (opts.photo instanceof Blob) {
      blob = opts.photo;
    } else {
      blob = new Blob([new Uint8Array(opts.photo)], { type: "image/png" });
    }
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", safeCap.caption);
    if (safeCap.parseMode) form.append("parse_mode", safeCap.parseMode);
    if (opts.replyMarkup) form.append("reply_markup", JSON.stringify(opts.replyMarkup));
    form.append("photo", blob, fileName);
    return fx(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: form });
  };

  try {
    let r: Response;
    let usedCache = false;
    if (cachedId) {
      const payload: Record<string, unknown> = {
        chat_id: chatId,
        photo: cachedId,
        caption: safeCap.caption,
        ...(safeCap.parseMode ? { parse_mode: safeCap.parseMode } : {}),
      };
      if (opts.replyMarkup) payload.reply_markup = opts.replyMarkup;
      r = await fx(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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
      return sendMessage({ token, chatId, text: opts.caption, replyMarkup: opts.replyMarkup, fetchFn: fx });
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
      media: fileName,
      cached: usedCache,
    };
  } catch {
    return sendMessage({ token, chatId, text: opts.caption, replyMarkup: opts.replyMarkup, fetchFn: fx });
  }
}

export async function sendTelegramCard(opts: {
  token: string;
  chatId: string;
  payload: TelegramCardPayload;
  photo?: Blob | Uint8Array | string;
  filename?: string;
  replyMarkup?: InlineKeyboardMarkup;
  fetchFn?: typeof fetch;
}): Promise<TelegramSendResult> {
  if (opts.photo) {
    return sendPhoto({
      token: opts.token,
      chatId: opts.chatId,
      photo: opts.photo,
      filename: opts.filename,
      caption: opts.payload.text,
      replyMarkup: opts.replyMarkup,
      fetchFn: opts.fetchFn,
    });
  }
  if (opts.payload.media) {
    return sendAnimation({
      token: opts.token,
      chatId: opts.chatId,
      media: opts.payload.media,
      caption: opts.payload.text,
      replyMarkup: opts.replyMarkup,
      fetchFn: opts.fetchFn,
    });
  }
  return sendMessage({
    token: opts.token,
    chatId: opts.chatId,
    text: opts.payload.text,
    replyMarkup: opts.replyMarkup,
    fetchFn: opts.fetchFn,
  });
}
