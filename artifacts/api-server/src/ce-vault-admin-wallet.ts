/**
 * CE VAULT · Admin Role Guard & Customer Wallet Binding Engine (v4.1)
 * 1. ระบบจำกัดสิทธิ์ปุ่มและคำสั่งแอดมิน:
 *    - ตรวจจากสิทธิ์แอดมินกลุ่ม Telegram อัตโนมัติ (getChatMember พร้อม Cache 60 วินาที)
 *    - รวมกับรายชื่อพนักงานเสริมใน Whitelist (/admin add @username หรือไอดีตัวเลข หรือตั้งจากหน้าเว็บ Desk)
 * 2. ระบบผูกกระเป๋ารับเหรียญลูกค้าประจำห้อง (/setwallet):
 *    - รองรับ TRC20, BEP20/ERC20, Solana และรหัส UID เว็บเทรด (Binance / OKX / Bitkub UID)
 *    - ลูกค้าส่งคำขอได้ แต่ต้องให้แอดมินกด "✓ ยืนยันผูกกระเป๋า" 1 คลิกก่อนใช้จริง (หากแอดมินพิมพ์เองมีผลทันที)
 */

import { InlineKeyboardMarkup, safeCallback } from "./ce-vault-keyboards";
import { escapeHtml, FOOTER_LINE } from "../../ce-vault/src/ce-vault-messages";

export interface TelegramActor {
  id?: number | string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface CustomerWalletRecord {
  network: string; // TRC20 | BEP20 | ERC20 | BEP20/ERC20 | SOLANA | BINANCE UID | OKX UID | BITKUB UID | UID
  address: string;
  isOnChain: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface ParsedCustomerWallet {
  ok: boolean;
  network?: string;
  address?: string;
  isOnChain?: boolean;
  error?: string;
}

const ADMIN_MEMBER_CACHE = new Map<string, { allowed: boolean; expiresAt: number }>();
const ADMIN_CACHE_TTL_MS = 300_000;

export function normalizeAdminEntry(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
}

export function isUserInWhitelist(whitelist: string[] = [], user?: TelegramActor): boolean {
  if (!user || !Array.isArray(whitelist) || whitelist.length === 0) return false;
  const set = new Set(whitelist.map(normalizeAdminEntry).filter(Boolean));
  const idStr = user.id !== undefined && user.id !== null ? String(user.id).trim().toLowerCase() : "";
  const uname = normalizeAdminEntry(user.username);
  return Boolean((idStr && set.has(idStr)) || (uname && set.has(uname)));
}

/**
 * ตรวจสิทธิ์แอดมินของคนกดปุ่มหรือพิมพ์คำสั่ง
 */
export async function checkTelegramAdminAccess(params: {
  token?: string;
  chatId: string | number;
  chatType?: string;
  mainOpsChatId?: string | number;
  whitelist?: string[];
  fromUser?: TelegramActor;
  senderChat?: { id?: string | number; type?: string } | null;
}): Promise<{ allowed: boolean; reason: string }> {
  const { token, chatId, chatType = "", mainOpsChatId = "", whitelist = [], fromUser, senderChat } = params;
  const cleanChatId = String(chatId || "").trim();
  const userId = fromUser?.id !== undefined && fromUser?.id !== null ? String(fromUser.id).trim() : "";

  // 1. Whitelist ผ่านทันทีทุกห้องและแชทส่วนตัว
  if (isUserInWhitelist(whitelist, fromUser)) {
    return { allowed: true, reason: "whitelist" };
  }

  // 2. โหมดทดสอบในเครื่อง (Simulated local smoke test chatId === "1")
  if (cleanChatId === "1" || !token) {
    return { allowed: whitelist.length === 0, reason: "local-dev" };
  }

  // 3. หากเป็นห้องหลักของแอดมิน (OPS_CHAT_ID) ที่เป็นแชทส่วนตัวของเจ้าของบอท
  if (cleanChatId && String(mainOpsChatId || "").trim() === cleanChatId && !cleanChatId.startsWith("-")) {
    return { allowed: true, reason: "main-ops-owner" };
  }

  // 3b. แอดมินนิรนามของกลุ่มนั้นเอง (GroupAnonymousBot 1087968824 / sender_chat.id === chatId) หรือโพสต์ใน Channel
  const isGroup = chatType === "group" || chatType === "supergroup" || cleanChatId.startsWith("-");
  if (
    chatType === "channel" ||
    (isGroup && senderChat?.id !== undefined && String(senderChat.id).trim() === cleanChatId) ||
    (isGroup && (userId === "1087968824" || String(fromUser?.username || "").toLowerCase() === "groupanonymousbot"))
  ) {
    return { allowed: true, reason: "anonymous-group-admin" };
  }

  // 4. หากเป็นกลุ่ม / ซูเปอร์กรุ๊ป เช็กสถานะ creator / administrator จาก Telegram API
  if (isGroup && userId && /^\d+$/.test(userId)) {
    const cacheKey = `${cleanChatId}:${userId}`;
    const cached = ADMIN_MEMBER_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { allowed: cached.allowed, reason: cached.allowed ? "group-admin-cache" : "member-cache" };
    }
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${String(token).trim()}/getChatMember?chat_id=${encodeURIComponent(cleanChatId)}&user_id=${encodeURIComponent(userId)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      const j = (await res.json().catch(() => ({}))) as Record<string, any>;
      if (res.ok && j?.ok && j?.result?.status) {
        const st = String(j.result.status);
        const isAdm = st === "creator" || st === "administrator";
        ADMIN_MEMBER_CACHE.set(cacheKey, { allowed: isAdm, expiresAt: Date.now() + ADMIN_CACHE_TTL_MS });
        return { allowed: isAdm, reason: isAdm ? `group-${st}` : `group-${st}` };
      }
    } catch {
      // กรณีเน็ตสะดุดชั่วคราว หากเป็นห้องแอดมินหลักให้อนุญาตเฉพาะกรณีตั้งค่าห้องหลักไว้
    }
  }

  return { allowed: false, reason: "not-authorized" };
}

export function clearAdminCacheForChat(chatId?: string | number): void {
  if (!chatId) {
    ADMIN_MEMBER_CACHE.clear();
    return;
  }
  const prefix = `${String(chatId).trim()}:`;
  for (const k of ADMIN_MEMBER_CACHE.keys()) {
    if (k.startsWith(prefix)) ADMIN_MEMBER_CACHE.delete(k);
  }
}

/**
 * แยกแยะ Address กระเป๋ารับเหรียญลูกค้า (TRC20 / BEP20 / ERC20 / Solana / Exchange UID)
 */
export function parseCustomerWalletInput(rawInput: string): ParsedCustomerWallet {
  const raw = String(rawInput || "").trim();
  if (!raw) {
    return { ok: false, error: "empty" };
  }

  // ตรวจจับ TRC20 (T... 34 ตัวอักษร)
  const trcMatch = raw.match(/\b(T[1-9A-HJ-NP-Za-km-z]{33})\b/);
  if (trcMatch) {
    return { ok: true, network: "TRC20", address: trcMatch[1], isOnChain: true };
  }

  // ตรวจจับ EVM (0x... 42 ตัวอักษร) พร้อมคำใบ้เชนถ้ามี
  const evmMatch = raw.match(/\b(0x[a-fA-F0-9]{40})\b/);
  if (evmMatch) {
    const lower = raw.toLowerCase();
    const net = lower.includes("erc20") || lower.includes("eth")
      ? "ERC20"
      : lower.includes("bep20") || lower.includes("bsc")
      ? "BEP20"
      : "BEP20/ERC20";
    return { ok: true, network: net, address: evmMatch[1], isOnChain: true };
  }

  // ตรวจจับ Exchange UID เช่น "binance 849201928", "uid 849201928", "okx 12345678", หรือตัวเลขล้วน 6-12 หลัก
  const uidExplicit = raw.match(/^(?:(binance|okx|bitkub|bybit)\s*(?:uid)?|uid)\s*[:#-]?\s*(\d{5,15})$/i);
  if (uidExplicit) {
    const ex = (uidExplicit[1] || "").toUpperCase();
    return {
      ok: true,
      network: ex ? `${ex} UID` : "UID",
      address: uidExplicit[2],
      isOnChain: false,
    };
  }
  const bareUid = raw.match(/^(\d{6,12})$/);
  if (bareUid) {
    return {
      ok: true,
      network: "BINANCE UID",
      address: bareUid[1],
      isOnChain: false,
    };
  }

  // ตรวจจับ Solana Base58 (43-44 ตัวอักษร)
  const solMatch = raw.match(/\b([1-9A-HJ-NP-Za-km-z]{43,44})\b/);
  if (solMatch) {
    return { ok: true, network: "SOLANA", address: solMatch[1], isOnChain: true };
  }

  return {
    ok: false,
    error: "รูปแบบกระเป๋าไม่ถูกต้อง รองรับ TRC20 (T...), BEP20/ERC20 (0x...), Solana หรือ UID เว็บเทรด (เช่น binance 123456789)",
  };
}

export function buildCustomerWalletStatusCard(roomLabel: string, wallet?: CustomerWalletRecord | null): string {
  if (!wallet?.address) {
    return [
      `◈ <b>CE VAULT · กระเป๋ารับเหรียญประจำห้อง</b> · <code>${escapeHtml(roomLabel)}</code>`,
      `<blockquote>ยังไม่ได้ผูกกระเป๋ารับเหรียญสำหรับห้องนี้\n• พิมพ์ <code>/setwallet T...</code> (TRC20)\n• พิมพ์ <code>/setwallet 0x... bep20</code> (BEP20/ERC20)\n• พิมพ์ <code>/setwallet binance 123456789</code> (UID)</blockquote>`,
      `<i>เมื่อผูกแล้ว เลขกระเป๋าจะขึ้นให้แตะคัดลอก 1 คลิกบนการ์ดสลิปทุกใบอัตโนมัติ</i>`,
    ].join("\n");
  }
  return [
    `◈ <b>CE VAULT · กระเป๋ารับเหรียญประจำห้อง</b> · <code>${escapeHtml(roomLabel)}</code>`,
    `<blockquote>🌐 เครือข่าย: <b>${escapeHtml(wallet.network)}</b>\n💎 Address / UID: <code>${escapeHtml(wallet.address)}</code>\n👤 ยืนยันล่าสุดโดย: <b>${escapeHtml(wallet.updatedBy || "Admin")}</b> · 🕐 ${escapeHtml(wallet.updatedAt || "-")}</blockquote>`,
    `<i>👆 แตะตัวเลข/Address ด้านบนเพื่อคัดลอกในคลิกเดียว</i>`,
    FOOTER_LINE,
  ].join("\n");
}

export function buildCustomerWalletPendingCard(params: {
  bindId: string;
  roomLabel: string;
  network: string;
  address: string;
  requestedBy: string;
  previousAddress?: string;
}): {
  text: string;
  parse_mode: "HTML";
  reply_markup: InlineKeyboardMarkup;
} {
  const { bindId, roomLabel, network, address, requestedBy, previousAddress } = params;
  const rows = [
    `👤 ผู้ส่งคำขอ: <b>${escapeHtml(requestedBy)}</b>`,
    `🌐 เครือข่าย: <b>${escapeHtml(network)}</b>`,
    `💎 กระเป๋าใหม่: <code>${escapeHtml(address)}</code>`,
    ...(previousAddress
      ? [`⚠️ เปลี่ยนแทนกระเป๋าเดิม: <code>${escapeHtml(previousAddress)}</code>`]
      : []),
  ];
  return {
    parse_mode: "HTML",
    text: [
      `◈ <b>CE VAULT · รอแอดมินยืนยันผูกกระเป๋า</b> · <code>${escapeHtml(roomLabel)}</code>`,
      `<blockquote>${rows.join("\n")}</blockquote>`,
      `<i>🔒 กรุณาให้แอดมินประจำห้องกดปุ่มยืนยันด้านล่างก่อนใช้งานจริง</i>`,
      FOOTER_LINE,
    ].join("\n"),
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✓ ยืนยันผูกกระเป๋า", callback_data: safeCallback("wbind:ok", bindId) },
          { text: "✕ ปฏิเสธ", callback_data: safeCallback("wbind:cancel", bindId) },
        ],
      ],
    },
  };
}

export function buildCustomerWalletBoundCard(params: {
  roomLabel: string;
  network: string;
  address: string;
  approvedBy: string;
  previousAddress?: string;
}): string {
  const { roomLabel, network, address, approvedBy, previousAddress } = params;
  const rows = [
    `✅ <b>บันทึกกระเป๋ารับเหรียญประจำห้องแล้ว</b>`,
    `🌐 เครือข่าย: <b>${escapeHtml(network)}</b>`,
    `💎 Address / UID: <code>${escapeHtml(address)}</code>`,
    ...(previousAddress && previousAddress !== address
      ? [`🔄 เปลี่ยนจากเดิม: <code>${escapeHtml(previousAddress)}</code>`]
      : []),
    `🛡️ ยืนยันโดย: <b>${escapeHtml(approvedBy)}</b>`,
  ];
  return [
    `◈ <b>CE VAULT · ผูกกระเป๋าลูกค้าสำเร็จ</b> · <code>${escapeHtml(roomLabel)}</code>`,
    `<blockquote>${rows.join("\n")}</blockquote>`,
    `<i>รายการสลิปถัดไปในห้องนี้จะแสดงกระเป๋านี้ให้แอดมินแตะคัดลอกทันที</i>`,
    FOOTER_LINE,
  ].join("\n");
}

export function buildAdminListCard(whitelist: string[], callerId?: string | number, callerUsername?: string): string {
  const listRows =
    whitelist.length > 0
      ? whitelist.map((entry, i) => `${i + 1}. <code>${escapeHtml(/^\d+$/.test(entry) ? entry : `@${entry}`)}</code>`).join("\n")
      : "— ใช้สิทธิ์แอดมินกลุ่ม Telegram อัตโนมัติ (ยังไม่มีรายชื่อเสริม) —";
  const callerInfo = callerId
    ? `🆔 ไอดีของคุณ: <code>${escapeHtml(String(callerId))}</code>${callerUsername ? ` (@${escapeHtml(callerUsername)})` : ""}`
    : "";
  return [
    `◈ <b>CE VAULT · ระบบสิทธิ์แอดมิน (Admin Guard)</b>`,
    `<blockquote>🛡️ แอดมินของกลุ่ม Telegram มีสิทธิ์กดปุ่มจัดการบิลอัตโนมัติทุกห้อง\n📋 <b>รายชื่อแอดมินเสริม (${whitelist.length}):</b>\n${listRows}</blockquote>`,
    `<blockquote>• เพิ่มแอดมินเสริม: <code>/admin add @username</code> หรือ <code>/admin add 123456789</code>\n• ลบแอดมินเสริม: <code>/admin del @username</code>${callerInfo ? `\n${callerInfo}` : ""}</blockquote>`,
    FOOTER_LINE,
  ].join("\n");
}
