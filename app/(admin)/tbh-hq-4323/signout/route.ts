import { NextResponse, type NextRequest } from 'next/server'
import { getServerSupabase } from '@/lib/serverSupabase'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const supabase = getServerSupabase()
  await supabase.auth.signOut()
  return NextResponse.redirect(new URL('/tbh-hq-4323', request.url), 303)
}
