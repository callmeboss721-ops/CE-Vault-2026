// src/components/ui/TxItem.tsx
// CE VAULT — Clean Transaction List Item with Real Official Thai Bank Logo

import React from 'react'
import { StatusBadge, TxStatus } from './StatusBadge'
import { BankLogo } from './BankLogo'

interface TxItemProps {
  id:       string
  thb:      string
  usdt:     string
  bank:     string
  sender?:  string
  time:     string
  status:   TxStatus
  qrVerified?: boolean
  qrCrcValid?: boolean
  roomLabel?: string
  selected?: boolean
  onClick?: () => void
}

const STATUS_ACCENT: Record<TxStatus, string> = {
  READY:     '#ffca28',
  PENDING:   'var(--c)',
  SETTLED:   '#44d895',
  SHORT:     '#ff5252',
  REJECTED:  '#8899aa',
  REVERSED:  '#cc8888',
  OCR:       '#b39ddb',
  REVIEW:    '#90a8e8',
  MISMATCH:  '#ff6d35',
  DUPLICATE: '#9977ee',
}

export function TxItem({ id, thb, usdt, bank, sender, time, status, qrVerified, qrCrcValid, roomLabel, selected, onClick }: TxItemProps) {
  const accent = STATUS_ACCENT[status]
  return (
    <div
      onClick={onClick}
      className={`ce-tx-row ${selected ? 'is-selected' : ''}`}
      style={{
        background:   selected ? 'var(--ca)' : 'var(--b2)',
        border:       selected ? '1px solid var(--cc)' : '1px solid var(--br)',
        borderRadius: '14px',
        padding:      '13px 15px',
        display:      'flex',
        alignItems:   'center',
        gap:          '13px',
        cursor:       onClick ? 'pointer' : undefined,
        transition:   'background 0.15s, border-color 0.15s, transform 0.12s',
      }}
    >
      {/* Real Official Thai Bank Logo */}
      <BankLogo code={bank} size={40} />

      {/* Main Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--t1)', fontFamily: "'Space Mono', monospace" }}>
            ฿{thb}
          </span>
          <span style={{ fontSize: '11px', color: 'var(--t3)', fontFamily: "'Space Mono', monospace" }}>
            {id}
          </span>
          {roomLabel && (
            <span
              style={{
                fontSize: '10px',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: '6px',
                background: 'var(--ca)',
                border: '1px solid var(--cc)',
                color: 'var(--c)',
                fontFamily: "'Space Mono', monospace",
              }}
            >
              {roomLabel}
            </span>
          )}
          {qrCrcValid === false ? (
            <span
              title="QR บนสลิปไม่ผ่าน CRC-16"
              style={{
                fontSize: '10px',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: '6px',
                background: 'rgba(255, 82, 82, 0.14)',
                border: '1px solid rgba(255, 82, 82, 0.4)',
                color: '#ff5252',
                fontFamily: "'Space Mono', monospace",
              }}
            >
              ⚠️ QR!
            </span>
          ) : qrVerified ? (
            <span
              title="ผ่านการตรวจสอบ Mini-QR มาตรฐานธนาคาร (CRC-16 ✓)"
              style={{
                fontSize: '10px',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: '6px',
                background: 'rgba(68, 216, 149, 0.14)',
                border: '1px solid rgba(68, 216, 149, 0.38)',
                color: '#44d895',
                fontFamily: "'Space Mono', monospace",
              }}
            >
              🔐 QR✓
            </span>
          ) : null}
        </div>
        <div
          style={{
            fontSize: '12px',
            color: 'var(--t2)',
            marginTop: '3px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {sender || bank} · {time} น.
        </div>
      </div>

      {/* Right USDT & Status */}
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div style={{ fontSize: '14px', fontWeight: 700, fontFamily: "'Space Mono', monospace", color: accent }}>
          {usdt} USDT
        </div>
        <div style={{ marginTop: '5px' }}>
          <StatusBadge status={status} />
        </div>
      </div>
    </div>
  )
}
