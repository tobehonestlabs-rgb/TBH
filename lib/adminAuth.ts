import { createHmac, timingSafeEqual } from 'crypto'
import { cookies } from 'next/headers'

// Server-only. Never import this from a 'use client' file.
//
// The dashboard has its own login, separate from TBH accounts (no Google, no Supabase auth).
// Env vars (set in Vercel, never prefixed with NEXT_PUBLIC_):
//   ADMIN_EMAILS          comma-separated allowlist of emails that may log in
//   ADMIN_PASSWORD        the dashboard password (use a long random one)
//   ADMIN_SESSION_SECRET  random string (32+ chars) used to sign the session cookie
// If any is missing, nobody can log in (fails closed).

export const ADMIN_BASE = '/tbh-hq-4323'
export const ADMIN_COOKIE = 'tbh_hq_session'
const SESSION_DAYS = 7

function secret() {
  const s = process.env.ADMIN_SESSION_SECRET ?? ''
  return s.length >= 32 ? s : null
}

function sign(payload: string, key: string) {
  return createHmac('sha256', key).update(payload).digest('base64url')
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  // compare fixed-length digests so length differences don't leak through timing
  const ah = createHmac('sha256', 'cmp').update(ab).digest()
  const bh = createHmac('sha256', 'cmp').update(bb).digest()
  return timingSafeEqual(ah, bh) && ab.length === bb.length
}

export function checkCredentials(email: string, password: string): boolean {
  const allow = (process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  const expected = process.env.ADMIN_PASSWORD ?? ''
  if (!allow.length || expected.length < 12 || !secret()) return false
  const emailOk = allow.includes(email.trim().toLowerCase())
  const passOk = safeEqual(password, expected)
  return emailOk && passOk
}

export function createSessionValue(email: string): { value: string; maxAge: number } {
  const key = secret()
  if (!key) throw new Error('ADMIN_SESSION_SECRET missing')
  const exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  const payload = `${Buffer.from(email.trim().toLowerCase()).toString('base64url')}.${exp}`
  return { value: `${payload}.${sign(payload, key)}`, maxAge: SESSION_DAYS * 24 * 60 * 60 }
}

// Returns the admin email if the session cookie is valid, otherwise null.
export function getAdminSession(): { email: string } | null {
  const key = secret()
  const raw = cookies().get(ADMIN_COOKIE)?.value
  if (!key || !raw) return null
  const parts = raw.split('.')
  if (parts.length !== 3) return null
  const [emailB64, expStr, sig] = parts
  if (!safeEqual(sig, sign(`${emailB64}.${expStr}`, key))) return null
  if (!(Number(expStr) > Date.now())) return null
  const email = Buffer.from(emailB64, 'base64url').toString()
  // still on the allowlist? (removing an email from ADMIN_EMAILS logs it out)
  const allow = (process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase())
  if (!allow.includes(email)) return null
  return { email }
}
