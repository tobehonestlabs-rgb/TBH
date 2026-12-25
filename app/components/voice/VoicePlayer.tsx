'use client'

import { useEffect, useRef, useState } from 'react'
import { formatVoiceDuration } from '@/lib/voice'

/**
 * Compact voice-note player for chat bubbles: play/pause, progress bar, time.
 * `onExpired` is called once when the (signed) URL fails, so the parent can fetch a fresh one.
 */
export default function VoicePlayer({
  src,
  durationMs,
  dark,
  onExpired,
}: {
  src: string | null | undefined
  durationMs: number | null | undefined
  dark: boolean
  onExpired?: () => void
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [failed, setFailed] = useState(false)
  const retriedRef = useRef(false)
  const total = (durationMs ?? 0) / 1000

  useEffect(() => { setFailed(false); setCurrent(0); setPlaying(false) }, [src])

  // Only one voice note plays at a time.
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent).detail !== audioRef.current) audioRef.current?.pause()
    }
    window.addEventListener('tbh-voice-play', onOther)
    return () => window.removeEventListener('tbh-voice-play', onOther)
  }, [])

  const toggle = async () => {
    const a = audioRef.current
    if (!a || !src) return
    if (a.paused) {
      window.dispatchEvent(new CustomEvent('tbh-voice-play', { detail: a }))
      try { await a.play() } catch { /* onError handles real failures */ }
    } else {
      a.pause()
    }
  }

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = audioRef.current
    if (!a || !total) return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    a.currentTime = ratio * total
    setCurrent(a.currentTime)
  }

  const progress = total > 0 ? Math.min(1, current / total) : 0
  const fg = dark ? '#FFFFFF' : '#0D0D0D'
  const track = dark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.12)'

  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 min-w-[200px]">
      <button
        type="button"
        onClick={toggle}
        disabled={!src || failed}
        aria-label={playing ? 'Pause' : 'Play'}
        className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 active:scale-90 transition-transform disabled:opacity-40"
        style={{ background: dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.08)' }}
      >
        {playing ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill={fg}><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 24 24" fill={fg}><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>
        )}
      </button>
      <div className="flex-1 h-6 flex items-center cursor-pointer" onClick={seek}>
        <div className="w-full h-[3px] rounded-full relative" style={{ background: track }}>
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${progress * 100}%`, background: fg }} />
          <div
            className="absolute top-1/2 w-2.5 h-2.5 rounded-full -translate-y-1/2 -translate-x-1/2"
            style={{ left: `${progress * 100}%`, background: fg }}
          />
        </div>
      </div>
      <span className="text-[12px] tabular-nums flex-shrink-0" style={{ color: dark ? 'rgba(255,255,255,0.8)' : '#6E6E73' }}>
        {failed ? '—' : formatVoiceDuration((playing || current > 0 ? current : total) * 1000)}
      </span>
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setCurrent(0) }}
          onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)}
          onError={() => {
            setPlaying(false)
            if (!retriedRef.current && onExpired) { retriedRef.current = true; onExpired() }
            else setFailed(true)
          }}
        />
      )}
    </div>
  )
}
