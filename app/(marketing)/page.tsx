'use client'

import React, { useState, useEffect, useRef } from 'react'
import './landing.css'

const A = '/assets'

// ─── Chrome objects (compressed WebP versions of the /assets/objects SVGs) ───
// The original SVGs embed 1–3 MB PNGs each. These WebP exports are 15–60 KB
// and look identical at the sizes used on this page.
const OBJ = {
  basketball: `${A}/objects/basketball.webp`,
  paperPlane: `${A}/objects/paper-plane.webp`,
  can: `${A}/objects/can.webp`,
  crown: `${A}/objects/crown.webp`,
  disk: `${A}/objects/disk.webp`,
  earphones: `${A}/objects/earphones.webp`,
  snap: `${A}/objects/snap_logo.webp`,
  whatsapp: `${A}/objects/whatsapp_logo.webp`,
  instagram: `${A}/objects/insta_logo.webp`,
  discord: `${A}/objects/discord.webp`,
  android: `${A}/objects/android.svg`,
}

// ─── Floating people (from /assets/people) ────────────────────────────────────
const PEOPLE = [
  { id: 'anna', name: 'Anna', src: `${A}/people/Annasthasie.webp`, className: 'person-anna', baseRot: -8, animDelay: 0, maxRadius: 30 },
  { id: 'helton', name: 'Helton', src: `${A}/people/Helton.webp`, className: 'person-helton', baseRot: 6, animDelay: 1.2, maxRadius: 28 },
  { id: 'ella', name: 'Ella', src: `${A}/people/Ella.webp`, className: 'person-ella', baseRot: 7, animDelay: 0.6, maxRadius: 32 },
  { id: 'yvhann', name: 'Yvann', src: `${A}/people/Yvhann.webp`, className: 'person-yvhann', baseRot: -5, animDelay: 1.8, maxRadius: 28 },
  { id: 'lucie', name: 'Lucie', src: `${A}/people/Lucie.webp`, className: 'person-lucie', baseRot: 4, animDelay: 0.9, maxRadius: 26 },
]

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.tbhonest.app'

// ─── Interactive floating person card (cursor-following on desktop) ───────────
function FloatingHeroPersonCard({ person }: { person: (typeof PEOPLE)[0] }) {
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia('(pointer: coarse)').matches) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let animId: number
    let targetX = 0, targetY = 0, currentX = 0, currentY = 0
    let currentTiltX = 0, currentTiltY = 0, targetTiltX = 0, targetTiltY = 0
    let currentRotZ = person.baseRot, targetRotZ = person.baseRot

    const handleMouseMove = (e: MouseEvent) => {
      if (!cardRef.current) return
      const rect = cardRef.current.getBoundingClientRect()
      const deltaX = e.clientX - (rect.left + rect.width / 2)
      const deltaY = e.clientY - (rect.top + rect.height / 2)
      const dist = Math.hypot(deltaX, deltaY)
      if (dist > 0) {
        const angle = Math.atan2(deltaY, deltaX)
        const r = Math.min(person.maxRadius, dist * 0.08)
        targetX = Math.cos(angle) * r
        targetY = Math.sin(angle) * r
        targetTiltX = -(targetY / person.maxRadius) * 14
        targetTiltY = (targetX / person.maxRadius) * 14
        targetRotZ = person.baseRot + (targetX / person.maxRadius) * 4
      }
    }

    const render = () => {
      currentX += (targetX - currentX) * 0.1
      currentY += (targetY - currentY) * 0.1
      currentTiltX += (targetTiltX - currentTiltX) * 0.1
      currentTiltY += (targetTiltY - currentTiltY) * 0.1
      currentRotZ += (targetRotZ - currentRotZ) * 0.1
      if (cardRef.current) {
        cardRef.current.style.transform = `translate3d(${currentX.toFixed(2)}px, ${currentY.toFixed(2)}px, 0) rotateX(${currentTiltX.toFixed(2)}deg) rotateY(${currentTiltY.toFixed(2)}deg) rotateZ(${currentRotZ.toFixed(2)}deg)`
      }
      animId = requestAnimationFrame(render)
    }

    window.addEventListener('mousemove', handleMouseMove, { passive: true })
    animId = requestAnimationFrame(render)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      cancelAnimationFrame(animId)
    }
  }, [person])

  return (
    <div className={`hero-person ${person.className} floating`} style={{ animationDelay: `${person.animDelay}s` }}>
      <div ref={cardRef} className="hero-person-card" style={{ transform: `rotateZ(${person.baseRot}deg)` }} title={person.name}>
        <img src={person.src} alt={person.name} width={239} height={330} decoding="async" />
        <span className="hero-person-tag">@{person.name.toLowerCase()}</span>
      </div>
    </div>
  )
}

// ─── Android download button ──────────────────────────────────────────────────
// "chrome" = silver gradient with dark text, "dark" = black with white text.
// Text colour is set with high specificity so parent link styles can't override it.
function AndroidButton({ variant = 'chrome', size = 'md' }: { variant?: 'chrome' | 'dark'; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <a
      href={PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`btn btn--${variant} btn--${size}`}
      aria-label="Get TBH on Google Play for Android"
    >
      <img src={OBJ.android} alt="" className="btn-icon" width={20} height={20} />
      <span className="btn-label">
        {size === 'lg' && <small>GET IT ON</small>}
        <span>{size === 'lg' ? 'Google Play' : 'Get the Android app'}</span>
      </span>
      {size !== 'lg' && <span className="btn-arrow" aria-hidden="true">↗</span>}
    </a>
  )
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="eyebrow">
      <span className="eyebrow-dot" aria-hidden="true" />
      {children}
    </p>
  )
}

// Decorative image helper: lazy, async, no alt text
function Deco({ src, className }: { src: string; className: string }) {
  return <img className={`deco ${className}`} src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" />
}

const STEPS = [
  { n: '01', title: 'Put your link out there.', text: 'Get your TBH link and drop it in your story, your bio, or a group chat.', img: OBJ.paperPlane },
  { n: '02', title: 'Let the messages in.', text: 'People open your link and send you anonymous messages. They land in your inbox.', img: OBJ.crown },
  { n: '03', title: 'Keep the chat going.', text: 'Reply and chat anonymously. A little curiosity can turn into a real conversation.', img: OBJ.earphones },
]

const MARQUEE = ['Compliments', 'Confessions', 'Questions', 'Hot takes', 'Secret crushes', 'Real talk']

// ─── Main landing page ────────────────────────────────────────────────────────
export default function LandingPage() {
  const [copied, setCopied] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  // Recover from OAuth redirects that land on root
  useEffect(() => {
    const { search, hash } = window.location
    if (search.includes('code=') || hash.includes('access_token=') || search.includes('error=')) {
      window.location.href = `/auth/callback${search}${hash}`
    }
  }, [])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Reveal-on-scroll
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.reveal'))
    if (!('IntersectionObserver' in window)) return
    // Only hide content once JS is running, so the page never stays blank.
    document.querySelector('.landing-main')?.classList.add('reveal-ready')
    const io = new IntersectionObserver(
      entries => entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          io.unobserve(entry.target)
        }
      }),
      { threshold: 0.15, rootMargin: '0px 0px -40px 0px' },
    )
    els.forEach(el => io.observe(el))
    return () => io.disconnect()
  }, [])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText('https://tbht.link/send/yourname')
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <main className="landing-main">
      {/* ── Navigation ─────────────────────────────────────────────── */}
      <header className={`nav-wrapper ${scrolled ? 'nav-wrapper--scrolled' : ''}`}>
        <nav className="nav shell" aria-label="Main navigation">
          <a href="#top" className="nav-logo" aria-label="TBH home">
            <img src={`${A}/TBH_Glass_Logo_White.svg`} alt="TBH" width={84} height={44} />
          </a>
          <div className="nav-links">
            <a href="#how">How it works</a>
            <a href="#app">The app</a>
            <a href="#safety">Safety</a>
          </div>
          <AndroidButton size="sm" />
        </nav>
      </header>

      {/* ── 1. Hero ────────────────────────────────────────────────── */}
      <section className="hero" id="top">
        <div className="hero-bg" aria-hidden="true">
          <div className="hero-grid" />
          <div className="hero-spot" />
        </div>

        <div className="hero-people-layer">
          {PEOPLE.map(person => (
            <FloatingHeroPersonCard key={person.id} person={person} />
          ))}
        </div>

        <img className="deco hero-ball floating" src={OBJ.basketball} alt="" aria-hidden="true" decoding="async" />
        <img className="deco hero-crown drifting" src={OBJ.crown} alt="" aria-hidden="true" decoding="async" />
        <img className="deco hero-plane drifting" src={OBJ.paperPlane} alt="" aria-hidden="true" decoding="async" />
        <img className="deco hero-disk rotating" src={OBJ.disk} alt="" aria-hidden="true" decoding="async" />

        <div className="hero-copy shell">
          <span className="hero-badge">
            <span className="hero-badge-pill">NEW</span>
            Anonymous messages, now with chat
          </span>
          <h1 className="chrome-text">
            Your link.
            <br />
            Their thoughts.
            <br />
            Real talk.
          </h1>
          <p className="hero-intro">
            Share your anonymous link. Receive honest messages. Turn a reply into a real conversation.
          </p>
          <div className="hero-actions">
            <AndroidButton size="md" />
            <a href="#how" className="btn btn--ghost btn--md">
              See how it works
              <span className="btn-arrow" aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="hero-share-row" aria-label="Share on">
            <span>Share it on</span>
            <img src={OBJ.instagram} alt="Instagram" width={30} height={30} />
            <img src={OBJ.snap} alt="Snapchat" width={30} height={30} />
            <img src={OBJ.whatsapp} alt="WhatsApp" width={30} height={30} />
            <img src={OBJ.discord} alt="Discord" width={30} height={30} />
          </div>
        </div>
      </section>

      {/* ── Marquee ────────────────────────────────────────────────── */}
      <div className="marquee" aria-hidden="true">
        <div className="marquee-inner">
          {[0, 1].map(k => (
            <div className="marquee-group" key={k}>
              {MARQUEE.map(word => (
                <React.Fragment key={word}>
                  <span>{word}</span>
                  <i>✦</i>
                </React.Fragment>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* ── 2. How it works ────────────────────────────────────────── */}
      <section className="section how" id="how">
        <div className="shell">
          <div className="section-head reveal">
            <Eyebrow>HOW IT WORKS</Eyebrow>
            <h2 className="chrome-text">Three steps. Zero big speeches.</h2>
          </div>
          <div className="steps">
            {STEPS.map((s, i) => (
              <article className="step-card reveal" key={s.n} style={{ transitionDelay: `${i * 90}ms` }}>
                <div className="step-top">
                  <span className="step-num">{s.n}</span>
                  <img src={s.img} alt="" aria-hidden="true" loading="lazy" decoding="async" className="step-img" />
                </div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ── 3. Share your link ─────────────────────────────────────── */}
      <section className="section story" id="app">
        <div className="shell story-grid">
          <div className="story-copy reveal">
            <Eyebrow>01 / YOUR LINK, YOUR INVITATION</Eyebrow>
            <h2 className="chrome-text">
              A small link.
              <br />A lot to say.
            </h2>
            <p>
              Your TBH profile is the starting point. Share your anonymous-message link wherever your people already
              are, and give them a new way to say hello.
            </p>
            <button type="button" className="link-pill" onClick={copyLink} aria-live="polite">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              <span className="link-pill-url">tbht.link/send/…</span>
              <span className="link-pill-tag">{copied ? 'Copied ✓' : 'Copy'}</span>
            </button>
            <p className="microcopy">Your story. Your bio. Your group chat.</p>
          </div>

          <div className="stage reveal">
            <div className="stage-glow" aria-hidden="true" />
            <div className="glass-card share-card">
              <div className="share-card-top">
                <img src={PEOPLE[0].src} alt="Anna" className="share-avatar" loading="lazy" decoding="async" />
                <div>
                  <h4>tbht.link/send/anna</h4>
                  <span>Ready for honest thoughts</span>
                </div>
              </div>
              <div className="share-channels">
                {[
                  [OBJ.instagram, 'Instagram', 'Story & bio'],
                  [OBJ.snap, 'Snapchat', 'Snap story'],
                  [OBJ.whatsapp, 'WhatsApp', 'Status'],
                ].map(([src, name, where]) => (
                  <div className="share-channel" key={name}>
                    <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" />
                    <span className="share-channel-name">{name}</span>
                    <span className="share-channel-where">{where}</span>
                  </div>
                ))}
              </div>
            </div>
            <Deco src={OBJ.can} className="stage-can floating" />
            <Deco src={OBJ.instagram} className="stage-insta drifting" />
            <Deco src={OBJ.snap} className="stage-snap floating" />
            <Deco src={OBJ.whatsapp} className="stage-whatsapp drifting" />
          </div>
        </div>
      </section>

      {/* ── 4. Inbox ───────────────────────────────────────────────── */}
      <section className="section story story--alt">
        <div className="shell story-grid story-grid--reverse">
          <div className="stage reveal">
            <div className="stage-glow" aria-hidden="true" />
            <div className="inbox-stack">
              {[
                ['🤫', '2m ago', ['I like you since we met', 'Ow really? And are we close?', "That's a secret 🤭"]],
                ['✨', '14m ago', ["You're honestly the most iconic person in class", 'Haha wait, do I know you well?', 'More than you think 👀']],
                ['🎲', '1h ago', ["Be honest, what's your biggest guilty pleasure?", 'Late night matcha and bad rom-coms 🍵', 'I knew it! 😂']],
              ].map(([emoji, time, lines], i) => (
                <div className={`glass-card inbox-card inbox-card--${i}`} key={time as string}>
                  <div className="inbox-meta">
                    <span className="inbox-user">
                      <span className="inbox-avatar">{emoji}</span>
                      Anonymous
                    </span>
                    <span className="inbox-time">{time}</span>
                  </div>
                  <div className="bubbles">
                    {(lines as string[]).map((line, j) => (
                      <div key={line} className={`bubble ${j % 2 ? 'bubble--out' : 'bubble--in'}`}>
                        {line}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <Deco src={OBJ.basketball} className="stage-ball floating" />
            <Deco src={OBJ.crown} className="stage-crown drifting" />
          </div>

          <div className="story-copy reveal">
            <Eyebrow>02 / A LITTLE MYSTERY IN YOUR INBOX</Eyebrow>
            <h2 className="chrome-text">
              The message is
              <br />
              just the beginning.
            </h2>
            <p>
              A compliment. A confession. Something they’ve been meaning to ask. Open your TBH inbox to see the
              anonymous chats waiting for you.
            </p>
            <div className="feature-note">
              <span aria-hidden="true">↳</span>
              <div>
                <h3>Read it. Then chat.</h3>
                <p>Go from receiving a reply to an active anonymous conversation.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 5. Chat ────────────────────────────────────────────────── */}
      <section className="section story">
        <div className="shell story-grid">
          <div className="story-copy reveal">
            <Eyebrow>03 / DON’T LEAVE IT AT HELLO</Eyebrow>
            <h2 className="chrome-text">
              Less “who’s this?”
              <br />
              More “tell me more.”
            </h2>
            <p>
              TBH isn’t just a place to collect messages. Chat with your replies and give a one-line thought somewhere
              to go.
            </p>
            <div className="journey">
              <span>A message</span>
              <i aria-hidden="true">→</i>
              <span>Your reply</span>
              <i aria-hidden="true">→</i>
              <span>A conversation</span>
            </div>
          </div>

          <div className="stage reveal">
            <div className="stage-glow" aria-hidden="true" />
            <div className="phone">
              <div className="phone-notch" aria-hidden="true" />
              <div className="phone-head">
                <span className="phone-avatar">🤫</span>
                <div>
                  <strong>Anonymous</strong>
                  <small>typing…</small>
                </div>
              </div>
              <div className="phone-body">
                <div className="bubble bubble--in">I like you since we met</div>
                <div className="bubble bubble--out">Ow really? And are we close?</div>
                <div className="bubble bubble--in">That&apos;s a secret 🤭</div>
                <div className="bubble bubble--out">Give me a hint at least 👀</div>
                <div className="typing" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <div className="phone-input">
                <span>Message…</span>
                <img src={OBJ.paperPlane} alt="" aria-hidden="true" loading="lazy" decoding="async" />
              </div>
            </div>
            <Deco src={OBJ.disk} className="stage-disk rotating" />
            <Deco src={OBJ.earphones} className="stage-earphones drifting" />
          </div>
        </div>
      </section>

      {/* ── 6. Kindness ────────────────────────────────────────────── */}
      <section className="section kindness" id="safety">
        <div className="shell">
          <div className="kindness-card reveal">
            <div>
              <Eyebrow>A NOTE ON BEING HONEST</Eyebrow>
              <h2>Anonymous ≠ unkind.</h2>
            </div>
            <div className="kindness-body">
              <p>
                There’s a person on the other side of every message. Be curious. Be thoughtful. Say what you mean
                without making it mean.
              </p>
              <strong>Real talk. Real people. A little more kindness.</strong>
              <a href="/safety" className="text-link">
                Read our child safety standards →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ── 7. Download CTA ────────────────────────────────────────── */}
      <section className="cta" id="download">
        <div className="cta-spot" aria-hidden="true" />
        <Deco src={OBJ.paperPlane} className="cta-plane drifting" />
        <Deco src={OBJ.can} className="cta-can floating" />
        <div className="cta-inner reveal">
          <Eyebrow>YOUR NEXT CONVERSATION STARTS HERE</Eyebrow>
          <h2 className="chrome-text">
            Go on.
            <br />
            Put your link out there.
          </h2>
          <p>Share your anonymous link. See what comes back.</p>
          <AndroidButton size="lg" />
          <small>TO BE HONEST, WE’RE CURIOUS TOO.</small>
        </div>
      </section>

      {/* ── 8. Footer ──────────────────────────────────────────────── */}
      <footer className="footer">
        <div className="shell">
          <div className="footer-main">
            <div className="footer-brand">
              <img src={`${A}/TBH_Title_Logo.svg`} alt="TBH" className="footer-logo" />
              <p>Honest messages. Unexpected conversations.</p>
            </div>
            <div className="footer-links">
              <div>
                <small>EXPLORE</small>
                <a href="#how">How it works</a>
                <a href="#app">The app</a>
                <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
                  Android app
                </a>
              </div>
              <div>
                <small>THE DETAILS</small>
                <a href="/legal#privacy">Privacy policy</a>
                <a href="/legal">Terms of use</a>
                <a href="/safety">Child safety</a>
              </div>
            </div>
          </div>
          <div className="footer-legal">
            <span>© 2026 TBH. All rights reserved.</span>
            <a href="#top">Back to top ↑</a>
          </div>
        </div>
      </footer>
    </main>
  )
}
