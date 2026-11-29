import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_BASE, ADMIN_COOKIE, checkCredentials, createSessionValue } from '@/lib/adminAuth'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const email = String(form.get('email') ?? '')
  const password = String(form.get('password') ?? '')

  const result = checkCredentials(email, password)
  if (result !== 'ok') {
    // slow down guessing
    if (result === 'bad_credentials') await new Promise((r) => setTimeout(r, 1000))
    const code = result === 'no_secret' ? '2' : '1'
    return NextResponse.redirect(new URL(`${ADMIN_BASE}?e=${code}`, request.url), 303)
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
