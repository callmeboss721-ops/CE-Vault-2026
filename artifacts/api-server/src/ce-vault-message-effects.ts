/**
 * CE VAULT · Smooth Telegram Message Effects & Pacing Engine (v1.0)
 * จัดระเบียบเอฟเฟกต์และจังหวะการส่งข้อความ Telegram ให้ลื่นไหล ไม่กระตุก ไม่เด้งซ้อนรบกวนสายตา:
 *
 * 1. Effect Mapping แยกตามความสำคัญจริง:
 *    - 🎉 party : เฉพาะตอนปิดบิลสำเร็จ (SETTLED / Auto-Settle TRC20)
 *    - 🔥 fire  : เฉพาะตอนปักหมุด / สลับบัญชีรับเงิน (PIN / Bank Rotate)
 *    - 👍 thumbsup : เฉพาะสลิปเข้าที่ตรวจสอบผ่านสมบูรณ์ (OCR READY)
 *    - (ไม่มีเอฟเฟกต์) : คำสั่งทั่วไป (/rate, /status, /help, SCANNING, ALERT, ERROR, ForceReply)
 *
 * 2. Effect Cooldown ต่อห้อง (ค่าเริ่มต้น 45 วินาที):
 *    - ถ้ายิงเอฟเฟกต์ในห้องเดิมติดกัน ระบบจะตัด message_effect_id ออกชั่วคราวให้แชทนิ่งลื่นตา
 *
 * 3. Per-Chat Pacing Queue + Auto ChatAction:
 *    - จัดคิวส่งข้อความในห้องเดียวกันแบบเรียงลำดับ (กันข้อความสลับลำดับ/ชนกัน)
 *    - ส่ง sendChatAction ("upload_video" / "upload_photo" / "typing") อัตโนมัติก่อนเรนเดอร์แบนเนอร์
 */

export const TG_EFFECTS = {
  fire: "5104841245755180586",
  party: "5046509860389126442",
  thumbsup: "5107584321108051014",
} as const;

export type EffectSemantic =
  | "settled"
  | "pin"
  | "ocr_ready"
  | "scanning"
  | "alert"
  | "rate"
  | "summary"
  | "prompt"
  | "none";

const lastEffectAtByChat = new Map<string, number>();
const EFFECT_COOLDOWN_MS = Number(process.env.CE_EFFECT_COOLDOWN_MS || 45_000);

/**
 * เลือก message_effect_id ให้เหมาะกับบริบท + คุม Cooldown และรองรับเฉพาะแชทส่วนตัว (Telegram API รองรับเฉพาะ DM บวก)
 */
export function resolveSmoothEffectId(params: {
  chatId: string | number;
  semantic?: EffectSemantic;
  media?: string;
  explicitEffectId?: string | null;
  nowMs?: number;
}): string | undefined {
  const cleanChat = String(params.chatId || "").trim();
  // Telegram Bot API รองรับ message_effect_id เฉพาะแชทส่วนตัว (positive chat_id)
  if (!/^\d+$/.test(cleanChat)) return undefined;

  if (params.explicitEffectId === null || params.semantic === "none") return undefined;

  let candidate = params.explicitEffectId;
  if (!candidate) {
    const sem = params.semantic;
    const m = String(params.media || "").toLowerCase();
    if (sem === "settled" || m === "settled.mp4") {
      candidate = TG_EFFECTS.party;
    } else if (sem === "pin" || m.startsWith("pin")) {
      candidate = TG_EFFECTS.fire;
    } else if (sem === "ocr_ready") {
      candidate = TG_EFFECTS.thumbsup;
    } else {
      // alert, scanning, rate, summary, prompt → ไม่ยิงเอฟเฟกต์พร่ำเพรื่อ
      return undefined;
    }
  }

  const now = params.nowMs ?? Date.now();
  const prev = lastEffectAtByChat.get(cleanChat);
  // ยกเว้น settled (party) ให้มี cooldown สั้นกว่า (12s) ส่วนแบบอื่นคุม 45s กันรกตา
  const minGap = candidate === TG_EFFECTS.party ? 12_000 : EFFECT_COOLDOWN_MS;
  if (prev !== undefined && now - prev < minGap) {
    return undefined;
  }

  lastEffectAtByChat.set(cleanChat, now);
  return candidate;
}

/**
 * ส่งสถานะกำลังพิมพ์ / กำลังอัปโหลดวิดีโอ-รูปภาพ ให้ผู้ใช้เห็นความเคลื่อนไหวทันทีระหว่างรอเรนเดอร์ (~0.4s)
 */
const lastActionAtByChat = new Map<string, number>();

export async function sendSmoothChatAction(opts: {
  token: string;
  chatId: string | number;
  action: "typing" | "upload_photo" | "upload_video";
}): Promise<void> {
  const cleanToken = String(opts.token || "").trim();
  const cleanChatId = String(opts.chatId || "").trim();
  if (!cleanToken || !cleanChatId) return;

  const now = Date.now();
  const prev = lastActionAtByChat.get(cleanChatId) || 0;
  if (now - prev < 2500) return; // กันส่งถี่เกินจำเป็น
  lastActionAtByChat.set(cleanChatId, now);

  try {
    await fetch(`https://api.telegram.org/bot${cleanToken}/sendChatAction`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: cleanChatId, action: opts.action }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    /* non-blocking */
  }
}

/**
 * คิวจัดลำดับการส่งต่อห้อง (Per-Chat Pacing Queue)
 * ป้องกันข้อความในห้องเดียวกันแซงคิวกันและเว้นจังหวะสั้น ๆ (80ms) ให้แอนิเมชัน Telegram ไหลลื่น
 */
const chatQueues = new Map<string, Promise<unknown>>();
const lastDoneAtByChat = new Map<string, number>();

export function enqueueSmoothChatTask<T>(
  chatId: string | number,
  fn: () => Promise<T>,
  minGapMs = 35
): Promise<T> {
  const key = String(chatId || "global").trim();
  const prev = chatQueues.get(key) || Promise.resolve();

  const next = prev
    .catch(() => {})
    .then(async () => {
      if (minGapMs > 0) {
        const prevDone = lastDoneAtByChat.get(key) || 0;
        const waitMs = prevDone + minGapMs - Date.now();
        if (waitMs > 2) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
      }
      try {
        return await fn();
      } finally {
        lastDoneAtByChat.set(key, Date.now());
      }
    });

  chatQueues.set(
    key,
    next.finally(() => {
      if (chatQueues.get(key) === next) {
        chatQueues.delete(key);
      }
    })
  );

  return next;
}
