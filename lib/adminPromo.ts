import { randomInt } from 'crypto'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { generatePromoCode, type NewPromoCodes } from '@/lib/promo'

// Server-only. Uses the service role key; never import this from a 'use client' file.

export type PromoCode = {
  id: number
  created_at: string
  code: string
  days: number
  max_uses: number | null
  used_count: number
  expires_at: string | null
  disabled_at: string | null
}

export type PromoRedemption = { code: string; username: string; days: number; redeemed_at: string }

const PAGE = 200
const RECENT = 50

export async function getPromoCodes(): Promise<{ codes: PromoCode[]; total: number; redemptions: PromoRedemption[] }> {
  const db = getSupabaseAdmin()
  const [codes, redemptions] = await Promise.all([
    db.from('promo_codes')
      .select('id, created_at, code, days, max_uses, used_count, expires_at, disabled_at', { count: 'exact' })
      .order('id', { ascending: false })
      .limit(PAGE),
    db.from('promo_redemptions')
      .select('user_id, days, redeemed_at, promo_codes(code)')
      .order('id', { ascending: false })
      .limit(RECENT),
  ])
  if (codes.error) throw new Error(codes.error.message)
  if (redemptions.error) throw new Error(redemptions.error.message)

  const rows = (redemptions.data ?? []) as any[]
  const names = new Map<string, string>()
  if (rows.length) {
    const { data, error } = await db.from('users_table').select('user_id, username')
      .in('user_id', Array.from(new Set(rows.map((r) => r.user_id))))
    if (error) throw new Error(error.message)
    for (const u of data ?? []) names.set(u.user_id, u.username || u.user_id)
  }

  return {
    codes: (codes.data ?? []) as PromoCode[],
    total: codes.count ?? codes.data?.length ?? 0,
    redemptions: rows.map((r) => ({
      code: r.promo_codes?.code ?? '',
      username: names.get(r.user_id) ?? r.user_id,
      days: r.days,
      redeemed_at: r.redeemed_at,
    })),
  }
}

/** Returns a message for the admin when the codes could not be created. */
export async function createPromoCodes(input: NewPromoCodes): Promise<string | null> {
  const single = input.quantity === 1 && input.code
  const codes = single
    ? [input.code as string]
    : Array.from({ length: input.quantity }, () => generatePromoCode(randomInt, input.code ?? ''))
  const { error } = await getSupabaseAdmin().from('promo_codes').insert(
    codes.map((code) => ({
      code,
      days: input.days,
      max_uses: input.maxUses,
      expires_at: input.expiresAt,
    })),
  )
  if (!error) return null
  if (error.code === '23505') return 'This code already exists.'
  throw new Error(error.message)
}

export async function setPromoCodeEnabled(id: number, enabled: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin().from('promo_codes')
    .update({ disabled_at: enabled ? null : new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}
