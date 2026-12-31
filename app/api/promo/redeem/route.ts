// POST /api/promo/redeem   body: { code: string }
// Authorization: Bearer <Supabase access token>
// Every rule (one use per account, limits, dates, attempts) is in redeem_promo_code(), in the
// database, so two requests at the same time can't both take the last use of a code.
import { NextRequest, NextResponse } from 'next/server'
import { getPaymentRequestUser } from '@/lib/paymentRequestUser'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

const HTTP_STATUS: Record<string, number> = { ok: 200, too_many_attempts: 429, invalid: 404 }

export async function POST(req: NextRequest) {
  const user = await getPaymentRequestUser(req)
  if (!user) return NextResponse.json({ status: 'unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (typeof body?.code !== 'string' || !body.code.trim() || body.code.length > 100) {
    return NextResponse.json({ status: 'invalid' }, { status: 400 })
  }

  const { data, error } = await getSupabaseAdmin()
    .rpc('redeem_promo_code', { p_user_id: user.id, p_code: body.code })
  if (error || !data?.status) {
    console.error('[promo/redeem]', error?.message ?? 'empty answer')
    return NextResponse.json({ status: 'error' }, { status: 500 })
  }
  return NextResponse.json(data, { status: HTTP_STATUS[data.status] ?? 409 })
}
