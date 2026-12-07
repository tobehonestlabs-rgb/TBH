/**
 * Turns the sender's device signals into a short, stable identifier.
 *
 * The old version stored the first 32 characters of base64(userAgent|...).
 * Those characters only encode "Mozilla/5.0 (Linux; Andr", so almost every
 * Android sender got the same value. Hashing the whole string fixes that.
 */

function fnv1aHex(input: string, seed: number): string {
  let h = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** Synchronous fallback when crypto.subtle is missing (old browsers, http). */
export function fallbackFingerprintHash(input: string): string {
  return [0x811c9dc5, 0x01234567, 0x89abcdef, 0xdeadbeef].map(seed => fnv1aHex(input, seed)).join('')
}

/** Returns a 32-character hex hash of the input (SHA-256 when available). */
export async function hashFingerprint(input: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle
    if (subtle) {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(input))
      return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32)
    }
  } catch {}
  return fallbackFingerprintHash(input)
}

/** Collects the device signals used for the fingerprint (browser only). */
export function collectFingerprintSignals(): string {
  const nav = window.navigator
  return [
    nav.userAgent,
    nav.language,
    (nav.languages || []).join(','),
    `${window.screen.width}x${window.screen.height}`,
    window.devicePixelRatio ?? 1,
    new Date().getTimezoneOffset(),
    Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
    nav.hardwareConcurrency ?? 0,
    (nav as Navigator & { deviceMemory?: number }).deviceMemory ?? 0,
    nav.maxTouchPoints ?? 0,
  ].join('|')
}
