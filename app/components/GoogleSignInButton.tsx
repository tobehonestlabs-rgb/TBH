'use client'

import { ReactNode, useEffect, useRef, useState } from 'react'
import { supabaseClient } from '@/lib/supabaseClient'
import { GOOGLE_CLIENT_ID, loadGoogleIdentity, randomNonce, sha256Hex } from '@/lib/googleIdentity'
import InAppBrowserBanner, { detectInAppBrowser } from './InAppBrowserBanner'

type Props = {
  // Called once Supabase has a session from the Google ID token.
  onSignedIn: () => void | Promise<void>
  onError?: (message: string) => void
  // Old redirect-flow button. Rendered when GIS can't be used (no client ID,
  // script blocked, slow network) so sign-in never disappears.
  fallback: (onClick: () => void) => ReactNode
  // The redirect flow to run from the fallback button.
  onFallbackClick: () => void
  locale?: string
  theme?: 'filled_black' | 'outline' | 'filled_blue'
}

/**
 * "Continue with Google" that shows TBH / tbht.link on Google's screen instead of
 * the Supabase project address. Uses Google's own button (required by Google
 * Identity Services) and falls back to the existing redirect button.
 * Inside Instagram / Facebook / WhatsApp, where Google refuses to sign in,
 * tapping it explains how to open the page in the real browser instead.
 */
export default function GoogleSignInButton({
  onSignedIn, onError, fallback, onFallbackClick, locale, theme = 'filled_black',
}: Props) {
  const [mode, setMode] = useState<'loading' | 'gis' | 'fallback'>('loading')
  const [inApp, setInApp] = useState(false)
  const [showInAppHelp, setShowInAppHelp] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onSignedIn, onError })
  callbacks.current = { onSignedIn, onError }

  useEffect(() => {
    if (detectInAppBrowser()) {
      setInApp(true)
      setMode('fallback')
      return
    }
    if (!GOOGLE_CLIENT_ID) {
      setMode('fallback')
      return
    }

    let cancelled = false
    ;(async () => {
      try {
        await loadGoogleIdentity()
        if (cancelled) return
        const nonce = randomNonce()
        const hashedNonce = await sha256Hex(nonce)
        const google = window.google

        google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          ux_mode: 'popup',
          itp_support: true,
          use_fedcm_for_button: true,
          callback: async (resp: { credential?: string }) => {
            if (!resp?.credential) {
              callbacks.current.onError?.('google_no_credential')
              return
            }
            const { error } = await supabaseClient.auth.signInWithIdToken({
              provider: 'google',
              token: resp.credential,
              nonce,
            })
            if (error) {
              console.error('[google-signin] signInWithIdToken failed:', error.message)
              callbacks.current.onError?.(error.message)
              return
            }
            await callbacks.current.onSignedIn()
          },
        })

        if (!btnRef.current) return
        const width = Math.min(400, Math.max(200, Math.round(boxRef.current?.offsetWidth || 320)))
        google.accounts.id.renderButton(btnRef.current, {
          type: 'standard',
          theme,
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          logo_alignment: 'center',
          width,
          locale: locale || undefined,
        })
        if (!cancelled) setMode('gis')
      } catch (e) {
        console.warn('[google-signin] GIS unavailable, using redirect flow:', e)
        if (!cancelled) setMode('fallback')
      }
    })()

    return () => { cancelled = true }
  }, [locale, theme])

  const handleFallback = () => {
    if (inApp) {
      setShowInAppHelp(true)
      return
    }
    onFallbackClick()
  }

  return (
    <div ref={boxRef} style={{ width: '100%' }}>
      {/* GIS renders into this div; hidden until it is ready. */}
      <div
        ref={btnRef}
        style={{
          display: mode === 'gis' ? 'flex' : 'none',
          justifyContent: 'center',
          minHeight: mode === 'gis' ? '44px' : 0,
        }}
      />
      {mode !== 'gis' && fallback(handleFallback)}
      {showInAppHelp && <InAppBrowserBanner onClose={() => setShowInAppHelp(false)} />}
    </div>
  )
}
