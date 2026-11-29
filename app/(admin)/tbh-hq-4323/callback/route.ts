import { NextResponse, type NextRequest } from 'next/server'
import { getServerSupabase } from '@/lib/serverSupabase'

export const dynamic = 'force-dynamic'

// Google OAuth lands here. The PKCE verifier was stored in a cookie by the browser client,
// so the code can be exchanged on the server and the session cookies set on this response.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  if (code) {
    const supabase = getServerSupabase()
    await supabase.auth.exchangeCodeForSession(code)
  }
  return NextResponse.redirect(new URL('/tbh-hq-4323', request.url))
}
