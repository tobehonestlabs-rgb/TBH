'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { UserProfile } from '@/types'
import Link from 'next/link'
import { supabaseClient } from '@/lib/supabaseClient'
import { useTranslation } from '@/lib/i18n'
import { startShare } from '@/lib/shareTracking'
import { hasOwnPhoto, saveProfilePhoto } from '@/lib/avatar'

type Props = { profile: UserProfile | null }

type SharePlatform = 'instagram' | 'snapchat' | 'whatsapp'

const PLATFORMS: { id: SharePlatform; label: string; icon: string }[] = [
  { id: 'instagram', label: 'Instagram', icon: '/assets/social_media_icons/IG_icon.svg' },
  { id: 'snapchat',  label: 'Snapchat',  icon: '/assets/social_media_icons/snapshat_icon.svg' },
  { id: 'whatsapp',  label: 'WhatsApp',  icon: '/assets/social_media_icons/Platform=WhatsApp, Color=Original.svg' },
]

type CardType = {
  id: string
  emoji: string
  title: string
  subtitle: string
  description: string
  promptOverride: string | null
}

const ALL_CARD_TYPES: CardType[] = [
  {
    id: 'blow_me_up', emoji: '💣', title: 'BLOW ME UP',
    subtitle: "Send me an anonymous photo or message",
    description: 'Anonymous messages',
    promptOverride: 'Send me an anonymous Photo/message 🤫'
  },
  {
    id: 'confession', emoji: '🤫', title: 'CONFESS TO ME',
    subtitle: "Tell me something you've never dared say",
    description: 'Anonymous confessions',
    promptOverride: "Tell me something you've never dared say 🤫"
  },
  {
    id: 'qa', emoji: '❓', title: 'ASK ME ANYTHING',
    subtitle: 'Ask me anything — I will answer honestly',
    description: 'Q&A',
    promptOverride: 'Ask me anything, I dare you ❓'
  },
  {
    id: 'make_laugh', emoji: '😂', title: 'MAKE ME LAUGH',
    subtitle: 'Send memes, jokes or something hilarious',
    description: 'Make me laugh',
    promptOverride: 'Make me laugh 😂 send a meme or funny message'
  },
  {
    id: 'confess_chat', emoji: '💬', title: 'CONFESS & CHAT',
    subtitle: 'Confess something and start a conversation',
    description: 'Confess and chat',
    promptOverride: 'Confess something to me 💬'
  },
  {
    id: 'be_honest', emoji: '👀', title: 'BE HONEST',
    subtitle: 'Be honest with me, even if it hurts',
    description: 'Be honest with me',
    promptOverride: "Be honest with me 👀 Tell me what you really think"
  },
  {
    id: 'dare_me', emoji: '🎯', title: 'DARE ME',
    subtitle: 'Dare me to do something wild',
    description: 'Dare me',
    promptOverride: 'Dare me to do something 🎯'
  },
  {
    id: 'birthday', emoji: '🎊', title: "IT'S MY BIRTHDAY",
    subtitle: 'Wish me or tell me something sincere',
    description: "It's my birthday!",
    promptOverride: "It's my birthday 🎊 Send me a message!"
  },
]

const PHRASES = [
  'Share your link to receive honest reviews on you.',
  'Check what kind of things people can send you.',
  'Is there someone who can send you a pic?',
  'You might discover something in a picture, send your link.',
  'What kind of things people can show in pictures.',
  'Ask people to send you a pic of their room',
  'try to know how people see you',
  'Dare people to make you laugh with memes'
]

const CARD_COLORS = [
  { id: 'magma',    label: 'Magma',   stops: ['#FF512F', '#F09819'], ring: ['#FF512F', '#FFD60A', '#FF8F1D'] },
  { id: 'sunset',   label: 'Sunset',  stops: ['#FF6B9D', '#FFC371'], ring: ['#FF6B9D', '#FFC371', '#FFE0B2'] },
  { id: 'azure',    label: 'Azure',   stops: ['#2193B0', '#6DD5ED'], ring: ['#2193B0', '#6DD5ED', '#FFFFFF'] },
  { id: 'emerald',  label: 'Jungle',  stops: ['#11998E', '#38EF7D'], ring: ['#11998E', '#38EF7D', '#A8FF78'] },
  { id: 'violet',   label: 'Violet',  stops: ['#834D9B', '#D04ED6'], ring: ['#D04ED6', '#834D9B', '#FBC2EB'] },
  { id: 'amber',    label: 'Amber',   stops: ['#F7B733', '#FC4A1A'], ring: ['#FC4A1A', '#F7B733', '#FFD60A'] },
  { id: 'bloom',    label: 'Bloom',   stops: ['#FF9A9E', '#FAD0C4'], ring: ['#FF9A9E', '#FAD0C4', '#FECFEF'] },
  { id: 'ocean',    label: 'Ocean',   stops: ['#4E54C8', '#8F94FB'], ring: ['#4E54C8', '#8F94FB', '#A8EDEA'] },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

// Load an SVG from URL and re-color all fills/strokes to white
async function loadWhiteSvg(url: string): Promise<HTMLImageElement> {
  const text = await fetch(url).then(r => r.text())
  const white = text
    .replace(/fill="#000000"/gi, 'fill="white"')
    .replace(/fill="#000"/gi, 'fill="white"')
    .replace(/fill="black"/gi, 'fill="white"')
    .replace(/stroke="#000000"/gi, 'stroke="white"')
    .replace(/stroke="#000"/gi, 'stroke="white"')
    .replace(/stroke="black"/gi, 'stroke="white"')
  const blob = new Blob([white], { type: 'image/svg+xml' })
  const blobUrl = URL.createObjectURL(blob)
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(blobUrl); res(img) }
    img.onerror = rej
    img.src = blobUrl
  })
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const test = current ? `${current} ${word}` : word
    if (ctx.measureText(test).width <= maxW) { current = test }
    else { if (current) lines.push(current); current = word }
  }
  if (current) lines.push(current)
  return lines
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

// Detect if canvas supports ctx.filter (fails silently on iOS Safari)
function supportsCanvasFilter(): boolean {
  try {
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d')!
    ctx.filter = 'brightness(0)'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 1, 1)
    const r = ctx.getImageData(0, 0, 1, 1).data[0]
    return r === 0
  } catch { return false }
}

// Separable box blur on raw pixel data — 3 passes ≈ Gaussian
// At 1/8 scale with radius=4: effective blur ~32px at full canvas resolution
function applySoftBlur(data: Uint8ClampedArray, w: number, h: number, radius: number) {
  const tmp = new Uint8ClampedArray(data.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let rv = 0, gv = 0, bv = 0, n = 0
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = Math.min(w - 1, Math.max(0, x + dx))
        const p = (y * w + nx) * 4
        rv += data[p]; gv += data[p + 1]; bv += data[p + 2]; n++
      }
      const p = (y * w + x) * 4
      tmp[p] = rv / n; tmp[p + 1] = gv / n; tmp[p + 2] = bv / n; tmp[p + 3] = data[p + 3]
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let rv = 0, gv = 0, bv = 0, n = 0
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = Math.min(h - 1, Math.max(0, y + dy))
        const p = (ny * w + x) * 4
        rv += tmp[p]; gv += tmp[p + 1]; bv += tmp[p + 2]; n++
      }
      const p = (y * w + x) * 4
      data[p] = rv / n; data[p + 1] = gv / n; data[p + 2] = bv / n
    }
  }
}

function buildBlurCanvas(img: HTMLImageElement, W: number, H: number): HTMLCanvasElement {
  // Work at 1/8 scale — small enough for fast JS blur, large enough for smooth upscale
  const sw = Math.max(4, W >> 3)
  const sh = Math.max(4, H >> 3)
  const small = document.createElement('canvas')
  small.width = sw; small.height = sh
  const sctx = small.getContext('2d')!
  sctx.drawImage(img, 0, 0, sw, sh)

  // 3 passes of box blur with radius 4 → approximates Gaussian, ~32px effective radius at full scale
  const imgData = sctx.getImageData(0, 0, sw, sh)
  applySoftBlur(imgData.data, sw, sh, 4)
  applySoftBlur(imgData.data, sw, sh, 4)
  applySoftBlur(imgData.data, sw, sh, 4)
  sctx.putImageData(imgData, 0, 0)

  // Step-by-step upscale: each 2× step is smooth bilinear, no blocky artifacts
  const m1 = document.createElement('canvas')
  m1.width = Math.max(2, W >> 2); m1.height = Math.max(2, H >> 2)
  m1.getContext('2d')!.drawImage(small, 0, 0, m1.width, m1.height)

  const m2 = document.createElement('canvas')
  m2.width = Math.max(2, W >> 1); m2.height = Math.max(2, H >> 1)
  m2.getContext('2d')!.drawImage(m1, 0, 0, m2.width, m2.height)

  const out = document.createElement('canvas')
  out.width = W + 120; out.height = H + 120
  out.getContext('2d')!.drawImage(m2, 0, 0, out.width, out.height)
  return out
}

// Draw blurred pfp background onto ctx — shared between image and GIF
function drawBlurredBg(
  ctx: CanvasRenderingContext2D,
  pfpImg: HTMLImageElement,
  W: number, H: number,
  blurTmp: HTMLCanvasElement | null,
  hasFilter: boolean,
  extra = 0,
) {
  if (hasFilter) {
    ctx.save()
    ctx.filter = 'blur(40px) brightness(0.35)'
    ctx.drawImage(pfpImg, -60 - extra, -60 - extra, W + 120 + extra * 2, H + 120 + extra * 2)
    ctx.filter = 'none'
    ctx.restore()
  } else if (blurTmp) {
    ctx.save()
    ctx.globalAlpha = 1
    ctx.drawImage(blurTmp, -60 - extra, -60 - extra, W + 120 + extra * 2, H + 120 + extra * 2)
    ctx.fillStyle = 'rgba(0,0,0,0.50)'
    ctx.fillRect(-60 - extra, -60 - extra, W + 120 + extra * 2, H + 120 + extra * 2)
    ctx.restore()
  }
}

// ── Static image generation ───────────────────────────────────────────────────
async function generateShareCard(
  profile: UserProfile,
  promptText: string,
  cardType: CardType,
  colorStops: string[] = ['#1a1a2e', '#16213e'],
  ringColors: string[] = ['#FF6B6B', '#FFE66D', '#4D96FF'],
): Promise<Blob> {
  return new Promise(async (resolve) => {
    const W = 1080, H = 1920
    const canvas = document.createElement('canvas')
    canvas.width = W; canvas.height = H
    const ctx = canvas.getContext('2d')!

    const hasFilter = supportsCanvasFilter()
    const isPro = !!profile?.active_subscription &&
      (!((profile as any)?.subscription_end) || new Date((profile as any).subscription_end).getTime() > Date.now())

    const [pfpImg, whiteLogo, whiteArrows, crownImg] = await Promise.all([
      profile.pfp ? loadImage(profile.pfp).catch(() => null) : Promise.resolve(null),
      loadWhiteSvg(`${window.location.origin}/assets/TBH_Title_Logo.svg`).catch(() => null),
      loadWhiteSvg(`${window.location.origin}/assets/arrows.svg`).catch(() => null),
      isPro ? loadImage(`${window.location.origin}/assets/crown.svg`).catch(() => null) : Promise.resolve(null),
    ])

    let blurTmp: HTMLCanvasElement | null = null
    if (!hasFilter && pfpImg) {
      blurTmp = buildBlurCanvas(pfpImg, W, H)
    }

    // 1. Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H)
    bgGrad.addColorStop(0, colorStops[0])
    bgGrad.addColorStop(1, colorStops[colorStops.length - 1])
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, W, H)

    // 2. Blurred PFP background
    if (pfpImg) drawBlurredBg(ctx, pfpImg, W, H, blurTmp, hasFilter)

    // 5. TBH Logo (white)
    if (whiteLogo) {
      const lw = 200, lh = lw * whiteLogo.height / whiteLogo.width
      ctx.drawImage(whiteLogo, (W - lw) / 2, 80, lw, lh)
    }

    // 6. Card title
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 110px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.textAlign = 'center'
    ctx.shadowColor = 'rgba(0,0,0,0.8)'
    ctx.shadowBlur = 20
    const titleLines = cardType.title.split('\n')
    titleLines.forEach((line, i) => { ctx.fillText(line, W / 2, 340 + i * 130) })
    ctx.shadowBlur = 0

    // 7. Gradient ring + profile pic
    const ringY = 340 + titleLines.length * 130 + 60
    const ringR = 210
    const cx = W / 2, cy = ringY + ringR
    const ringGrad = ctx.createLinearGradient(0, 0, W, H)
    ringColors.forEach((c, i) => ringGrad.addColorStop(i / Math.max(ringColors.length - 1, 1), c))
    ctx.beginPath()
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2)
    ctx.strokeStyle = ringGrad
    ctx.lineWidth = 22
    ctx.stroke()
    if (pfpImg) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, ringR - 14, 0, Math.PI * 2)
      ctx.clip()
      
      // Calculate aspect ratio to fit the image without stretching
      const imgRatio = pfpImg.width / pfpImg.height
      const targetRatio = 1 // Square
      let drawWidth, drawHeight, drawX, drawY
      const pfpS = (ringR - 14) * 2
      
      if (imgRatio > targetRatio) {
        // Image is wider than square - crop left/right
        drawHeight = pfpS
        drawWidth = pfpS * imgRatio
        drawX = cx - drawWidth / 2
        drawY = cy - pfpS / 2
      } else {
        // Image is taller than square - crop top/bottom
        drawWidth = pfpS
        drawHeight = pfpS / imgRatio
        drawX = cx - pfpS / 2
        drawY = cy - drawHeight / 2
      }
      
      ctx.drawImage(pfpImg, drawX, drawY, drawWidth, drawHeight)
      ctx.restore()
    }

    // 7b. Couronne TBH Pro (légèrement en haut à gauche du profil, inclinée de manière réaliste)
    if (isPro && crownImg) {
      const crownW = 180
      const crownH = (crownW * crownImg.height) / (crownImg.width || 1)
      const crownX = cx - ringR * 0.52
      const crownY = cy - ringR + 10
      ctx.save()
      ctx.translate(crownX, crownY)
      ctx.rotate((-18 * Math.PI) / 180)
      ctx.shadowColor = 'rgba(0,0,0,0.45)'
      ctx.shadowBlur = 16
      ctx.drawImage(crownImg, -crownW / 2, -crownH / 2, crownW, crownH)
      ctx.restore()
    }

    // 8. Username
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 72px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.textAlign = 'center'
    ctx.shadowColor = 'rgba(0,0,0,0.6)'
    ctx.shadowBlur = 12
    ctx.fillText(`@${profile.username ?? ''}`, W / 2, cy + ringR + 90)
    ctx.shadowBlur = 0

    // 9. Prompt pill
    ctx.font = '52px -apple-system, BlinkMacSystemFont, sans-serif'
    const pillPadX = 48, pillPadY = 28
    const maxPillW = W * 0.78
    const wrappedPrompt = wrapCanvasText(ctx, promptText, maxPillW - pillPadX * 2)
    const lineH = 64
    const pillH = wrappedPrompt.length * lineH + pillPadY * 2
    const pillW = maxPillW
    const pillX = (W - pillW) / 2
    const pillY = cy + ringR + 120
    ctx.fillStyle = 'rgba(255,255,255,0.15)'
    roundRect(ctx, pillX, pillY, pillW, pillH, 28)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'center'
    wrappedPrompt.forEach((line, i) => { ctx.fillText(line, W / 2, pillY + pillPadY + lineH * i + 44) })

    // 10. Link text
    const linkY = pillY + pillH + 60
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = '40px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(`tbht.link/send/${profile.slug}`, W / 2, linkY + 40)

    // 11. Arrows below link text
    if (whiteArrows) {
      const aw = 120, ah = aw * whiteArrows.height / whiteArrows.width
      ctx.save()
      ctx.globalAlpha = 0.6
      ctx.drawImage(whiteArrows, (W - aw) / 2, linkY + 90, aw, ah)
      ctx.globalAlpha = 1
      ctx.restore()
    }

    canvas.toBlob(b => resolve(b!), 'image/png', 1.0)
  })
}

// ── Animated GIF generation ───────────────────────────────────────────────────
async function generateShareGif(
  profile: UserProfile,
  promptText: string,
  cardType: CardType,
  colorStops: string[] = ['#1a1a2e', '#16213e'],
  ringColors: string[] = ['#FF6B6B', '#FFE66D', '#4D96FF'],
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc')

  const W = 540, H = 960
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d')!

  const hasFilter = supportsCanvasFilter()

  const isPro = !!profile?.active_subscription &&
    (!((profile as any)?.subscription_end) || new Date((profile as any).subscription_end).getTime() > Date.now())

  const [pfpImg, whiteLogo, whiteArrows, crownImg] = await Promise.all([
    profile.pfp ? loadImage(profile.pfp).catch(() => null) : Promise.resolve(null),
    loadWhiteSvg(`${window.location.origin}/assets/TBH_Title_Logo.svg`).catch(() => null),
    loadWhiteSvg(`${window.location.origin}/assets/arrows.svg`).catch(() => null),
    isPro ? loadImage(`${window.location.origin}/assets/crown.svg`).catch(() => null) : Promise.resolve(null),
  ])

  let blurTmp: HTMLCanvasElement | null = null
  if (!hasFilter && pfpImg) {
    blurTmp = buildBlurCanvas(pfpImg, W, H)
  }

  const encoder = GIFEncoder()
  const FRAMES = 40
  const DELAY  = 100 // 10fps → 4s total

  for (let f = 0; f < FRAMES; f++) {
    const t = f / FRAMES

    // Sinusoidal animation offsets (slow, gentle)
    const bgExtra  = Math.round(W * 0.03 * Math.sin(t * Math.PI))      // background breathe
    const logoOff  = Math.sin(t * Math.PI * 3.0) * 5                    // logo drift
    const ringOffX = Math.sin(t * Math.PI * 3.7 + 0.5) * 6             // ring/pfp horizontal drift
    const ringOffY = Math.cos(t * Math.PI * 2.9 + 1.2) * 5             // ring/pfp vertical drift
    const pillOff  = Math.sin(t * Math.PI * 2.0 + 0.8) * 4             // pill sway
    const linkOff  = Math.cos(t * Math.PI * 2.4) * 3                   // link drift
    const arrowOff = Math.sin(t * Math.PI * 1.6 + 1.2) * 6             // arrows bounce

    ctx.clearRect(0, 0, W, H)

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H)
    bgGrad.addColorStop(0, colorStops[0])
    bgGrad.addColorStop(1, colorStops[colorStops.length - 1])
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, W, H)

    // Blurred PFP (with breathing expansion)
    if (pfpImg) drawBlurredBg(ctx, pfpImg, W, H, blurTmp, hasFilter, bgExtra)

    // Logo
    if (whiteLogo) {
      const lw = 100, lh = lw * whiteLogo.height / whiteLogo.width
      ctx.drawImage(whiteLogo, (W - lw) / 2, 40 + logoOff, lw, lh)
    }

    // Title
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 55px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.textAlign = 'center'
    ctx.shadowColor = 'rgba(0,0,0,0.8)'
    ctx.shadowBlur = 10
    const titleLines = cardType.title.split('\n')
    titleLines.forEach((line, i) => { ctx.fillText(line, W / 2, 170 + i * 65) })
    ctx.shadowBlur = 0

    // Ring + PFP (ring drifts with ringOffX / ringOffY)
    const ringY = 170 + titleLines.length * 65 + 30
    const ringR = 105
    const cx = W / 2 + ringOffX, cy = ringY + ringR + ringOffY
    const ringGrad = ctx.createLinearGradient(0, 0, W, H)
    ringColors.forEach((c, i) => ringGrad.addColorStop(i / Math.max(ringColors.length - 1, 1), c))
    ctx.beginPath()
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2)
    ctx.strokeStyle = ringGrad
    ctx.lineWidth = 11
    ctx.stroke()
    if (pfpImg) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, ringR - 7, 0, Math.PI * 2)
      ctx.clip()
      
      // Calculate aspect ratio to fit the image without stretching
      const imgRatio = pfpImg.width / pfpImg.height
      const targetRatio = 1 // Square
      let drawWidth, drawHeight, drawX, drawY
      const pfpS = (ringR - 7) * 2
      
      if (imgRatio > targetRatio) {
        // Image is wider than square - crop left/right
        drawHeight = pfpS
        drawWidth = pfpS * imgRatio
        drawX = cx - drawWidth / 2
        drawY = cy - pfpS / 2
      } else {
        // Image is taller than square - crop top/bottom
        drawWidth = pfpS
        drawHeight = pfpS / imgRatio
        drawX = cx - pfpS / 2
        drawY = cy - drawHeight / 2
      }
      
      ctx.drawImage(pfpImg, drawX, drawY, drawWidth, drawHeight)
      ctx.restore()
    }

    // Couronne TBH Pro pour GIF (légèrement en haut à gauche du profil)
    if (isPro && crownImg) {
      const crownW = 90
      const crownH = (crownW * crownImg.height) / (crownImg.width || 1)
      const crownX = cx - ringR * 0.52
      const crownY = cy - ringR + 5
      ctx.save()
      ctx.translate(crownX, crownY)
      ctx.rotate((-18 * Math.PI) / 180)
      ctx.shadowColor = 'rgba(0,0,0,0.45)'
      ctx.shadowBlur = 8
      ctx.drawImage(crownImg, -crownW / 2, -crownH / 2, crownW, crownH)
      ctx.restore()
    }

    // Username
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 36px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.textAlign = 'center'
    ctx.shadowColor = 'rgba(0,0,0,0.6)'
    ctx.shadowBlur = 8
    ctx.fillText(`@${profile.username ?? ''}`, cx, cy + ringR + 45)
    ctx.shadowBlur = 0

    // Prompt pill
    ctx.font = '26px -apple-system, BlinkMacSystemFont, sans-serif'
    const pillPadX = 24, pillPadY = 14
    const maxPillW = W * 0.78
    const wrapped = wrapCanvasText(ctx, promptText, maxPillW - pillPadX * 2)
    const lineH = 32
    const pillH = wrapped.length * lineH + pillPadY * 2
    const pillW = maxPillW
    const pillX = (W - pillW) / 2
    const pillYPos = cy + ringR + 60 + pillOff
    ctx.fillStyle = 'rgba(255,255,255,0.15)'
    roundRect(ctx, pillX, pillYPos, pillW, pillH, 14)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'center'
    wrapped.forEach((line, i) => { ctx.fillText(line, W / 2, pillYPos + pillPadY + lineH * i + 22) })

    // Link text
    const linkY = pillYPos + pillH + 30 + linkOff
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = '20px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(`tbht.link/send/${profile.slug}`, W / 2, linkY + 20)

    // Arrows
    if (whiteArrows) {
      const aw = 60, ah = aw * whiteArrows.height / whiteArrows.width
      ctx.save()
      ctx.globalAlpha = 0.6
      ctx.drawImage(whiteArrows, (W - aw) / 2, linkY + 45 + arrowOff, aw, ah)
      ctx.globalAlpha = 1
      ctx.restore()
    }

    // Encode frame
    const imageData = ctx.getImageData(0, 0, W, H)
    const palette = quantize(imageData.data, 256)
    const index   = applyPalette(imageData.data, palette)
    encoder.writeFrame(index, W, H, { palette, delay: DELAY })

    onProgress?.((f + 1) / FRAMES)

    // Yield to browser to avoid blocking UI on heavy encoding
    if (f % 8 === 7) await new Promise(r => setTimeout(r, 0))
  }

  encoder.finish()
  const bytes = encoder.bytes()
  // Copy into a plain ArrayBuffer to satisfy Blob constructor types
  const ab = new ArrayBuffer(bytes.length)
  new Uint8Array(ab).set(bytes)
  return new Blob([ab], { type: 'image/gif' })
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function SharePage({ profile: loadedProfile }: Props) {
  const { t, locale } = useTranslation()

  // Profile photo can be changed straight from the profile card (tap the avatar).
  // Keep the new URL locally so the card and share images update without a reload.
  const [pfpOverride, setPfpOverride]     = useState<string | null>(null)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoError, setPhotoError]       = useState<string | null>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const profile = useMemo<UserProfile | null>(
    () => (loadedProfile && pfpOverride ? { ...loadedProfile, pfp: pfpOverride } : loadedProfile),
    [loadedProfile, pfpOverride],
  )
  const cardPfp = profile?.pfp ?? null

  // "Change profile" hint bubble. Without a real photo it shows on every visit to
  // home; with one, at most once a week so people still learn they can change it.
  // It fades on its own after a few seconds and stops once a photo is picked.
  const [showPhotoHint, setShowPhotoHint] = useState(false)
  const hasPhoto = hasOwnPhoto(cardPfp)
  useEffect(() => {
    if (!profile) return
    const KEY = 'tbh_photo_hint_last'
    const WEEK = 7 * 24 * 3600 * 1000
    let last = 0
    try { last = Number(localStorage.getItem(KEY) || 0) } catch {}
    if (hasPhoto && Date.now() - last < WEEK) return
    const show = setTimeout(() => {
      setShowPhotoHint(true)
      try { localStorage.setItem(KEY, String(Date.now())) } catch {}
    }, 1200)
    const hide = setTimeout(() => setShowPhotoHint(false), 1200 + 6000)
    return () => { clearTimeout(show); clearTimeout(hide) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.user_id, hasPhoto])
  const dismissPhotoHint = () => setShowPhotoHint(false)

  const handlePhotoPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !profile) return
    setPhotoError(null)
    setPhotoUploading(true)
    try {
      const url = await saveProfilePhoto(profile.user_id, file)
      setPfpOverride(url)
      setShowPhotoHint(false)
    } catch (err) {
      console.error('[SharePage] photo upload failed', err)
      setPhotoError(t.photoUploadFailed || "La photo n'a pas pu être envoyée. Réessaie.")
    } finally {
      setPhotoUploading(false)
    }
  }
  const isPro = !!profile?.active_subscription &&
    (!((profile as any)?.subscription_end) || new Date((profile as any).subscription_end).getTime() > Date.now())
  const [copied, setCopied]               = useState(false)
  const [promptText, setPromptText]       = useState('Send me an anonymous photo/message')
  const [editingPrompt, setEditingPrompt] = useState(false)
  const [tempPrompt, setTempPrompt]       = useState(promptText)
  const [selectedCard, setSelectedCard]   = useState<CardType>(ALL_CARD_TYPES[0])
  const [generating, setGenerating]       = useState(false)
  const [gifProgress, setGifProgress]     = useState(0)
  const [sharedPlatforms, setSharedPlatforms] = useState<string[]>([])
  const hasMarkedSharing = useRef(false)
  const [pendingPlatform, setPendingPlatform] = useState<SharePlatform | null>(null)
  const [showSheet, setShowSheet]         = useState(false)
  // 'format' → pick Image/GIF, 'color' → pick color (after format chosen)
  const [sheetStep, setSheetStep]         = useState<'format' | 'color'>('format')
  const [shareMode, setShareMode]         = useState<'image' | 'gif'>('image')
  const [selectedColor, setSelectedColor] = useState(CARD_COLORS[1])
  const [phraseIndex, setPhraseIndex]     = useState(0)
  const [phraseVisible, setPhraseVisible] = useState(true)
  const [showGamePicker, setShowGamePicker] = useState(false)
  const [showHowToModal, setShowHowToModal] = useState(false)
  const [sheetClosing, setSheetClosing]         = useState(false)
  const [gamePickerClosing, setGamePickerClosing] = useState(false)
  const [shareReady, setShareReady] = useState<{ blob: Blob; filename: string; isGif: boolean; platform: SharePlatform } | null>(null)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const [snapToast, setSnapToast] = useState(false)

  // The PNG card is rendered in the background whenever its inputs change, so
  // the share tap has a finished blob waiting and can call navigator.share()
  // without awaiting anything first (iOS drops the gesture otherwise).
  const [cardBlob, setCardBlob] = useState<Blob | null>(null)
  const cardTokenRef = useRef(0)
  const cardDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => { setPortalTarget(document.getElementById('app-shell')) }, [])

  useEffect(() => {
    cardTokenRef.current += 1
    setCardBlob(null)
    if (!profile) return
    const myToken = cardTokenRef.current
    if (cardDebounceRef.current) clearTimeout(cardDebounceRef.current)
    cardDebounceRef.current = setTimeout(() => {
      generateShareCard(profile, promptText, selectedCard, selectedColor.stops, selectedColor.ring)
        .then(blob => { if (cardTokenRef.current === myToken) setCardBlob(blob) })
        .catch(() => {})
    }, 350)
    return () => { if (cardDebounceRef.current) clearTimeout(cardDebounceRef.current) }
  }, [profile, promptText, selectedCard, selectedColor])

  const shareLink = profile?.slug
    ? `${typeof window !== 'undefined' ? window.location.origin : 'https://tbht.link'}/send/${profile.slug}`
    : ''

  const pendingPlatformLabel = PLATFORMS.find(p => p.id === pendingPlatform)?.label ?? ''

  // Mark user as sharing on first successful share (fixed: awaited)
  useEffect(() => {
    if (sharedPlatforms.length === 0 || hasMarkedSharing.current || !profile) return
    hasMarkedSharing.current = true
    ;(async () => {
      await supabaseClient
        .from('users_table')
        .update({ is_sharing: true })
        .eq('user_id', profile.user_id)
    })()
  }, [sharedPlatforms.length, profile])

  // Phrase rotation
  useEffect(() => {
    const interval = setInterval(() => {
      setPhraseVisible(false)
      setTimeout(() => { setPhraseIndex(i => (i + 1) % PHRASES.length); setPhraseVisible(true) }, 600)
    }, 5000)
    return () => clearInterval(interval)
  }, [])

  const closeSheet = () => {
    setSheetClosing(true)
    setTimeout(() => { setShowSheet(false); setSheetClosing(false) }, 300)
  }

  const closeGamePicker = () => {
    setGamePickerClosing(true)
    setTimeout(() => { setShowGamePicker(false); setGamePickerClosing(false) }, 300)
  }

  const handleGameSelect = (game: CardType) => {
    setSelectedCard(game)
    if (game.promptOverride) setPromptText(game.promptOverride)
    closeGamePicker()
  }

  const handleShareToSnapchat = async () => {
    if (!profile) return
    setPendingPlatform('snapchat')
    setGenerating(true)
    // We copy the link, save the card and launch Snapchat: no confirmation comes back.
    const track = startShare({ contentType: 'profile_link', platform: 'snapchat' })

    try {
      const markShared = () =>
        setSharedPlatforms(prev => prev.includes('snapchat') ? prev : [...prev, 'snapchat'])

      markShared()

      // 1. Copy profile link to clipboard immediately
      if (shareLink) {
        try {
          if (navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(shareLink).catch(() => {})
          } else {
            const el = document.createElement('textarea')
            el.value = shareLink
            document.body.appendChild(el)
            el.select()
            document.execCommand('copy')
            document.body.removeChild(el)
          }
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
          try {
            const audio = new Audio('/asset/notif.wav')
            audio.volume = 0.5
            audio.play().catch(() => {})
          } catch {}
        } catch {}
      }

      // 2. Download / save card image so it's in the device's camera roll
      let blob = cardBlob
      if (!blob) {
        try {
          blob = await generateShareCard(profile, promptText, selectedCard, selectedColor.stops, selectedColor.ring)
          setCardBlob(blob)
        } catch {}
      }

      if (blob) {
        try {
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = 'tbh-share.png'
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          setTimeout(() => URL.revokeObjectURL(url), 30000)
        } catch {}

        // Try copying PNG image to clipboard for quick paste as sticker in Snapchat
        try {
          if (navigator?.clipboard && typeof ClipboardItem !== 'undefined') {
            navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob })
            ]).catch(() => {})
          }
        } catch {}
      }

      setSnapToast(true)
      setTimeout(() => setSnapToast(false), 4000)
      track.stage('opened', 'snapchat_deeplink')

      // 3. Directly launch Snapchat native app (avoids web scan & App Store redirect loop!)
      const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

      if (isMobile) {
        // Direct launch into the native Snapchat app
        window.location.href = 'snapchat://'
        // Fallback after delay if Snapchat is not installed
        setTimeout(() => {
          if (document.hidden) return
          window.location.href = `https://snapchat.com/scan?attachmentUrl=${encodeURIComponent(shareLink)}`
        }, 1800)
      } else {
        window.open(`https://snapchat.com/scan?attachmentUrl=${encodeURIComponent(shareLink)}`, '_blank')
      }
    } finally {
      setGenerating(false)
      setPendingPlatform(null)
    }
  }

  const shareFile = async (blob: Blob, filename: string, isGif: boolean, platform: SharePlatform) => {
    if (platform === 'snapchat') {
      handleShareToSnapchat()
      return
    }

    const file = new File([blob], filename, { type: isGif ? 'image/gif' : 'image/png' })
    const shareData = { files: [file], title: 'TBH', text: shareLink }

    const markShared = () =>
      setSharedPlatforms(prev => prev.includes(platform) ? prev : [...prev, platform])

    const track = startShare({ contentType: 'profile_link', platform })
    try {
      if (navigator.share && navigator.canShare?.(shareData)) {
        await navigator.share(shareData)
        track.outcome('share_sheet')
        markShared()
        return
      }
      // No Web Share (desktop): download the card so it can be posted by hand
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = filename
      document.body.appendChild(a); a.click(); document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      track.outcome('download')
      markShared()
    } catch (e) {
      track.error(e)
      throw e
    }
  }

  // Called from a fresh button tap → fresh gesture context → navigator.share works on iOS
  const handleShareReady = async () => {
    if (!shareReady) return
    const { blob, filename, isGif, platform } = shareReady
    try {
      await shareFile(blob, filename, isGif, platform)
    } catch (e: any) {
      if (e?.name !== 'AbortError') console.error('Share failed', e)
    } finally {
      setShareReady(null)
    }
  }

  const handleCopy = async () => {
    if (!shareLink) return
    const track = startShare({ contentType: 'profile_link', platform: 'copy_link' })
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareLink)
      } else {
        const el = document.createElement('textarea')
        el.value = shareLink
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      }
      setCopied(true)
      setTimeout(() => setCopied(false), 500)
      track.stage('opened', 'clipboard')
    } catch (e) { track.error(e); console.error('Copy failed', e) }
  }

  // Tapping a network is the entry point now: pick format, pick colour, share.
  const openPlatformSheet = (platform: SharePlatform) => {
    if (generating) return
    setPendingPlatform(platform)
    setSheetStep('format')
    setShowSheet(true)
  }

  const handleShareCard = async () => {
    const platform = pendingPlatform
    if (!profile || !platform) return
    closeSheet()

    if (platform === 'snapchat') {
      handleShareToSnapchat()
      return
    }

    // Rendered in the background already → hand it straight to navigator.share
    // while this tap still counts as a user gesture. No await before the call.
    if (cardBlob) {
      try {
        await shareFile(cardBlob, 'tbh-share.png', false, platform)
      } catch (e: any) {
        if (e?.name !== 'AbortError') console.error('Share card failed', e)
      }
      return
    }

    // Background render hasn't landed yet: build it now, then surface the
    // fresh-gesture button (awaiting generation would break the chain).
    setGenerating(true)
    try {
      const blob = await generateShareCard(profile, promptText, selectedCard, selectedColor.stops, selectedColor.ring)
      setShareReady({ blob, filename: 'tbh-share.png', isGif: false, platform })
    } catch (e) { console.error('Share card failed', e) }
    finally { setGenerating(false) }
  }

  // 40 encoded frames is far too slow to pre-render, so GIFs keep the
  // two-step "ready" overlay that restores a fresh gesture.
  const handleShareGif = async () => {
    const platform = pendingPlatform
    if (!profile || !platform) return
    closeSheet()

    if (platform === 'snapchat') {
      handleShareToSnapchat()
      return
    }

    await new Promise(r => setTimeout(r, 300))
    setGenerating(true)
    setGifProgress(0)
    try {
      const blob = await generateShareGif(
        profile, promptText, selectedCard, selectedColor.stops, selectedColor.ring,
        pct => setGifProgress(pct),
      )
      setShareReady({ blob, filename: 'tbh-share.gif', isGif: true, platform })
    } catch (e) { console.error('GIF generation failed', e) }
    finally { setGenerating(false); setGifProgress(0) }
  }

  return (
    <div className="flex flex-col px-5 pt-3 pb-6 gap-3 relative">

      {/* ── Snapchat toast notification ── */}
      {snapToast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#0D0D0D] text-white px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-2.5 border border-white/15 pointer-events-none transition-all">
          <div className="w-5 h-5 rounded-full bg-[#FFFC00] flex items-center justify-center shrink-0">
            <img src="/assets/social_media_icons/snapshat_icon.svg" alt="Snapchat" className="w-3.5 h-3.5" />
          </div>
          <span className="text-[12px] font-bold whitespace-nowrap">
            {locale === 'fr' ? 'Image enregistrée & lien copié !' : 'Card saved & link copied!'}
          </span>
        </div>
      )}

      {/* ── Profile Card ── */}
      {!profile ? (
        <div className="w-full rounded-[28px] overflow-hidden relative" style={{ height: '148px' }}>
          <div className="absolute inset-0 bg-[#E8E8E8] rounded-[28px]" style={{ animation: 'shimmer 1.5s infinite linear', background: 'linear-gradient(90deg, #E8E8E8 25%, #F5F5F5 50%, #E8E8E8 75%)', backgroundSize: '200% 100%' }} />
        </div>
      ) : (
        <div className="relative w-full">
        <div className="w-full rounded-[28px] overflow-hidden relative" style={{ height: '148px' }}>
          {hasOwnPhoto(cardPfp) && (
            <div className="absolute inset-0 w-full h-full" style={{ backgroundImage: `url(${cardPfp})`, backgroundSize: 'cover', backgroundPosition: 'center', filter: 'blur(20px)', transform: 'scale(1.15)' }} />
          )}
          {!hasOwnPhoto(cardPfp) && <div className="absolute inset-0 bg-gray-800" />}
          <div className="absolute inset-0 bg-black/40" />
          <a href="/settings" className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform" style={{ background: 'rgba(255,255,255,0.16)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="2.6" stroke="white" strokeWidth="1.8"/>
              <path d="M19.14 12.94a7.97 7.97 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.93 7.93 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.43h-3.84a.5.5 0 0 0-.5.43l-.36 2.54a8.06 8.06 0 0 0-1.63.95l-2.39-.96a.5.5 0 0 0-.6.22L2.66 8.84a.5.5 0 0 0 .12.64l2.03 1.58a8.13 8.13 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.38 1.05.7 1.62.94l.36 2.54a.5.5 0 0 0 .5.43h3.84a.5.5 0 0 0 .5-.43l.36-2.54a8.06 8.06 0 0 0 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58z" stroke="white" strokeWidth="1.8" strokeLinejoin="round"/>
            </svg>
          </a>
          <div className="relative z-10 flex flex-col justify-center h-full px-5 gap-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => !photoUploading && photoInputRef.current?.click()}
                aria-label={t.changePhotoAction || 'Changer la photo'}
                className="relative w-[52px] h-[52px] flex-shrink-0 active:scale-90 transition-transform"
              >
                {isPro && (
                  <img
                    src="/assets/crown.svg"
                    alt="TBH Pro Crown"
                    className="absolute -top-3.5 -left-2.5 w-7 h-7 object-contain pointer-events-none drop-shadow-md z-20"
                    style={{ transform: 'rotate(-18deg)' }}
                  />
                )}
                <div className="absolute inset-0 rounded-full" style={{ padding: '2.5px', background: 'linear-gradient(135deg, #FF6B6B, #ff4b15, #e654ae, #ff4d4d)', borderRadius: '50%' }}>
                  <div className="w-full h-full rounded-full overflow-hidden bg-gray-700">
                    {hasOwnPhoto(cardPfp)
                      ? <img src={cardPfp!} alt="pfp" className="w-full h-full object-cover" />
                      : <div className="w-full h-full bg-gray-600 flex items-center justify-center text-white text-xl font-bold">{profile?.username?.[0]?.toUpperCase() ?? '?'}</div>
                    }
                  </div>
                </div>
                {photoUploading && (
                  <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center z-10">
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
                {/* Camera badge: tells people the photo can be changed right here */}
                <span
                  className="absolute -bottom-0.5 -right-0.5 z-20 w-[22px] h-[22px] rounded-full flex items-center justify-center"
                  style={{ background: '#FF6B6B', border: '2px solid #1A1A1A' }}
                >
                  <svg width="11" height="11" fill="none" viewBox="0 0 24 24">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
                    <circle cx="12" cy="13" r="4" stroke="white" strokeWidth="2.4"/>
                  </svg>
                </span>
              </button>
              <input ref={photoInputRef} type="file" accept="image/*" onChange={handlePhotoPicked} className="hidden" />
              <div className="flex flex-col items-start gap-1 min-w-0">
                {profile?.username && <span className="text-white font-bold text-[19px] tracking-tight truncate max-w-full">@{profile.username}</span>}
                {photoError && <span className="text-[11px] font-semibold text-[#FFB4AB]">{photoError}</span>}
              </div>
            </div>
            <button
              onClick={() => { setTempPrompt(promptText); setEditingPrompt(true) }}
              className="self-start px-3 py-1.5 rounded-[10px] text-white text-[13px] font-medium text-left"
              style={{ background: 'rgba(255,255,255,0.12)', backdropFilter: 'blur(8px)', maxWidth: '85%' }}
            >
              {promptText}
            </button>
          </div>
        </div>
        {/* "Change profile" bubble pointing at the avatar, shown from time to time */}
        {showPhotoHint && !photoUploading && (
          <button
            type="button"
            onClick={() => { dismissPhotoHint(); photoInputRef.current?.click() }}
            className="absolute z-30 left-[22px] top-[118px] px-3 py-2 rounded-[14px] bg-white text-[#0D0D0D] text-[13px] font-bold shadow-lg active:scale-95 transition-transform tab-label-enter"
          >
            <span className="absolute -top-[6px] left-[18px] w-3 h-3 bg-white rotate-45 rounded-[2px]" />
            <span className="relative">{t.changeProfileHint || 'Modifier ton profil'}</span>
          </button>
        )}
        </div>
      )}

      {/* ── Game selector ── */}
      <button
        onClick={() => setShowGamePicker(true)}
        className="w-full flex items-center gap-3 px-4 py-3 rounded-[20px] active:scale-95 transition-all"
        style={{ background: '#F5F5F7' }}
      >
        <span className="text-[22px]">{selectedCard.emoji}</span>
        <div className="flex-1 text-left">
          <p className="text-[13px] font-extrabold text-[#0D0D0D] tracking-tight">{selectedCard.title}</p>
          <p className="text-[11px] text-[#888] mt-0.5">{selectedCard.subtitle}</p>
        </div>
        <span className="text-[11px] font-semibold text-[#AAA]">{t.change || 'Changer'}</span>
        <svg width="14" height="14" fill="none" viewBox="0 0 24 24">
          <path d="M9 18l6-6-6-6" stroke="#ADADAD" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>

      {/* ── Copy button — color flash on click ── */}
      <button
        onClick={handleCopy}
        className={`w-full py-[13px] rounded-[32px] flex items-center justify-center gap-2 font-bold text-[16px] text-white active:scale-95 transition-transform${copied ? ' copy-flash' : ''}`}
        style={{ background: copied ? undefined : '#0D0D0D' }}
      >
        <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" stroke="white" strokeWidth="2" strokeLinecap="round"/>
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" stroke="white" strokeWidth="2" strokeLinecap="round"/>
        </svg>
        {copied ? (t.copied || 'Copié !') : (t.copyMyLink || 'Copier mon lien')}
      </button>

      {/* ── Platform row — the only way to share now ── */}
      <div className="w-full flex gap-2.5">
        {PLATFORMS.map(platform => {
          const shared = sharedPlatforms.includes(platform.id)
          const busy   = generating && pendingPlatform === platform.id
          return (
            <button
              key={platform.id}
              onClick={() => {
                if (platform.id === 'snapchat') {
                  handleShareToSnapchat()
                } else {
                  openPlatformSheet(platform.id)
                }
              }}
              disabled={generating}
              className="flex-1 flex flex-col items-center justify-center gap-2 py-4 rounded-[20px] active:scale-95 transition-all relative disabled:opacity-50"
              style={{ background: shared ? '#0D0D0D' : '#F5F5F7', border: 'none' }}
            >
              {busy ? (
                <>
                  <div
                    className="w-6 h-6 border-2 rounded-full animate-spin"
                    style={{ borderColor: shared ? 'rgba(255,255,255,0.35)' : '#D5D5DA', borderTopColor: shared ? '#FFF' : '#0D0D0D' }}
                  />
                  <span className="text-[11px] font-semibold" style={{ color: shared ? '#FFF' : '#0D0D0D' }}>
                    {gifProgress > 0 ? `GIF ${Math.round(gifProgress * 100)}%` : platform.label}
                  </span>
                </>
              ) : (
                <>
                  <img src={platform.icon} alt={platform.label} className="w-6 h-6 object-contain" />
                  <span className="text-[11px] font-semibold" style={{ color: shared ? '#FFF' : '#0D0D0D' }}>{platform.label}</span>
                </>
              )}
              {shared && !busy && (
                <div className="absolute top-2 right-2 w-4 h-4 rounded-full bg-[#34C759] flex items-center justify-center">
                  <svg width="8" height="8" fill="none" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </div>
              )}
            </button>
          )
        })}
      </div>

      {/* ── Animated phrase ── */}
      <p className="text-center text-[13px] font-semibold text-[#0D0D0D] px-2" style={{ opacity: phraseVisible ? 1 : 0, transition: 'opacity 0.6s ease' }}>
        {PHRASES[phraseIndex]}
      </p>

      {/* ── How to share button ── */}
      <button
        type="button"
        onClick={() => setShowHowToModal(true)}
        className="self-center flex items-center gap-1.5 py-1 text-[13px] font-bold text-gray-400 hover:text-black active:scale-95 transition-all"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="10" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
        {t.howToPostMyLink || 'Comment publier mon lien ?'}
      </button>

      {/* ── Share sheet (format → color) ── */}
      {showSheet && portalTarget && createPortal(
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end"
          onTouchStart={e => e.stopPropagation()}
          onTouchEnd={e => e.stopPropagation()}
        >
          <div
            className={`absolute inset-0 ${sheetClosing ? 'backdrop-exit' : 'backdrop-enter'}`}
            style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
            onClick={() => { if (!sheetClosing) closeSheet() }}
          />
          <div className={`relative ${sheetClosing ? 'sheet-exit' : 'sheet-enter'} rounded-t-[32px] z-10 pb-10 overflow-hidden border-t border-white/[0.06]`} style={{ background: '#181818' }}>
            <div className="absolute top-0 left-0 right-0 h-[90px] pointer-events-none" style={{ background: `linear-gradient(to bottom, ${selectedColor.stops[0]}18, transparent)` }} />

            <div className="relative z-10">
              {/* Handle */}
              <div className="flex justify-center pt-3 pb-1">
                <div className="w-10 h-1 rounded-full" style={{ background: 'rgba(255,255,255,0.15)' }} />
              </div>

              {/* Sliding step container */}
              <div className="overflow-hidden">
                {/* ── Step 1: Format picker ── */}
                {sheetStep === 'format' && (
                  <div className="slide-from-left pb-2">
                    <p className="text-white text-center text-[20px] font-extrabold px-6 pt-3">
                      {pendingPlatformLabel ? `${t.shareOn || 'Partager sur'} ${pendingPlatformLabel}` : (t.shareFormat || 'Format de partage')}
                    </p>
                    <p className="text-[#777] text-center text-[12px] mt-1 mb-5 px-6">{t.chooseHowToShare || 'Choisis comment partager ta carte'}</p>
                    <div className="flex gap-3 px-5 mb-5">
                      <button
                        onClick={() => { setShareMode('image'); setSheetStep('color') }}
                        className="flex-1 rounded-[24px] flex flex-col items-center justify-center gap-2 py-6 active:scale-95 transition-all"
                        style={{
                          background: 'rgba(255,255,255,0.06)',
                          border: shareMode === 'image' ? `1.5px solid ${selectedColor.stops[0]}80` : '1.5px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        <svg width="30" height="30" fill="none" viewBox="0 0 24 24">
                          <rect x="3" y="3" width="18" height="18" rx="3" stroke="white" strokeWidth="1.6"/>
                          <circle cx="8.5" cy="8.5" r="1.5" fill="white"/>
                          <path d="M21 15l-5-5L5 21" stroke="white" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        <span className="text-white font-bold text-[14px]">{t.image || 'Image'}</span>
                        <span className="text-[#555] text-[11px]">{t.staticPng || 'PNG statique'}</span>
                      </button>
                      <button
                        onClick={() => { setShareMode('gif'); setSheetStep('color') }}
                        className="flex-1 rounded-[24px] flex flex-col items-center justify-center gap-2 py-6 active:scale-95 transition-all"
                        style={{
                          background: 'rgba(255,255,255,0.06)',
                          border: shareMode === 'gif' ? `1.5px solid ${selectedColor.stops[0]}80` : '1.5px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        <svg width="30" height="30" fill="none" viewBox="0 0 24 24">
                          <rect x="2" y="6" width="20" height="12" rx="2" stroke="white" strokeWidth="1.6"/>
                          <path d="M12 10v4M10 12h4" stroke="white" strokeWidth="1.6" strokeLinecap="round"/>
                          <path d="M7 10v1.5a.5.5 0 0 0 .5.5H9M17 10v4h-2" stroke="white" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        <span className="text-white font-bold text-[14px]">{t.gif || 'GIF'}</span>
                        <span className="text-[#555] text-[11px]">{t.animated || 'Animé 4s'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* ── Step 2: Color picker ── */}
                {sheetStep === 'color' && (
                  <div className="slide-from-right pb-2">
                    <div className="flex items-center px-5 pt-3 mb-4">
                      <button
                        onClick={() => setSheetStep('format')}
                        className="w-8 h-8 rounded-full flex items-center justify-center mr-3 active:scale-90 transition-transform"
                        style={{ background: 'rgba(255,255,255,0.08)' }}
                      >
                        <svg width="16" height="16" fill="none" viewBox="0 0 24 24">
                          <path d="M15 18l-6-6 6-6" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </button>
                      <p className="text-white text-[20px] font-extrabold flex-1">
                        {shareMode === 'gif' ? 'GIF Color' : (t.cardColor || 'Couleur de la carte')}
                      </p>
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold" style={{ background: 'rgba(255,255,255,0.08)', color: shareMode === 'gif' ? '#FFD60A' : 'rgba(255,255,255,0.5)' }}>
                        {shareMode === 'gif' ? 'GIF' : 'PNG'}
                      </span>
                    </div>

                    {/* Card preview */}
                    <div className="flex justify-center mb-4 px-5">
                      <div className="rounded-[20px] overflow-hidden relative" style={{ width: '130px', height: '231px', boxShadow: `0 16px 48px ${selectedColor.stops[0]}40` }}>
                        {profile?.pfp && (
                          <div className="absolute inset-0" style={{ backgroundImage: `url(${profile.pfp})`, backgroundSize: 'cover', backgroundPosition: 'center', filter: 'blur(12px) brightness(0.4)', transform: 'scale(1.1)' }} />
                        )}
                        <div className="absolute inset-0" style={{ background: `linear-gradient(160deg, ${selectedColor.stops[0]}99, ${selectedColor.stops[selectedColor.stops.length - 1]}bb)` }} />
                        <div className="absolute inset-0" style={{ background: 'rgba(255,255,255,0.04)' }} />
                        <div className="absolute top-3 left-0 right-0 flex justify-center">
                          <div className="h-[3px] w-[30px] rounded-full bg-white/40" />
                        </div>
                        <div className="absolute left-0 right-0 flex justify-center" style={{ top: '38px' }}>
                          <div className="relative">
                            {isPro && (
                              <img
                                src="/assets/crown.svg"
                                alt=""
                                className="absolute -top-3 -left-2.5 w-6 h-6 object-contain pointer-events-none drop-shadow-sm z-10"
                                style={{ transform: 'rotate(-18deg)' }}
                              />
                            )}
                            <div className="w-[48px] h-[48px] rounded-full overflow-hidden" style={{ boxShadow: `0 0 0 2px ${selectedColor.ring[0]}, 0 0 0 3.5px ${selectedColor.ring[1] ?? selectedColor.ring[0]}60` }}>
                              {profile?.pfp
                                ? <img src={profile.pfp} alt="" className="w-full h-full object-cover" />
                                : <div className="w-full h-full bg-gray-600 flex items-center justify-center text-white font-bold text-base">{profile?.username?.[0]?.toUpperCase() ?? '?'}</div>
                              }
                            </div>
                          </div>
                        </div>
                        <div className="absolute left-0 right-0 text-center" style={{ top: '96px' }}>
                          <p className="text-white font-bold text-[9px]">@{profile?.username ?? 'you'}</p>
                        </div>
                        <div className="absolute left-2 right-2" style={{ top: '112px' }}>
                          <div className="rounded-[5px] px-2 py-1" style={{ background: 'rgba(255,255,255,0.10)' }}>
                            <p className="text-white/70 text-center" style={{ fontSize: '5.5px', lineHeight: '8px' }}>{selectedCard.title}</p>
                          </div>
                        </div>
                        <div className="absolute left-0 right-0 flex justify-center" style={{ bottom: '22px' }}>
                          <img src="/assets/arrows.svg" alt="" className="w-9 h-3 object-contain" style={{ filter: 'brightness(0) invert(1) opacity(0.6)' }} />
                        </div>
                        <div className="absolute bottom-3 left-0 right-0 text-center">
                          <p className="text-white/40" style={{ fontSize: '4.5px' }}>tbht.link/send/{profile?.slug}</p>
                        </div>
                        {shareMode === 'gif' && (
                          <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md" style={{ background: '#FFD60A' }}>
                            <span className="text-black font-extrabold" style={{ fontSize: '7px' }}>GIF</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Color swatches */}
                    <div className="flex gap-4 px-5 mb-5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}>
                      {CARD_COLORS.map(color => (
                        <button
                          key={color.id}
                          onClick={() => setSelectedColor(color)}
                          className="flex flex-col items-center gap-1.5 flex-shrink-0 active:scale-90 transition-transform"
                        >
                          <div
                            className="w-10 h-10 rounded-full"
                            style={{
                              background: `linear-gradient(135deg, ${color.stops[0]}, ${color.stops[color.stops.length - 1]})`,
                              boxShadow: selectedColor.id === color.id ? `0 0 0 2px #181818, 0 0 0 3.5px ${color.stops[0]}` : 'none',
                              transform: selectedColor.id === color.id ? 'scale(1.1)' : 'scale(1)',
                              transition: 'all 0.2s ease',
                            }}
                          />
                          <span className="text-[10px] font-semibold" style={{ color: selectedColor.id === color.id ? '#FFF' : 'rgba(255,255,255,0.35)' }}>
                            {color.label}
                          </span>
                        </button>
                      ))}
                    </div>

                    {/* Share button */}
                    <div className="px-5">
                      <button
                        onClick={() => {
                          if (shareMode === 'gif') handleShareGif()
                          else handleShareCard()
                        }}
                        className="w-full py-[17px] rounded-full text-white font-bold text-[16px] active:scale-95 transition-all flex items-center justify-center gap-2"
                        style={{
                          background: `linear-gradient(135deg, ${selectedColor.stops[0]}e0, ${selectedColor.stops[selectedColor.stops.length - 1]}e0)`,
                          boxShadow: `0 8px 24px ${selectedColor.stops[0]}40`,
                        }}
                      >
                        <svg width="17" height="17" fill="none" viewBox="0 0 24 24">
                          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        {shareMode === 'gif' ? (t.shareGifReply || 'Partager la réponse GIF') : (t.share || 'Partager')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>,
        portalTarget
      )}

      {/* ── Edit prompt dialog ── */}
      {editingPrompt && portalTarget && createPortal(
        <div className="fixed inset-0 z-50 flex items-start justify-center px-6 pt-32">
          <div className="absolute inset-0 backdrop-enter" style={{ background: 'rgba(0,0,0,0.35)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }} onClick={() => setEditingPrompt(false)} />
          <div className="dialog-enter relative w-[320px] bg-white rounded-[24px] p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex flex-col gap-1">
              <p className="text-center text-[17px] font-bold text-[#0D0D0D]">{t.editYourMessage || 'Modifier ton message'}</p>
              <p className="text-center text-[12px] text-[#888]">{t.showsOnYourShareCard || 'Ceci apparaît sur ta carte de partage'}</p>
            </div>
            <textarea
              autoFocus
              value={tempPrompt}
              onChange={e => setTempPrompt(e.target.value)}
              rows={3}
              maxLength={120}
              className="w-full bg-[#F5F5F7] rounded-[14px] px-4 py-3 text-[15px] font-medium text-[#0D0D0D] text-center outline-none resize-none border border-transparent focus:border-[#0D0D0D] transition-colors"
            />
            <p className="text-right text-[11px] text-[#AAA] -mt-2">{tempPrompt.length}/120</p>
            <div className="flex gap-2">
              <button onClick={() => setEditingPrompt(false)} className="flex-1 h-[44px] rounded-[14px] bg-[#F2F2F7] text-[#666] text-[14px] font-semibold active:scale-95 transition-transform">{t.cancel || 'Annuler'}</button>
              <button onClick={() => { setPromptText(tempPrompt); setEditingPrompt(false) }} className="flex-1 h-[44px] rounded-[14px] bg-[#0D0D0D] text-white text-[14px] font-bold active:scale-95 transition-transform">{t.save || 'Enregistrer'}</button>
            </div>
          </div>
        </div>,
        portalTarget
      )}

      {/* ── Game picker sheet ── */}
      {showGamePicker && portalTarget && createPortal(
        <div className="fixed inset-0 z-50 flex flex-col justify-end" onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
          <div className={`absolute inset-0 ${gamePickerClosing ? 'backdrop-exit' : 'backdrop-enter'}`} style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }} onClick={() => { if (!gamePickerClosing) closeGamePicker() }} />
          <div className={`relative ${gamePickerClosing ? 'sheet-exit' : 'sheet-enter'} rounded-t-[32px] z-10 border-t border-white/[0.06]`} style={{ background: '#181818', maxHeight: '80vh' }}>
            <div className="relative z-10 overflow-y-auto" style={{ maxHeight: '80vh' }}>
              <div className="flex justify-center pt-3 pb-2"><div className="w-10 h-1 rounded-full" style={{ background: 'rgba(255,255,255,0.15)' }} /></div>
              <div className="px-5 pb-2">
                <p className="text-white text-[21px] font-extrabold tracking-tight">{t.chooseYourGame || 'Choisis ton jeu'}</p>
                <p className="text-[#555] text-[12px] mt-0.5">{t.eachGameChanges || 'Chaque jeu change ce qui apparaît sur ta carte de partage'}</p>
              </div>
              <div className="flex flex-col gap-2 px-5 pb-10 pt-2">
                {ALL_CARD_TYPES.map(game => {
                  const isSelected = selectedCard.id === game.id
                  return (
                    <button
                      key={game.id}
                      onClick={() => handleGameSelect(game)}
                      className="w-full flex items-center gap-4 px-4 py-3.5 rounded-[18px] active:scale-[0.98] transition-all text-left"
                      style={{
                        background: isSelected ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.04)',
                        border: isSelected ? '1.5px solid rgba(255,255,255,0.18)' : '1.5px solid transparent',
                      }}
                    >
                      <span className="text-[26px] flex-shrink-0">{game.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-white font-extrabold text-[14px] tracking-tight">{game.title}</p>
                        <p className="text-[#555] text-[11px] mt-0.5 truncate">{game.subtitle}</p>
                      </div>
                      {isSelected && (
                        <div className="w-5 h-5 rounded-full bg-white flex items-center justify-center flex-shrink-0">
                          <svg width="10" height="10" fill="none" viewBox="0 0 24 24">
                            <path d="M5 13l4 4L19 7" stroke="#0D0D0D" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>,
        portalTarget
      )}

      {/* ── Share-ready overlay ── shown after generation completes ── */}
      {shareReady && portalTarget && createPortal(
        <div className="fixed inset-0 z-[60] flex flex-col justify-end" onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
          <div className="absolute inset-0 backdrop-enter" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }} onClick={() => setShareReady(null)} />
          <div className="relative sheet-enter rounded-t-[32px] z-10 px-5 pt-5 pb-10 border-t border-white/[0.06]" style={{ background: '#181818' }}>
            <div className="flex justify-center mb-4">
              <div className="w-10 h-1 rounded-full" style={{ background: 'rgba(255,255,255,0.15)' }} />
            </div>
            <div className="mb-5">
              <p className="text-white font-extrabold text-[18px]">{shareReady.isGif ? (t.gifReady || 'GIF prêt !') : (t.imageReady || 'Image prête !')}</p>
              <p className="text-[#555] text-[12px] mt-0.5">
                {shareReady.platform === 'snapchat'
                  ? (locale === 'fr'
                      ? 'Ton lien est copié ! Appuie ci-dessous pour ouvrir dans l’éditeur Snapchat.'
                      : 'Your link is copied! Tap below to open in the Snapchat editor.')
                  : shareReady.platform === 'whatsapp'
                  ? (t.tapToShare || 'Appuie ci-dessous — puis choisis ton app dans le menu de partage')
                  : (t.tapToShare || 'Appuie ci-dessous — puis choisis ton app dans le menu de partage')}
              </p>
            </div>
            <button
              onClick={handleShareReady}
              className="w-full py-[17px] rounded-full font-extrabold text-[17px] active:scale-95 transition-transform mb-3"
              style={{ background: '#ffffff', color: '#0D0D0D' }}
            >
              {shareReady.platform === 'snapchat'
                ? (locale === 'fr' ? 'Ouvrir dans Snapchat' : 'Open in Snapchat')
                : shareReady.platform === 'whatsapp'
                ? (t.shareImageAndLink || 'Partager image + lien')
                : (t.share || 'Partager')}
            </button>
            <button
              onClick={() => setShareReady(null)}
              className="w-full py-3 text-[#555] text-[14px] font-semibold active:opacity-70 transition-opacity"
            >
              {t.cancel || 'Annuler'}
            </button>
          </div>
        </div>,
        portalTarget
      )}

      {/* ── How to share on Snapchat popup modal ── */}
      {showHowToModal && portalTarget && createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-start justify-center pt-8 sm:pt-12 px-4 pb-6 overflow-y-auto animate-in fade-in duration-200"
          style={{
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
          }}
          onClick={() => setShowHowToModal(false)}
          onTouchStart={e => e.stopPropagation()}
          onTouchEnd={e => e.stopPropagation()}
        >
          <div
            className="relative w-full max-w-sm bg-[#161618] border border-white/10 rounded-[32px] overflow-hidden shadow-2xl text-white my-auto sm:my-0 animate-in zoom-in-95 duration-200 flex flex-col"
            onClick={e => e.stopPropagation()}
            style={{
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.08)',
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#FFFC00] flex items-center justify-center shadow-sm">
                  <img src="/assets/social_media_icons/snapshat_icon.svg" alt="Snapchat" className="w-4 h-4 object-contain brightness-0" />
                </div>
                <div>
                  <h3 className="font-extrabold text-[15px] tracking-tight text-white leading-none">
                    {locale === 'fr' ? 'Partager sur Snapchat' : 'Share to Snapchat'}
                  </h3>
                  <p className="text-[11px] text-white/50 mt-1">
                    {locale === 'fr' ? 'Tutoriel vidéo' : 'Video tutorial'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHowToModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 flex items-center justify-center transition-all text-white/70 hover:text-white"
                aria-label="Fermer"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Video Player Container */}
            <div className="px-5 pt-4 pb-2">
              <div className="relative w-full aspect-[9/16] max-h-[340px] rounded-[22px] overflow-hidden bg-black/60 border border-white/10 flex items-center justify-center">
                <video
                  src="/assets/how-to-share.mp4"
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    const target = e.currentTarget
                    target.style.display = 'none'
                    const parent = target.parentElement
                    if (parent) {
                      const fallback = parent.querySelector('.snap-video-fallback')
                      if (fallback) (fallback as HTMLElement).style.display = 'flex'
                    }
                  }}
                />
                {/* Fallback state when video is being added */}
                <div className="snap-video-fallback hidden absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#1C1C20] to-[#121214]">
                  <div className="w-14 h-14 rounded-2xl bg-[#FFFC00]/15 border border-[#FFFC00]/30 flex items-center justify-center mb-3 shadow-lg shadow-[#FFFC00]/10">
                    <img src="/assets/social_media_icons/snapshat_icon.svg" alt="Snapchat" className="w-8 h-8" />
                  </div>
                  <p className="font-extrabold text-[15px] text-white mb-1.5">
                    {locale === 'fr' ? 'Vidéo guide Snapchat' : 'Snapchat Video Guide'}
                  </p>
                  <p className="text-[12px] text-white/60 leading-relaxed max-w-[220px]">
                    {locale === 'fr'
                      ? 'how-to-share.mp4 s’affichera ici dès son ajout dans public/assets/.'
                      : 'how-to-share.mp4 will play here once placed in public/assets/.'}
                  </p>
                </div>
              </div>
            </div>

            {/* 3 Step instructions */}
            <div className="px-5 py-3 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </div>
                <p className="text-[12px] text-white/80 leading-snug">
                  {locale === 'fr' ? (
                    <>Ton lien TBH est <strong>automatiquement copié</strong> dès que tu appuies sur Snapchat.</>
                  ) : (
                    <>Your TBH link is <strong>automatically copied</strong> when you tap Snapchat.</>
                  )}
                </p>
              </div>
              <div className="flex items-start gap-3">
                <div className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </div>
                <p className="text-[12px] text-white/80 leading-snug">
                  {locale === 'fr' ? (
                    <>L&apos;image est <strong>enregistrée dans tes photos</strong> (et copiée dans le presse-papier).</>
                  ) : (
                    <>The card is <strong>saved to your photos</strong> (and copied to your clipboard).</>
                  )}
                </p>
              </div>
              <div className="flex items-start gap-3">
                <div className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  3
                </div>
                <p className="text-[12px] text-white/80 leading-snug">
                  {locale === 'fr' ? (
                    <>Dans Snapchat, choisis l&apos;image dans ta pellicule (ou colle-la) et appuie sur le <strong>trombone 📎</strong> pour joindre ton lien !</>
                  ) : (
                    <>In Snapchat, pick the card from camera roll (or paste it) and tap the <strong>paperclip 📎</strong> to attach your link!</>
                  )}
                </p>
              </div>
            </div>

            {/* Confirm action */}
            <div className="px-5 pb-5 pt-1">
              <button
                type="button"
                onClick={() => setShowHowToModal(false)}
                className="w-full py-3.5 rounded-[18px] bg-white text-black font-extrabold text-[14px] active:scale-[0.98] transition-transform"
              >
                {locale === 'fr' ? "C'est compris !" : "Got it!"}
              </button>
            </div>
          </div>
        </div>,
        portalTarget
      )}

      <style jsx global>{`
        @keyframes shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
      `}</style>
    </div>
  )
}
