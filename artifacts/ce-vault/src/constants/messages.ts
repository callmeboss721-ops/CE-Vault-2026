// ============================================================
// CE VAULT — Telegram HTML Message Library (powered by ce-vault-messages.ts v2.3)
// ============================================================

import {
  CE_TEMPLATES,
  escapeHtml,
  fmtNum,
  formatPinCard,
  formatTxCard,
  type PinCardInput,
  type TelegramCardPayload,
  type TxCardInput,
  type VaultMediaKey,
} from '../ce-vault-messages'
import { findBankMeta, formatThaiSlipDateTime } from '../utils/smartPin'

export {
  CE_TEMPLATES,
  escapeHtml,
  fmtNum,
  formatPinCard,
  formatTxCard,
  type PinCardInput,
  type TelegramCardPayload,
  type TxCardInput,
  type VaultMediaKey,
}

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
  pin_bank?:         string
  pin_account?:      string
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

function toNum(v?: string | number): number {
  if (v === undefined || v === null || v === '') return 0
  return Number(String(v).replace(/,/g, '')) || 0
}

function resolveUsdt(d: MsgData): number {
  if (d.usdt !== undefined) return toNum(d.usdt)
  if (d.usdt_expected !== undefined) return toNum(d.usdt_expected)
  if (d.usdt_est !== undefined) return toNum(d.usdt_est)
  const thb = toNum(d.thb)
  const rate = toNum(d.rate)
  return thb > 0 && rate > 0 ? Number((thb / rate).toFixed(2)) : 0
}

function slipStamp(d: MsgData): string {
  return d.slip_time || d.time || formatThaiSlipDateTime()
}

export const MSG_PAYLOAD = {
  SMART_PIN_CARD: (d: MsgData): TelegramCardPayload => {
    const meta = findBankMeta(d.bank)
    return formatPinCard({
      code: meta?.code || d.bank || 'KBANK',
      thaiBank: meta?.thai,
      account: d.account || '1230004444',
      holder: d.name || 'ธิติ ทองมี',
      limitThb: toNum(d.limit) || 50000,
      rate: d.rate ? toNum(d.rate) : undefined,
    })
  },

  OCR_LOADING: (): TelegramCardPayload => CE_TEMPLATES.OCR_LOADING(),

  OCR_READY: (d: MsgData): TelegramCardPayload => {
    const usdt = resolveUsdt(d)
    const sent = toNum(d.usdt_sent)
    const out = d.usdt_outstanding !== undefined ? toNum(d.usdt_outstanding) : Math.max(0, Number((usdt - sent).toFixed(2)))
    return CE_TEMPLATES.OCR_READY({
      thb: d.thb ?? 0,
      rate: d.rate ?? 34,
      usdt,
      usdt_sent: sent,
      usdt_outstanding: out,
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    })
  },

  OCR_FAIL: (): TelegramCardPayload => CE_TEMPLATES.OCR_FAIL(),

  OCR_LOW_CONFIDENCE: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.OCR_LOW_CONFIDENCE({
      thb: d.thb ?? 0,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  SLIP_DATE_MISMATCH: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.SLIP_DATE_MISMATCH({
      thb: d.thb ?? 5000,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  BANK_MISMATCH: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.BANK_MISMATCH({
      thb: d.thb ?? 15000,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      pin_bank: d.pin_bank || '[PIN_BANK]',
      pin_account: d.pin_account || '[PIN_ACCOUNT]',
      slip_time: slipStamp(d),
    }),

  DUPLICATE: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.DUPLICATE({
      id: d.id || '#CE-2026-A001',
      thb: d.thb ?? 10000,
      usdt: resolveUsdt(d),
      slip_time: slipStamp(d),
    }),

  LIMIT_EXCEEDED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.LIMIT_EXCEEDED({
      thb: d.thb ?? 10000,
      used: d.used ?? 0,
      limit: d.limit ?? 0,
    }),

  RATE_CHANGED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.RATE_CHANGED({
      thb: d.thb ?? 10000,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
    }),

  TX_READY: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_READY({
      id: d.id || 'READY',
      thb: d.thb ?? 0,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  TX_PENDING: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_PENDING({
      id: d.id || 'WAIT',
      thb: d.thb ?? 10000,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
      usdt_sent: d.usdt_sent ?? 0,
      usdt_outstanding: d.usdt_outstanding ?? resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  TX_QUEUED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_QUEUED({
      id: d.id || 'QUEUED',
      thb: d.thb ?? 0,
      rate: d.rate ?? 34,
      usdt: resolveUsdt(d),
      usdt_outstanding: d.usdt_outstanding ?? resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  TX_SETTLED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_SETTLED({
      id: d.id || 'DONE',
      thb: d.thb ?? 0,
      rate: d.rate ?? 34,
      usdt: d.usdt ?? d.usdt_sent ?? resolveUsdt(d),
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  TX_SHORT: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_SHORT({
      id: d.id || 'SHORT',
      thb: d.thb ?? 10000,
      rate: d.rate ?? 34,
      usdt_expected: d.usdt_expected ?? resolveUsdt(d),
      usdt_sent: d.usdt_sent ?? 0,
      usdt_short: d.usdt_short ?? 0,
      bank: d.bank,
      account: d.account,
      slip_time: slipStamp(d),
    }),

  TX_SHORT_RECOVERY: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_SHORT_RECOVERY({
      id: d.id || 'RECOVERY',
      usdt_expected: d.usdt_expected ?? 0,
      usdt_sent: d.usdt_sent ?? 0,
      usdt_short: d.usdt_short ?? 0,
    }),

  TX_SHORT_SETTLED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_SHORT_RESOLVED({
      id: d.id || 'SETTLED',
      usdt_expected: d.usdt_expected ?? resolveUsdt(d),
      usdt_sent: d.usdt_sent ?? d.usdt_expected ?? resolveUsdt(d),
    }),

  TX_SHORT_RESOLVED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_SHORT_RESOLVED({
      id: d.id || 'SETTLED',
      usdt_expected: d.usdt_expected ?? resolveUsdt(d),
      usdt_sent: d.usdt_sent ?? d.usdt_expected ?? resolveUsdt(d),
    }),

  TX_OVERRUN: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_OVERRUN({
      id: d.id || 'OVERRUN',
      usdt_expected: d.usdt_expected ?? 0,
      usdt_sent: d.usdt_sent ?? 0,
    }),

  TX_REJECTED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_REJECTED({
      id: d.id || 'REJECTED',
      thb: d.thb ?? 0,
      reason: d.reason || 'ไม่ผ่านการตรวจสอบ',
    }),

  TX_REVERSED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_REVERSED({
      id: d.id || 'REVERSED',
      thb: d.thb ?? 0,
      usdt: resolveUsdt(d),
      operator: d.operator || 'ADMIN',
      reason: d.reason || 'ปรับปรุงรายการ',
    }),

  MISMATCH_STILL: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.MISMATCH_STILL({
      bank: d.bank,
      account: d.account,
      pin_bank: d.pin_bank || '[PIN_BANK]',
      pin_account: d.pin_account || '[PIN_ACCOUNT]',
    }),

  MISMATCH_CLEARED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.MISMATCH_CLEARED({
      thb: d.thb ?? 0,
      usdt: resolveUsdt(d),
    }),

  MISMATCH_OVERRIDDEN: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.OVERRIDE_SUCCESS({
      thb: d.thb ?? 0,
      usdt: resolveUsdt(d),
      operator: d.operator || 'OPERATOR',
      time: d.time,
      reason: d.reason || 'ยืนยันโดยเจ้าหน้าที่',
    }),

  OVERRIDE_SUCCESS: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.OVERRIDE_SUCCESS({
      thb: d.thb ?? 0,
      usdt: resolveUsdt(d),
      operator: d.operator || 'OPERATOR',
      time: d.time,
      reason: d.reason || 'ยืนยันโดยเจ้าหน้าที่',
    }),

  SETTLEMENT_OVERRUN: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.TX_OVERRUN({
      id: d.id || 'OVERRUN',
      usdt_expected: d.usdt_expected ?? 0,
      usdt_sent: d.usdt_sent ?? 0,
    }),

  SUMMARY: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.SUMMARY({
      cycle_current: d.cycle_current || 'CE1',
      limit: d.limit ?? 0,
      used: d.used ?? 0,
      remaining: d.remaining ?? 0,
      rate: d.rate ?? 34,
    }),

  CYCLE_SUMMARY: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.CYCLE_SUMMARY({
      cycle_current: d.cycle_current || 'CE1',
      thb: d.thb ?? d.used ?? 0,
      used: d.used ?? 0,
      limit: d.limit ?? 0,
      usdt: d.usdt ?? 0,
      usdt_expected: d.usdt_expected ?? 0,
      usdt_short: d.usdt_short ?? 0,
      profit: d.profit ?? 0,
      rate: d.rate ?? 34,
    }),

  NEW_CYCLE_BLOCKED: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.NEW_CYCLE_BLOCKED({
      count_pending: d.count_pending ?? 0,
      count_short: d.count_short ?? 0,
      count_ready: d.count_ready ?? 0,
    }),

  NEW_CYCLE_SUCCESS: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.NEW_CYCLE_OPENED({
      cycle_new: d.cycle_new || 'CE2',
      cycle_current: d.cycle_current || 'CE1',
      limit: d.limit ?? 0,
    }),

  CYCLE_NEW_DONE: (d: MsgData): TelegramCardPayload =>
    CE_TEMPLATES.NEW_CYCLE_OPENED({
      cycle_new: d.cycle_new || 'CE2',
      cycle_current: d.cycle_current || 'CE1',
      limit: d.limit ?? d.thb ?? 0,
    }),

  ALERT_SHORT_30M: (d: MsgData): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `⚠️ <b>CE ALERT</b> · <code>${escapeHtml(d.id)}</code>\n<blockquote>ยอดขาดค้างเกิน <b>${d.minutes ?? 30} นาที</b> (<code>${fmtNum(d.usdt_short)}</code> <b>USDT</b>)</blockquote>`,
  }),

  ALERT_SHORT_2H: (d: MsgData): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `🚨 <b>CE ALERT</b> · <code>${escapeHtml(d.id)}</code>\n<blockquote>ยอดขาดค้างเกิน <b>${escapeHtml(d.hours || '2 ชม.')}</b> (<code>${fmtNum(d.usdt_short)}</code> <b>USDT</b>) · กรุณาแก้ไขด่วน</blockquote>`,
  }),

  ALERT_PENDING_60M: (d: MsgData): TelegramCardPayload => ({
    media: 'wait.mp4',
    parse_mode: 'HTML',
    text: `⚠️ <b>CE ALERT</b> · <code>${escapeHtml(d.id)}</code>\n<blockquote>รายการรอโอนค้าง <b>${d.minutes ?? 60} นาที</b> (<code>${fmtNum(d.usdt)}</code> <b>USDT</b>)</blockquote>`,
  }),

  ALERT_PENDING_STALE: (d: MsgData): TelegramCardPayload => ({
    media: 'wait.mp4',
    parse_mode: 'HTML',
    text: `⚠️ <b>CE ALERT</b> · <code>${escapeHtml(d.id)}</code>\n<blockquote>ค้างโอน <b>${d.minutes ?? 30} นาที</b> · <b>฿${fmtNum(d.thb)}</b> (<code>${fmtNum(d.usdt)}</code> <b>USDT</b>)</blockquote>`,
  }),

  ALERT_LIMIT_80: (d: MsgData): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `⚠️ <b>แจ้งเตือนวงเงิน · ${escapeHtml(d.cycle_current)} (${d.percent ?? 80}%)</b>\n<blockquote>ใช้ไปแล้ว: <b>฿${fmtNum(d.used, 0)}</b> / ฿${fmtNum(d.limit, 0)}\nคงเหลือ: <b>฿${fmtNum(d.remaining, 0)}</b></blockquote>`,
  }),

  ALERT_LIMIT_95: (d: MsgData): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `🚨 <b>วงเงินใกล้เต็ม · ${escapeHtml(d.cycle_current)} (${d.percent ?? 95}%)</b>\n<blockquote>คงเหลือ: <b>฿${fmtNum(d.remaining, 0)}</b> · เตรียมสลับบัญชี PIN</blockquote>`,
  }),

  ALERT_EXCEPTION: (): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `🚨 <b>CE ALERT · Exception</b>\n<blockquote>มีรายการรอตรวจสอบค้างอยู่ กรุณาเคลียร์ก่อนปิดรอบ</blockquote>`,
  }),

  SYSTEM_ERROR: (): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `🔴 <b>CE ALERT · System</b>\n<blockquote>ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง</blockquote>`,
  }),

  ALERT_OCR_FAIL_RATE: (d: MsgData): TelegramCardPayload => ({
    media: 'alert.mp4',
    parse_mode: 'HTML',
    text: `⚠️ <b>CE ALERT · Scanner</b>\n<blockquote>อัตราอ่านสลิปไม่ชัดสูง (<b>${d.percent ?? 0}%</b>)</blockquote>`,
  }),
} as const

export const MSG = {
  SMART_PIN_CARD: (d: MsgData): string => MSG_PAYLOAD.SMART_PIN_CARD(d).text,
  OCR_LOADING: (): string => MSG_PAYLOAD.OCR_LOADING().text,
  OCR_READY: (d: MsgData): string => MSG_PAYLOAD.OCR_READY(d).text,
  OCR_FAIL: (): string => MSG_PAYLOAD.OCR_FAIL().text,
  OCR_LOW_CONFIDENCE: (d: MsgData): string => MSG_PAYLOAD.OCR_LOW_CONFIDENCE(d).text,
  SLIP_DATE_MISMATCH: (d: MsgData): string => MSG_PAYLOAD.SLIP_DATE_MISMATCH(d).text,
  BANK_MISMATCH: (d: MsgData): string => MSG_PAYLOAD.BANK_MISMATCH(d).text,
  DUPLICATE: (d: MsgData): string => MSG_PAYLOAD.DUPLICATE(d).text,
  LIMIT_EXCEEDED: (d: MsgData): string => MSG_PAYLOAD.LIMIT_EXCEEDED(d).text,
  RATE_CHANGED: (d: MsgData): string => MSG_PAYLOAD.RATE_CHANGED(d).text,
  TX_READY: (d: MsgData): string => MSG_PAYLOAD.TX_READY(d).text,
  TX_PENDING: (d: MsgData): string => MSG_PAYLOAD.TX_PENDING(d).text,
  TX_QUEUED: (d: MsgData): string => MSG_PAYLOAD.TX_QUEUED(d).text,
  TX_SETTLED: (d: MsgData): string => MSG_PAYLOAD.TX_SETTLED(d).text,
  TX_SHORT: (d: MsgData): string => MSG_PAYLOAD.TX_SHORT(d).text,
  TX_SHORT_RECOVERY: (d: MsgData): string => MSG_PAYLOAD.TX_SHORT_RECOVERY(d).text,
  TX_SHORT_SETTLED: (d: MsgData): string => MSG_PAYLOAD.TX_SHORT_SETTLED(d).text,
  TX_SHORT_RESOLVED: (d: MsgData): string => MSG_PAYLOAD.TX_SHORT_RESOLVED(d).text,
  TX_OVERRUN: (d: MsgData): string => MSG_PAYLOAD.TX_OVERRUN(d).text,
  TX_REJECTED: (d: MsgData): string => MSG_PAYLOAD.TX_REJECTED(d).text,
  TX_REVERSED: (d: MsgData): string => MSG_PAYLOAD.TX_REVERSED(d).text,
  MISMATCH_STILL: (d: MsgData): string => MSG_PAYLOAD.MISMATCH_STILL(d).text,
  MISMATCH_CLEARED: (d: MsgData): string => MSG_PAYLOAD.MISMATCH_CLEARED(d).text,
  MISMATCH_OVERRIDDEN: (d: MsgData): string => MSG_PAYLOAD.MISMATCH_OVERRIDDEN(d).text,
  OVERRIDE_SUCCESS: (d: MsgData): string => MSG_PAYLOAD.OVERRIDE_SUCCESS(d).text,
  SETTLEMENT_OVERRUN: (d: MsgData): string => MSG_PAYLOAD.SETTLEMENT_OVERRUN(d).text,
  SUMMARY: (d: MsgData): string => MSG_PAYLOAD.SUMMARY(d).text,
  CYCLE_SUMMARY: (d: MsgData): string => MSG_PAYLOAD.CYCLE_SUMMARY(d).text,
  NEW_CYCLE_BLOCKED: (d: MsgData): string => MSG_PAYLOAD.NEW_CYCLE_BLOCKED(d).text,
  NEW_CYCLE_SUCCESS: (d: MsgData): string => MSG_PAYLOAD.NEW_CYCLE_SUCCESS(d).text,
  CYCLE_NEW_DONE: (d: MsgData): string => MSG_PAYLOAD.CYCLE_NEW_DONE(d).text,
  ALERT_SHORT_30M: (d: MsgData): string => MSG_PAYLOAD.ALERT_SHORT_30M(d).text,
  ALERT_SHORT_2H: (d: MsgData): string => MSG_PAYLOAD.ALERT_SHORT_2H(d).text,
  ALERT_PENDING_60M: (d: MsgData): string => MSG_PAYLOAD.ALERT_PENDING_60M(d).text,
  ALERT_PENDING_STALE: (d: MsgData): string => MSG_PAYLOAD.ALERT_PENDING_STALE(d).text,
  ALERT_LIMIT_80: (d: MsgData): string => MSG_PAYLOAD.ALERT_LIMIT_80(d).text,
  ALERT_LIMIT_95: (d: MsgData): string => MSG_PAYLOAD.ALERT_LIMIT_95(d).text,
  ALERT_EXCEPTION: (): string => MSG_PAYLOAD.ALERT_EXCEPTION().text,
  SYSTEM_ERROR: (): string => MSG_PAYLOAD.SYSTEM_ERROR().text,
  ALERT_OCR_FAIL_RATE: (d: MsgData): string => MSG_PAYLOAD.ALERT_OCR_FAIL_RATE(d).text,
} as const
