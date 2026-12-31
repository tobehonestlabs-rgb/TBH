const KEY = 'tbh_after_sign_in'

/** Remember where to go once the person has signed in. Same tab only, and only a path of this site. */
export function rememberAfterSignIn(path: string) {
  try { sessionStorage.setItem(KEY, path) } catch { /* storage blocked: they land on /home */ }
}

/** The remembered path (once), or null. */
export function takeAfterSignIn(): string | null {
  try {
    const path = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return path && /^\/(?![/\\])/.test(path) ? path : null
  } catch {
    return null
  }
}
