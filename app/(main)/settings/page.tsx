'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabaseClient } from '@/lib/supabaseClient'
import { useTranslation } from '@/lib/i18n'
import { apiFetch } from '@/lib/api'
import { getSafetyText } from '@/lib/safetyText'

export default function SettingsPage() {
  const router = useRouter()
  const { t, locale } = useTranslation()
  const safety = getSafetyText(locale)
  const [username, setUsername] = useState('')
  const [pfp, setPfp] = useState<string | null>(null)
  const [slug, setSlug] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loggingOut, setLoggingOut] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)

  useEffect(() => {
    const load = async () => {
      const { data: { session } } = await supabaseClient.auth.getSession()
      if (!session) { router.push('/'); return }

      const { data } = await supabaseClient
        .from('users_table')
        .select('username, pfp, slug')
        .eq('user_id', session.user.id)
        .maybeSingle()

      if (data) {
        setUsername(data.username ?? '')
        setPfp(data.pfp ?? null)
        setSlug(data.slug ?? null)
      }
      setLoading(false)
    }
    load()
  }, [router])

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await supabaseClient.auth.signOut()
      router.push('/')
    } catch {
      setLoggingOut(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (deleting || !window.confirm(safety.deleteAccountConfirm)) return
    setDeleting(true)
    setDeleteFailed(false)
    try {
      const res = await apiFetch('/api/user/delete', { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`)
    } catch (err) {
      console.error('Delete account error:', err)
      setDeleteFailed(true)
      setDeleting(false)
      return
    }
    // The account no longer exists on the server, so only this browser's session is left to clear.
    await supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {})
    window.location.replace('/')
  }

  const font = "-apple-system, 'SF Pro Display', BlinkMacSystemFont, sans-serif"

  return (
    <main
      className="h-full bg-[#F5F5F7] flex flex-col overflow-y-auto"
      style={{ fontFamily: font }}
    >
      {/* ── Top bar ── */}
      <div
        className="sticky top-0 z-10 flex items-center px-5 pt-14 pb-3"
        style={{ background: 'rgba(245,245,247,0.85)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}
      >
        <button
          onClick={() => router.back()}
          className="w-10 h-10 rounded-full bg-white flex items-center justify-center active:scale-90 transition-transform mr-3"
          style={{ boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}
        >
          <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
            <path d="M15 18l-6-6 6-6" stroke="#0D0D0D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <h1 className="text-[22px] font-extrabold text-[#0D0D0D] tracking-tight">{t.settings || 'Paramètres'}</h1>
      </div>

      <div className="flex flex-col px-5 gap-7 pb-16 pt-2">

        {/* ── Hero profile card ── */}
        <div className="rounded-[24px] overflow-hidden relative" style={{ background: 'linear-gradient(135deg, #0D0D0D 0%, #1A1A1A 60%, #2A1A1F 100%)' }}>
          <div
            className="absolute -top-20 -right-20 w-48 h-48 rounded-full pointer-events-none"
            style={{ background: 'radial-gradient(circle, rgba(255,107,107,0.18), transparent 70%)' }}
          />
          <div className="relative p-5 flex items-center gap-4">
            {loading ? (
              <div className="w-16 h-16 rounded-full bg-white/10 animate-pulse" />
            ) : (
              <div
                className="w-16 h-16 rounded-full overflow-hidden flex-shrink-0"
                style={{
                  border: '2.5px solid transparent',
                  background: 'linear-gradient(#1A1A1A,#1A1A1A) padding-box, linear-gradient(135deg, #FF6B6B, #FFE66D, #4D96FF) border-box',
                }}
              >
                {pfp
                  ? <img src={pfp} alt="" className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-white/60 text-2xl font-bold">
                      {username[0]?.toUpperCase() ?? '?'}
                    </div>
                }
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[18px] font-bold text-white truncate">@{username || '...'}</p>
              {slug && (
                <p className="text-[12px] text-white/40 truncate mt-0.5">tbht.link/send/{slug}</p>
              )}
            </div>
            <button
              onClick={() => router.push('/edit')}
              className="px-4 py-2 rounded-full bg-white text-[#0D0D0D] text-[13px] font-bold active:scale-95 transition-transform flex-shrink-0"
            >
              {t.edit || 'Modifier'}
            </button>
          </div>
        </div>

        {/* ── Account section ── */}
        <Section label={t.account || 'Compte'}>
          <SettingsRow
            icon={
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
                <path d="M12 20h9" stroke="#0D0D0D" strokeWidth="2" strokeLinecap="round"/>
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" stroke="#0D0D0D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            }
            label={t.editProfile || 'Modifier le profil'}
            sublabel={t.changeUsernameAndPhoto || 'Changer ton pseudo et ta photo'}
            onClick={() => router.push('/edit')}
          />
        </Section>

        {/* ── Resources section ── */}
        <Section label={t.resources || 'Ressources'}>
          <SettingsRow
            icon={
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="10" stroke="#0D0D0D" strokeWidth="2"/>
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" stroke="#0D0D0D" strokeWidth="2" strokeLinecap="round"/>
                <line x1="12" y1="17" x2="12.01" y2="17" stroke="#0D0D0D" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            }
            label={t.howToShare || 'Comment partager'}
            sublabel={t.learnHowToPost || 'Apprends à publier ton lien'}
            onClick={() => router.push('/guide')}
            divider
          />
          <SettingsRow
            icon={
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
                <path d="M12 14c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3z" stroke="#0D0D0D" strokeWidth="2"/>
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" stroke="#0D0D0D" strokeWidth="2"/>
              </svg>
            }
            label="About TBH Studio"
            sublabel="Découvrez notre équipe et notre vision"
            onClick={() => router.push('/about')}
            divider
          />
          <SettingsRow
            icon={<img src="/assets/social_media_icons/X.svg" className="w-[18px] h-[18px] object-contain" alt="" />}
            label={t.followUsOnX || 'Suivez-nous sur X'}
            sublabel="@tbh_studio"
            onClick={() => window.open('https://x.com/tbh_studio', '_blank')}
            external
          />
        </Section>

        {/* ── Danger section ── */}
        <Section>
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-4 px-4 py-3.5 active:bg-[#FFF5F5] transition-colors text-left disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-[10px] bg-[#FFF0F0] flex items-center justify-center flex-shrink-0">
              {loggingOut ? (
                <div className="w-4 h-4 border-2 border-[#FF3B30] border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  <polyline points="16 17 21 12 16 7" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  <line x1="21" y1="12" x2="9" y2="12" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </div>
            <span className="text-[15px] font-semibold text-[#FF3B30]">
              {loggingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </span>
          </button>
          <div className="h-[1px] bg-[#F0F0F0] mx-4" />
          <button
            onClick={handleDeleteAccount}
            disabled={deleting || loading}
            className="w-full flex items-center gap-4 px-4 py-3.5 active:bg-[#FFF5F5] transition-colors text-left disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-[10px] bg-[#FFF0F0] flex items-center justify-center flex-shrink-0">
              {deleting ? (
                <div className="w-4 h-4 border-2 border-[#FF3B30] border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
                  <path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </div>
            <span className="text-[15px] font-semibold text-[#FF3B30]">
              {deleting ? safety.deletingAccount : safety.deleteAccount}
            </span>
          </button>
          {deleteFailed && (
            <p role="alert" className="px-4 pb-3.5 text-[13px] text-[#FF3B30]">
              {safety.deleteAccountFailed}{' '}
              <a href="mailto:tobehonestlabs@gmail.com" className="underline">tobehonestlabs@gmail.com</a>
            </p>
          )}
        </Section>

        <p className="text-center text-[11px] text-[#BBB] tracking-wide">TBH · v1.0.0 made with ❤️</p>
      </div>
    </main>
  )
}

function Section({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div>
      {label && (
        <p className="text-[11px] font-semibold text-[#888] uppercase tracking-wider px-1 mb-2">{label}</p>
      )}
      <div className="bg-white rounded-[18px] overflow-hidden" style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}>
        {children}
      </div>
    </div>
  )
}

function SettingsRow({
  icon, label, sublabel, onClick, divider = false, external = false,
}: {
  icon: React.ReactNode
  label: string
  sublabel?: string
  onClick: () => void
  divider?: boolean
  external?: boolean
}) {
  return (
    <>
      <button
        onClick={onClick}
        className="w-full flex items-center gap-4 px-4 py-3.5 active:bg-[#F5F5F7] transition-colors text-left"
      >
        <div className="w-9 h-9 rounded-[10px] bg-[#F5F5F7] flex items-center justify-center flex-shrink-0">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-semibold text-[#0D0D0D] leading-tight">{label}</p>
          {sublabel && <p className="text-[12px] text-[#888] mt-0.5">{sublabel}</p>}
        </div>
        {external ? (
          <svg width="14" height="14" fill="none" viewBox="0 0 24 24">
            <path d="M7 17L17 7M17 7H8M17 7v9" stroke="#CCC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        ) : (
          <svg width="14" height="14" fill="none" viewBox="0 0 24 24">
            <path d="M9 18l6-6-6-6" stroke="#CCC" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        )}
      </button>
      {divider && <div className="h-[1px] bg-[#F0F0F0] mx-4" />}
    </>
  )
}
