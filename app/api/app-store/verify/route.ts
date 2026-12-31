// POST /api/app-store/verify   body: { signedTransaction: string }
// Authorization: Bearer <Supabase access token>
// Called by the iOS app with StoreKit's signed transaction. The app can no longer write the
// subscription columns itself: this checks Apple's signature, then turns Pro on.
import { NextRequest, NextResponse } from 'next/server'
import { getPaymentRequestUser } from '@/lib/paymentRequestUser'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAppStoreTransaction } from '@/lib/appStoreTransaction'

export const dynamic = 'force-dynamic'

const BUNDLE_ID = process.env.APP_STORE_BUNDLE_ID ?? 'com.tbhonest.app'
const PRODUCT_IDS = ['tbh_pro_week', 'tbh_pro_month']

export async function POST(req: NextRequest) {
  const user = await getPaymentRequestUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const tx = typeof body?.signedTransaction === 'string' ? verifyAppStoreTransaction(body.signedTransaction) : null
  // Sandbox is accepted: App Review and TestFlight buy there, without paying.
  if (!tx || tx.bundleId !== BUNDLE_ID || !PRODUCT_IDS.includes(tx.productId) || !tx.expiresDate) {
    return NextResponse.json({ error: 'Invalid transaction' }, { status: 400 })
  }
  if (tx.revocationDate || tx.expiresDate <= Date.now()) return NextResponse.json({ active: false })

  const reference = String(tx.originalTransactionId)
  const db = getSupabaseAdmin()
  try {
    // An Apple subscription belongs to one TBH account.
    const { data: owner, error: ownerError } = await db.from('users_table').select('user_id')
      .eq('subscription_reference', reference).eq('subscription_provider', 'app_store')
      .neq('user_id', user.id).limit(1)
    if (ownerError) throw ownerError
    if (owner?.length) return NextResponse.json({ error: 'Purchase already linked to another account' }, { status: 409 })

    const end = new Date(tx.expiresDate).toISOString()
    const { error } = await db.from('users_table').update({
      active_subscription: true,
      subscription_provider: 'app_store',
      subscription_code: tx.productId,
      subscription_reference: reference,
      subscription_start: new Date(tx.purchaseDate).toISOString(),
      subscription_end: end,
    }).eq('user_id', user.id)
    if (error) throw error
    return NextResponse.json({ active: true, subscription_end: end })
  } catch (e: any) {
    console.error('[app-store/verify]', e?.message ?? e)
    return NextResponse.json({ error: 'Verification failed' }, { status: 500 })
  }
}
