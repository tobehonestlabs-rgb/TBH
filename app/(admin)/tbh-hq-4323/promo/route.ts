import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_BASE, getAdminSession } from '@/lib/adminAuth'
import { createPromoCodes, setPromoCodeEnabled } from '@/lib/adminPromo'
import { parseNewPromoCodes } from '@/lib/promo'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  // No session: the page shows the login form.
  if (!getAdminSession()) return NextResponse.redirect(new URL(ADMIN_BASE, request.url), 303)

  const back = (message?: string) => {
    const url = new URL(ADMIN_BASE, request.url)
    if (message) url.searchParams.set('promo', message)
    url.hash = 'promo'
    return NextResponse.redirect(url, 303)
  }

  const form = await request.formData()
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }

  try {
    const action = field('action')
    if (action === 'create') {
      const input = parseNewPromoCodes(field)
      if ('error' in input) return back(input.error)
      return back((await createPromoCodes(input)) ?? undefined)
    }
    const id = Number(field('id'))
    if ((action !== 'enable' && action !== 'disable') || !Number.isSafeInteger(id) || id <= 0) {
      return back('Unknown action.')
    }
    await setPromoCodeEnabled(id, action === 'enable')
    return back()
  } catch (e) {
    console.error('[admin-promo] failed:', e)
    return back('Could not save. Try again.')
  }
}
