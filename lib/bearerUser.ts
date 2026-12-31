import type { NextRequest } from 'next/server'
import { createClient, type User } from '@supabase/supabase-js'

/** The signed-in user of a request that carries `Authorization: Bearer <access token>`, or null. */
export async function getBearerUser(req: NextRequest): Promise<User | null> {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return null
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
  const { data, error } = await client.auth.getUser(token)
  return error ? null : data.user
}
