'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { VOICE_MAX_BYTES, VOICE_MAX_DURATION_MS, VOICE_RECORDER_MIME_CANDIDATES } from '@/lib/voice'

export type VoiceDraft = { blob: Blob; mime: string; durationMs: number; url: string }

type State =
  | { phase: 'idle' }
  | { phase: 'recording'; startedAt: number }
  | { phase: 'preview'; draft: VoiceDraft }

export type VoiceError = 'permission' | 'unsupported' | 'too_large' | 'too_short' | null

export function isVoiceRecordingSupported(): boolean {
  return typeof window !== 'undefined' &&
    typeof (window as any).MediaRecorder !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia
}

function pickMime(): string | undefined {
  const MR = (window as any).MediaRecorder as typeof MediaRecorder
  return VOICE_RECORDER_MIME_CANDIDATES.find(t => MR.isTypeSupported?.(t))
}

/**
 * Tap to start, tap to stop, then preview before sending. Recording stops on its own
 * at VOICE_MAX_DURATION_MS. Prefers AAC/mp4 (plays everywhere, iOS Safari included).
 */
export function useVoiceRecorder() {
  const [state, setState] = useState<State>({ phase: 'idle' })
  const [elapsedMs, setElapsedMs] = useState(0)
  const [error, setError] = useState<VoiceError>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedAtRef = useRef(0)
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const discardRef = useRef(false)
  const draftUrlRef = useRef<string | null>(null)

  const releaseMic = () => {
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null }
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }

  const revokeDraftUrl = () => {
    if (draftUrlRef.current) { URL.revokeObjectURL(draftUrlRef.current); draftUrlRef.current = null }
  }

  const stop = useCallback(() => {
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') rec.stop()
  }, [])

  const start = useCallback(async () => {
    setError(null)
    if (!isVoiceRecordingSupported()) { setError('unsupported'); return }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      setError('permission')
      return
    }
    streamRef.current = stream
    const mime = pickMime()
    let rec: MediaRecorder
    try {
      rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : undefined)
    } catch {
      releaseMic()
      setError('unsupported')
      return
    }
    recorderRef.current = rec
    chunksRef.current = []
    discardRef.current = false

    rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data) }
    rec.onstop = () => {
      const durationMs = Math.min(Date.now() - startedAtRef.current, VOICE_MAX_DURATION_MS)
      releaseMic()
      recorderRef.current = null
      if (discardRef.current) { setState({ phase: 'idle' }); return }
      const type = (rec.mimeType || mime || 'audio/webm')
      const blob = new Blob(chunksRef.current, { type })
      chunksRef.current = []
      if (durationMs < 700 || blob.size === 0) { setError('too_short'); setState({ phase: 'idle' }); return }
      if (blob.size > VOICE_MAX_BYTES) { setError('too_large'); setState({ phase: 'idle' }); return }
      revokeDraftUrl()
      const url = URL.createObjectURL(blob)
      draftUrlRef.current = url
      setState({ phase: 'preview', draft: { blob, mime: type, durationMs, url } })
    }

    startedAtRef.current = Date.now()
    setElapsedMs(0)
    rec.start(250)
    setState({ phase: 'recording', startedAt: startedAtRef.current })
    try { navigator.vibrate?.(15) } catch {}
    tickRef.current = setInterval(() => {
      const ms = Date.now() - startedAtRef.current
      setElapsedMs(ms)
      if (ms >= VOICE_MAX_DURATION_MS) stop()
    }, 200)
  }, [stop])

  /** Cancels a recording in progress, or throws away the preview. */
  const cancel = useCallback(() => {
    discardRef.current = true
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') rec.stop()
    else releaseMic()
    revokeDraftUrl()
    setElapsedMs(0)
    setState({ phase: 'idle' })
  }, [])

  /** Hands the draft over to the sender. The caller now owns draft.url and must revoke it. */
  const take = useCallback((): VoiceDraft | null => {
    if (state.phase !== 'preview') return null
    draftUrlRef.current = null
    setState({ phase: 'idle' })
    setElapsedMs(0)
    return state.draft
  }, [state])

  useEffect(() => () => {
    discardRef.current = true
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') rec.stop()
    releaseMic()
    revokeDraftUrl()
  }, [])

  return { state, elapsedMs, error, clearError: () => setError(null), start, stop, cancel, take }
}
