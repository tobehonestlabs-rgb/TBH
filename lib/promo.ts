/** What a person may type: letters, digits, "-" and "_". Spaces and case don't matter. */
export function normalizePromoCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.replace(/\s/g, '').toUpperCase()
  return /^[A-Z0-9_-]{4,40}$/.test(code) ? code : null
}

// No 0/O, 1/I/L: these codes get read aloud and copied by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const RANDOM_LENGTH = 10

/** `random(max)` returns an integer in [0, max). The server passes crypto.randomInt. */
export function generatePromoCode(random: (max: number) => number, prefix = ''): string {
  let tail = ''
  for (let i = 0; i < RANDOM_LENGTH; i++) tail += ALPHABET[random(ALPHABET.length)]
  return prefix ? `${prefix}-${tail}` : tail
}

export type NewPromoCodes = {
  code: string | null
  quantity: number
  days: number
  maxUses: number | null
  expiresAt: string | null
}

function wholeNumber(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null
  const n = Number(value)
  return n >= min && n <= max ? n : null
}

/** Reads the dashboard form. Returns a message for the admin when something is wrong. */
export function parseNewPromoCodes(
  field: (name: string) => string,
  now = Date.now(),
): NewPromoCodes | { error: string } {
  const rawCode = field('code').trim()
  const quantity = wholeNumber(field('quantity').trim() || '1', 1, 500)
  if (quantity === null) return { error: 'Quantity must be between 1 and 500.' }

  const code = rawCode ? normalizePromoCode(rawCode) : null
  if (rawCode && !code) return { error: 'A code is 4 to 40 letters, digits, "-" or "_".' }
  if (code && quantity > 1 && code.length > 40 - RANDOM_LENGTH - 1) {
    return { error: 'This prefix is too long for a batch (29 characters at most).' }
  }

  const days = wholeNumber(field('days').trim(), 1, 3650)
  if (days === null) return { error: 'Days of Pro must be between 1 and 3650.' }

  const rawMax = field('max_uses').trim()
  const maxUses = rawMax ? wholeNumber(rawMax, 1, 1_000_000) : null
  if (rawMax && maxUses === null) return { error: 'Maximum uses must be a whole number above 0.' }

  const rawDate = field('expires_on').trim()
  let expiresAt: string | null = null
  if (rawDate) {
    // Valid until the end of that day (UTC).
    const end = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? Date.parse(`${rawDate}T23:59:59Z`) : NaN
    if (Number.isNaN(end) || end <= now) return { error: 'The end date must be today or later.' }
    expiresAt = new Date(end).toISOString()
  }
  return { code, quantity, days, maxUses, expiresAt }
}
