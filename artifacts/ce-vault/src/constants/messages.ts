// ============================================================
// CE VAULT — Clean, Minimal, International Bilingual Message Library
// ============================================================

import { formatSmartPinCard, maskAccountLast4, formatThaiSlipDateTime } from '../utils/smartPin'

export interface MsgData {
  id?:               string
  thb?:              string
  usdt?:             string
  usdt_est?:         string
  usdt_expected?:    string
  usdt_sent?:        string
  usdt_short?:       string
  usdt_outstanding?: string
  rate?:             string
  bank?:             string
  account?:          string
  name?:             string
  confidence?:       number
  limit?:            string
  used?:             string
  remaining?:        string
  percent?:          number
  profit?:           string
  cycle_current?:    string
  cycle_new?:        string
  count_pending?:    number
  count_short?:      number
  count_ready?:      number
  operator?:         string
  reason?:           string
  minutes?:          number
  hours?:            string
  time?:             string
  slip_time?:        string
}

function toNum(v?: string): number {
  if (!v) return 0
  return Number(String(v).replace(/,/g, '')) || 0
}

function due2(d: MsgData): string {
  if (d.usdt_expected) return d.usdt_expected
  if (d.usdt) return d.usdt
  const thb = toNum(d.thb)
  const rate = toNum(d.rate)
  if (thb > 0 && rate > 0) {
    return (thb / rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  return '0.00'
}

function slipStamp(d: MsgData): string {
  return d.slip_time || d.time || formatThaiSlipDateTime()
}

function bankFooter(d: MsgData): string {
  return `🏦 ${(d.bank || 'BANK').toUpperCase()} · ${maskAccountLast4(d.account)}\n🗓 ${slipStamp(d)}`
}

const SEP = '──────────────────'

export const MSG = {

  // ══ SMART PIN CARD ══════════════════════════════════
  SMART_PIN_CARD: (d: MsgData): string =>
    formatSmartPinCard({
      code: d.bank || 'KBANK',
      account: d.account || '1230004444',
      holder: d.name || 'ธิติ ทองมี',
      limitThb: toNum(d.limit) || 50000,
    }),

  // ══ INTAKE ══════════════════════════════════════════
  OCR_LOADING: (): string =>
`◈ CE VISION
🔄 กำลังอ่านสลิป · Scanning Slip...`,

  OCR_READY: (d: MsgData): string =>
`◈ CE VISION · Verified
🟢 สลิปผ่านการตรวจ พร้อมโอน (READY)
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '0.00'}
📈 เรท (Rate)    ${d.rate || '34.00'} THB/USDT
💎 ยอดโอน (OUT)  ${due2(d)} USDT
✅ ส่งแล้ว · ค้างส่ง   ${d.usdt_sent || '0.00'} · ${d.usdt_outstanding || due2(d)} USDT
${SEP}
${bankFooter(d)}`,

  OCR_FAIL: (): string =>
`◈ CE VISION · Unreadable
🔴 อ่านสลิปไม่สำเร็จ
${SEP}
⚠️ กรุณาถ่ายหรืออัปโหลดรูปสลิปที่ชัดเจนอีกครั้ง`,

  OCR_LOW_CONFIDENCE: (d: MsgData): string =>
`◈ CE VISION · Review
🟡 รอตรวจสอบสลิปก่อนยืนยัน
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '0.00'}
📈 เรท (Rate)    ${d.rate || '34.00'} THB/USDT
💎 ประเมินโอน     ${due2(d)} USDT (พักโอน)
${SEP}
${bankFooter(d)}

⚠️ กรุณาตรวจสอบข้อมูลก่อนกดยืนยัน`,

  SLIP_DATE_MISMATCH: (d: MsgData): string =>
`◈ CE VISION · Date Hold
🔴 วันที่สลิปไม่ตรงกับปัจจุบัน
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '5,000.00'}
📈 เรท (Rate)    ${d.rate || '34.00'} THB/USDT
💎 ประเมินโอน     ${due2(d)} USDT (พักโอน)
${SEP}
🏦 ${(d.bank || 'BANK').toUpperCase()} · ${maskAccountLast4(d.account)}
🗓 ${d.slip_time || slipStamp(d)}

⚠️ เวลาในสลิปไม่ตรงกับวันนี้`,

  // ══ VERIFY CHECKS ═══════════════════════════════════
  BANK_MISMATCH: (d: MsgData): string =>
`◈ CE VISION · Account Hold
🟠 บัญชีปลายทางไม่ตรง PIN วันนี้
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '15,000.00'}
📈 เรท (Rate)    ${d.rate || '34.00'} THB/USDT
💎 ประเมินโอน     ${due2(d)} USDT (พักโอน)
${SEP}
🏦 สลิป: ${(d.bank || 'BANK').toUpperCase()} · ${maskAccountLast4(d.account)}
📌 PIN:  [PIN_BANK] · [PIN_ACCOUNT]
🗓 ${slipStamp(d)}

⚠️ กรุณาตรวจสอบบัญชีรับเงินก่อนอนุมัติ`,

  DUPLICATE: (d: MsgData): string =>
`◈ CE VISION · Duplicate
🟣 พบสลิปซ้ำในระบบ (บล็อกอัตโนมัติ)
${SEP}
🆔 รายการเดิม   ${d.id || '#CE-2026-A001'}
💵 ยอดเงิน       ฿${d.thb || '10,000.00'} (${due2(d)} USDT)
🗓 ${slipStamp(d)}`,

  LIMIT_EXCEEDED: (d: MsgData): string =>
`◈ CE VAULT · Limit Hold
🔴 ยอดรับเกินวงเงินรอบนี้
${SEP}
💵 สลิปนี้      +฿${d.thb || '10,000.00'}
📊 ใช้ไปแล้ว    ฿${d.used} / ฿${d.limit}`,

  RATE_CHANGED: (d: MsgData): string =>
`◈ CE VAULT · Rate Updated
🟡 เรทอัปเดตระหว่างทำรายการ
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '10,000.00'}
📈 เรทใหม่        ${d.rate} THB/USDT
💎 ยอดโอนใหม่    ${d.usdt || due2(d)} USDT`,

  // ══ TRANSACTION STATUS ═══════════════════════════════
  TX_READY: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'READY'}
🟢 พร้อมยืนยันโอน (READY)
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb}
📈 เรท (Rate)    ${d.rate} THB/USDT
💎 ต้องโอน (OUT)  ${d.usdt} USDT
${SEP}
${bankFooter(d)}`,

  TX_PENDING: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'WAIT'}
⏳ อยู่ระหว่างรอโอน (WAIT)
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '10,000.00'} (@ ${d.rate || '34.00'})
✅ ส่งแล้ว         ${d.usdt_sent || '0.00'} USDT
⏳ ค้างโอน        ${d.usdt_outstanding || d.usdt} USDT
${SEP}
${bankFooter(d)}`,

  TX_QUEUED: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'QUEUED'}
⏳ เข้าคิวรอโอน USDT
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb} (@ ${d.rate})
⏳ ค้างโอน        ${d.usdt_outstanding || d.usdt} USDT
${SEP}
${bankFooter(d)}`,

  TX_SETTLED: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'DONE'}
🟢 โอนเหรียญครบสมบูรณ์ (SETTLED)
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb} (@ ${d.rate})
✅ โอนแล้ว (OUT)  ${d.usdt} USDT
📦 คงเหลือค้าง    0.00 USDT
${SEP}
${bankFooter(d)}`,

  TX_SHORT: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'SHORT'}
🔴 โอนเหรียญยังไม่ครบ (SHORT)
${SEP}
💵 ยอดรับ (IN)    ฿${d.thb || '10,000.00'} (@ ${d.rate || '34.00'})
💎 ต้องโอนรวม     ${d.usdt_expected} USDT
✅ โอนแล้ว         ${d.usdt_sent} USDT
⚠️ ยอดขาด         -${d.usdt_short} USDT
${SEP}
${bankFooter(d)}`,

  TX_SHORT_RECOVERY: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'RECOVERY'}
🔵 คิวโอนชดเชยยอดขาด
${SEP}
💎 ต้องโอนรวม   ${d.usdt_expected || '—'} USDT
✅ โอนแล้ว       ${d.usdt_sent || '—'} USDT
⏳ ค้างโอนเพิ่ม   ${d.usdt_short} USDT`,

  TX_SHORT_SETTLED: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'SETTLED'}
🟢 ชดเชยยอดขาดครบสมบูรณ์
${SEP}
✅ โอนครบแล้ว   ${d.usdt_expected} USDT (ค้าง 0.00 USDT)`,

  TX_SHORT_RESOLVED: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'SETTLED'}
🟢 โอนชดเชยครบสมบูรณ์
${SEP}
✅ โอนครบแล้ว   ${d.usdt_sent} USDT (ค้าง 0.00 USDT)`,

  TX_OVERRUN: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'OVERRUN'}
🔴 บล็อกยอดโอนเกินกำหนด
${SEP}
💎 ยอดที่ต้องโอน   ${d.usdt_expected} USDT
🚫 ยอดที่พยายามส่ง  ${d.usdt_sent} USDT`,

  TX_REJECTED: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'REJECTED'}
⚫ ปฏิเสธรายการ (REJECTED)
${SEP}
💵 ยอดสลิป   ฿${d.thb}
📝 เหตุผล     ${d.reason || 'ไม่ผ่านการตรวจสอบ'}`,

  TX_REVERSED: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'REVERSED'}
🟤 ย้อนกลับรายการ (REVERSED)
${SEP}
💵 ยอดสลิป   ฿${d.thb} · ${d.usdt} USDT
👤 โดย        ${d.operator || 'ADMIN'} (${d.reason || 'ปรับปรุงรายการ'})`,

  // ══ MISMATCH FLOW ════════════════════════════════════
  MISMATCH_STILL: (d: MsgData): string =>
`◈ CE VAULT · Still Mismatched
🟠 บัญชีในสลิปยังไม่ตรงกับ PIN ปัจจุบัน
${SEP}
🏦 สลิป: ${(d.bank || 'BANK').toUpperCase()} · ${maskAccountLast4(d.account)}
📌 PIN:  [PIN_BANK] · [PIN_ACCOUNT]`,

  MISMATCH_CLEARED: (d: MsgData): string =>
`◈ CE VAULT · Match Verified
🟢 บัญชีตรงกับ PIN ปัจจุบันแล้ว
${SEP}
💵 ยอดรับ   ฿${d.thb} → 💎 ${d.usdt} USDT`,

  MISMATCH_OVERRIDDEN: (d: MsgData): string =>
`◈ CE VAULT · ${d.id || 'OVERRIDE'}
⚡ อนุมัติพิเศษ (READY)
${SEP}
👤 โดย      ${d.operator || 'OPERATOR'}
📝 เหตุผล   ${d.reason}`,

  OVERRIDE_SUCCESS: (d: MsgData): string =>
`◈ CE VAULT · Override Ready
⚡ อนุมัติพิเศษพร้อมโอน
${SEP}
💵 ยอดรับ   ฿${d.thb} → 💎 ${d.usdt} USDT
👤 โดย      ${d.operator} (${d.time}) · ${d.reason}`,

  SETTLEMENT_OVERRUN: (d: MsgData): string =>
`◈ CE VAULT · Overrun Blocked
🔴 ไม่สามารถโอนเกินยอดที่กำหนด
${SEP}
💎 ต้องโอน ${d.usdt_expected} USDT · ส่งแล้ว ${d.usdt_sent} USDT`,

  // ══ CYCLE ════════════════════════════════════════════
  SUMMARY: (d: MsgData): string =>
`◈ CE VAULT · ${d.cycle_current}
${SEP}
💳 วงเงินรับ     ฿${d.limit}
📊 ใช้ไปแล้ว     ฿${d.used} (คงเหลือ ฿${d.remaining})
📈 เรทขาย       ${d.rate} THB/USDT`,

  CYCLE_SUMMARY: (d: MsgData): string =>
`◈ CE VAULT · CYCLE ${d.cycle_current}
${SEP}
💵 รับรวม (IN)     ฿${d.thb || d.used} / ฿${d.limit}
✅ โอนแล้ว (Sent)  ${d.usdt} USDT
⏳ ค้างโอน         ${d.usdt_expected} USDT (ขาด ${d.usdt_short} USDT)
✨ กำไรรอบนี้      ฿${d.profit || '0.00'} (@ ${d.rate})`,

  NEW_CYCLE_BLOCKED: (d: MsgData): string =>
`◈ CE VAULT · Cycle Hold
🔴 กรุณาเคลียร์รายการค้างก่อนปิดรอบ
${SEP}
⏳ รอโอน ${d.count_pending} · 🔴 ส่งขาด ${d.count_short} · 🟡 พร้อมโอน ${d.count_ready}`,

  NEW_CYCLE_SUCCESS: (d: MsgData): string =>
`◈ CE VAULT · New Cycle
🟢 เปิดรอบ ${d.cycle_new} สำเร็จ (ปิด ${d.cycle_current})
${SEP}
💳 วงเงินรอบใหม่   ฿${d.limit}`,

  CYCLE_NEW_DONE: (d: MsgData): string =>
`◈ CE VAULT · ${d.cycle_current} → ${d.cycle_new}
🟢 ปิดรอบและเปิดรอบใหม่สำเร็จ
${SEP}
💵 ยอดรับรอบเดิม   ฿${d.thb}
✅ โอนรวม         ${d.usdt} USDT (ยกค้าง ${d.count_pending ?? 0} บิล)`,

  // ══ ALERTS ════════════════════════════════════════════
  ALERT_SHORT_30M: (d: MsgData): string =>
`◈ CE ALERT · ${d.id}
⚠️ ยอดขาดค้างเกิน ${d.minutes} นาที (${d.usdt_short} USDT)`,

  ALERT_SHORT_2H: (d: MsgData): string =>
`◈ CE ALERT · ${d.id}
🚨 ยอดขาดค้างเกิน ${d.hours} (${d.usdt_short} USDT) · กรุณาแก้ไขด่วน`,

  ALERT_PENDING_60M: (d: MsgData): string =>
`◈ CE ALERT · ${d.id}
⚠️ รายการรอโอนค้าง ${d.minutes} นาที (${d.usdt} USDT)`,

  ALERT_PENDING_STALE: (d: MsgData): string =>
`◈ CE ALERT · ${d.id}
⚠️ ค้างโอน ${d.minutes} นาที · ฿${d.thb} (${d.usdt} USDT)`,

  ALERT_LIMIT_80: (d: MsgData): string =>
`◈ CE ALERT · ${d.cycle_current} (${d.percent}%)
⚠️ ใช้วงเงินใกล้เต็ม · ฿${d.used} / ฿${d.limit} (เหลือ ฿${d.remaining})`,

  ALERT_LIMIT_95: (d: MsgData): string =>
`◈ CE ALERT · ${d.cycle_current} (${d.percent}%)
🚨 วงเงินใกล้เต็ม · เหลือ ฿${d.remaining} · เตรียมสลับบัญชี PIN`,

  ALERT_EXCEPTION: (): string =>
`◈ CE ALERT · Exception
🚨 มีรายการรอตรวจสอบค้างอยู่ กรุณาเคลียร์ก่อนปิดรอบ`,

  SYSTEM_ERROR: (): string =>
`◈ CE ALERT · System
🔴 ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง`,

  ALERT_OCR_FAIL_RATE: (d: MsgData): string =>
`◈ CE ALERT · Scanner
⚠️ อัตราอ่านสลิปไม่ชัดสูง (${d.percent}%)`,

} as const
