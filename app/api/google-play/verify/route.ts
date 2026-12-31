// POST /api/google-play/verify
// Called by the Android app after a Play purchase, with the user's Supabase access token:
//   Authorization: Bearer <access token>
//   body: { productId: string, purchaseToken: string }
// The server asks Google whether the subscription is really active, then writes
// active_subscription / subscription_* with the service-role key (which never leaves the server).
//
// Needs these Netlify env vars:
//   GOOGLE_PLAY_PACKAGE_NAME   e.g. com.tbhonest.app
//   GOOGLE_PLAY_SA_EMAIL       service account email (Play Console > API access)
//   GOOGLE_PLAY_SA_PRIVATE_KEY service account private key (PEM, \n escaped is fine)
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createSign } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

function b64url(input: Buffer | string) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

async function getGoogleAccessToken() {
  const email = process.env.GOOGLE_PLAY_SA_EMAIL!
  const key = (process.env.GOOGLE_PLAY_SA_PRIVATE_KEY ?? '').replace(/\\n/g, '\n')
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({
    iss: email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  const jwt = `${header}.${claims}.${b64url(signer.sign(key))}`

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  const json = await res.json()
  if (!json.access_token) throw new Error('google_auth_failed')
  return json.access_token as string
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get('Authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const userClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: { user } } = await userClient.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { productId, purchaseToken } = await req.json().catch(() => ({}))
  if (typeof productId !== 'string' || typeof purchaseToken !== 'string') {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }

  try {
    const pkg = process.env.GOOGLE_PLAY_PACKAGE_NAME!
    const accessToken = await getGoogleAccessToken()
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(pkg)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } })
    const sub = await res.json()
    if (!res.ok) return NextResponse.json({ error: 'Purchase not found' }, { status: 400 })

    const item = (sub.lineItems ?? []).find((li: any) => li.productId === productId)
    const active = ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'].includes(sub.subscriptionState) && !!item
    const end = item?.expiryTime ?? null

    // A purchase token belongs to one account: refuse if another user already claimed it.
    const { data: owner } = await supabaseAdmin
      .from('users_table').select('user_id').eq('subscription_reference', purchaseToken).neq('user_id', user.id).maybeSingle()
    if (owner) return NextResponse.json({ error: 'Purchase already linked to another account' }, { status: 409 })

    if (!active) {
      // An ended Play subscription must not switch off Pro that came from somewhere else (a promo code).
      const { data: current, error: currentError } = await supabaseAdmin
        .from('users_table').select('subscription_reference').eq('user_id', user.id).maybeSingle()
      if (currentError) throw currentError
      if (current?.subscription_reference !== purchaseToken) return NextResponse.json({ active, subscription_end: end })
    }

    const { error } = await supabaseAdmin.from('users_table').update({
      active_subscription: active,
      subscription_provider: 'google_play',
      subscription_code: productId,
      subscription_reference: purchaseToken,
      subscription_end: end,
      ...(active ? { subscription_start: sub.startTime ?? new Date().toISOString() } : {}),
    }).eq('user_id', user.id)
    if (error) throw error

    return NextResponse.json({ active, subscription_end: end })
  } catch (e: any) {
    console.error('[google-play/verify]', e?.message ?? e)
    return NextResponse.json({ error: 'Verification failed' }, { status: 500 })
  }
}
