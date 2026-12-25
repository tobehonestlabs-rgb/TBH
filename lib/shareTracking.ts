// Share tracking: writes one row per step of a share attempt to share_events
// through the log_share_event() database function (see
// supabase/migrations/0009_share_events.sql for what each stage means).
//
// Every call is fire-and-forget: it is never awaited before navigator.share()
// (iOS drops the user gesture if anything is awaited first) and it never throws.
import { supabaseClient } from '@/lib/supabaseClient'

export type ShareContentType = 'message' | 'reply' | 'profile_link' | 'chat' | 'invite'
export type ShareTrackPlatform =
  | 'instagram' | 'snapchat' | 'whatsapp' | 'sms' | 'copy_link' | 'system' | 'other'
export type ShareStage = 'intent' | 'opened' | 'completed' | 'cancelled' | 'failed'

/** How a share hand-off ended on the web. */
export type WebShareOutcome = 'share_sheet' | 'download'

export interface ShareTracker {
  shareId: string
  /** Record a later stage of the same share attempt. */
  stage: (stage: ShareStage, targetApp?: string | null) => void
  /** Record the outcome of a share hand-off. */
  outcome: (outcome: WebShareOutcome) => void
  /** Record a caught error: AbortError → cancelled, anything else → failed. */
  error: (e: unknown) => void
}

function newShareId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // RFC 4122 v4 fallback for older browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

function send(
  shareId: string,
  contentType: ShareContentType,
  platform: ShareTrackPlatform,
  stage: ShareStage,
  messageRef: string | null | undefined,
  targetApp?: string | null,
) {
  try {
    supabaseClient
      .rpc('log_share_event', {
        p_share_id: shareId,
        p_content_type: contentType,
        p_platform: platform,
        p_stage: stage,
        p_message_ref: messageRef ?? null,
        p_client: 'web',
        p_app_version: null,
        p_target_app: targetApp ?? null,
      })
      .then(({ error }) => { if (error) console.warn('[share-tracking]', stage, error.message) })
  } catch {}
}

/**
 * Starts a share attempt and records its `intent` row right away.
 * Call it when the user taps a platform / share button, then report how it
 * ended with `outcome()` or `error()`.
 */
export function startShare(opts: {
  contentType: ShareContentType
  platform: ShareTrackPlatform
  messageRef?: string | null
}): ShareTracker {
  const shareId = newShareId()
  const { contentType, platform, messageRef } = opts
  send(shareId, contentType, platform, 'intent', messageRef)

  return {
    shareId,
    stage: (stage, targetApp) => send(shareId, contentType, platform, stage, messageRef, targetApp),
    // navigator.share() resolving means the user picked a target in the share
    // sheet. A download means there was no share sheet: we only saved the card.
    outcome: (outcome) =>
      outcome === 'share_sheet'
        ? send(shareId, contentType, platform, 'completed', messageRef)
        : send(shareId, contentType, platform, 'opened', messageRef, 'download'),
    error: (e) => {
      const aborted = (e as { name?: string } | null)?.name === 'AbortError'
      send(shareId, contentType, platform, aborted ? 'cancelled' : 'failed', messageRef)
    },
  }
}
