import type { User } from '@supabase/supabase-js'
import { getServerSupabase } from '@/lib/serverSupabase'

// Server-only. Never import this from a 'use client' file.
// ADMIN_EMAILS is a comma-separated allowlist set in Vercel (NOT prefixed with NEXT_PUBLIC_).
function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
}

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user?.email || !user.email_confirmed_at) return false
  const allow = getAdminEmails()
  if (allow.length === 0) return false // fail closed if the env var is missing
  return allow.includes(user.email.toLowerCase())
}

// Returns the signed-in user (verified with Supabase Auth, not just the cookie) and whether they're an admin.
export async function getAdminSession() {
  const supabase = getServerSupabase()
  const { data, error } = await supabase.auth.getUser()
  const user = error ? null : data.user
  return { user, isAdmin: isAdminUser(user) }
}
