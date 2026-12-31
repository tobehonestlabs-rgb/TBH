'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { supabaseClient } from '@/lib/supabaseClient'
import { apiFetch } from '@/lib/api'
import { getSafetyText } from '@/lib/safetyText'
import { formatMessageTime, formatGroupLabel, groupMessagesByDate } from '@/lib/chatUtils'
import GifPicker, { GifResult } from './GifPicker'
import ImageEditor from './ImageEditor'
import { useTranslation } from '@/lib/i18n'
import { extractPhotoUrls } from '@/lib/chatImages'
import { startShare } from '@/lib/shareTracking'
import { UserProfile } from '@/types'
import { VOICE_PREVIEW_TEXT, formatVoiceDuration } from '@/lib/voice'
import { STICKER_PREVIEW_TEXT } from '@/lib/stickers'
import { canDeleteMessage, canEditMessage, isNewerVersion } from '@/lib/chatMessageActions'
import VoicePlayer from './voice/VoicePlayer'
import { useVoiceRecorder, isVoiceRecordingSupported } from './voice/useVoiceRecorder'

type Conversation = {
  id: string
  created_at: string
  last_message_at: string | null
  last_message: string | null
  original_message_id: string | null
  original_message_content?: string | null
  participant_1: string | null
  participant_2: string | null
  last_sender_id?: string | null
  other_user?: { username: string | null; pfp: string | null; slug: string | null } | null
}

type ConvMsg = {
  id: string
  sender_id: string
  content: string | null
  gif_url?: string | null
  // Set on stickers. gif_url then holds the sticker image.
  sticker_id?: string | null
  image_url?: string | null
  photos?: string[] | string | null
  created_at: string
  is_read: boolean
  reply_to_id?: string | null
  reply_to_content?: string | null
  audio_path?: string | null
  audio_url?: string | null
  audio_duration_ms?: number | null
  audio_mime?: string | null
  edited_at?: string | null
  deleted_at?: string | null
  // Client-only fields for messages that are not confirmed by the server yet
  _status?: 'sending' | 'failed'
  _payload?: OutgoingPayload
}

type OutgoingPayload = {
  content?: string
  gif_url?: string
  reply_to_id: string | null
  reply_to_content: string | null
  // Voice note (owner only). `voice` is the local recording, uploaded on first delivery;
  // once uploaded, audio_path is kept so a retry does not upload it again.
  voice?: Blob
  audio_path?: string
  audio_duration_ms?: number
  audio_mime?: string
}

/**
 * Adds a message that arrived from realtime or polling. If it is the server copy
 * of one of our own pending messages, it replaces that pending bubble instead of
 * showing twice. Returns null when the message is already in the list.
 */
function mergeIncoming(prev: ConvMsg[], incoming: ConvMsg): ConvMsg[] | null {
  if (prev.some(m => m.id === incoming.id)) return null
  const pendingIdx = prev.findIndex(m =>
    m._status === 'sending' &&
    m.sender_id === incoming.sender_id &&
    (m.content ?? '') === (incoming.content ?? '') &&
    (m.gif_url ?? null) === (incoming.gif_url ?? null) &&
    !!(m._payload?.voice || m._payload?.audio_path) === !!incoming.audio_path
  )
  if (pendingIdx >= 0) {
    const next = prev.slice()
    next[pendingIdx] = incoming
    return next
  }
  return [...prev, incoming]
}

/**
 * Applies an edit or a deletion to the message and to the replies quoting it (they carry a copy
 * of its text). Returns the same array when nothing changed.
 */
function applyMessageChange(prev: ConvMsg[], incoming: ConvMsg): ConvMsg[] {
  const current = prev.find(m => m.id === incoming.id)
  if (!current || !isNewerVersion(current, incoming)) return prev
  const photos = extractPhotoUrls(incoming.photos, incoming.image_url)
  return prev.map(m => {
    if (m.id === incoming.id) {
      return {
        ...m,
        ...incoming,
        photos,
        image_url: incoming.image_url || photos[0] || null,
        // Realtime rows carry no signed URL: keep the one we have, unless the message is gone.
        audio_url: incoming.deleted_at ? null : incoming.audio_url ?? m.audio_url,
      }
    }
    if (m.reply_to_id !== incoming.id) return m
    return incoming.deleted_at
      ? { ...m, reply_to_id: null, reply_to_content: null }
      : { ...m, reply_to_content: incoming.content }
  })
}

function timeAgo(iso: string): string {
  try {
    const diff = Date.now() - new Date(iso).getTime()
    const m = Math.floor(diff / 60000)
    const h = Math.floor(m / 60)
    const d = Math.floor(h / 24)
    if (d > 30) return `${Math.floor(d / 30)}mo`
    if (d > 6)  return `${Math.floor(d / 7)}w`
    if (d > 0)  return `${d}d`
    if (h > 0)  return `${h}h`
    if (m > 0)  return `${m}m`
    return 'now'
  } catch { return '' }
}

const LS_FAVORITES = 'tbh_conv_favorites'
const LS_NAMES     = 'tbh_conv_names'
const LS_LASTSEEN  = 'tbh_conv_lastseen'

function loadFavorites(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(LS_FAVORITES) ?? '[]')) } catch { return new Set() }
}
function saveFavorites(s: Set<string>) {
  try { localStorage.setItem(LS_FAVORITES, JSON.stringify(Array.from(s))) } catch {}
}
function loadNames(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(LS_NAMES) ?? '{}') } catch { return {} }
}
function saveNames(n: Record<string, string>) {
  try { localStorage.setItem(LS_NAMES, JSON.stringify(n)) } catch {}
}
function loadLastSeen(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(LS_LASTSEEN) ?? '{}') } catch { return {} }
}
function saveLastSeen(n: Record<string, number>) {
  try { localStorage.setItem(LS_LASTSEEN, JSON.stringify(n)) } catch {}
}

// Giphy's CDN is fast and allows hotlinking; only other hosts go through our proxy.
function gifSrc(url: string): string {
  try {
    const host = new URL(url).hostname
    if (host === 'giphy.com' || host.endsWith('.giphy.com')) return url
  } catch {}
  return `/api/gif-proxy?url=${encodeURIComponent(url)}`
}

function cleanReplyPreview(text?: string | null): string {
  if (!text) return ''
  return text.replace(/^[📷🎬🔙↪]\s*/, '').trim()
}

function wrapChatText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = word
    }
  }

  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function roundRectComplex(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tl: number,
  tr: number,
  br: number,
  bl: number
) {
  ctx.beginPath()
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr)
  ctx.lineTo(x + w, y + h - br)
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h)
  ctx.lineTo(x + bl, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl)
  ctx.lineTo(x, y + tl)
  ctx.quadraticCurveTo(x, y, x + tl, y)
  ctx.closePath()
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

async function generateChatShareCard({
  title,
  messages,
  myUserId,
  slug,
}: {
  title: string
  messages: ConvMsg[]
  myUserId: string | null
  slug?: string | null
}): Promise<Blob> {
  return new Promise(async (resolve) => {
    const W = 1080, H = 1920
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')!

    // 1. Background gradient (dark aesthetic)
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#09090B')
    bg.addColorStop(0.5, '#131317')
    bg.addColorStop(1, '#070709')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    // Subtle top ambient glow
    const glow = ctx.createRadialGradient(W / 2, 140, 10, W / 2, 140, 500)
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.08)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, 600)

    // 2. TBH Logo on top
    try {
      const logo = await loadImage('/assets/white_logo.svg')
      const logoW = 190
      const logoH = Math.round(logoW * (logo.height / logo.width))
      ctx.drawImage(logo, (W - logoW) / 2, 120, logoW, logoH)
    } catch {
      ctx.fillStyle = '#FFFFFF'
      ctx.textAlign = 'center'
      ctx.font = '900 64px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif'
      ctx.fillText('TBH', W / 2, 180)
    }

    // 3. Conversation title badge
    const headerTitle = title || 'Anonyme'
    ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    const titleMetrics = ctx.measureText(headerTitle)
    const badgeW = Math.min(680, titleMetrics.width + 64)
    const badgeH = 52
    const badgeX = (W - badgeW) / 2
    const badgeY = 236

    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)'
    roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 26)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.textAlign = 'center'
    ctx.fillText(headerTitle, W / 2, badgeY + 36)

    // 4. Prepare visible messages (up to 5 recent messages)
    const visible = messages.slice(-5)

    const padX = 36
    const padY = 24
    const lineH = 44
    const maxTextW = 600
    const msgGap = 20

    type PreparedMsg = {
      isMine: boolean
      isGif: boolean
      lines: string[]
      replyPreview: string | null
      w: number
      h: number
    }

    const prepared: PreparedMsg[] = visible.map((m) => {
      const isMine = !!(myUserId && m.sender_id === myUserId)
      const isGif = !m.sticker_id && !!(m.gif_url || (m.content && m.content.trim().toUpperCase() === 'GIF'))

      if (isGif) {
        return {
          isMine,
          isGif: true,
          lines: [],
          replyPreview: null,
          w: 180,
          h: 76,
        }
      }

      ctx.font = '500 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      const text = (m.content || '').trim() || (m.sticker_id ? STICKER_PREVIEW_TEXT : m.audio_path ? VOICE_PREVIEW_TEXT : '...')
      const lines = wrapChatText(ctx, text, maxTextW)
      const maxLineW = Math.max(...lines.map(l => ctx.measureText(l).width))

      let replyH = 0
      let replyPreview: string | null = null
      if (m.reply_to_content) {
        replyPreview = cleanReplyPreview(m.reply_to_content)
        replyH = 58
      }

      const bubbleW = Math.max(160, Math.min(maxTextW + padX * 2, maxLineW + padX * 2))
      const bubbleH = replyH + padY * 2 + lines.length * lineH

      return {
        isMine,
        isGif: false,
        lines,
        replyPreview,
        w: bubbleW,
        h: bubbleH,
      }
    })

    // Calculate total height of the message column + CTA pill
    const messagesHeight = prepared.reduce((sum, p) => sum + p.h, 0) + Math.max(0, prepared.length - 1) * msgGap
    const ctaButtonH = 104
    const ctaGap = 55
    const linkH = slug ? 45 : 0
    const totalColumnH = messagesHeight + ctaGap + ctaButtonH + linkH

    // Center the column vertically between header (y=320) and story bottom (y=1800)
    const availableSpace = 1800 - 320
    let curY = 320 + Math.max(30, Math.floor((availableSpace - totalColumnH) / 2))

    // 5. Draw message bubbles matching real site layout
    const marginX = 80

    for (const p of prepared) {
      const bubbleX = p.isMine ? W - marginX - p.w : marginX

      if (p.isGif) {
        // GIF bubble: written GIF only as requested
        if (p.isMine) {
          const bubbleGrad = ctx.createLinearGradient(bubbleX, curY, bubbleX + p.w, curY + p.h)
          bubbleGrad.addColorStop(0, '#000000')
          bubbleGrad.addColorStop(1, '#303030')
          ctx.fillStyle = bubbleGrad
          roundRect(ctx, bubbleX, curY, p.w, p.h, 28)
          ctx.fill()
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
          ctx.lineWidth = 1.5
          ctx.stroke()

          ctx.fillStyle = '#FFFFFF'
          ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText('GIF', bubbleX + p.w / 2, curY + 49)
        } else {
          ctx.fillStyle = '#F2F2F4'
          roundRect(ctx, bubbleX, curY, p.w, p.h, 28)
          ctx.fill()
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)'
          ctx.lineWidth = 1
          ctx.stroke()

          ctx.fillStyle = '#0D0D0D'
          ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText('GIF', bubbleX + p.w / 2, curY + 49)
        }
      } else {
        // Regular text bubble matching real site
        if (p.isMine) {
          const bubbleGrad = ctx.createLinearGradient(bubbleX, curY, bubbleX + p.w, curY + p.h)
          bubbleGrad.addColorStop(0, '#000000')
          bubbleGrad.addColorStop(1, '#303030')
          ctx.fillStyle = bubbleGrad
          roundRect(ctx, bubbleX, curY, p.w, p.h, 28)
          ctx.fill()
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
          ctx.lineWidth = 1.5
          ctx.stroke()

          let textStartY = curY + padY + 28

          // Reply compartment if message was a reply
          if (p.replyPreview) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
            roundRectComplex(ctx, bubbleX, curY, p.w, 54, 28, 28, 0, 0)
            ctx.fill()

            ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
            ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            ctx.textAlign = 'left'
            ctx.fillText('RÉPONSE', bubbleX + 24, curY + 24)

            ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
            const replySnippet = p.replyPreview.length > 32 ? `${p.replyPreview.slice(0, 32)}…` : p.replyPreview
            ctx.fillText(replySnippet, bubbleX + 24, curY + 46)

            textStartY = curY + 54 + padY + 26
          }

          // Message content
          ctx.fillStyle = '#FFFFFF'
          ctx.font = '500 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          ctx.textAlign = 'left'
          p.lines.forEach((line, idx) => {
            ctx.fillText(line, bubbleX + padX, textStartY + idx * lineH)
          })
        } else {
          // Anonymous partner bubble
          ctx.fillStyle = '#F2F2F4'
          roundRect(ctx, bubbleX, curY, p.w, p.h, 28)
          ctx.fill()
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)'
          ctx.lineWidth = 1
          ctx.stroke()

          let textStartY = curY + padY + 28

          // Reply compartment if message was a reply
          if (p.replyPreview) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.05)'
            roundRectComplex(ctx, bubbleX, curY, p.w, 54, 28, 28, 0, 0)
            ctx.fill()

            ctx.fillStyle = '#6E6E73'
            ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            ctx.textAlign = 'left'
            ctx.fillText('RÉPONSE', bubbleX + 24, curY + 24)

            ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            ctx.fillStyle = '#1C1C1E'
            const replySnippet = p.replyPreview.length > 32 ? `${p.replyPreview.slice(0, 32)}…` : p.replyPreview
            ctx.fillText(replySnippet, bubbleX + 24, curY + 46)

            textStartY = curY + 54 + padY + 26
          }

          // Message content
          ctx.fillStyle = '#0D0D0D'
          ctx.font = '500 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          ctx.textAlign = 'left'
          p.lines.forEach((line, idx) => {
            ctx.fillText(line, bubbleX + padX, textStartY + idx * lineH)
          })
        }
      }

      curY += p.h + msgGap
    }

    // 6. At the very end of the column: "chat with me anonymously" button/pill
    curY += ctaGap - msgGap

    const btnW = 760
    const btnH = ctaButtonH
    const btnX = (W - btnW) / 2
    const btnR = btnH / 2

    // Drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'
    ctx.shadowBlur = 24
    ctx.shadowOffsetY = 8

    ctx.fillStyle = '#FFFFFF'
    roundRect(ctx, btnX, curY, btnW, btnH, btnR)
    ctx.fill()

    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0

    // Button text
    ctx.fillStyle = '#0D0D0D'
    ctx.font = 'bold 36px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('Chat with me anonymously 💬', W / 2, curY + 65)

    // Link URL below button
    if (slug) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
      ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(`tbht.link/send/${slug}`, W / 2, curY + btnH + 42)
    }

    canvas.toBlob((blob) => resolve(blob || new Blob()), 'image/png', 1)
  })
}

function MessageBubbleRow({
  m,
  isMine,
  isPrevSame,
  isNextSame,
  isLastMine,
  bubbleRadius,
  lastReadSentId,
  onReply,
  onOpenFull,
  onRetry,
  onRefreshAudio,
  onOpenActions,
  isAnimated,
  t,
}: {
  m: ConvMsg
  isMine: boolean
  isPrevSame: boolean
  isNextSame: boolean
  isLastMine: boolean
  bubbleRadius: string
  lastReadSentId?: string
  onReply: (m: ConvMsg) => void
  onOpenFull: (url: string) => void
  onRetry: (m: ConvMsg) => void
  onRefreshAudio: (m: ConvMsg) => void
  onOpenActions: (m: ConvMsg) => void
  isAnimated: boolean
  t: any
}) {
  const [dragOffset, setDragOffset] = useState(0)
  const touchStartX = useRef(0)
  const touchStartY = useRef(0)
  const isDragging = useRef(false)
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Long press (or right click) on my own message: edit, delete
  const hasActions = isMine && !m._status && !m.deleted_at

  const cancelPress = () => {
    if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null }
  }
  useEffect(() => cancelPress, [])

  const handleTouchStart = (e: React.TouchEvent) => {
    if (m._status || m.deleted_at) return // no swipe-to-reply on a message the server has not saved yet
    touchStartX.current = e.touches[0].clientX
    touchStartY.current = e.touches[0].clientY
    isDragging.current = true
    if (hasActions) {
      cancelPress()
      pressTimer.current = setTimeout(() => {
        pressTimer.current = null
        isDragging.current = false
        setDragOffset(0)
        try { navigator.vibrate?.(20) } catch {}
        onOpenActions(m)
      }, 450)
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging.current) return
    const deltaX = e.touches[0].clientX - touchStartX.current
    if (Math.abs(deltaX) > 8 || Math.abs(e.touches[0].clientY - touchStartY.current) > 8) cancelPress()
    if (deltaX > 0) {
      setDragOffset(Math.min(deltaX * 0.55, 65))
    } else {
      setDragOffset(0)
    }
  }

  const handleTouchEnd = () => {
    cancelPress()
    if (!isDragging.current) return
    isDragging.current = false
    if (dragOffset >= 40) {
      try { navigator.vibrate?.(20) } catch {}
      onReply(m)
    }
    setDragOffset(0)
  }

  const scrollToRepliedMessage = (replyId?: string | null) => {
    if (!replyId) return
    const target = document.getElementById(`msg-${replyId}`)
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      target.classList.add('opacity-50')
      setTimeout(() => target.classList.remove('opacity-50'), 600)
    }
  }

  const photoUrls = extractPhotoUrls(m.photos, m.image_url)

  return (
    <div
      id={`msg-${m.id}`}
      className={`relative group flex flex-col ${hasActions ? 'touch-select-none' : ''} ${isMine ? 'items-end' : 'items-start'} ${isPrevSame ? 'mt-1' : 'mt-2.5'} ${isAnimated ? 'msg-appear' : ''} ${m._status === 'sending' ? 'opacity-60' : ''}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => { cancelPress(); isDragging.current = false; setDragOffset(0) }}
      onContextMenu={hasActions ? e => { e.preventDefault(); cancelPress(); onOpenActions(m) } : undefined}
      style={{
        // Otherwise a long press on a phone selects the text instead of opening the menu
        ...(hasActions ? { WebkitTouchCallout: 'none' } : null),
        transform: dragOffset > 0 ? `translateX(${dragOffset}px)` : 'none',
        transition: isDragging.current ? 'none' : 'transform 200ms cubic-bezier(0.2, 0.9, 0.2, 1)',
      }}
    >
      {/* Swipe Reply Icon (slides from the left when dragged) */}
      <div
        className="absolute left-[-36px] top-1/2 -translate-y-1/2 pointer-events-none transition-opacity"
        style={{
          opacity: Math.min(dragOffset / 35, 1),
          transform: `translateY(-50%) scale(${Math.min(dragOffset / 35, 1)})`,
        }}
      >
        <div className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${dragOffset >= 40 ? 'bg-[#0D0D0D] text-white' : 'bg-[#E5E5EA] text-[#8E8E93]'}`}>
          <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path d="M9 14l-5-5 5-5M4 9h10a5 5 0 0 1 5 5v3" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
      </div>

      {/* Desktop Hover Actions Button (my messages) */}
      {hasActions && (
        <button
          type="button"
          onClick={() => onOpenActions(m)}
          aria-label={t.messageOptions || 'Message options'}
          title={t.messageOptions || 'Message options'}
          className="hidden group-hover:flex focus-visible:flex absolute top-1/2 -translate-y-1/2 left-8 w-6 h-6 rounded-full bg-black/10 hover:bg-black/20 text-[#0D0D0D] items-center justify-center transition-transform active:scale-90 z-20"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="2.2" /><circle cx="12" cy="12" r="2.2" /><circle cx="19" cy="12" r="2.2" />
          </svg>
        </button>
      )}

      {/* Desktop Hover Reply Button */}
      {!m.deleted_at && <button
        type="button"
        onClick={() => onReply(m)}
        className={`hidden group-hover:flex absolute top-1/2 -translate-y-1/2 ${isMine ? 'left-0' : 'right-0'} w-6 h-6 rounded-full bg-black/10 hover:bg-black/20 text-[#0D0D0D] items-center justify-center transition-transform active:scale-90 z-20`}
        title="Répondre"
      >
        <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
          <path d="M9 14l-5-5 5-5M4 9h10a5 5 0 0 1 5 5v3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>}

      {m.deleted_at ? (
        <div
          className="max-w-[82%] sm:max-w-[75%] px-4 py-2.5 border border-dashed border-[#D1D1D6]"
          style={{ borderRadius: bubbleRadius }}
        >
          <p className="text-[14px] italic text-[#8E8E93]">{t.messageDeleted || 'Message deleted'}</p>
        </div>
      ) : /* Sticker: no bubble around it */
      m.sticker_id && m.gif_url ? (
        <div className={`flex flex-col gap-1 ${isMine ? 'items-end' : 'items-start'}`}>
          {m.reply_to_content && (
            <button
              type="button"
              onClick={() => scrollToRepliedMessage(m.reply_to_id)}
              className="max-w-[240px] px-3 py-1.5 rounded-2xl bg-[#F2F2F4] text-left text-[12px] leading-snug text-[#6E6E73] line-clamp-2"
            >
              {cleanReplyPreview(m.reply_to_content)}
            </button>
          )}
          <img
            src={m.gif_url}
            alt={STICKER_PREVIEW_TEXT}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="w-[160px] h-[160px] object-contain"
          />
        </div>
      ) : /* Media: GIF */
      m.gif_url ? (
        <div
          className="max-w-[240px] shadow-sm overflow-hidden flex flex-col transition-all"
          style={{
            background: isMine
              ? 'linear-gradient(145deg, #000000 0%, #303030 100%)'
              : '#F2F2F4',
            borderRadius: bubbleRadius,
            border: isMine ? '1.5px solid rgba(255,255,255,0.12)' : '1px solid #E8E8E8',
          }}
        >
          {m.reply_to_content && (
            <div
              onClick={() => scrollToRepliedMessage(m.reply_to_id)}
              className={`px-3.5 pt-2 pb-2 cursor-pointer transition-colors border-b select-none ${
                isMine
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] border-white/15'
                  : 'bg-black/[0.05] hover:bg-black/[0.08] border-black/[0.08]'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <svg width="11" height="11" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" className={isMine ? 'text-white/70 shrink-0' : 'text-[#8E8E93] shrink-0'}>
                  <path d="M9 14l-5-5 5-5M4 9h10a5 5 0 0 1 5 5v3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span className={`text-[10px] font-bold uppercase tracking-wider ${isMine ? 'text-white/70' : 'text-[#6E6E73]'}`}>
                  Réponse
                </span>
              </div>
              <p
                className={`text-[12px] leading-snug line-clamp-2 ${isMine ? 'text-white/90' : 'text-[#1C1C1E]'}`}
                style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {cleanReplyPreview(m.reply_to_content)}
              </p>
            </div>
          )}
          <img
            src={gifSrc(m.gif_url)}
            alt="GIF"
            loading="lazy"
            decoding="async"
            className="w-full block min-h-[120px] bg-black/5"
          />
        </div>
      ) : (m.audio_path || m.audio_url) ? (
        <div
          className="max-w-[82%] sm:max-w-[75%] shadow-sm overflow-hidden flex flex-col transition-all"
          style={{
            background: isMine
              ? 'linear-gradient(145deg, #000000 0%, #303030 100%)'
              : '#F2F2F4',
            borderRadius: bubbleRadius,
          }}
        >
          {m.reply_to_content && (
            <div
              onClick={() => scrollToRepliedMessage(m.reply_to_id)}
              className={`px-3.5 pt-2 pb-2 cursor-pointer transition-colors border-b select-none ${
                isMine
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] border-white/15'
                  : 'bg-black/[0.05] hover:bg-black/[0.08] border-black/[0.08]'
              }`}
            >
              <p
                className={`text-[12px] leading-snug line-clamp-2 ${isMine ? 'text-white/90' : 'text-[#1C1C1E]'}`}
                style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {cleanReplyPreview(m.reply_to_content)}
              </p>
            </div>
          )}
          <VoicePlayer
            src={m.audio_url}
            durationMs={m.audio_duration_ms}
            dark={isMine}
            onExpired={m._status ? undefined : () => onRefreshAudio(m)}
          />
        </div>
      ) : photoUrls.length > 0 ? (
        <div
          className="max-w-[260px] shadow-sm overflow-hidden flex flex-col transition-all"
          style={{
            background: isMine
              ? 'linear-gradient(145deg, #000000 0%, #303030 100%)'
              : '#F2F2F4',
            borderRadius: bubbleRadius,
            border: isMine ? '1.5px solid rgba(255,255,255,0.12)' : '1px solid #E8E8E8',
          }}
        >
          {m.reply_to_content && (
            <div
              onClick={() => scrollToRepliedMessage(m.reply_to_id)}
              className={`px-3.5 pt-2 pb-2 cursor-pointer transition-colors border-b select-none ${
                isMine
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] border-white/15'
                  : 'bg-black/[0.05] hover:bg-black/[0.08] border-black/[0.08]'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <svg width="11" height="11" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" className={isMine ? 'text-white/70 shrink-0' : 'text-[#8E8E93] shrink-0'}>
                  <path d="M9 14l-5-5 5-5M4 9h10a5 5 0 0 1 5 5v3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span className={`text-[10px] font-bold uppercase tracking-wider ${isMine ? 'text-white/70' : 'text-[#6E6E73]'}`}>
                  Réponse
                </span>
              </div>
              <p
                className={`text-[12px] leading-snug line-clamp-2 ${isMine ? 'text-white/90' : 'text-[#1C1C1E]'}`}
                style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {cleanReplyPreview(m.reply_to_content)}
              </p>
            </div>
          )}
          {m.content && (
            <div className="px-4 py-2.5">
              <p
                style={{
                  color: isMine ? '#FFFFFF' : '#0D0D0D',
                  fontSize: '15px',
                  lineHeight: '1.45',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {m.content}
              </p>
            </div>
          )}
          {photoUrls.map((photoUrl) => (
            <img
              key={`${m.id}-${photoUrl}`}
              src={photoUrl}
              alt="Photo"
              className="w-full block object-cover cursor-pointer"
              onClick={() => onOpenFull(photoUrl)}
            />
          ))}
        </div>
      ) : m.content ? (
        m.reply_to_content ? (
          /* 1 Single box divided into two compartments: upper = referenced message, lower = sent message */
          <div
            className="max-w-[82%] sm:max-w-[75%] min-w-[150px] shadow-sm overflow-hidden flex flex-col transition-all"
            style={{
              background: isMine
                ? 'linear-gradient(145deg, #000000 0%, #303030 100%)'
                : '#F2F2F4',
              borderRadius: bubbleRadius,
            }}
          >
            {/* Compartiment supérieur : message auquel on répond */}
            <div
              onClick={() => scrollToRepliedMessage(m.reply_to_id)}
              className={`px-3.5 pt-2 pb-2 cursor-pointer transition-colors border-b select-none ${
                isMine
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] border-white/15'
                  : 'bg-black/[0.05] hover:bg-black/[0.08] border-black/[0.08]'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <svg width="11" height="11" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" className={isMine ? 'text-white/70 shrink-0' : 'text-[#8E8E93] shrink-0'}>
                  <path d="M9 14l-5-5 5-5M4 9h10a5 5 0 0 1 5 5v3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span className={`text-[10px] font-bold uppercase tracking-wider ${isMine ? 'text-white/70' : 'text-[#6E6E73]'}`}>
                  Réponse
                </span>
              </div>
              <p
                className={`text-[12px] leading-snug line-clamp-2 ${isMine ? 'text-white/90' : 'text-[#1C1C1E]'}`}
                style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {cleanReplyPreview(m.reply_to_content)}
              </p>
            </div>

            {/* Compartiment inférieur : message envoyé */}
            <div className="px-4 py-2.5">
              <p
                style={{
                  color: isMine ? '#FFFFFF' : '#0D0D0D',
                  fontSize: '15px',
                  lineHeight: '1.45',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {m.content}
              </p>
            </div>
          </div>
        ) : (
          <div
            className="max-w-[82%] sm:max-w-[75%] px-4 py-2.5 shadow-sm transition-all"
            style={{
              background: isMine
                ? 'linear-gradient(145deg, #000000 0%, #303030 100%)'
                : '#F2F2F4',
              borderRadius: bubbleRadius,
            }}
          >
            <p
              style={{
                color: isMine ? '#FFFFFF' : '#0D0D0D',
                fontSize: '15px',
                lineHeight: '1.45',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {m.content}
            </p>
          </div>
        )
      ) : null}

      {/* Message status (time, read, sent) */}
      {(!isNextSame || isLastMine || m._status || (m.edited_at && !m.deleted_at)) && (
        <div className={`flex items-center gap-1 mt-1 px-1 ${isMine ? 'flex-row-reverse' : ''}`}>
          <span className="text-[10px] text-[#A0A0A5]">{formatMessageTime(m.created_at)}</span>
          {m.edited_at && !m.deleted_at && (
            <span className="text-[10px] text-[#A0A0A5]">{t.messageEdited || 'edited'}</span>
          )}
          {m._status === 'failed' ? (
            <button
              type="button"
              onClick={() => onRetry(m)}
              className="text-[11px] font-semibold text-[#FF3B30] flex items-center gap-1 active:opacity-60"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v6M12 16.5v.5" strokeLinecap="round" />
              </svg>
              {t.sendFailed || "Non envoyé"} · {t.retryBtn || 'Réessayer'}
            </button>
          ) : m._status === 'sending' ? (
            <span className="text-[10px] text-[#A0A0A5]">{t.sendingMsg || 'Envoi…'}</span>
          ) : (
            <>
              {isMine && !m.deleted_at && m.id === lastReadSentId && (
                <span className="text-[10px] text-[#2AC642] font-medium">{t.read || 'Lu'}</span>
              )}
              {isMine && !m.deleted_at && m.id !== lastReadSentId && isLastMine && (
                <span className="text-[10px] text-[#A0A0A5]">{t.sent || 'Envoyé'}</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default function ChatPage({
  onUnreadChange,
  profile,
  initialConversationId,
  onClearInitialConversation,
}: {
  onUnreadChange?: (has: boolean) => void
  profile?: UserProfile | null
  initialConversationId?: string | null
  onClearInitialConversation?: () => void
}) {
  const { t, locale } = useTranslation()
  const safety = getSafetyText(locale)
  const safetyBusyRef = useRef(false)
  const [convs, setConvs]           = useState<Conversation[]>([])
  const [loading, setLoading]       = useState(true)
  const [myUserId, setMyUserId]     = useState<string | null>(profile?.user_id ?? null)
  const myUserIdRef                 = useRef<string | null>(profile?.user_id ?? null)
  const [selected, setSelected]     = useState<Conversation | null>(null)
  const [msgs, setMsgs]             = useState<ConvMsg[]>([])
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [input, setInput]           = useState('')
  const [sending, setSending]       = useState(false)
  const voice = useVoiceRecorder()
  const [voiceSupported, setVoiceSupported] = useState(false)
  useEffect(() => { setVoiceSupported(isVoiceRecordingSupported()) }, [])
  // Voice notes are for the account owner only (participant_1): the anonymous side would be
  // recognised by their voice. The API and the database enforce this too.
  const canSendVoice = voiceSupported && !!selected && !!myUserId && selected.participant_1 === myUserId
  const voiceCancel = voice.cancel
  useEffect(() => { voiceCancel() }, [selected?.id, voiceCancel])
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const [showImageFull, setShowImageFull] = useState(false)
  const [fullImageUrl, setFullImageUrl] = useState<string | null>(null)
  const [shareCardBusy, setShareCardBusy] = useState(false)

  // Favorites, names, last-seen
  const [favorites, setFavorites]   = useState<Set<string>>(new Set())
  const [convNames, setConvNames]   = useState<Record<string, string>>({})
  const [lastSeenAt, setLastSeenAt] = useState<Record<string, number>>({})

  // GIF picker
  const [showGifPicker, setShowGifPicker] = useState(false)

  // Photo upload
  const [selectedImage, setSelectedImage] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [showImageEditor, setShowImageEditor] = useState(false)
  const origFileRef = useRef<File | null>(null)

  // Rename modal & options menu
  const [renameConvId, setRenameConvId]   = useState<string | null>(null)
  const [renameValue, setRenameValue]     = useState('')
  const [showMenu, setShowMenu]           = useState(false)
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reply state
  const [replyingTo, setReplyingTo]       = useState<ConvMsg | null>(null)

  // Edit / delete my own messages
  const [actionsFor, setActionsFor]       = useState<ConvMsg | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [editing, setEditing]             = useState<ConvMsg | null>(null)
  const [actionBusy, setActionBusy]       = useState(false)
  const [actionError, setActionError]     = useState<string | null>(null)
  const draftBeforeEditRef = useRef('')

  // Typing indicator
  const [peerTyping, setPeerTyping]       = useState(false)
  const peerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const myTypingTimeoutRef   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isTypingBroadcasted  = useRef(false)

  // Auto-expanding textarea
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const adjustTextareaHeight = () => {
    if (!textareaRef.current) return
    textareaRef.current.style.height = 'auto'
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setInput(val)
    adjustTextareaHeight()

    if (channelRef.current && myUserId) {
      if (!isTypingBroadcasted.current) {
        isTypingBroadcasted.current = true
        channelRef.current.send({
          type: 'broadcast',
          event: 'typing',
          payload: { isTyping: true, userId: myUserId },
        }).catch(() => {})
      }
      if (myTypingTimeoutRef.current) clearTimeout(myTypingTimeoutRef.current)
      myTypingTimeoutRef.current = setTimeout(() => {
        isTypingBroadcasted.current = false
        channelRef.current?.send({
          type: 'broadcast',
          event: 'typing',
          payload: { isTyping: false, userId: myUserId },
        }).catch(() => {})
      }, 2000)
    }
  }

  const clearTyping = () => {
    if (myTypingTimeoutRef.current) clearTimeout(myTypingTimeoutRef.current)
    if (isTypingBroadcasted.current && channelRef.current && myUserId) {
      isTypingBroadcasted.current = false
      channelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: { isTyping: false, userId: myUserId },
      }).catch(() => {})
    }
  }

  const bottomRef    = useRef<HTMLDivElement>(null)
  const messagesContainerRef = useRef<HTMLDivElement>(null)

  const scrollToBottom = useCallback((smooth = true) => {
    if (!messagesContainerRef.current) return
    messagesContainerRef.current.scrollTo({
      top: messagesContainerRef.current.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    })
  }, [])
  const channelRef   = useRef<ReturnType<typeof supabaseClient.channel> | null>(null)
  const pollRef      = useRef<ReturnType<typeof setInterval> | null>(null)
  const listPollRef  = useRef<ReturnType<typeof setInterval> | null>(null)
  const selectedRef  = useRef<Conversation | null>(null)
  const msgsRef      = useRef<ConvMsg[]>([])
  const realtimeOkRef = useRef(false)
  const pollNewMessagesRef = useRef<() => Promise<void>>(async () => {})
  const [animatingIds, setAnimatingIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    setPortalTarget(document.getElementById('app-shell') || document.body)
    setFavorites(loadFavorites())
    setConvNames(loadNames())
    setLastSeenAt(loadLastSeen())
  }, [])

  const openFullImage = (url: string) => {
    setFullImageUrl(url)
    setShowImageFull(true)
  }

  const fetchConvs = useCallback(async () => {
    try {
      const r = await apiFetch('/api/conversations')
      const d = await r.json()
      const list: Conversation[] = d.conversations ?? []
      setConvs(list)
      const uid = d.userId ?? null
      setMyUserId(uid)
      myUserIdRef.current = uid
      return list
    } catch { return [] }
  }, [])

  const checkUnread = useCallback((list: Conversation[], seen: Record<string, number>, currentUserId?: string | null) => {
    const uid = currentUserId ?? myUserIdRef.current
    const hasAny = list.some(c => {
      if (!c.last_message_at) return false
      // L'utilisateur ne doit pas recevoir de notification s'il a envoyé le dernier message
      if (uid && c.last_sender_id === uid) return false
      const t = new Date(c.last_message_at).getTime()
      return t > (seen[c.id] ?? 0)
    })
    onUnreadChange?.(hasAny)
  }, [onUnreadChange])

  useEffect(() => {
    fetchConvs().then(list => {
      setLoading(false)
      // Check unread after initial load
      checkUnread(list, loadLastSeen(), myUserIdRef.current)
    })

    // Poll conversation list to detect new messages (was every 3 s, even in background)
    const refreshList = () => {
      fetchConvs().then(list => {
        checkUnread(list, loadLastSeen(), myUserIdRef.current)
      })
    }
    listPollRef.current = setInterval(() => {
      if (document.hidden) return
      refreshList()
    }, 10000)

    // Catch up right away when the user comes back to the app
    const onVisible = () => {
      if (document.hidden) return
      refreshList()
      if (selectedRef.current) pollNewMessagesRef.current()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      if (listPollRef.current) clearInterval(listPollRef.current)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchConvs, checkUnread])

  useEffect(() => { msgsRef.current = msgs }, [msgs])

  // Re-check unread whenever convs, lastSeenAt, or myUserId change
  useEffect(() => {
    checkUnread(convs, lastSeenAt, myUserId)
  }, [convs, lastSeenAt, myUserId, checkUnread])

  const toggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setFavorites(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      saveFavorites(next)
      return next
    })
  }

  const openRename = (conv: Conversation, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setRenameConvId(conv.id)
    setRenameValue(convNames[conv.id] ?? conv.last_message ?? '')
  }

  const commitRename = () => {
    if (!renameConvId) return
    const trimmed = renameValue.trim()
    setConvNames(prev => {
      const next = { ...prev }
      if (trimmed) next[renameConvId] = trimmed
      else delete next[renameConvId]
      saveNames(next)
      return next
    })
    setRenameConvId(null)
  }

  const convDisplayName = (conv: Conversation) =>
    convNames[conv.id] ||
    (conv.other_user?.username ? `@${conv.other_user.username}` : null) ||
    (conv.original_message_content ? truncate(conv.original_message_content, 60) : conv.last_message) ||
    'New conversation'

  function truncate(s: string, n = 60) {
    if (!s) return ''
    return s.length > n ? s.slice(0, n - 1).trim() + '…' : s
  }

  const sortedConvs = [...convs].sort((a, b) => {
    const aFav = favorites.has(a.id) ? 1 : 0
    const bFav = favorites.has(b.id) ? 1 : 0
    if (bFav !== aFav) return bFav - aFav
    const aT = a.last_message_at ? new Date(a.last_message_at).getTime() : 0
    const bT = b.last_message_at ? new Date(b.last_message_at).getTime() : 0
    return bT - aT
  })

  const fetchNewMessages = async () => {
    const conv = selectedRef.current
    if (!conv) return
    // Ask only for messages from 1 min before the newest confirmed one (the margin
    // covers rows committed slightly out of order); duplicates are dropped by id.
    const lastConfirmed = [...msgsRef.current].reverse().find(m => !m._status)
    const after = lastConfirmed ? new Date(new Date(lastConfirmed.created_at).getTime() - 60_000).toISOString() : null
    try {
      const res = await apiFetch(`/api/conversations/${conv.id}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`)
      if (!res.ok) return
      const data = await res.json()
      if (selectedRef.current?.id !== conv.id) return
      const fetched: ConvMsg[] = (data.messages ?? []).map((m: any) => {
        const parsedPhotos = extractPhotoUrls(m.photos, m.image_url)
        return {
          ...m,
          photos: parsedPhotos,
          image_url: m.image_url || (parsedPhotos.length > 0 ? parsedPhotos[0] : null),
        }
      })
      const readIds = new Set(fetched.filter(m => m.is_read).map(m => m.id))
      setMsgs(prev => {
        // Keep read receipts in sync too ("Lu" under the last sent message)
        let next = prev.map(m => (!m.is_read && readIds.has(m.id)) ? { ...m, is_read: true } : m)
        const added: string[] = []
        for (const f of fetched) {
          next = applyMessageChange(next, f)
          const merged = mergeIncoming(next, f)
          if (!merged) continue
          if (merged.length > next.length) added.push(f.id)
          next = merged
        }
        if (added.length > 0) {
          setAnimatingIds(ids => {
            const s = new Set(ids)
            added.forEach(id => s.add(id))
            setTimeout(() => setAnimatingIds(cur => { const c = new Set(cur); added.forEach(id => c.delete(id)); return c }), 800)
            return s
          })
          setTimeout(() => scrollToBottom(true), 50)
        }
        const changed = next.length !== prev.length || next.some((m, i) => m !== prev[i])
        return changed ? next : prev
      })
    } catch {}
  }
  pollNewMessagesRef.current = fetchNewMessages
  const pollNewMessages = () => pollNewMessagesRef.current()

  const openConv = async (conv: Conversation) => {
    // Tear down previous subscription + poll
    if (channelRef.current) { supabaseClient.removeChannel(channelRef.current).catch(() => {}); channelRef.current = null }
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
    realtimeOkRef.current = false

    selectedRef.current = conv
    setSelected(conv)
    setMsgs([])
    setLoadingMsgs(true)

    // Mark as seen
    const now = Date.now()
    setLastSeenAt(prev => {
      const next = { ...prev, [conv.id]: now }
      saveLastSeen(next)
      return next
    })

    let loaded: ConvMsg[] = []
    try {
      const r = await apiFetch(`/api/conversations/${conv.id}/messages`)
      const d = await r.json()
      loaded = d.messages ?? []
    } catch (err) {
      console.error('Load messages error:', err)
    }
    // The user may have opened another conversation while this one was loading
    if (selectedRef.current?.id !== conv.id) return
    setMsgs(loaded)
    setLoadingMsgs(false)
    setTimeout(() => scrollToBottom(false), 50)

    // Mark incoming messages as read
    apiFetch(`/api/conversations/${conv.id}/read`, { method: 'POST' }).catch(() => {})

    // Realtime subscription (Broadcast + Postgres Changes)
    const ch = supabaseClient.channel(`conv-${conv.id}`, {
      config: { broadcast: { self: false } },
    })

    // 1. Instant WebSocket broadcast for new messages (< 50ms)
    ch.on('broadcast', { event: 'new_message' }, payload => {
      const rawMsg = payload.payload?.message as any
      if (!rawMsg) return
      const parsedPhotos = extractPhotoUrls(rawMsg.photos, rawMsg.image_url)
      const newMsg: ConvMsg = {
        ...rawMsg,
        photos: parsedPhotos,
        image_url: rawMsg.image_url || (parsedPhotos.length > 0 ? parsedPhotos[0] : null),
      }
      setMsgs(prev => {
        const merged = mergeIncoming(prev, newMsg)
        if (!merged) return prev
        if (merged.length === prev.length) return merged // our own pending bubble, now confirmed
        setAnimatingIds(ids => {
          const next = new Set(ids)
          next.add(newMsg.id)
          setTimeout(() => setAnimatingIds(cur => { const s = new Set(cur); s.delete(newMsg.id); return s }), 800)
          return next
        })
        return merged
      })
      setPeerTyping(false)
      setTimeout(() => scrollToBottom(true), 50)
      setMyUserId(uid => {
        if (uid && newMsg.sender_id !== uid) {
          apiFetch(`/api/conversations/${conv.id}/read`, { method: 'POST' }).catch(() => {})
        }
        return uid
      })
    })

    // 2. Instant WebSocket broadcast for typing indicator
    ch.on('broadcast', { event: 'typing' }, payload => {
      const { isTyping, userId } = payload.payload || {}
      setMyUserId(uid => {
        if (userId && userId !== uid) {
          setPeerTyping(!!isTyping)
          if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current)
          if (isTyping) {
            setTimeout(() => scrollToBottom(true), 50)
            peerTypingTimeoutRef.current = setTimeout(() => {
              setPeerTyping(false)
            }, 4000)
          }
        }
        return uid
      })
    })

    // 3. Postgres changes (database truth)
    ch
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'conversation_messages',
        filter: `conversation_id=eq.${conv.id}`,
      }, payload => {
        const rawMsg = payload.new as any
        const parsedPhotos = extractPhotoUrls(rawMsg.photos, rawMsg.image_url)
        const newMsg: ConvMsg = {
          ...rawMsg,
          photos: parsedPhotos,
          image_url: rawMsg.image_url || (parsedPhotos.length > 0 ? parsedPhotos[0] : null),
        }
        setMsgs(prev => {
          const merged = mergeIncoming(prev, newMsg)
          if (!merged) return prev
          if (merged.length === prev.length) return merged // our own pending bubble, now confirmed
          // mark for animation
          setAnimatingIds(ids => {
            const next = new Set(ids)
            next.add(newMsg.id)
            setTimeout(() => setAnimatingIds(cur => { const s = new Set(cur); s.delete(newMsg.id); return s }), 800)
            return next
          })
          return merged
        })
        setPeerTyping(false)
        if (newMsg.audio_path && !newMsg.audio_url) refreshAudioUrlRef.current(newMsg)
        setTimeout(() => scrollToBottom(true), 50)
        setMyUserId(uid => {
          if (uid && newMsg.sender_id !== uid) {
            apiFetch(`/api/conversations/${conv.id}/read`, { method: 'POST' }).catch(() => {})
          }
          return uid
        })
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'conversation_messages',
        filter: `conversation_id=eq.${conv.id}`,
      }, payload => {
        const updated = payload.new as ConvMsg
        setMsgs(prev => applyMessageChange(
          prev.map(m => m.id === updated.id ? { ...m, is_read: m.is_read || updated.is_read } : m),
          updated,
        ))
      })
      .subscribe(status => {
        realtimeOkRef.current = status === 'SUBSCRIBED'
      })

    channelRef.current = ch

    // Polling is only a safety net for realtime. It used to download the whole
    // conversation every second; now it asks for new messages only, every 4 s while
    // realtime is down, every 20 s while it works, and never while the app is hidden.
    let tick = 0
    pollRef.current = setInterval(() => {
      if (!selectedRef.current || document.hidden) return
      tick++
      if (realtimeOkRef.current && tick % 5 !== 0) return
      pollNewMessages()
    }, 4000)
  }

  const closeConv = () => {
    clearTyping()
    if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current)
    setPeerTyping(false)
    setReplyingTo(null)
    if (editing) cancelEdit()
    closeActions()
    setActionError(null)
    if (channelRef.current) { supabaseClient.removeChannel(channelRef.current).catch(() => {}); channelRef.current = null }
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
    selectedRef.current = null
    setSelected(null)
    setMsgs([])
    setShowGifPicker(false)
    setShowMenu(false)
    onClearInitialConversation?.()
    // Refresh list on close to pick up any new last_message_at
    fetchConvs()
  }

  // Auto-open target conversation if opened from ReadPageScreen
  useEffect(() => {
    if (!initialConversationId) return
    let active = true

    const openTarget = async () => {
      if (selectedRef.current?.id === initialConversationId) return

      let list = convs
      if (list.length === 0) {
        list = await fetchConvs()
      }
      let found = list.find(c => c.id === initialConversationId)
      if (!found) {
        list = await fetchConvs()
        found = list.find(c => c.id === initialConversationId)
      }

      if (!active) return

      if (found) {
        openConv(found)
      } else {
        const placeholderConv: Conversation = {
          id: initialConversationId,
          created_at: new Date().toISOString(),
          last_message_at: null,
          last_message: null,
          original_message_id: null,
          participant_1: myUserIdRef.current,
          participant_2: null,
        }
        openConv(placeholderConv)
      }
    }

    openTarget()

    return () => {
      active = false
    }
  }, [initialConversationId, convs, fetchConvs])

  const [deletingId, setDeletingId] = useState<string | null>(null)

  const deleteConversation = async (convId: string) => {
    const ok = window.confirm(safety.deleteChatConfirm)
    if (!ok) return
    setDeletingId(convId)
    // optimistic UI remove
    setConvs(prev => prev.filter(c => c.id !== convId))
    if (selected?.id === convId) {
      closeConv()
    }
    try {
      const res = await apiFetch(`/api/conversations/${convId}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.error || 'Delete failed')
      }
    } catch (e) {
      console.error('Delete conversation error', e)
      window.alert(safety.actionFailed)
      // reload list if delete failed
      fetchConvs()
    } finally {
      setDeletingId(null)
    }
  }

  const reportConversation = async (convId: string) => {
    if (safetyBusyRef.current || !window.confirm(safety.reportChatConfirm)) return
    safetyBusyRef.current = true
    try {
      const { error } = await supabaseClient.rpc('report_conversation', { p_conversation_id: convId })
      if (error) throw error
      window.alert(safety.reported)
    } catch (e) {
      console.error('Report conversation error', e)
      window.alert(safety.actionFailed)
    } finally {
      safetyBusyRef.current = false
    }
  }

  const blockConversation = async (convId: string) => {
    if (safetyBusyRef.current || !window.confirm(safety.blockChatConfirm)) return
    safetyBusyRef.current = true
    try {
      const { error } = await supabaseClient.rpc('block_conversation', { p_conversation_id: convId })
      if (error) throw error
      setConvs(prev => prev.filter(c => c.id !== convId))
      if (selectedRef.current?.id === convId) closeConv()
      window.alert(safety.blocked)
    } catch (e) {
      console.error('Block conversation error', e)
      window.alert(safety.actionFailed)
    } finally {
      safetyBusyRef.current = false
    }
  }

  useEffect(() => () => {
    if (channelRef.current) supabaseClient.removeChannel(channelRef.current).catch(() => {})
    if (pollRef.current) clearInterval(pollRef.current)
    if (listPollRef.current) clearInterval(listPollRef.current)
  }, [])

  const replyPreviewOf = (m: ConvMsg) =>
    m.content || (m.sticker_id ? STICKER_PREVIEW_TEXT : m.photos?.length ? 'Photo' : m.gif_url ? 'GIF' : m.audio_path ? VOICE_PREVIEW_TEXT : 'Message')

  // Sends a text or GIF message. The bubble shows right away; if the request fails
  // it stays in the list marked "Non envoyé · Réessayer" instead of vanishing.
  const deliverMessage = async (convId: string, tempId: string, payload: OutgoingPayload) => {
    setMsgs(prev => prev.map(m => m.id === tempId ? { ...m, _status: 'sending' as const } : m))
    try {
      if (payload.voice && !payload.audio_path) {
        const form = new FormData()
        form.append('file', payload.voice, `voice.${payload.audio_mime?.includes('mp4') ? 'm4a' : 'webm'}`)
        form.append('conversation_id', convId)
        const up = await apiFetch('/api/upload-voice', { method: 'POST', body: form })
        const upData = await up.json().catch(() => ({}))
        if (!up.ok || !upData?.path) throw new Error(upData?.error || `HTTP ${up.status}`)
        payload = { ...payload, audio_path: upData.path, audio_mime: upData.mime || payload.audio_mime }
        const uploaded = payload
        setMsgs(prev => prev.map(m => m.id === tempId ? { ...m, _payload: uploaded } : m))
      }
      const { voice: _localVoice, ...body } = payload
      const r = await apiFetch(`/api/conversations/${convId}/messages`, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok || !data?.message) throw new Error(data?.error || `HTTP ${r.status}`)
      const message: ConvMsg = data.message

      // Realtime or polling may already have put the server copy in the list
      setMsgs(prev => {
        const temp = prev.find(m => m.id === tempId)
        if (temp?.audio_url?.startsWith('blob:')) {
          const localUrl = temp.audio_url
          setTimeout(() => URL.revokeObjectURL(localUrl), 1000)
        }
        return prev.some(m => m.id === message.id)
          ? prev.filter(m => m.id !== tempId)
          : prev.map(m => m.id === tempId ? message : m)
      })
      setConvs(prev => prev.map(c => c.id === convId
        ? { ...c, last_message: payload.content || (payload.gif_url ? 'GIF' : payload.audio_path ? VOICE_PREVIEW_TEXT : 'Message'), last_message_at: new Date().toISOString(), last_sender_id: myUserIdRef.current }
        : c))
      setLastSeenAt(prev => {
        const next = { ...prev, [convId]: Date.now() }
        saveLastSeen(next)
        return next
      })
      channelRef.current?.send({
        type: 'broadcast',
        event: 'new_message',
        payload: { message },
      }).catch(() => {})
    } catch (err) {
      console.error('Send message error:', err)
      setMsgs(prev => prev.map(m => m.id === tempId ? { ...m, _status: 'failed' as const } : m))
    }
  }

  const queueMessage = (payload: OutgoingPayload, localAudioUrl?: string) => {
    const conv = selectedRef.current
    if (!conv) return
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const temp: ConvMsg = {
      id: tempId,
      sender_id: myUserIdRef.current ?? myUserId ?? '',
      content: payload.content ?? '',
      gif_url: payload.gif_url ?? null,
      created_at: new Date().toISOString(),
      is_read: false,
      reply_to_id: payload.reply_to_id,
      reply_to_content: payload.reply_to_content,
      audio_url: localAudioUrl ?? null,
      audio_duration_ms: payload.audio_duration_ms ?? null,
      audio_mime: payload.audio_mime ?? null,
      _status: 'sending',
      _payload: payload,
    }
    setMsgs(prev => [...prev, temp])
    setTimeout(() => scrollToBottom(true), 50)
    deliverMessage(conv.id, tempId, payload)
  }

  const retryMessage = (m: ConvMsg) => {
    const conv = selectedRef.current
    if (!conv || !m._payload || m._status !== 'failed') return
    deliverMessage(conv.id, m.id, m._payload)
  }

  const closeActions = () => {
    setActionsFor(null)
    setConfirmingDelete(false)
  }

  const setComposerText = (text: string) => {
    setInput(text)
    setTimeout(adjustTextareaHeight, 0)
  }

  const startEdit = (m: ConvMsg) => {
    closeActions()
    setActionError(null)
    setReplyingTo(null)
    setShowGifPicker(false)
    if (!editing) draftBeforeEditRef.current = input
    setEditing(m)
    setComposerText(m.content ?? '')
    textareaRef.current?.focus()
  }

  /** Leaves edit mode and gives back what was being typed before it. */
  const cancelEdit = () => {
    setEditing(null)
    setComposerText(draftBeforeEditRef.current)
    draftBeforeEditRef.current = ''
  }

  const actionErrorText = (code?: string) => {
    switch (code) {
      case 'edit_window_expired': return t.editWindowExpired || 'A message can only be edited for 15 minutes after it is sent.'
      case 'message_deleted':
      case 'message_not_found': return t.messageGone || 'This message no longer exists.'
      default: return t.messageActionFailed || 'That did not work. Try again.'
    }
  }

  /** Sends an edit or a deletion. The server copy is what gets shown, never an optimistic one. */
  const changeMessage = async (m: ConvMsg, init: RequestInit): Promise<boolean> => {
    const conv = selectedRef.current
    if (!conv || actionBusy) return false
    setActionBusy(true)
    setActionError(null)
    try {
      const r = await apiFetch(`/api/conversations/${conv.id}/messages/${m.id}`, init)
      const data = await r.json().catch(() => ({}))
      if (!r.ok || !data?.message) {
        setActionError(actionErrorText(data?.error))
        return false
      }
      if (selectedRef.current?.id === conv.id) setMsgs(prev => applyMessageChange(prev, data.message))
      fetchConvs() // the preview in the list may have changed
      return true
    } catch (err) {
      console.error('Message action error:', err)
      setActionError(actionErrorText())
      return false
    } finally {
      setActionBusy(false)
    }
  }

  const saveEdit = async () => {
    const text = input.trim()
    if (!editing || !text) return
    if (text === editing.content?.trim()) { cancelEdit(); return }
    clearTyping()
    if (await changeMessage(editing, { method: 'PATCH', body: JSON.stringify({ content: text }) })) cancelEdit()
  }

  const deleteMessage = async (m: ConvMsg) => {
    const ok = await changeMessage(m, { method: 'DELETE' })
    closeActions()
    if (!ok) return
    if (editing?.id === m.id) cancelEdit()
    setReplyingTo(cur => cur?.id === m.id ? null : cur)
  }

  const send = () => {
    if (editing) { saveEdit(); return }
    const text = input.trim()
    if (!text || !selected) return
    const currentReply = replyingTo
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    setReplyingTo(null)
    clearTyping()
    queueMessage({
      content: text,
      reply_to_id: currentReply?.id || null,
      reply_to_content: currentReply ? replyPreviewOf(currentReply) : null,
    })
  }

  const toggleGifPicker = () => {
    if (!showGifPicker) {
      // Drop the virtual keyboard so the sheet takes its place under the input
      textareaRef.current?.blur()
      setTimeout(() => scrollToBottom(true), 60)
    }
    setShowGifPicker(!showGifPicker)
  }

  const sendGif = (gif: GifResult) => {
    if (!selected) return
    const currentReply = replyingTo
    setShowGifPicker(false)
    setReplyingTo(null)
    clearTyping()
    queueMessage({
      gif_url: gif.url,
      reply_to_id: currentReply?.id || null,
      reply_to_content: currentReply ? replyPreviewOf(currentReply) : null,
    })
  }

  const sendVoice = () => {
    if (!selected) return
    const draft = voice.take()
    if (!draft) return
    const currentReply = replyingTo
    setReplyingTo(null)
    queueMessage({
      voice: draft.blob,
      audio_mime: draft.mime,
      audio_duration_ms: draft.durationMs,
      reply_to_id: currentReply?.id || null,
      reply_to_content: currentReply ? replyPreviewOf(currentReply) : null,
    }, draft.url)
  }

  // Voice files are private; the API returns short-lived signed URLs. Messages that came
  // in over realtime have no URL yet, and an open chat can outlive the URL, so fetch a fresh one.
  const refreshAudioUrl = async (m: ConvMsg) => {
    const conv = selectedRef.current
    if (!conv || !m.audio_path) return
    try {
      const r = await apiFetch(`/api/conversations/${conv.id}/messages?after=${encodeURIComponent(m.created_at)}`)
      const d = await r.json().catch(() => ({}))
      const fresh = (d.messages ?? []).find((x: ConvMsg) => x.id === m.id)
      if (fresh?.audio_url) {
        setMsgs(prev => prev.map(x => x.id === m.id ? { ...x, audio_url: fresh.audio_url } : x))
      }
    } catch (err) {
      console.error('Voice URL refresh error:', err)
    }
  }
  const refreshAudioUrlRef = useRef(refreshAudioUrl)
  refreshAudioUrlRef.current = refreshAudioUrl

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    
    // Validate file type
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file')
      return
    }
    
    // Validate file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      alert('Image must be less than 10MB')
      return
    }
    
    // Store original file until editing completes
    origFileRef.current = file

    // Create preview and open editor
    const reader = new FileReader()
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string
      setImagePreview(dataUrl)
      setShowImageEditor(true)
    }
    reader.readAsDataURL(file)
  }

  const uploadImage = async (file: File): Promise<string | null> => {
    try {
      // Ensure we send the user's JWT so the upload route can authenticate
      const { data: { session } } = await supabaseClient.auth.getSession()
      if (!session) {
        alert('Please sign in to upload images')
        return null
      }

      const formData = new FormData()
      formData.append('file', file)

      const response = await apiFetch('/api/upload-image', {
        method: 'POST',
        body: formData,
      })
      
      if (!response.ok) {
        throw new Error('Upload failed')
      }
      
      const data = await response.json()
      return data.url
    } catch (error) {
      console.error('Image upload error:', error)
      return null
    }
  }

  const sendImage = async () => {
    if (!selectedImage || !selected || sending) return

    setSending(true)
    const currentReply = replyingTo
    setReplyingTo(null)
    clearTyping()

    try {
      const imageUrl = await uploadImage(selectedImage)
      if (!imageUrl) {
        alert('Failed to upload image')
        setSending(false)
        return
      }

      const text = input.trim()
      setInput('')
      if (textareaRef.current) textareaRef.current.style.height = 'auto'

      const r = await apiFetch(`/api/conversations/${selected.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: text || '',
          image_url: imageUrl,
          photos: [imageUrl],
          reply_to_id: currentReply?.id || null,
          reply_to_content: currentReply ? replyPreviewOf(currentReply) : null,
        }),
      })
      const { message } = await r.json()
      if (message) {
        const parsedPhotos = extractPhotoUrls(message.photos, message.image_url)
        const normalizedMessage: ConvMsg = {
          ...message,
          photos: parsedPhotos,
          image_url: message.image_url || (parsedPhotos.length > 0 ? parsedPhotos[0] : null),
        }
        const now = Date.now()
        setMsgs(prev => prev.find(m => m.id === normalizedMessage.id) ? prev : [...prev, normalizedMessage])
        setConvs(prev => prev.map(c => c.id === selected.id
          ? { ...c, last_message: 'Photo', last_message_at: new Date().toISOString(), last_sender_id: myUserId }
          : c))
        setLastSeenAt(prev => {
          const next = { ...prev, [selected.id]: now }
          saveLastSeen(next)
          return next
        })
        setTimeout(() => scrollToBottom(true), 50)
        channelRef.current?.send({
          type: 'broadcast',
          event: 'new_message',
          payload: { message: normalizedMessage },
        }).catch(() => {})
      }

      setSelectedImage(null)
      setImagePreview(null)
    } catch (error) {
      console.error('Send image error:', error)
      alert('Failed to send image')
    }
    setSending(false)
  }

  const lastReadSentId = [...msgs].reverse().find(m => m.sender_id === myUserId && m.is_read && !m.deleted_at)?.id
  const groupedMessages = groupMessagesByDate(msgs)
  const shareableMsgs = msgs.filter(m => !m.deleted_at)

  const handleShareChatCard = async () => {
    if (!selected || shareableMsgs.length === 0) return
    setShareCardBusy(true)
    const track = startShare({ contentType: 'chat', platform: 'system' })
    try {
      const title = convDisplayName(selected)
      const blob = await generateChatShareCard({
        title,
        messages: shareableMsgs,
        myUserId,
        slug: profile?.slug ?? null,
      })
      const file = new File([blob], 'tbh-chat-card.png', { type: 'image/png' })
      const shareLink = profile?.slug
        ? `${typeof window !== 'undefined' ? window.location.origin : 'https://tbht.link'}/send/${profile.slug}`
        : ''

      // Copy link to clipboard so user can easily attach it in Snapchat / Stories
      if (shareLink) {
        try {
          if (navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(shareLink).catch(() => {})
          }
        } catch {}
      }

      const shareData: ShareData = { files: [file] }

      if (navigator.share && navigator.canShare?.(shareData)) {
        await navigator.share(shareData)
        track.outcome('share_sheet')
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'tbh-chat-card.png'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        setTimeout(() => URL.revokeObjectURL(url), 30000)
        track.outcome('download')
      }
    } catch (error) {
      track.error(error)
      console.error('Share chat card failed', error)
    } finally {
      setShareCardBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-3 px-4 pt-3">
        {[1, 2, 3].map(i => <div key={i} className="h-[72px] rounded-[20px] bg-[#F5F5F5] animate-pulse" />)}
      </div>
    )
  }

  if (convs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 px-8 text-center">
        <div className="w-16 h-16 rounded-full bg-[#F5F5F5] flex items-center justify-center">
          <svg width="28" height="28" fill="none" viewBox="0 0 24 24">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" stroke="#ADADAD" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        <p className="text-[18px] font-bold text-[#0D0D0D]">{t.noConversationsYet || 'Pas encore de conversations'}</p>
        <p className="text-[14px] text-[#888] leading-relaxed max-w-[260px]">
          {t.openAMessage || 'Ouvre un message et appuie sur "Commencer une conversation" pour répondre en privé'}
        </p>
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-col pb-10">
        {sortedConvs.map((conv, idx) => {
          const isFav = favorites.has(conv.id)
          const seenTs = lastSeenAt[conv.id] ?? 0
          const lastMsgTs = conv.last_message_at ? new Date(conv.last_message_at).getTime() : 0
          const isMineLast = myUserId && conv.last_sender_id === myUserId
          const isUnread = !isMineLast && (lastMsgTs > seenTs)

          return (
            <button
              key={conv.id}
              onClick={() => openConv(conv)}
              onTouchStart={() => {
                longPressTimer.current = setTimeout(() => openRename(conv), 600)
              }}
              onTouchEnd={() => {
                if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null }
              }}
              onTouchMove={() => {
                if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null }
              }}
              className="w-full text-left flex items-center gap-3 px-5 py-[14px] active:bg-[#F2F2F7] active:scale-[0.985] transition-all duration-150 ease-out select-none cursor-pointer"
            >
              {/* Avatar */}
              <div className="relative flex-shrink-0">
                <div className="w-11 h-11 rounded-full bg-[#F5F5F5] flex items-center justify-center overflow-hidden border border-black/5">
                  {conv.other_user?.pfp ? (
                    <img
                      src={conv.other_user.pfp}
                      alt={conv.other_user.username || ''}
                      className="w-full h-full object-cover pointer-events-none"
                    />
                  ) : (
                    <img
                      src="/assets/ChatHeart.svg"
                      alt=""
                      width={24}
                      height={24}
                      className="w-6 h-6 object-contain pointer-events-none"
                    />
                  )}
                </div>
              </div>

              {/* Text */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center">
                  <p className={`text-[15px] truncate ${isUnread ? 'font-bold text-[#0D0D0D]' : 'font-semibold text-[#0D0D0D]'}`}>
                    {convDisplayName(conv)}
                  </p>
                </div>
                <p className={`text-[12px] truncate ${isUnread ? 'text-[#555]' : 'text-[#ADADAD]'}`}>
                  {conv.last_message ?? (t.noMessagesYet || 'Pas encore de messages')}
                </p>
              </div>

              {/* Right side: time + favorite heart */}
              <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                {conv.last_message_at && (
                  <p className={`text-[11px] ${isUnread ? 'text-[#FF3B30] font-semibold' : 'text-[#ADADAD]'}`}>
                    {timeAgo(conv.last_message_at)}
                  </p>
                )}
                <button
                  type="button"
                  onClick={e => toggleFavorite(conv.id, e)}
                  aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 ease-out active:scale-125 hover:scale-110 active:rotate-[-8deg] ${
                    isFav 
                      ? 'bg-[#FF3358]/10 hover:bg-[#FF3358]/15' 
                      : 'hover:bg-[#F2F2F7] active:bg-[#EBEBEF]'
                  }`}
                  style={{
                    filter: isFav ? 'drop-shadow(0 2px 6px rgba(255, 75, 100, 0.35))' : 'none'
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" className="transition-transform duration-200">
                    <defs>
                      <linearGradient id={`fav-gradient-${conv.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#FF6B7A" />
                        <stop offset="100%" stopColor="#FF3358" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
                      fill={isFav ? `url(#fav-gradient-${conv.id})` : 'none'}
                      stroke={isFav ? `url(#fav-gradient-${conv.id})` : '#C7C7CC'}
                      strokeWidth={isFav ? '1.8' : '2'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </button>
          )
        })}
      </div>

      {/* Rename modal */}
      {renameConvId && portalTarget && createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(6px)' }} onClick={() => setRenameConvId(null)}>
          <div className="bg-white rounded-t-[28px] w-full px-5 pt-3 pb-10" onClick={e => e.stopPropagation()}>
            <div className="flex justify-center mb-4">
              <div className="w-10 h-1 rounded-full bg-[#DDD]" />
            </div>
            <p className="text-[18px] font-bold text-[#0D0D0D] mb-4">{t.renameConversation || 'Renommer la conversation'}</p>
            <input
              autoFocus
              value={renameValue}
              onChange={e => setRenameValue(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') commitRename() }}
              placeholder={t.enterAName || 'Entrez un nom…'}
              maxLength={60}
              className="w-full rounded-[14px] bg-[#F5F5F7] px-4 py-3.5 text-[15px] text-[#0D0D0D] outline-none mb-3"
              style={{ fontFamily: 'inherit' }}
            />
            <div className="flex gap-2">
              <button onClick={() => setRenameConvId(null)} className="flex-1 py-3.5 rounded-[14px] bg-[#F2F2F7] text-[#0D0D0D] font-semibold text-[15px] active:scale-95 transition-transform">
                {t.cancel || 'Annuler'}
              </button>
              <button onClick={commitRename} className="flex-1 py-3.5 rounded-[14px] bg-[#0D0D0D] text-white font-bold text-[15px] active:scale-95 transition-transform">
                {t.save || 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>,
        portalTarget
      )}

      {/* Image editor modal */}
      {showImageEditor && imagePreview && portalTarget && createPortal(
        <ImageEditor
          src={imagePreview}
          onDone={(blob, dataUrl) => {
            const fileName = origFileRef.current?.name || `${Date.now()}.jpg`
            const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' })
            setSelectedImage(file)
            setImagePreview(dataUrl)
            setShowImageEditor(false)
            origFileRef.current = null
          }}
          onCancel={() => {
            setShowImageEditor(false)
            setSelectedImage(null)
            setImagePreview(null)
            origFileRef.current = null
          }}
        />,
        portalTarget
      )}

      {/* Conversation thread — portaled */}
      {selected && portalTarget && createPortal(
        <div className="absolute inset-0 z-50 overflow-hidden bg-white" style={{ borderRadius: '32px 32px 0 0' }}>
          {/* Layer 2: Fixed Top Bar (Header) */}
          <div className="absolute top-0 left-0 right-0 z-30 flex items-center gap-3 px-5 pt-5 pb-3 border-b border-[#F2F2F2]/90 bg-white/92 backdrop-blur-md">
            <button onClick={closeConv} className="w-8 h-8 rounded-full bg-[#F5F5F5] flex items-center justify-center active:scale-90 transition-transform flex-shrink-0">
              <svg width="16" height="16" fill="none" viewBox="0 0 24 24">
                <path d="M19 12H5M12 5l-7 7 7 7" stroke="#555" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
            {selected.other_user?.pfp && (
              <div className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 border border-black/5">
                <img src={selected.other_user.pfp} alt="" className="w-full h-full object-cover" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[16px] font-bold text-[#0D0D0D] truncate">{convDisplayName(selected)}</p>
              <p className="text-[11px] text-[#ADADAD] truncate">{t.endToEndPrivate || 'Conversation privée de bout en bout'}</p>
            </div>
            {/* 3-dots Options Menu */}
            <div className="relative flex-shrink-0 flex items-center gap-2">
              <button
                onClick={handleShareChatCard}
                disabled={shareCardBusy || !selected || shareableMsgs.length === 0}
                className="w-8 h-8 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] flex items-center justify-center active:scale-90 transition-transform disabled:opacity-50"
                title="Share chat card"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13" stroke="#333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
              <button
                onClick={() => setShowMenu(p => !p)}
                className="w-8 h-8 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] flex items-center justify-center active:scale-90 transition-transform"
                title="Options"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="12" r="1.75" fill="#444" />
                  <circle cx="18" cy="12" r="1.75" fill="#444" />
                  <circle cx="6" cy="12" r="1.75" fill="#444" />
                </svg>
              </button>

              {showMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                  <div className="absolute right-0 top-10 z-50 w-52 rounded-[18px] bg-white shadow-[0_8px_30px_rgba(0,0,0,0.12),0_2px_8px_rgba(0,0,0,0.06)] border border-[#EFEFEF] py-1.5 overflow-hidden">
                    <button
                      onClick={() => { setShowMenu(false); openRename(selected); }}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-[#1C1C1E] hover:bg-[#F7F7F8] active:bg-[#EEEEF0] flex items-center gap-2.5 transition-colors"
                    >
                      <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      {t.renameConversation || 'Renommer la conversation'}
                    </button>
                    <div className="h-[1px] bg-[#F2F2F4] mx-3" />
                    <button
                      onClick={() => { setShowMenu(false); reportConversation(selected.id); }}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-[#FF3B30] hover:bg-[#FFF2F2] active:bg-[#FFE5E5] flex items-center gap-2.5 transition-colors"
                    >
                      <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="#FF3B30" strokeWidth="2">
                        <path d="M4 22v-7M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      {safety.report}
                    </button>
                    <button
                      onClick={() => { setShowMenu(false); blockConversation(selected.id); }}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-[#FF3B30] hover:bg-[#FFF2F2] active:bg-[#FFE5E5] flex items-center gap-2.5 transition-colors"
                    >
                      <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="#FF3B30" strokeWidth="2">
                        <circle cx="12" cy="12" r="9"/>
                        <path d="M5.6 5.6l12.8 12.8" strokeLinecap="round"/>
                      </svg>
                      {safety.block}
                    </button>
                    <button
                      onClick={() => { setShowMenu(false); deleteConversation(selected.id); }}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-[#FF3B30] hover:bg-[#FFF2F2] active:bg-[#FFE5E5] flex items-center gap-2.5 transition-colors"
                    >
                      <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="#FF3B30" strokeWidth="2">
                        <path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      {safety.deleteChat}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Layer 1: Messages Stream (Full Screen Scrollable Area) */}
          <div ref={messagesContainerRef} className="absolute inset-0 z-10 overflow-y-auto px-4 pt-20 pb-28 flex flex-col" style={showGifPicker ? { paddingBottom: 'calc(min(320px, 42vh) + 8rem)' } : undefined}>
            <style>{`
              .msg-appear { animation: msgEnter 420ms cubic-bezier(.2,.9,.2,1); }
              @keyframes msgEnter {
                from { transform: translateY(10px) scale(0.996); opacity: 0 }
                to   { transform: translateY(0) scale(1); opacity: 1 }
              }
              .msg-appear > * { will-change: transform, opacity }
            `}</style>
            {loadingMsgs ? (
              <div className="flex-1 flex items-center justify-center pt-16">
                <div className="w-8 h-8 border-2 border-[#0D0D0D] border-t-transparent rounded-full animate-spin" />
              </div>
            ) : msgs.length === 0 ? (
              <div className="flex-1 flex items-center justify-center pt-16">
                <p className="text-[14px] text-[#ADADAD] text-center">{t.noMessagesYetSayHello || 'Pas encore de messages. Dis bonjour !'}</p>
              </div>
            ) : (
              groupedMessages.map(group => (
                <div key={group.key} className="flex flex-col">
                  {group.label && (
                    <div className="mx-auto my-3.5 text-[11px] font-semibold text-[#8E8E93] tracking-wide uppercase select-none text-center">
                      {group.label}
                    </div>
                  )}
                  {group.items.map((m, i) => {
                    const isMine = m.sender_id === myUserId
                    const prevMsg = group.items[i - 1]
                    const nextMsg = group.items[i + 1]
                    const isPrevSame = prevMsg && prevMsg.sender_id === m.sender_id
                    const isNextSame = nextMsg && nextMsg.sender_id === m.sender_id
                    const isLastMine = isMine && group.items.slice(i + 1).every(n => n.sender_id !== myUserId)
                    const photoUrls = extractPhotoUrls(m.photos, m.image_url)

                    const bubbleRadius = isMine
                      ? !isPrevSame && !isNextSame
                        ? '20px 20px 4px 20px'
                        : !isPrevSame && isNextSame
                          ? '20px 20px 6px 20px'
                          : isPrevSame && isNextSame
                            ? '20px 6px 6px 20px'
                            : '20px 6px 4px 20px'
                      : !isPrevSame && !isNextSame
                        ? '20px 20px 20px 4px'
                        : !isPrevSame && isNextSame
                          ? '20px 20px 20px 6px'
                          : isPrevSame && isNextSame
                            ? '6px 20px 20px 6px'
                            : '6px 20px 20px 4px'

                    return (
                      <MessageBubbleRow
                        key={m.id}
                        m={m}
                        isMine={isMine}
                        isPrevSame={!!isPrevSame}
                        isNextSame={!!isNextSame}
                        isLastMine={!!isLastMine}
                        bubbleRadius={bubbleRadius}
                        lastReadSentId={lastReadSentId}
                        onReply={(msg) => {
                          if (msg._status || msg.deleted_at) return
                          if (editing) cancelEdit()
                          setReplyingTo(msg)
                          textareaRef.current?.focus()
                        }}
                        onOpenFull={openFullImage}
                        onRetry={retryMessage}
                        onRefreshAudio={refreshAudioUrl}
                        onOpenActions={msg => { setConfirmingDelete(false); setActionsFor(msg) }}
                        isAnimated={animatingIds.has(m.id)}
                        t={t}
                      />
                    )
                  })}
                </div>
              ))
            )}
            {/* Typing indicator bubble */}
            {peerTyping && (
              <div className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-[18px] bg-[#F2F2F4] w-fit mt-2 animate-pulse shadow-sm self-start">
                <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Long-press menu on my own message */}
          {actionsFor && (
            <div
              className="absolute inset-0 z-50 flex items-end justify-center"
              style={{ background: 'rgba(0,0,0,0.45)' }}
              onClick={() => { if (!actionBusy) closeActions() }}
            >
              <div role="dialog" aria-modal="true" aria-label={t.messageOptions || 'Message options'} className="bg-white rounded-t-[28px] w-full px-5 pt-3 pb-10" onClick={e => e.stopPropagation()}>
                <div className="flex justify-center mb-4">
                  <div className="w-10 h-1 rounded-full bg-[#DDD]" />
                </div>
                {confirmingDelete ? (
                  <>
                    <p className="text-[18px] font-bold text-[#0D0D0D]">{t.deleteMessageTitle || 'Delete this message?'}</p>
                    <p className="text-[14px] text-[#6E6E73] mt-1 mb-5">{t.deleteMessageDesc || 'It will be removed for both of you. This cannot be undone.'}</p>
                    <div className="flex gap-2">
                      <button type="button" disabled={actionBusy} onClick={closeActions} className="flex-1 py-3.5 rounded-[14px] bg-[#F2F2F7] text-[#0D0D0D] font-semibold text-[15px] active:scale-95 transition-transform">
                        {t.cancel || 'Cancel'}
                      </button>
                      <button type="button" disabled={actionBusy} onClick={() => deleteMessage(actionsFor)} className="flex-1 py-3.5 rounded-[14px] bg-[#FF3B30] text-white font-bold text-[15px] active:scale-95 transition-transform disabled:opacity-50">
                        {t.deleteMessage || 'Delete'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[13px] text-[#6E6E73] truncate rounded-[12px] bg-[#F5F5F7] px-3 py-2.5 mb-2">{replyPreviewOf(actionsFor)}</p>
                    {canEditMessage(actionsFor, myUserId) && (
                      <button type="button" onClick={() => startEdit(actionsFor)} className="w-full flex items-center gap-3 px-3 py-3.5 rounded-[12px] text-left text-[15px] font-semibold text-[#0D0D0D] active:bg-[#F2F2F7]">
                        <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        {t.editMessage || 'Edit'}
                      </button>
                    )}
                    {canDeleteMessage(actionsFor, myUserId) && (
                      <button type="button" onClick={() => setConfirmingDelete(true)} className="w-full flex items-center gap-3 px-3 py-3.5 rounded-[12px] text-left text-[15px] font-semibold text-[#FF3B30] active:bg-[#FFF2F2]">
                        <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        {t.deleteMessage || 'Delete'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {portalTarget && showImageFull && fullImageUrl && createPortal(
            <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.9)' }} onClick={() => setShowImageFull(false)}>
              <button onClick={() => setShowImageFull(false)} style={{ position: 'absolute', top: 20, right: 20, zIndex: 60, background: 'rgba(255,255,255,0.06)', borderRadius: '999px', padding: '8px' }}>{t.cancel || 'Fermer'}</button>
              <img src={fullImageUrl} alt="Fullscreen" style={{ maxWidth: '95%', maxHeight: '95%', objectFit: 'contain', borderRadius: 12 }} />
            </div>,
            portalTarget,
          )}

          {/* Layer 3: Floating Input Pill Bar */}
          <div className="absolute bottom-0 left-0 right-0 z-30 pointer-events-none bg-gradient-to-t from-white via-white/85 to-transparent pt-6 pb-6 px-4">
            {/* Image preview */}
            {imagePreview && (
              <div className="mb-3 relative pointer-events-auto max-w-sm mx-auto">
                <img
                  src={imagePreview}
                  alt="Preview"
                  className="w-full max-h-[160px] object-contain rounded-[18px] bg-black/5"
                  onClick={() => setShowImageEditor(true)}
                />
                <button
                  onClick={() => { setSelectedImage(null); setImagePreview(null) }}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center active:scale-90 transition-transform"
                >
                  <svg width="14" height="14" fill="none" viewBox="0 0 24 24">
                    <path d="M18 6L6 18M6 6l12 12" stroke="white" strokeWidth="2.2" strokeLinecap="round"/>
                  </svg>
                </button>
              </div>
            )}

            {/* Reply preview */}
            {replyingTo && (
              <div className="mb-2 relative pointer-events-auto flex items-center justify-between rounded-[18px] bg-white/95 backdrop-blur-md px-3.5 py-2 border border-[#E8E8EC] shadow-[0_4px_16px_rgba(0,0,0,0.08)]">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-1 h-8 rounded-full bg-[#0D0D0D] flex-shrink-0" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-semibold text-[#0D0D0D] flex items-center gap-1.5 text-[12px]">
                      <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                        <path d="M9 14l-5-5 5-5M4 9h10a5 5 0 0 1 5 5v3" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      Réponse à {replyingTo.sender_id === myUserId ? 'vous-même' : 'ce message'}
                    </p>
                    <p className="text-[#8E8E93] truncate">
                      {replyPreviewOf(replyingTo)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="w-6 h-6 rounded-full bg-black/5 hover:bg-black/10 flex items-center justify-center text-[#8E8E93] hover:text-[#0D0D0D] transition-colors flex-shrink-0 ml-2"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/>
                  </svg>
                </button>
              </div>
            )}
            
            {/* Edit banner */}
            {editing && (
              <div className="mb-2 relative pointer-events-auto flex items-center justify-between rounded-[18px] bg-white/95 backdrop-blur-md px-3.5 py-2 border border-[#E8E8EC] shadow-[0_4px_16px_rgba(0,0,0,0.06)]">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-1 h-8 rounded-full bg-[#0D0D0D] flex-shrink-0" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-semibold text-[#0D0D0D] text-[12px]">{t.editingMessage || 'Editing message'}</p>
                    <p className="text-[#8E8E93] truncate">{editing.content}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={cancelEdit}
                  aria-label={t.cancel || 'Cancel'}
                  className="w-6 h-6 rounded-full bg-black/5 hover:bg-black/10 flex items-center justify-center text-[#8E8E93] hover:text-[#0D0D0D] transition-colors flex-shrink-0 ml-2"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/>
                  </svg>
                </button>
              </div>
            )}

            {actionError && (
              <div role="alert" className="mb-2 pointer-events-auto flex items-center justify-between rounded-[14px] bg-white/95 px-3.5 py-2 border border-[#E8E8EC] text-[13px] text-[#0D0D0D]">
                <span>{actionError}</span>
                <button type="button" onClick={() => setActionError(null)} className="ml-2 text-[#8E8E93]" aria-label="Close">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/></svg>
                </button>
              </div>
            )}

            {voice.error && (
              <div className="mb-2 pointer-events-auto flex items-center justify-between rounded-[14px] bg-white/95 px-3.5 py-2 border border-[#E8E8EC] text-[13px] text-[#0D0D0D]">
                <span>
                  {voice.error === 'permission'
                    ? (t.voiceMicDenied || 'Allow microphone access to record a voice message.')
                    : voice.error === 'too_short'
                      ? (t.voiceTooShort || 'That recording was too short.')
                      : voice.error === 'too_large'
                        ? (t.voiceTooLarge || 'That recording is too large to send.')
                        : (t.voiceUnsupported || 'Voice messages are not supported in this browser.')}
                </span>
                <button type="button" onClick={voice.clearError} className="ml-2 text-[#8E8E93]" aria-label="Close">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/></svg>
                </button>
              </div>
            )}

            {voice.state.phase === 'recording' ? (
              /* Recording in progress: cancel, live timer, stop */
              <div className="pointer-events-auto flex items-center rounded-[24px] bg-[#F2F2F5] px-2 py-1.5 gap-2 shadow-[0_2px_12px_rgba(0,0,0,0.06)] border border-[#E8E8EC]">
                <button
                  type="button"
                  onClick={voice.cancel}
                  aria-label={t.cancel || 'Cancel'}
                  className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform flex-shrink-0 hover:bg-black/[0.04]"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
                </button>
                <div className="flex-1 flex items-center gap-2 px-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FF3B30] animate-pulse" />
                  <span className="text-[15px] tabular-nums text-[#0D0D0D]">{formatVoiceDuration(voice.elapsedMs)}</span>
                  <span className="text-[12px] text-[#8E8E93] ml-1">/ 1:00</span>
                </div>
                <button
                  type="button"
                  onClick={voice.stop}
                  aria-label={t.voiceStop || 'Stop recording'}
                  className="w-9 h-9 rounded-full bg-[#FF3B30] flex items-center justify-center active:scale-90 transition-transform flex-shrink-0"
                >
                  <span className="w-3 h-3 rounded-[3px] bg-white" />
                </button>
              </div>
            ) : voice.state.phase === 'preview' ? (
              /* Preview before sending: listen, delete or send */
              <div className="pointer-events-auto flex items-center rounded-[24px] bg-[#F2F2F5] px-2 py-1 gap-1.5 shadow-[0_2px_12px_rgba(0,0,0,0.06)] border border-[#E8E8EC]">
                <button
                  type="button"
                  onClick={voice.cancel}
                  aria-label={t.voiceDelete || 'Delete recording'}
                  className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform flex-shrink-0 hover:bg-black/[0.04]"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
                </button>
                <div className="flex-1 min-w-0">
                  <VoicePlayer src={voice.state.draft.url} durationMs={voice.state.draft.durationMs} dark={false} />
                </div>
                <button
                  type="button"
                  onClick={sendVoice}
                  className="w-9 h-9 rounded-full bg-[#0D0D0D] flex items-center justify-center active:scale-90 transition-transform flex-shrink-0"
                  title="Envoyer"
                >
                  <img src="/assets/send.svg" alt="Send" className="w-4 h-4 invert ml-0.5" />
                </button>
              </div>
            ) : (
            /* The Unified Pill Bar with Auto-expanding Textarea */
            <div className="pointer-events-auto flex items-end rounded-[24px] bg-[#F2F2F5] px-2 py-1.5 gap-1.5 shadow-[0_2px_12px_rgba(0,0,0,0.06)] border border-[#E8E8EC]">
              {/* Photo / Camera button */}
              {!editing && <label
                className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer flex-shrink-0 hover:bg-black/[0.04] mb-0.5"
                title={t.photo || 'Photo'}
              >
                <img src="/assets/camera.svg" alt="Photo" className="w-5 h-5 opacity-70" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </label>}

              {/* GIF button */}
              {!editing && <button
                type="button"
                onClick={toggleGifPicker}
                aria-pressed={showGifPicker}
                aria-label="GIF"
                className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform flex-shrink-0 hover:bg-black/[0.04] mb-0.5"
                title="GIF"
                style={{ background: showGifPicker ? '#0D0D0D' : 'transparent' }}
              >
                <img
                  src="/assets/image.svg"
                  alt="GIF"
                  className={`w-5 h-5 ${showGifPicker ? 'invert brightness-0' : 'opacity-70'}`}
                />
              </button>}

              {/* Auto-expanding Textarea */}
              <textarea
                ref={textareaRef}
                value={input}
                rows={1}
                onChange={handleInputChange}
                onFocus={() => setShowGifPicker(false)}
                onKeyDown={e => { 
                  if (e.key === 'Enter' && !e.shiftKey) { 
                    e.preventDefault() 
                    if (imagePreview && !editing) {
                      sendImage()
                    } else if (input.trim()) {
                      send()
                    }
                  } 
                }}
                placeholder={t.messagePlaceholder || 'Message…'}
                maxLength={1000}
                className="flex-1 bg-transparent px-2.5 py-2 text-[15px] text-[#0D0D0D] placeholder-[#8E8E93] outline-none min-w-0 resize-none overflow-y-auto leading-[20px] max-h-[120px]"
                style={{ fontFamily: 'inherit' }}
              />

              {/* Mic button (account owner only) when there is nothing to send yet */}
              {canSendVoice && !input.trim() && !imagePreview && !sending && !editing ? (
              <button
                type="button"
                onClick={() => { voice.clearError(); setShowGifPicker(false); voice.start() }}
                aria-label={t.voiceRecord || 'Record a voice message'}
                className="w-9 h-9 rounded-full bg-[#0D0D0D] flex items-center justify-center active:scale-90 transition-transform flex-shrink-0 mb-0.5"
                title={t.voiceRecord || 'Record a voice message'}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </button>
              ) : (
              /* Send button */
              <button
                type="button"
                onClick={() => {
                  if (imagePreview && !editing) {
                    sendImage()
                  } else if (input.trim()) {
                    send()
                  }
                }}
                disabled={sending || actionBusy || (!input.trim() && (!imagePreview || !!editing))}
                className="w-9 h-9 rounded-full bg-[#0D0D0D] flex items-center justify-center active:scale-90 transition-transform disabled:opacity-20 flex-shrink-0 mb-0.5"
                title="Envoyer"
              >
                {sending || (actionBusy && editing) ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <img src="/assets/send.svg" alt="Send" className="w-4 h-4 invert ml-0.5" />
                )}
              </button>
              )}
            </div>
            )}

            {/* GIF sheet: sits under the input, like a keyboard replacement */}
            {showGifPicker && (
              <div className="mt-2 pointer-events-auto">
                <GifPicker
                  onSelect={gif => sendGif(gif)}
                  onClose={() => setShowGifPicker(false)}
                />
              </div>
            )}
          </div>
        </div>,
        portalTarget
      )}
    </>
  )
}