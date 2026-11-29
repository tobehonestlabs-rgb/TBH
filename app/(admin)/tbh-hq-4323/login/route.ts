import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_BASE, ADMIN_COOKIE, checkCredentials, createSessionValue } from '@/lib/adminAuth'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const email = String(form.get('email') ?? '')
  const password = String(form.get('password') ?? '')

  if (!checkCredentials(email, password)) {
    // slow down guessing
    await new Promise((r) => setTimeout(r, 1000))
    return NextResponse.redirect(new URL(`${ADMIN_BASE}?e=1`, request.url), 303)
  }

  const { value, maxAge } = createSessionValue(email)
  const res = NextResponse.redirect(new URL(ADMIN_BASE, request.url), 303)
  res.cookies.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: ADMIN_BASE,
    maxAge,
  })
  return res
}
