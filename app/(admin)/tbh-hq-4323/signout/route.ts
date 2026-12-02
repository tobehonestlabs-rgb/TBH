import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_BASE, ADMIN_COOKIE } from '@/lib/adminAuth'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const res = NextResponse.redirect(new URL(ADMIN_BASE, request.url), 303)
  res.cookies.set(ADMIN_COOKIE, '', { path: ADMIN_BASE, maxAge: 0 })
  return res
}
