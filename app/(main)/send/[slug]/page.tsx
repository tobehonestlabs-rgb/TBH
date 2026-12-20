'use client'

import { FormEvent, useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { supabaseClient } from '@/lib/supabaseClient'
import GoogleSignInButton from '@/app/components/GoogleSignInButton'
import ImageEditor from '@/app/components/ImageEditor'
import { getStoredLocale, getT, useTranslation, type T } from '@/lib/i18n'
import { collectFingerprintSignals, hashFingerprint } from '@/lib/deviceFingerprint'

const SUGGESTIONS_MAP: Record<string, string[]> = {
  fr: [
    "Tu mérites un bisou 😘",
    "Je t'aime vraiment bien",
    "Tu es quelqu'un de spécial pour moi",
    "J'adore ta façon de parler",
    "Tu illumines ma journée juste en existant ✨",
    "Impossible de te sortir de ma tête",
    "Tu es tellement plus beau/belle que tu ne le penses 🌹",
    "J'aimerais pouvoir te le dire en vrai",
    "Tu n'imagines pas à quel point tu comptes pour moi 💫",
    "Je pourrais te parler pendant des heures",
  ],
  es: [
    "Te mereces un beso 😘",
    "Me gustas de verdad",
    "Eres alguien especial para mí",
    "Me encanta tu forma de hablar",
    "Haces que mi día sea mejor solo por existir ✨",
    "No puedo sacarte de mi cabeza",
    "Eres mucho más increíble de lo que crees 🌹",
    "Ojalá pudiera decírtelo en persona",
    "No te imaginas lo mucho que importas para mí 💫",
    "Podría hablar contigo durante horas",
  ],
  pt: [
    "Você merece um beijo 😘",
    "Eu gosto muito de você",
    "Você é alguém muito especial para mim",
    "Adoro o jeito que você fala",
    "Você melhora o meu dia só por existir ✨",
    "Não consigo tirar você da minha cabeça",
    "Você é muito mais incrível do que pensa 🌹",
    "Queria poder te dizer isso pessoalmente",
    "Você não tem ideia do quanto importa para mim 💫",
    "Poderia conversar com você por horas",
  ],
  de: [
    "Du verdienst einen Kuss 😘",
    "Ich mag dich wirklich sehr",
    "Du bist etwas ganz Besonderes für mich",
    "Ich liebe die Art, wie du sprichst",
    "Du machst meinen Tag besser, einfach indem du da bist ✨",
    "Ich kriege dich nicht mehr aus dem Kopf",
    "Du bist so viel schöner als du denkst 🌹",
    "Ich wünschte, ich könnte dir das persönlich sagen",
    "Du hast keine Ahnung, wie viel du mir bedeutest 💫",
    "Ich könnte stundenlang mit dir reden",
  ],
  it: [
    "Ti meriti un bacio 😘",
    "Mi piaci davvero tanto",
    "Sei una persona speciale per me",
    "Adoro il modo in cui parli",
    "Rendi la mia giornata migliore solo esistendo ✨",
    "Non riesco a toglierti dalla testa",
    "Sei molto più bello/a di quanto pensi 🌹",
    "Vorrei potertelo dire di persona",
    "Non hai idea di quanto vali per me 💫",
    "Potrei parlare con te per ore",
  ],
  en: [
    "You deserve a kiss 😘",
    "I really like you",
    "You're someone special, you know",
    "I love the way you speak",
    "You make my day better just by existing ✨",
    "There's something about you I can't get out of my head",
    "You're way more beautiful than you think 🌹",
    "I wish I could tell you this in person",
    "You have no idea how much you mean to me 💫",
    "I could talk to you forever and never get tired",
  ],
  id: [
    "Kamu pantas dapat ciuman 😘",
    "Aku beneran suka sama kamu",
    "Kamu orang yang spesial buatku",
    "Aku suka cara kamu ngomong",
    "Hariku jadi lebih baik cuma karena ada kamu ✨",
    "Aku nggak bisa berhenti mikirin kamu",
    "Kamu jauh lebih cakep dari yang kamu kira 🌹",
    "Andai aku bisa bilang ini langsung ke kamu",
    "Kamu nggak tahu seberapa berartinya kamu buatku 💫",
    "Aku bisa ngobrol sama kamu berjam-jam",
  ],
}

const GLOBAL_STYLES = `
  .ios-arc {
    width: 20px; height: 20px; border-radius: 50%;
    border: 2.5px solid rgba(255,255,255,0.3);
    border-top: 2.5px solid #FFF;
    animation: ios-spin 0.75s linear infinite;
    flex-shrink: 0;
  }
  @keyframes ios-spin {
    to { transform: rotate(360deg); }
  }
  @keyframes send-shimmer {
    0%   { background-position: -200% center; }
    100% { background-position: 200% center; }
  }
  .send-btn-loading {
    background: linear-gradient(90deg, #1a1a1a 0%, #2a2a2a 40%, #1a1a1a 60%, #111 100%) !important;
    background-size: 200% auto !important;
    animation: send-shimmer 1.4s linear infinite !important;
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(30px); }
    to   { opacity: 1; transform: translateY(0);    }
  }
  @keyframes rotationDance {
    0%, 100% { transform: translateY(0) rotate(0deg) scale(1); }
    5%       { transform: translateY(-4px) rotate(-6deg) scale(1.04); }
    10%      { transform: translateY(-6px) rotate(6deg) scale(1.04); }
    15%      { transform: translateY(-4px) rotate(-5deg) scale(1.03); }
    20%      { transform: translateY(-2px) rotate(5deg) scale(1.03); }
    25%      { transform: translateY(0) rotate(-2deg) scale(1.01); }
    30%      { transform: translateY(0) rotate(0deg) scale(1); }
  }
  .rotation-dance {
    animation: rotationDance 2.6s ease-in-out infinite;
    transform-origin: center center;
    will-change: transform;
  }
  .rotation-dance:active {
    animation: none;
    transform: scale(0.96) !important;
  }
  @keyframes countpop {
    0%   { transform: scale(1);    opacity: 1; }
    30%  { transform: scale(1.18); opacity: 0; }
    31%  { transform: scale(0.85); opacity: 0; }
    60%  { transform: scale(1.08); opacity: 1; }
    100% { transform: scale(1);    opacity: 1; }
  }
  .countpop  { animation: countpop 0.5s ease forwards; }

  /* ── "Start a conversation" button: rotating light border + soft glow ── */
  @property --cta-angle { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
  @keyframes cta-spin  { to { --cta-angle: 360deg; } }
  @keyframes cta-glow  {
    0%, 100% { box-shadow: 0 0 0 0 rgba(255,255,255,0.0), 0 8px 24px rgba(0,0,0,0.4); }
    50%      { box-shadow: 0 0 22px 2px rgba(255,255,255,0.16), 0 8px 24px rgba(0,0,0,0.4); }
  }
  @keyframes cta-wiggle {
    0%, 70%, 100% { transform: rotate(0deg) scale(1); }
    76% { transform: rotate(-14deg) scale(1.15); }
    82% { transform: rotate(12deg) scale(1.15); }
    88% { transform: rotate(-6deg) scale(1.05); }
  }
  @keyframes cta-dot {
    0%   { box-shadow: 0 0 0 0 rgba(52,211,153,0.7); }
    70%  { box-shadow: 0 0 0 7px rgba(52,211,153,0); }
    100% { box-shadow: 0 0 0 0 rgba(52,211,153,0); }
  }
  .chat-cta {
    position: relative; width: 100%; padding: 1.5px; border: none; border-radius: 99px;
    background: rgba(255,255,255,0.18); color: #FFF;
    transition: transform 0.12s ease;
  }
  .chat-cta-live {
    background: conic-gradient(from var(--cta-angle), rgba(255,255,255,0.12) 0deg, rgba(255,255,255,0.95) 60deg, rgba(255,255,255,0.12) 130deg, rgba(255,255,255,0.12) 360deg);
    animation: cta-spin 3.2s linear infinite, cta-glow 2.6s ease-in-out infinite;
  }
  .chat-cta:active { transform: scale(0.96); }
  .chat-cta-inner {
    display: flex; align-items: center; justify-content: center; gap: 8px;
    padding: 15px 20px; border-radius: 99px;
    background: #111113; font-size: 15px; font-weight: 800;
  }
  .chat-cta-icon { display: inline-block; font-size: 17px; animation: cta-wiggle 2.8s ease-in-out infinite; }
  .chat-cta-dot  { width: 7px; height: 7px; border-radius: 50%; background: #34D399; animation: cta-dot 1.8s ease-out infinite; }

  /* ── After-send: "Get your own chat sessions" card ── */
  @keyframes glass-float {
    0%, 100% { transform: translate(-50%, -50%) rotate(-8deg) scale(1); }
    50%      { transform: translate(-50%, -54%) rotate(-5deg) scale(1.04); }
  }
  @keyframes store-sheen {
    0%, 55% { transform: translateX(-120%) skewX(-20deg); }
    100%    { transform: translateX(220%) skewX(-20deg); }
  }
  @keyframes store-breathe {
    0%, 100% { transform: scale(1); }
    50%      { transform: scale(1.035); }
  }
  .own-card {
    position: relative; overflow: hidden; width: 100%; max-width: 360px;
    border-radius: 32px; padding: 30px 22px 22px;
    background:
      linear-gradient(180deg, rgba(13,13,15,0) 0%, rgba(13,13,15,0) 38%, rgba(13,13,15,0.92) 62%),
      radial-gradient(120% 90% at 50% 0%, rgba(255,255,255,0.12) 0%, rgba(18,18,20,0.92) 60%);
    border: 1px solid rgba(255,255,255,0.10);
    box-shadow: 0 40px 80px rgba(0,0,0,0.6);
    display: flex; flex-direction: column; align-items: center; gap: 14px;
    animation: fadeUp 0.5s ease;
  }
  .own-card-logo {
    position: absolute; left: 50%; top: 19%; width: 84%; max-width: none; opacity: 0.7;
    pointer-events: none; user-select: none;
    transform: translate(-50%, -50%) rotate(-8deg);
    filter: drop-shadow(0 20px 40px rgba(255,255,255,0.08));
    animation: glass-float 6s ease-in-out infinite;
  }
  .store-btn {
    position: relative; overflow: hidden; width: 100%; padding: 18px; border: none; border-radius: 99px;
    background: #FFFFFF; color: #000; font-size: 15px; font-weight: 800; text-decoration: none;
    text-align: center; line-height: 1.2;
    display: flex; align-items: center; justify-content: center; gap: 10px;
    box-shadow: 0 10px 34px rgba(255,255,255,0.28);
    animation: store-breathe 2.4s ease-in-out infinite;
  }
  .store-btn::after {
    content: ''; position: absolute; top: 0; left: 0; width: 40%; height: 100%;
    background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(0,0,0,0.10) 50%, rgba(255,255,255,0) 100%);
    animation: store-sheen 2.8s ease-in-out infinite;
  }
  .store-btn:active { animation: none; transform: scale(0.96); }
  @media (prefers-reduced-motion: reduce) {
    .chat-cta-live, .chat-cta-icon, .chat-cta-dot, .own-card-logo, .store-btn, .store-btn::after, .rotation-dance { animation: none !important; }
  }
  textarea::placeholder { color: rgba(255,255,255,0.2); }
  * { -webkit-tap-highlight-color: transparent; }
`

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.tbhonest.app'

// Copy for the after-send "get the app" card (English is the fallback for other languages).
const OWN_CHATS_COPY: Record<string, { title: string; subtitle: string; cta: string; sendAnother: string }> = {
  en: { title: 'Want your own anonymous chats?', subtitle: 'Get your link, receive messages and chat live with the people who write to you.', cta: 'Get your own chat sessions', sendAnother: 'Send another message' },
  fr: { title: 'Tu veux tes propres discussions anonymes ?', subtitle: 'Crée ton lien, reçois des messages et discute en direct avec ceux qui t’écrivent.', cta: 'Obtenir mes propres discussions', sendAnother: 'Envoyer un autre message' },
  es: { title: '¿Quieres tus propios chats anónimos?', subtitle: 'Consigue tu enlace, recibe mensajes y chatea en directo con quien te escribe.', cta: 'Obtén tus propios chats', sendAnother: 'Enviar otro mensaje' },
  pt: { title: 'Quer suas próprias conversas anônimas?', subtitle: 'Pegue seu link, receba mensagens e converse ao vivo com quem te escreve.', cta: 'Ter minhas próprias conversas', sendAnother: 'Enviar outra mensagem' },
  de: { title: 'Willst du eigene anonyme Chats?', subtitle: 'Hol dir deinen Link, bekomme Nachrichten und chatte live mit denen, die dir schreiben.', cta: 'Eigene Chats holen', sendAnother: 'Noch eine Nachricht senden' },
  id: { title: 'Mau punya chat anonim sendiri?', subtitle: 'Buat link-mu, terima pesan, dan ngobrol langsung dengan orang yang menulis untukmu.', cta: 'Buat chat anonimku sendiri', sendAnother: 'Kirim pesan lagi' },
  it: { title: 'Vuoi le tue chat anonime?', subtitle: 'Prendi il tuo link, ricevi messaggi e chatta dal vivo con chi ti scrive.', cta: 'Ottieni le tue chat', sendAnother: 'Invia un altro messaggio' },
}

type RecipientProfile = {
  user_id?: string
  username: string
  pfp: string | null
}

export default function SendMessagePage() {
  const { slug } = useParams<{ slug: string }>()
  const router = useRouter()

  const { t, locale } = useTranslation()
  // Inline copy that is not in lib/i18n.ts yet: French, Indonesian, else English
  const tr3 = (fr: string, idn: string, en: string) => (locale === 'fr' ? fr : locale === 'id' ? idn : en)
  const suggestions = SUGGESTIONS_MAP[locale] || SUGGESTIONS_MAP.en

  // Recover from OAuth redirects that land on send page
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const search = window.location.search
      const hash = window.location.hash
      if (search.includes('code=') || hash.includes('access_token=')) {
        window.location.href = `/auth/callback${search}${hash}`
      }
    }
  }, [])
  const [recipient, setRecipient] = useState<RecipientProfile | null>(null)
  const [currentUser, setCurrentUser] = useState<any>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isStartingChat, setIsStartingChat] = useState(false)
  const [showSignInSheet, setShowSignInSheet] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [suggIndex, setSuggIndex] = useState(0)
  const [suggVisible, setSuggVisible] = useState(true)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [showEditor, setShowEditor] = useState(false)
  const [editorSrc, setEditorSrc] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [liveCount, setLiveCount] = useState(() => Math.floor(Math.random() * 3000) + 4000)
  const [countAnimKey, setCountAnimKey] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const editedBlobRef = useRef<Blob | null>(null)
  const ipRef          = useRef<string | null>(null)
  const countryRef     = useRef<string | null>(null)
  const cityRef        = useRef<string | null>(null)
  const regionRef      = useRef<string | null>(null)
  const latRef         = useRef<string | null>(null)
  const lonRef         = useRef<string | null>(null)
  const browserRef     = useRef<string | null>(null)
  const fingerprintRef = useRef<string | null>(null)
  const phoneTypeRef   = useRef<string | null>(null)

  const themeGradient = 'linear-gradient(180deg, #000000 0%, #09090B 50%, #0D0D0D 100%)'
  const accentColor = '#FFFFFF'
  const font = "-apple-system, 'SF Pro Display', BlinkMacSystemFont, sans-serif"

  const btnPress   = (e: React.MouseEvent<HTMLButtonElement> | React.TouchEvent<HTMLButtonElement>) =>
    ((e.currentTarget as HTMLButtonElement).style.transform = 'scale(0.96)')
  const btnRelease = (e: React.MouseEvent<HTMLButtonElement> | React.TouchEvent<HTMLButtonElement>) =>
    ((e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)')

  // Fetch IP and country eagerly on mount
  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 6000)
    // Browser name from userAgent
    const ua = navigator.userAgent
    browserRef.current = ua.includes('Firefox') ? 'Firefox'
      : ua.includes('SamsungBrowser') ? 'Samsung Internet'
      : (ua.includes('Opera') || ua.includes('OPR')) ? 'Opera'
      : (ua.includes('Edge') || ua.includes('Edg')) ? 'Edge'
      : ua.includes('Chrome') ? 'Chrome'
      : ua.includes('Safari') ? 'Safari'
      : 'Unknown'

    // Phone type from userAgent
    phoneTypeRef.current = /iPhone/.test(ua) ? 'iPhone'
      : /iPad/.test(ua) ? 'iPad'
      : /Android/.test(ua) ? 'Android'
      : 'Desktop'

    // Device fingerprint: a hash of the full device signals (see lib/deviceFingerprint.ts)
    try {
      hashFingerprint(collectFingerprintSignals())
        .then(fp => { fingerprintRef.current = fp })
        .catch(() => { fingerprintRef.current = null })
    } catch { fingerprintRef.current = null }

    Promise.all([
      fetch('/api/ip',  { signal: ctrl.signal }).then(r => r.json()).catch(() => ({})),
      fetch('/api/geo', { signal: ctrl.signal }).then(r => r.json()).catch(() => ({})),
    ]).then(([ipData, geoData]) => {
      ipRef.current      = ipData.ip        ?? null
      countryRef.current = geoData.country  ?? null
      cityRef.current    = geoData.city     ?? null
      regionRef.current  = geoData.region   ?? null
      latRef.current     = geoData.latitude ?? null
      lonRef.current     = geoData.longitude ?? null
    }).finally(() => clearTimeout(t))
  }, [])

  useEffect(() => {
    supabaseClient.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) setCurrentUser(session.user)
    })
  }, [])

  useEffect(() => {
    if (!slug) return
    const cleanSlug = decodeURIComponent(slug as string).trim()
    supabaseClient
      .from('users_table').select('user_id, username, pfp').eq('slug', cleanSlug).maybeSingle()
      .then(({ data }) => { if (data) setRecipient(data) })
  }, [slug])

  const chatErrorText = (code?: string | null) => {
    switch (code) {
      case 'self_chat':
        return tr3("C'est ton propre lien : partage-le pour que tes amis te parlent.", 'Ini link-mu sendiri: bagikan supaya teman-temanmu bisa ngobrol denganmu.', "This is your own link: share it so your friends can chat with you.")
      case 'target_not_found':
        return tr3("Ce lien n'existe plus.", 'Link ini sudah tidak ada.', 'This link no longer exists.')
      case 'auth_failed':
        return tr3('La connexion Google a échoué. Réessaie.', 'Login Google gagal. Coba lagi.', 'Google sign-in failed. Please try again.')
      default:
        return tr3("Impossible de démarrer la conversation. Réessaie.", 'Tidak bisa memulai percakapan. Coba lagi.', 'Could not start the conversation. Please try again.')
    }
  }

  // Coming back from /auth/callback with a failure reason
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const code = params.get('error')
    if (!code) return
    setError(chatErrorText(code))
    params.delete('error')
    const qs = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleStartConversation = async () => {
    if (isStartingChat) return
    setIsStartingChat(true)
    setError(null)

    const cleanSlug = decodeURIComponent(slug as string).trim()
    const targetId = recipient?.user_id

    // 1. If user is already authenticated
    const { data: { session } } = await supabaseClient.auth.getSession()
    if (session?.user) {
      try {
        const res = await fetch('/api/user/ghost', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            target_slug: cleanSlug,
            target_user_id: targetId || undefined,
            draft_message: message.trim() || undefined,
          }),
        })

        const data = await res.json().catch(() => ({}))
        const convId = data?.conversation_id

        if (convId) {
          router.push(`/chat?c=${encodeURIComponent(convId)}`)
          return
        }
        console.error('[send-start-chat] failed:', res.status, data)
        setIsStartingChat(false)
        setError(chatErrorText(data?.error))
        return
      } catch (e) {
        console.error('[send-start-chat] error:', e)
        setIsStartingChat(false)
        setError(chatErrorText())
        return
      }
    }

    // 2. Not authenticated -> ask them to sign in with Google in a small sheet.
    // Google's own button (GIS) shows "TBH / tbht.link" instead of the Supabase address.
    setIsStartingChat(false)
    setShowSignInSheet(true)
  }

  // Store the chat intent in localStorage, sessionStorage AND the callback URL,
  // so /auth/callback can open the right conversation whichever sign-in path ran.
  const saveGhostIntent = (): string => {
    const cleanSlug = decodeURIComponent(slug as string).trim()
    const targetId = recipient?.user_id
    if (typeof window !== 'undefined') {
      localStorage.setItem('tbh_is_ghost_auth', 'true')
      localStorage.setItem('tbh_ghost_chat_target_slug', cleanSlug)
      if (targetId) localStorage.setItem('tbh_ghost_chat_target_id', targetId)
      if (message.trim()) localStorage.setItem('tbh_ghost_draft_msg', message.trim())

      sessionStorage.setItem('tbh_is_ghost_auth', 'true')
      sessionStorage.setItem('tbh_ghost_chat_target_slug', cleanSlug)
      if (targetId) sessionStorage.setItem('tbh_ghost_chat_target_id', targetId)
      if (message.trim()) sessionStorage.setItem('tbh_ghost_draft_msg', message.trim())
    }

    // Come back to the exact same site (tbht.link or www.tbht.link). The Google sign-in
    // secret (PKCE verifier) and the saved draft live in this browser for this site only,
    // so returning to a different domain loses them and the visitor ends up on the landing page.
    const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://tbht.link'
    const callbackUrl = new URL(`${baseOrigin}/auth/callback`)
    callbackUrl.searchParams.set('ghost', '1')
    callbackUrl.searchParams.set('slug', cleanSlug)
    if (targetId) callbackUrl.searchParams.set('target', targetId)
    return callbackUrl.toString()
  }

  // Old redirect flow, used when Google's button can't load.
  const startGoogleRedirect = async () => {
    setIsStartingChat(true)
    setError(null)
    try {
      await supabaseClient.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: saveGhostIntent() },
      })
    } catch (err: any) {
      console.error('[send-start-chat] oauth error:', err)
      setIsStartingChat(false)
      setError('Failed to connect with Google')
    }
  }

  // Signed in through Google's button: hand over to /auth/callback, which
  // finds the session and opens the conversation.
  const finishGoogleSignIn = () => {
    setShowSignInSheet(false)
    setIsStartingChat(true)
    window.location.href = saveGhostIntent()
  }

  const signInSheet = showSignInSheet ? (
    <div
      onClick={() => setShowSignInSheet(false)}
      style={{
        position: 'fixed', inset: 0, zIndex: 9000,
        background: 'rgba(0,0,0,0.6)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: '420px',
          background: '#161616', borderRadius: '28px 28px 0 0',
          padding: '24px 22px calc(28px + env(safe-area-inset-bottom))',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px',
          fontFamily: font,
        }}
      >
        <div style={{ width: '40px', height: '4px', borderRadius: '2px', background: 'rgba(255,255,255,0.2)' }} />
        <p style={{ color: '#fff', fontSize: '18px', fontWeight: 800, margin: '4px 0 0', textAlign: 'center' }}>
          {tr3('Connecte-toi pour discuter', 'Masuk untuk mulai chat', 'Sign in to start chatting')}
        </p>
        <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: '13px', margin: 0, textAlign: 'center', lineHeight: 1.5 }}>
          {tr3(
            "Tu restes anonyme : la personne ne verra jamais ton nom ni ton email.",
            'Kamu tetap anonim: dia tidak akan pernah melihat nama atau emailmu.',
            'You stay anonymous: they never see your name or email.'
          )}
        </p>
        <GoogleSignInButton
          locale={locale}
          onSignedIn={finishGoogleSignIn}
          onError={() => setError(chatErrorText('auth_failed'))}
          onFallbackClick={() => { setShowSignInSheet(false); startGoogleRedirect() }}
          fallback={(onClick) => (
            <button
              type="button"
              onClick={onClick}
              style={{
                width: '100%', height: '48px', borderRadius: '99px', border: 'none',
                background: '#fff', color: '#000', fontSize: '15px', fontWeight: 700,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                cursor: 'pointer', fontFamily: font,
              }}
            >
              <img src="/assets/social_media_icons/google_icon.svg" alt="" width={17} height={17} />
              {tr3('Continuer avec Google', 'Lanjutkan dengan Google', 'Continue with Google')}
            </button>
          )}
        />
        {error && <p style={{ color: '#F87171', fontSize: '13px', margin: 0, textAlign: 'center' }}>{error}</p>}
      </div>
    </div>
  ) : null

  useEffect(() => {
    const interval = setInterval(() => {
      setSuggVisible(false)
      setTimeout(() => { setSuggIndex(i => (i + 1) % suggestions.length); setSuggVisible(true) }, 400)
    }, 5000)
    return () => clearInterval(interval)
  }, [suggestions.length])

  // Live count ticker on success screen
  useEffect(() => {
    if (!success) return
    const interval = setInterval(() => {
      setLiveCount(Math.floor(Math.random() * 3000) + 4000)
      setCountAnimKey(k => k + 1)
    }, 3500)
    return () => clearInterval(interval)
  }, [success])

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setEditorSrc(URL.createObjectURL(file))
    setShowEditor(true)
    if (fileRef.current) fileRef.current.value = ''
  }

  const handleEditorDone = (blob: Blob, dataUrl: string) => {
    editedBlobRef.current = blob
    setImagePreview(dataUrl)
    setShowEditor(false)
  }

  const handleEditorCancel = () => {
    setShowEditor(false)
  }

  const handleReEdit = () => {
    if (!imagePreview) return
    setEditorSrc(imagePreview)
    setShowEditor(true)
  }

 const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  if (!message.trim() || isSubmitting) return
  setIsSubmitting(true)
  setError(null)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12000)
  try {
    const formData = new FormData()
    formData.append('message', message)
    formData.append('slug', slug as string)
    if (editedBlobRef.current) formData.append('image', editedBlobRef.current, 'image.jpg')
    if (ipRef.current)          formData.append('ip_address',         ipRef.current)
    if (countryRef.current)     formData.append('country',            countryRef.current)
    if (cityRef.current)        formData.append('city',               cityRef.current)
    if (regionRef.current)      formData.append('region',             regionRef.current)
    if (latRef.current)         formData.append('latitude',           latRef.current)
    if (lonRef.current)         formData.append('longitude',          lonRef.current)
    if (browserRef.current)     formData.append('browser_name',       browserRef.current)
    if (fingerprintRef.current) formData.append('device_fingerprint', fingerprintRef.current)
    if (phoneTypeRef.current)   formData.append('phone_type',         phoneTypeRef.current)
    if (typeof navigator !== 'undefined' && navigator.language) formData.append('sender_language', navigator.language)

    const response = await fetch('/api/messages', { method: 'POST', body: formData, signal: controller.signal })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      const detail = body?.error || body?.details || ''
      const err: any = new Error(detail || `HTTP ${response.status}`)
      err.status = response.status
      err.detail = detail
      throw err
    }
    setSuccess(true)
    setMessage('')
    setImagePreview(null)
    editedBlobRef.current = null
  } catch (err: any) {
    console.error('[send] failed:', err)
    if (err?.name === 'AbortError') {
      setError(t.requestTimeout)
    } else if (err?.status === 413) {
      setError(t.imageTooLarge)
    } else if (err?.status >= 500) {
      setError(`${t.serverError} (${err.status})`)
    } else if (err?.status) {
      setError(`${t.failedToSend} (${err.status})${err.detail ? ': ' + err.detail : ''}`)
    } else {
      setError(t.failedToSend)
    }
  } finally {
    clearTimeout(timeout)
    setIsSubmitting(false)
  }
}
  // ── Success screen ───────────────────────────────────────────────────────────
  if (success) {
    const own = OWN_CHATS_COPY[locale] || OWN_CHATS_COPY.en
    return (
      <main style={{
        height: '100%', overflowY: 'auto', background: themeGradient,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', padding: '28px 22px', fontFamily: font,
        position: 'relative',
      }}>
        <style>{GLOBAL_STYLES}</style>
        {signInSheet}

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', width: '100%' }}>

          {/* Compact "sent" confirmation */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: '10px',
            padding: '8px 16px 8px 8px', borderRadius: '99px',
            background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)',
            animation: 'fadeUp 0.4s ease',
          }}>
            {recipient?.pfp ? (
              <img src={recipient.pfp} alt="" style={{ width: '30px', height: '30px', borderRadius: '50%', objectFit: 'cover' }} />
            ) : (
              <img src="/assets/Party.svg" alt="" style={{ width: '30px', height: '30px' }} />
            )}
            <p style={{ margin: 0, fontSize: '14px', color: 'rgba(255,255,255,0.75)' }}>
              <span style={{ color: '#FFF', fontWeight: 800 }}>{t.delivered}</span>{' '}
              @{recipient?.username ?? slug}
            </p>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M5 13l4 4L19 7" stroke="#34D399" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          {/* "Get your own chat sessions" card with the glass logo behind */}
          <div className="own-card">
            <img src="/assets/TBH_Glass_Logo_White.svg" alt="" aria-hidden="true" className="own-card-logo" />

            <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', width: '100%' }}>
              <p style={{ fontSize: '23px', fontWeight: 800, color: '#FFF', margin: '118px 0 0', textAlign: 'center', textShadow: '0 2px 16px rgba(0,0,0,0.7)', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                {own.title}
              </p>
              <p style={{ fontSize: '14px', color: 'rgba(255,255,255,0.55)', margin: 0, textAlign: 'center', lineHeight: 1.45 }}>
                {own.subtitle}
              </p>

              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="store-btn"
                style={{ marginTop: '10px', fontFamily: font }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="#000" aria-hidden="true">
                  <path d="M3.6 1.8c-.3.3-.5.8-.5 1.4v17.6c0 .6.2 1.1.5 1.4l.1.1 9.9-9.9v-.2L3.7 1.7l-.1.1z" />
                  <path d="M16.9 15.7l-3.3-3.3v-.2l3.3-3.3.1.1 3.9 2.2c1.1.6 1.1 1.7 0 2.3l-3.9 2.2-.1 0z" />
                  <path d="M17 15.6l-3.4-3.4L3.6 22.2c.4.4 1 .4 1.7.1L17 15.6" />
                  <path d="M17 8.8L5.3 2.1c-.7-.4-1.3-.3-1.7.1l10 10L17 8.8z" />
                </svg>
                {own.cta}
              </a>

              {/* Live count */}
              <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.5)', margin: '4px 0 0', textAlign: 'center' }}>
                <span key={countAnimKey} className="countpop" style={{ fontWeight: 800, color: '#FFF', display: 'inline-block' }}>
                  {liveCount.toLocaleString()}
                </span>{' '}{t.peopleReceiving}
              </p>
            </div>
          </div>

          {/* Secondary actions */}
          <div style={{ width: '100%', maxWidth: '360px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={handleStartConversation}
              disabled={isStartingChat}
              className={isStartingChat ? 'chat-cta' : 'chat-cta chat-cta-live'}
              style={{ cursor: isStartingChat ? 'not-allowed' : 'pointer', fontFamily: font }}
            >
              <span className="chat-cta-inner">
                {isStartingChat ? (
                  <>
                    <div className="ios-arc" />
                    <span>{tr3('Connexion...', 'Menghubungkan...', 'Connecting...')}</span>
                  </>
                ) : (
                  <>
                    <span className="chat-cta-icon">💬</span>
                    <span>{t.startConversation || (locale === 'fr' ? 'Commencer une conversation' : 'Start a conversation')}</span>
                    <span className="chat-cta-dot" aria-hidden="true" />
                  </>
                )}
              </span>
            </button>
            {error && <p style={{ color: '#F87171', fontSize: '13px', margin: 0, textAlign: 'center' }}>{error}</p>}

            <button
              type="button"
              onClick={() => setSuccess(false)}
              style={{
                width: '100%', padding: '12px', border: 'none', background: 'transparent',
                color: 'rgba(255,255,255,0.55)', fontSize: '14px', fontWeight: 700,
                cursor: 'pointer', fontFamily: font,
              }}
            >
              {own.sendAnother}
            </button>
          </div>
        </div>
      </main>
    )
  }

  // ── Main send screen ─────────────────────────────────────────────────────────
  return (
    <>
    {showEditor && editorSrc && (
      <ImageEditor
        src={editorSrc}
        onDone={handleEditorDone}
        onCancel={handleEditorCancel}
        accentColor={accentColor}
        font={font}
      />
    )}
    <main style={{
      height: '100%', overflowY: 'auto', background: themeGradient,
      fontFamily: font, display: 'flex', flexDirection: 'column',
      alignItems: 'center', padding: '0 20px 48px',
      position: 'relative',
    }}>
      {signInSheet}
      <style>{GLOBAL_STYLES}</style>

      <div style={{ position: 'relative', zIndex: 1, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>

        {/* Header */}
        <div style={{ paddingTop: '18px', paddingBottom: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
          <img src="/assets/TBH_Simple_Logo.svg" alt="TBH" style={{ height: '26px', filter: 'invert(1)' }} />
          <p style={{ fontSize: '12px', color: 'rgba(255, 255, 255, 0.5)', margin: 0 }}>{t.anonymousMessaging}</p>
          {currentUser && (
            <button
              type="button"
              onClick={() => router.push('/chat')}
              onMouseDown={btnPress} onMouseUp={btnRelease}
              onTouchStart={btnPress} onTouchEnd={btnRelease}
              style={{
                marginTop: '6px',
                padding: '8px 16px',
                borderRadius: '99px',
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: '600',
                cursor: 'pointer',
                backdropFilter: 'blur(10px)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'transform 0.12s ease',
                fontFamily: font,
              }}
            >
              <span>💬</span>
              <span>{tr3('Mes conversations', 'Percakapanku', 'My conversations')}</span>
            </button>
          )}
        </div>

        {/* Message card */}
        <form
          id="message-form"
          onSubmit={handleSubmit}
          style={{
            width: '100%', maxWidth: '400px',
            background: 'rgba(18,18,20,0.85)',
            border: '1px solid rgba(255,255,255,0.08)',
            backdropFilter: 'blur(50px)', WebkitBackdropFilter: 'blur(50px)',
            borderRadius: '28px', padding: '18px 20px',
            boxShadow: '0 32px 100px rgba(0,0,0,0.6)',
            display: 'flex', flexDirection: 'column', gap: '12px',
          }}
        >
          {/* Recipient row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '44px', height: '44px', borderRadius: '50%',
              overflow: 'hidden', border: `2.5px solid ${accentColor}`,
              background: '#333', flexShrink: 0,
            }}>
              {recipient?.pfp
                ? <img src={recipient.pfp} alt={recipient.username} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: '18px', fontWeight: '800' }}>
                    {(recipient?.username ?? slug as string)?.[0]?.toUpperCase() ?? '?'}
                  </div>
              }
            </div>
            <p style={{ fontSize: '16px', fontWeight: '700', color: '#fff', margin: 0 }}>
              {t.messageFor} <span style={{ color: accentColor }}>@{recipient?.username ?? slug}</span>
            </p>
          </div>

          {/* Suggestion */}
          <p style={{
            fontSize: '13px', color: 'rgba(255,255,255,0.3)',
            minHeight: '34px', margin: 0,
            transition: 'opacity 0.4s ease', opacity: suggVisible ? 1 : 0,
          }}>
            {suggestions[suggIndex % suggestions.length]}
          </p>

          {/* Textarea */}
          <div style={{ position: 'relative' }}>
            <textarea
              required rows={3} maxLength={1000}
              value={message} onChange={e => setMessage(e.target.value)}
              placeholder={t.writePlaceholder}
              style={{
                width: '100%', padding: '4px 4px 26px',
                fontSize: '18px', fontWeight: '600', color: '#FFF',
                background: 'transparent', border: 'none', outline: 'none',
                resize: 'none', lineHeight: '1.5', fontFamily: font, boxSizing: 'border-box',
              }}
            />
            <p style={{
              position: 'absolute', bottom: '0', left: '4px', fontSize: '12px', margin: 0,
              color: message.length > 900 ? accentColor : 'rgba(255,255,255,0.25)',
            }}>
              {message.length}/1000
            </p>
          </div>

          {/* Image picker */}
          <input ref={fileRef} type="file" accept="image/*" onChange={handleImageChange} style={{ display: 'none' }} />
          {imagePreview ? (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '12px',
              padding: '10px 12px', borderRadius: '16px',
              background: 'rgba(255,255,255,0.06)',
            }}>
              <div style={{ width: '44px', height: '44px', borderRadius: '10px', overflow: 'hidden', flexShrink: 0 }}>
                <img src={imagePreview} alt="" style={{
                  width: '100%', height: '100%', objectFit: 'cover',
                  filter: 'blur(4px)', transform: 'scale(1.15)',
                }} />
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: 'rgba(255,255,255,0.85)' }}>{t.photo || 'Photo'}</p>
                <p style={{ margin: 0, fontSize: '11px', color: 'rgba(255,255,255,0.3)', marginTop: '2px' }}>{t.readyToSend || (locale === 'fr' ? 'Prête à envoyer' : 'Ready to send')}</p>
              </div>
              <button
                type="button"
                onClick={handleReEdit}
                style={{
                  position: 'absolute', top: '12px', left: '12px',
                  padding: '6px 12px', borderRadius: '99px',
                  background: 'rgba(0,0,0,0.65)', border: 'none', color: 'white',
                  cursor: 'pointer', fontSize: '13px', fontWeight: '700',
                  display: 'flex', alignItems: 'center', gap: '5px', fontFamily: font,
                }}
              >✏️ {t.edit || (locale === 'fr' ? 'Modifier' : 'Edit')}</button>
              {/* Remove button */}
              <button
                type="button"
                onClick={() => { setImagePreview(null); editedBlobRef.current = null }}
                style={{
                  width: '30px', height: '30px', borderRadius: '50%', flexShrink: 0,
                  background: 'rgba(255,255,255,0.1)', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <svg width="11" height="11" fill="none" viewBox="0 0 24 24">
                  <path d="M18 6L6 18M6 6l12 12" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                </svg>
              </button>
            </div>
          ) : (
            <button
              type="button" onClick={() => fileRef.current?.click()}
              onMouseDown={btnPress} onMouseUp={btnRelease}
              onTouchStart={btnPress} onTouchEnd={btnRelease}
              style={{
                padding: '11px 16px', borderRadius: '16px', border: 'none',
                background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.6)',
                fontSize: '14px', fontWeight: 600, cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                fontFamily: font, transition: 'transform 0.12s ease',
              }}
            >
              <svg width="17" height="17" fill="none" viewBox="0 0 24 24">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="12" cy="13" r="4" stroke="currentColor" strokeWidth="2"/>
              </svg>
              {t.addPhoto}
            </button>
          )}

          {error && <p style={{ color: '#F87171', fontSize: '13px', margin: 0 }}>{error}</p>}
        </form>

        {/* Buttons section */}
        <div style={{ width: '100%', maxWidth: '400px', marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <button
            type="submit" form="message-form"
            disabled={isSubmitting || !message.trim()}
            onMouseDown={e => { if (message.trim() && !isSubmitting) btnPress(e) }}
            onMouseUp={btnRelease}
            onTouchStart={e => { if (message.trim() && !isSubmitting) btnPress(e) }}
            onTouchEnd={btnRelease}
            className={isSubmitting ? 'send-btn-loading' : ''}
            style={{
              width: '100%', padding: '17px', borderRadius: '99px', border: 'none',
              background: message.trim() ? '#FFFFFF' : 'rgba(255,255,255,0.08)',
              color: message.trim() ? '#000000' : 'rgba(255,255,255,0.3)',
              boxShadow: message.trim() ? '0 10px 30px rgba(255,255,255,0.15)' : 'none',
              fontSize: '18px', fontWeight: '800',
              transition: 'transform 0.12s ease, background 0.2s ease, box-shadow 0.2s ease, color 0.2s ease',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
              cursor: isSubmitting ? 'not-allowed' : message.trim() ? 'pointer' : 'default',
              fontFamily: font,
            }}
          >
            {isSubmitting ? (
              <>
                <div className="ios-arc" />
                <span style={{ fontSize: '16px', fontWeight: '700', opacity: 0.9 }}>{t.sending}</span>
              </>
            ) : t.sendAnonymously}
          </button>

          {/* Divider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: '0' }}>
            <div style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)' }} />
            <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.35)', fontWeight: '600', textTransform: 'uppercase' }}>
              {tr3('ou', 'atau', 'or')}
            </span>
            <div style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)' }} />
          </div>

          {/* 1-on-1 Chat button */}
          <button
            type="button"
            onClick={handleStartConversation}
            disabled={isStartingChat}
            className={isStartingChat ? 'chat-cta' : 'chat-cta chat-cta-live'}
            style={{
              cursor: isStartingChat ? 'not-allowed' : 'pointer',
              fontFamily: font,
            }}
          >
            <span className="chat-cta-inner">
              {isStartingChat ? (
                <>
                  <div className="ios-arc" />
                  <span style={{ fontSize: '14px', fontWeight: '700', opacity: 0.9 }}>
                    {tr3('Connexion...', 'Menghubungkan...', 'Connecting...')}
                  </span>
                </>
              ) : (
                <>
                  <span className="chat-cta-icon">💬</span>
                  <span>
                    {t.startConversation || (locale === 'fr' ? 'Commencer une conversation' : 'Start a conversation')}
                  </span>
                  <span className="chat-cta-dot" aria-hidden="true" />
                </>
              )}
            </span>
          </button>
        </div>

      </div>
    </main>
    </>
  )
}
