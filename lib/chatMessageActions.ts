/**
 * Editing and deleting your own chat messages: shared rules (server + client safe, no imports).
 * The database functions from migration 0013 enforce the same limits.
 */

export const EDIT_WINDOW_MS = 15 * 60 * 1000

export type ActionableMessage = {
  sender_id: string
  content?: string | null
  created_at: string
  deleted_at?: string | null
}

/** Only messages with text can be edited, by their sender, for 15 minutes. */
export function canEditMessage(m: ActionableMessage, myId: string | null | undefined, now = Date.now()): boolean {
  return !!myId && m.sender_id === myId && !m.deleted_at && !!m.content?.trim() &&
    now - new Date(m.created_at).getTime() < EDIT_WINDOW_MS
}

export function canDeleteMessage(m: ActionableMessage, myId: string | null | undefined): boolean {
  return !!myId && m.sender_id === myId && !m.deleted_at
}

type Versioned = { edited_at?: string | null; deleted_at?: string | null }

/** False when `incoming` is an older copy than `current` (a slow response after an edit or delete). */
export function isNewerVersion(current: Versioned, incoming: Versioned): boolean {
  if (current.deleted_at) return false
  if (incoming.deleted_at) return true
  if (!incoming.edited_at) return false
  return !current.edited_at || Date.parse(incoming.edited_at) > Date.parse(current.edited_at)
}

/** HTTP status for each error the database functions raise. Anything else is a 500. */
const ERROR_STATUS: Record<string, number> = {
  not_authenticated: 401,
  conversation_blocked: 403,
  message_not_found: 404,
  message_deleted: 409,
  edit_window_expired: 409,
  message_not_editable: 400,
  empty_message: 400,
  message_too_long: 400,
}

export function messageActionError(message: string | undefined): { error: string; status: number } {
  const code = message ?? ''
  return Object.prototype.hasOwnProperty.call(ERROR_STATUS, code) ? { error: code, status: ERROR_STATUS[code] } : { error: 'server_error', status: 500 }
}

/**
 * Storage files to remove with a deleted message. URLs come from the message row, which its sender
 * wrote, so only files that can belong to that sender and message are returned:
 *   chat_images/<sender id>/...      uploaded by the website
 *   images/chat_<message id>.jpg     uploaded by the apps
 *   chat_voice/<sender id>/<conversation id>/...
 */
export function ownedMediaFiles(
  message: { id: string; sender_id: string; conversation_id: string; audio_path?: string | null },
  photoUrls: string[],
  storageBaseUrl: string,
): { bucket: string; path: string }[] {
  const files: { bucket: string; path: string }[] = []
  const prefix = `${storageBaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/`
  for (const url of photoUrls) {
    if (!url.startsWith(prefix)) continue
    let rest: string
    try {
      rest = decodeURIComponent(url.slice(prefix.length).split(/[?#]/)[0])
    } catch {
      continue
    }
    if (rest.includes('..')) continue
    if (rest.startsWith(`chat_images/${message.sender_id}/`)) {
      files.push({ bucket: 'chat_images', path: rest.slice('chat_images/'.length) })
    } else if (rest === `images/chat_${message.id}.jpg`) {
      files.push({ bucket: 'images', path: rest.slice('images/'.length) })
    }
  }
  const audio = message.audio_path
  if (audio && !audio.includes('..') && audio.startsWith(`${message.sender_id}/${message.conversation_id}/`)) {
    files.push({ bucket: 'chat_voice', path: audio })
  }
  return files
}
