import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  const host = request.headers.get('host') || ''
  const path = request.nextUrl.pathname
  const hasAuthCode = request.nextUrl.searchParams.has('code') || request.nextUrl.searchParams.has('error')

  // 1. Domain normalization: Redirect any tbhonest.net traffic to tbht.link
  if (host.includes('tbhonest.net')) {
    const targetPath = (hasAuthCode && (path === '/' || path === '')) ? '/auth/callback' : path
    const redirectUrl = new URL(targetPath, 'https://tbht.link')
    redirectUrl.search = request.nextUrl.search
    return NextResponse.redirect(redirectUrl, 307)
  }

  // 2. Android: open TBH send links straight in the app.
  // WhatsApp, Instagram, Snapchat… open links in their own in-app browser, which never
  // hands a verified App Link over to the app. Answering the tap with an intent:// redirect
  // does: Android opens TBH on the same send screen. Without the app, Chrome follows
  // browser_fallback_url back to this page with ?web=1, which skips the redirect.
  const appRedirect = androidAppRedirect(request)
  if (appRedirect) return appRedirect

  // 3. OAuth Callback recovery: If user lands on root with auth code or error, route to /auth/callback
  if (path === '/' && hasAuthCode) {
    const callbackUrl = new URL('/auth/callback', request.url)
    callbackUrl.search = request.nextUrl.search
    return NextResponse.redirect(callbackUrl, 307)
  }

  // 3. The public send page never needs the signed-in user on the server
  // (it reads the session in the browser). Skipping the Supabase round trip
  // here lets the page start loading much sooner.
  if (path.startsWith('/send/')) {
    return NextResponse.next()
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          // 1. Update the request cookies (so Server Components see them)
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          // 2. Update the response cookies (so the browser saves them)
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Logged in users redirect from / or /sign-up to /home
  if (user && (path === '/' || path === '/sign-up')) {
    return NextResponse.redirect(new URL('/home', request.url))
  }

  // Logged out users redirect from /home and protected routes to /
  if (!user && path.startsWith('/home')) {
    return NextResponse.redirect(new URL('/', request.url))
  }

  return response
}

const ANDROID_PACKAGE = 'com.tbhonest.app'
// Link-preview fetchers and crawlers need the real page (Open Graph tags), never a redirect.
const PREVIEW_BOT_UA = /WhatsApp\/|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Slackbot|Discordbot|Snapchat|bot|crawler|spider/i

function androidAppRedirect(request: NextRequest): NextResponse | null {
  if (request.method !== 'GET') return null
  const url = request.nextUrl
  const match = url.pathname.match(/^\/send\/([^/]+)\/?$/)
  if (!match) return null
  if (url.searchParams.get('web') === '1') return null

  const ua = request.headers.get('user-agent') || ''
  // Chrome-based browsers only (Chrome, Samsung Internet, in-app browsers): they handle intent://.
  if (!/Android/i.test(ua) || !/Chrome\//.test(ua) || PREVIEW_BOT_UA.test(ua)) return null
  // Not inside an app's WebView (Instagram, Facebook, Snapchat: "; wv)"). Some of them show an
  // error page for intent:// instead of opening the app, which would break the send page.
  if (/; wv\)|Instagram|FBAN|FBAV|Snapchat/.test(ua)) return null
  // Only a real page load the person started, not prefetches, iframes or fetch() calls.
  const dest = request.headers.get('sec-fetch-dest')
  if (dest && dest !== 'document') return null
  if (request.headers.get('purpose') === 'prefetch' || request.headers.get('next-router-prefetch')) return null

  const slug = match[1]
  const fallback = new URL(`/send/${slug}`, 'https://tbht.link')
  url.searchParams.forEach((value, key) => fallback.searchParams.set(key, value))
  fallback.searchParams.set('web', '1')

  const intentUrl =
    `intent://tbht.link/send/${slug}#Intent;scheme=https;package=${ANDROID_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(fallback.toString())};end`

  const response = new NextResponse(null, { status: 302, headers: { Location: intentUrl } })
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Vary', 'User-Agent')
  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|\\.well-known/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}