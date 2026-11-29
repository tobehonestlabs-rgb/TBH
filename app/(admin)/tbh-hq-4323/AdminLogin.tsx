'use client'

import { useState } from 'react'
import { supabaseClient } from '@/lib/supabaseClient'

export default function AdminLogin() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const signIn = async () => {
    setBusy(true)
    setErr(null)
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/tbh-hq-4323/callback` },
    })
    if (error) {
      setErr(error.message)
      setBusy(false)
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0d0d0d', color: '#efefef' }}>
      <div style={{ textAlign: 'center' }}>
        <button
          onClick={signIn}
          disabled={busy}
          style={{ background: '#191919', color: '#efefef', border: '1px solid #2a2a2a', borderRadius: 12, padding: '12px 20px', fontSize: 15, cursor: 'pointer' }}
        >
          {busy ? 'Redirecting…' : 'Continue with Google'}
        </button>
        {err ? <p style={{ color: '#ff8a80', fontSize: 13 }}>{err}</p> : null}
      </div>
    </main>
  )
}
