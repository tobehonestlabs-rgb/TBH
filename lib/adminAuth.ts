import { createHmac, scryptSync, timingSafeEqual } from 'crypto'
import { cookies } from 'next/headers'

// Server-only. Never import this from a 'use client' file.
//
// The dashboard has its own login, separate from TBH accounts (no Google, no Supabase auth).
// For now the login is hardcoded below: the admin email and a salted scrypt hash of the
// password (the password itself is not stored in the code).
// Optional env vars override the hardcoded values later (never prefix them with NEXT_PUBLIC_):
//   ADMIN_EMAILS          comma-separated allowlist of emails that may log in
//   ADMIN_PASSWORD        plain dashboard password (replaces the hardcoded hash)
//   ADMIN_SESSION_SECRET  random string (32+ chars) used to sign the session cookie.
//                         If unset, a key derived from SUPABASE_SERVICE_ROLE_KEY is used.

export const ADMIN_BASE = '/tbh-hq-4323'
export const ADMIN_COOKIE = 'tbh_hq_session'
const SESSION_DAYS = 7

const HARDCODED_ADMIN_EMAILS = ['tchincalvin@gmail.com']
// format: <salt hex>:<scrypt(password, salt, 32) hex>
const HARDCODED_PASSWORD_HASH =
  '51abedf4babbf9e9205aee54d7646d0d:3f3e5730173e82a87cefdd09d03db203037b0f45b4a16d8d0a2d8efc404dda01'

function adminEmails(): string[] {
  // The hardcoded email always works; ADMIN_EMAILS (if set) adds more.
  const fromEnv = (process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  return [...HARDCODED_ADMIN_EMAILS, ...fromEnv]
}

function passwordMatches(password: string): boolean {
  // The hardcoded password always works; ADMIN_PASSWORD (if set) is accepted too.
  const [salt, hash] = HARDCODED_PASSWORD_HASH.split(':')
  const got = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 })
  if (timingSafeEqual(got, Buffer.from(hash, 'hex'))) return true
  const envPassword = (process.env.ADMIN_PASSWORD ?? '').trim()
  return envPassword.length >= 12 && safeEqual(password, envPassword)
}

function secret() {
  const s = process.env.ADMIN_SESSION_SECRET ?? ''
  if (s.length >= 32) return s
  // Fallback: derive a dedicated key from the service role key, which is already a server-only secret.
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  return service ? createHmac('sha256', service).update('tbh-hq-session-v1').digest('hex') : null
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

export type LoginResult = 'ok' | 'bad_credentials' | 'no_secret'

export function checkCredentials(email: string, password: string): LoginResult {
  const emailOk = adminEmails().includes(email.trim().toLowerCase())
  // phones sometimes add a trailing space or capitalize the first letter
  const pw = password.trim()
  const passOk = passwordMatches(pw) || passwordMatches(pw.charAt(0).toLowerCase() + pw.slice(1))
  if (!emailOk || !passOk) return 'bad_credentials'
  if (!secret()) return 'no_secret'
  return 'ok'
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
  if (!adminEmails().includes(email)) return null
  return { email }
}
