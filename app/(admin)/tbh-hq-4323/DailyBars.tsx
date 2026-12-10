'use client'

import { useState } from 'react'

type Point = { day: string; count: number }

// Single-series daily bar chart with hover tooltip. No legend needed: the title names the series.
export default function DailyBars({ title, data, unit }: { title: string; data: Point[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  const max = Math.max(1, ...data.map((d) => d.count))
  const total = data.reduce((s, d) => s + d.count, 0)
  const W = 720
  const H = 180
  const padL = 32
  const padB = 22
  const plotW = W - padL
  const plotH = H - padB - 8
  const slot = plotW / data.length
  const barW = Math.max(2, slot - 2) // 2px gap between bars
  const ticks = [0, Math.ceil(max / 2), max]
  const h = hover !== null ? data[hover] : null

  return (
    <div className="hq-card" style={{ position: 'relative' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <h3>{title}</h3>
        <button type="button" className="hq-btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setShowTable((v) => !v)}>
          {showTable ? 'Chart' : 'Table'}
        </button>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
        {total.toLocaleString('en-US')} {unit} in this period
      </div>
      {showTable ? (
        <table className="hq-table">
          <thead><tr><th>Day (UTC)</th><th className="num">{unit}</th></tr></thead>
          <tbody>
            {[...data].reverse().map((d) => (
              <tr key={d.day}><td>{d.day}</td><td className="num">{d.count}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div style={{ position: 'relative' }}>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={title} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => {
              const y = 8 + plotH - (t / max) * plotH
              return (
                <g key={t}>
                  <line x1={padL} x2={W} y1={y} y2={y} stroke="#2a2a2a" strokeWidth={1} />
                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize={11} fill="var(--text-secondary)">{t}</text>
                </g>
              )
            })}
            {data.map((d, i) => {
              const bh = (d.count / max) * plotH
              const x = padL + i * slot + 1
              const y = 8 + plotH - bh
              const r = Math.min(4, barW / 2, bh)
              return (
                <g key={d.day} onMouseEnter={() => setHover(i)}>
                  {/* oversized hit target */}
                  <rect x={padL + i * slot} y={0} width={slot} height={H} fill="transparent" />
                  {d.count > 0 && (
                    <path
                      d={`M${x},${y + bh} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${y + bh} Z`}
                      fill="var(--series-1)"
                      opacity={hover === null || hover === i ? 1 : 0.45}
                    />
                  )}
                </g>
              )
            })}
            {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
              <text key={i} x={padL + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--text-secondary)">
                {data[i]?.day.slice(5)}
              </text>
            ))}
          </svg>
          {h && hover !== null && (
            <div
              style={{
                position: 'absolute', top: 0,
                left: `${((padL + hover * slot + slot / 2) / W) * 100}%`,
                transform: `translateX(${hover > data.length / 2 ? '-100%' : '0'})`,
                background: '#262626', border: '1px solid #3a3a3a', borderRadius: 8, padding: '6px 10px',
                fontSize: 12, pointerEvents: 'none', whiteSpace: 'nowrap',
              }}
            >
              <div style={{ color: 'var(--text-secondary)' }}>{h.day}</div>
              <div style={{ fontWeight: 700 }}>{h.count} {unit}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
