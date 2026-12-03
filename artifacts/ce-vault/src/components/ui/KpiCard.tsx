// src/components/ui/KpiCard.tsx
// CE VAULT — KPI Card Component

import React from 'react'

type KpiColor = 'cyan' | 'green' | 'red' | 'gold' | 'yellow' | 'orange'

interface KpiCardProps {
  label:     string
  value:     string
  unit?:     string
  note?:     string
  color?:    KpiColor
  progress?: number   // 0–100 แสดง progress bar
  icon?:     React.ReactNode
}

const COLOR: Record<KpiColor, { text: string; glow: string; fill: string }> = {
  cyan:   { text: '#00d4ff', glow: '#00d4ff', fill: '#00d4ff' },
  green:  { text: '#00e676', glow: '#00e676', fill: '#00e676' },
  red:    { text: '#ff5252', glow: '#ff5252', fill: '#ff5252' },
  gold:   { text: '#f0b429', glow: '#f0b429', fill: 'linear-gradient(90deg,#00d4ff,#f0b429)' },
  yellow: { text: '#ffca28', glow: '#ffca28', fill: '#ffca28' },
  orange: { text: '#ff6d35', glow: '#ff6d35', fill: '#ff6d35' },
}

export function KpiCard({ label, value, unit, note, color = 'cyan', progress, icon }: KpiCardProps) {
  const col = COLOR[color]
  return (
    <div
      className="ce-smooth-card"
      style={{
        background:    'linear-gradient(180deg, var(--b3) 0%, var(--b2) 100%)',
        border:        '1px solid var(--br)',
        borderRadius:  'var(--r14)',
        padding:       '16px 17px',
        position:      'relative',
        overflow:      'hidden',
        transition:    'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.28s ease, box-shadow 0.34s ease',
      }}
    >
      {/* Glow top line */}
      <div style={{
        position:   'absolute',
        top:        0,
        left:       '18%',
        right:      '18%',
        height:     '1.5px',
        background: col.text,
        boxShadow:  `0 0 12px ${col.glow}`,
      }} />

      {/* Label */}
      <div style={{
        fontSize:      '10px',
        fontWeight:    700,
        letterSpacing: '1.6px',
        textTransform: 'uppercase',
        color:         'var(--t2)',
        marginBottom:  '10px',
        display:       'flex',
        alignItems:    'center',
        gap:           '6px',
        fontFamily:    "'Noto Sans Thai', 'Space Grotesk', system-ui",
      }}>
        {icon}
        {label}
      </div>

      {/* Prominent Hero Value */}
      <div style={{
        fontSize:            '28px',
        fontWeight:          800,
        letterSpacing:       '-0.8px',
        lineHeight:          1.05,
        fontFamily:          "'Space Mono', monospace",
        fontVariantNumeric:  'tabular-nums',
        color:               col.text,
        textShadow:          `0 2px 14px rgba(0, 0, 0, 0.45)`,
        marginBottom:        note ? '5px' : 0,
      }}>
        {value}
        {unit && (
          <span style={{ fontSize: '12px', fontWeight: 700, opacity: 0.72, marginLeft: '5px', fontFamily: "'Space Grotesk', system-ui" }}>
            {unit}
          </span>
        )}
      </div>

      {/* Note */}
      {note && (
        <div style={{ fontSize: '11px', color: 'var(--t3)', fontFamily: "'Noto Sans Thai', 'Space Grotesk', system-ui" }}>
          {note}
        </div>
      )}

      {/* Progress bar */}
      {progress !== undefined && (
        <div style={{ marginTop: '12px', height: '3px', background: 'var(--b4)', borderRadius: '9999px', overflow: 'hidden' }}>
          <div style={{ width: `${Math.min(progress, 100)}%`, height: '100%', background: col.fill, borderRadius: '9999px', transition: 'width 0.55s cubic-bezier(0.22, 1, 0.36, 1)' }} />
        </div>
      )}
    </div>
  )
}
