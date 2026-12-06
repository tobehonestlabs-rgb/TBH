/**
 * Voice messages: shared limits and helpers (server + client safe, no imports).
 *
 * Only the conversation owner (participant_1) may send voice messages; the anonymous
 * side never can, because their voice would identify them.
 */

export const VOICE_BUCKET = 'chat_voice'
export const VOICE_MAX_DURATION_MS = 60_000
export const VOICE_MAX_BYTES = 2 * 1024 * 1024
export const VOICE_SIGNED_URL_TTL_S = 60 * 60
export const VOICE_PREVIEW_TEXT = '🎤 Voice message'

const MIME_TO_EXT: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/x-m4a': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
}

/** Strips codec parameters ("audio/webm;codecs=opus" -> "audio/webm") and rejects non-audio types. */
export function normalizeAudioMime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const base = raw.split(';')[0].trim().toLowerCase()
  return base in MIME_TO_EXT ? base : null
}

export function audioExtension(mime: string): string {
  return MIME_TO_EXT[mime] ?? 'bin'
}

/** Storage path for a voice note. The DB trigger requires <sender>/<conversation>/... */
export function buildVoicePath(senderId: string, conversationId: string, mime: string, now = Date.now()): string {
  return `${senderId}/${conversationId}/${now}.${audioExtension(mime)}`
}

/** True when the path belongs to this sender and conversation (no traversal). */
export function isOwnVoicePath(path: unknown, senderId: string, conversationId: string): path is string {
  if (typeof path !== 'string' || path.includes('..')) return false
  return path.startsWith(`${senderId}/${conversationId}/`)
}

export function parseDurationMs(raw: unknown): number | null {
  const n = typeof raw === 'string' ? Number(raw) : raw
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null
  // Allow a small overshoot for recorder timing jitter.
  if (n > VOICE_MAX_DURATION_MS + 1000) return null
  return Math.round(n)
}

/**
 * MediaRecorder type to use, best first. AAC/mp4 plays everywhere (iOS Safari included);
 * webm/opus is the fallback for browsers that can't record mp4.
 */
export const VOICE_RECORDER_MIME_CANDIDATES = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
]

export function formatVoiceDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}
