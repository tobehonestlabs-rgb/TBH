import { NextRequest } from 'next/server'
import { createClient, User } from '@supabase/supabase-js'
import { getServerSupabase } from '@/lib/serverSupabase'

/**
 * Returns the signed-in user for an API request.
 *
 * Native apps (iOS, Android) send their Supabase session as
 * `Authorization: Bearer <access_token>`; the website sends cookies.
 * Both are checked against Supabase Auth, so the apps never need an admin key.
 */
export async function getAuthenticatedUser(req: NextRequest): Promise<User | null> {
  const authHeader = req.headers.get('Authorization')
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null

  if (token) {
    const tokenClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: `Bearer ${token}` } } }
    )
    const { data: userData } = await tokenClient.auth.getUser()
    if (userData?.user) return userData.user
  }

  const supabase = getServerSupabase()
  const { data: userData } = await supabase.auth.getUser()
  return userData?.user ?? null
}
