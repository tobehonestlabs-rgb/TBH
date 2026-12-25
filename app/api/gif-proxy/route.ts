import { NextRequest, NextResponse } from 'next/server'

// Only GIF hosts the chat actually uses. Without this list the route fetched any URL
// on the server's behalf (open proxy / SSRF) and paid the bandwidth for it.
const ALLOWED_HOSTS = ['giphy.com', 'tenor.com', 'googleusercontent.com']

function isAllowed(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return false
    return ALLOWED_HOSTS.some(h => u.hostname === h || u.hostname.endsWith(`.${h}`))
  } catch {
    return false
  }
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get('url')
  if (!url) return new NextResponse('Missing url', { status: 400 })
  if (!isAllowed(url)) return new NextResponse('Host not allowed', { status: 400 })

  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'TBH/1.0' } })
    if (!res.ok) return new NextResponse('Fetch failed', { status: 502 })
    const type = res.headers.get('content-type') || 'image/gif'
    if (!type.startsWith('image/') && !type.startsWith('video/')) {
      return new NextResponse('Not an image', { status: 415 })
    }
    const buffer = await res.arrayBuffer()
    return new NextResponse(buffer, {
      headers: {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch {
    return new NextResponse('Proxy error', { status: 502 })
  }
}
