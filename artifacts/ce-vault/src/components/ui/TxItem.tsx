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
  isUsdtOnly?: boolean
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

export function TxItem({ id, thb, usdt, bank, sender, time, status, qrVerified, qrCrcValid, roomLabel, isUsdtOnly, selected, onClick }: TxItemProps) {
  const accent = STATUS_ACCENT[status]
  return (
    <div
      onClick={onClick}
      className={`ce-tx-row ce-smooth-card ${selected ? 'is-selected' : ''}`}
      style={{
        position:     'relative',
        overflow:     'hidden',
        background:   selected ? 'var(--ca)' : 'linear-gradient(180deg, var(--b3) 0%, var(--b2) 100%)',
        border:       selected ? '1px solid var(--cc)' : '1px solid var(--br)',
        borderRadius: '15px',
        padding:      '13px 16px 13px 18px',
        display:      'flex',
        alignItems:   'center',
        gap:          '13px',
        cursor:       onClick ? 'pointer' : undefined,
        transition:   'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), background 0.25s ease, border-color 0.25s ease, box-shadow 0.32s ease',
      }}
    >
      {/* Left Status Accent Bar */}
      <span
        aria-hidden="true"
        style={{
          position:     'absolute',
          left:         0,
          top:          '10px',
          bottom:       '10px',
          width:        '3.5px',
          borderRadius: '0 4px 4px 0',
          background:   accent,
          boxShadow:    `0 0 10px ${accent}`,
        }}
      />

      {/* Real Official Thai Bank Logo */}
      <BankLogo code={bank} size={42} />

      {/* Main Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize:           '17.5px',
              fontWeight:         800,
              color:              isUsdtOnly ? 'var(--c)' : 'var(--t1)',
              fontFamily:         "'Space Mono', monospace",
              fontVariantNumeric: 'tabular-nums',
              letterSpacing:      '-0.3px',
            }}
          >
            {isUsdtOnly ? '💎 USDT' : `฿${thb}`}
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
            fontSize: '12.5px',
            fontWeight: 500,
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

      {/* Right Prominent USDT & Status */}
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div
          style={{
            fontSize:           '15.5px',
            fontWeight:         800,
            fontFamily:         "'Space Mono', monospace",
            fontVariantNumeric: 'tabular-nums',
            color:              accent,
            textShadow:         '0 2px 10px rgba(0, 0, 0, 0.4)',
          }}
        >
          {usdt} <span style={{ fontSize: '11px', opacity: 0.85 }}>USDT</span>
        </div>
        <div style={{ marginTop: '5px' }}>
          <StatusBadge status={status} />
        </div>
      </div>
    </div>
  )
}
