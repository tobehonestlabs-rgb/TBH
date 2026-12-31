/** Stickers made by the users: shared limits and helpers (server + client safe, no imports). */

export const STICKER_BUCKET = 'chat_stickers'
export const STICKER_PREVIEW_TEXT = 'Sticker'
/** Side of the stored image, in pixels. */
export const STICKER_SIZE = 512
/** Upload limit, before the server re-encodes the image. */
export const STICKER_MAX_UPLOAD_BYTES = 3 * 1024 * 1024
export const MAX_STICKERS_PER_USER = 200

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function isStickerId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** The file name is the random sticker id: it must never contain the creator's account id. */
export function stickerPath(stickerId: string): string {
  return `${stickerId.toLowerCase()}.webp`
}
