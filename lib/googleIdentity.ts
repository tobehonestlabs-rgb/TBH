'use client'

// Google Identity Services (GIS) sign-in, finished with Supabase signInWithIdToken.
//
// Why: the redirect flow (supabase.auth.signInWithOAuth) sends people through
// https://<project>.supabase.co/auth/v1/callback, so Google's screen says
// "continue to xtbnfcxukzvvdhgkcuhz.supabase.co". Google brand verification
// can't fix that, because it requires owning every authorized domain and
// supabase.co can't be verified. With GIS the request comes from our own
// origin, so Google shows tbht.link / TBH instead.
//
// Needs NEXT_PUBLIC_GOOGLE_CLIENT_ID (the same "Web application" OAuth client
// ID that is set in Supabase > Auth > Providers > Google), and tbht.link plus
// www.tbht.link listed under that client's "Authorized JavaScript origins".
// Without it, callers fall back to the old redirect flow.

export const GOOGLE_CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '').trim()

const GIS_SRC = 'https://accounts.google.com/gsi/client'
let gisPromise: Promise<void> | null = null

declare global {
  interface Window {
    google?: any
  }
}

export function loadGoogleIdentity(timeoutMs = 5000): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'))
  if (window.google?.accounts?.id) return Promise.resolve()
  if (gisPromise) return gisPromise

  gisPromise = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('gis_timeout')), timeoutMs)
    const done = () => {
      clearTimeout(timer)
      if (window.google?.accounts?.id) resolve()
      else reject(new Error('gis_missing'))
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`)
    if (existing) {
      existing.addEventListener('load', done)
      existing.addEventListener('error', () => { clearTimeout(timer); reject(new Error('gis_error')) })
      return
    }
    const s = document.createElement('script')
    s.src = GIS_SRC
    s.async = true
    s.defer = true
    s.onload = done
    s.onerror = () => { clearTimeout(timer); reject(new Error('gis_error')) }
    document.head.appendChild(s)
  }).catch((e) => {
    gisPromise = null // allow a later retry
    throw e
  })

  return gisPromise
}

export function randomNonce(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// Google gets the SHA-256 of the nonce, Supabase gets the raw nonce and
// checks that it hashes to the value inside the ID token.
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
