'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabaseClient } from '@/lib/supabaseClient'
import { apiFetch } from '@/lib/api'
import { useTranslation } from '@/lib/i18n'
import { rememberAfterSignIn } from '@/lib/afterSignIn'

export default function PromoPage() {
  const { t, locale } = useTranslation()
  const router = useRouter()
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [proUntil, setProUntil] = useState<string | null>(null)

  // tbht.link/promo?code=XXXX fills the field in; the person still confirms.
  useEffect(() => {
    setCode((new URLSearchParams(window.location.search).get('code') ?? '').slice(0, 40).toUpperCase())
  }, [])

  const messageFor = (status?: string) => {
    switch (status) {
      case 'invalid': return t.promoInvalid
      case 'expired': return t.promoExpired
      case 'used_up': return t.promoUsedUp
      case 'already_used': return t.promoAlreadyUsed
      case 'already_unlimited': return t.promoAlreadyUnlimited
      case 'store_subscription': return t.promoStoreSubscription
      case 'no_profile': return t.promoNoProfile
      case 'too_many_attempts': return t.promoTooManyAttempts
      default: return t.promoError
    }
  }

  const redeem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading || !code.trim()) return
    setLoading(true)
    setError(null)
    try {
      const { data: { session } } = await supabaseClient.auth.getSession()
      if (!session) {
        rememberAfterSignIn(`/promo?code=${encodeURIComponent(code.trim())}`)
        router.push('/sign-up')
        return
      }
      const res = await apiFetch('/api/promo/redeem', { method: 'POST', body: JSON.stringify({ code }) })
      const data = await res.json().catch(() => null)
      if (data?.status === 'ok') setProUntil(data.subscription_end)
      else setError(messageFor(data?.status) ?? null)
    } catch {
      setError(t.promoError ?? null)
    }
    setLoading(false)
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 text-center text-white" style={{ background: '#0D0D0D' }}>
      <div
        className="w-14 h-14 rounded-full mb-4 flex items-center justify-center text-[28px]"
        style={{ background: 'linear-gradient(135deg, #FF6B6B 0%, #FF8E3C 100%)' }}
        aria-hidden="true"
      >
        👑
      </div>

      {proUntil ? (
        <div role="status" className="w-full max-w-sm">
          <h1 className="font-black text-[26px] tracking-tight">{t.promoSuccessTitle}</h1>
          <p className="text-white/60 text-[15px] mt-2 mb-8">
            {(t.promoSuccessUntil ?? '').replace('{date}', new Date(proUntil).toLocaleDateString(locale, { dateStyle: 'long' }))}
          </p>
          <button
            onClick={() => { window.location.href = '/home' }}
            className="w-full py-[17px] rounded-full bg-white text-black font-extrabold text-[17px] active:scale-95 transition-transform"
          >
            {t.promoGoHome}
          </button>
        </div>
      ) : (
        <form onSubmit={redeem} className="w-full max-w-sm">
          <h1 className="font-black text-[26px] tracking-tight">{t.promoTitle}</h1>
          <p className="text-white/60 text-[15px] mt-2 mb-6">{t.promoSubtitle}</p>
          <input
            value={code}
            onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(null) }}
            aria-label={t.promoTitle}
            aria-invalid={!!error}
            placeholder={t.promoPlaceholder}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            className="w-full py-4 px-5 rounded-[18px] text-center text-[18px] font-bold tracking-wider text-white placeholder:text-white/30 outline-none border border-white/10 focus:border-white/40"
            style={{ background: 'rgba(255,255,255,0.06)' }}
          />
          <p role="alert" className="text-[#FF6B6B] text-[14px] min-h-[21px] mt-3 mb-3">{error}</p>
          <button
            type="submit"
            disabled={loading || !code.trim()}
            className="w-full py-[17px] rounded-full font-extrabold text-[17px] active:scale-95 transition-all disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #FF6B6B 0%, #FF8E3C 100%)' }}
          >
            {loading ? '…' : t.promoApply}
          </button>
          <button type="button" onClick={() => router.push('/')} className="w-full py-4 text-white/40 text-[14px] font-semibold">
            {t.notNow}
          </button>
        </form>
      )}
    </main>
  )
}
