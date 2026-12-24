import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

// Server-only. Uses the service role key; never import this from a 'use client' file.

export type OpenReport = {
  id: number
  created_at: string
  reporter_id: string | null
  reported_user_id: string | null
  message_id: string | null
  conversation_id: string | null
  /** Snapshot taken when the report was filed: it survives the deletion of the messages. */
  content: unknown
}

const PAGE = 100

/** Oldest open reports first. Throws when the table can't be read, so the page never shows a false "0". */
export async function getOpenReports(): Promise<{ reports: OpenReport[]; total: number }> {
  const { data, error, count } = await getSupabaseAdmin()
    .from('content_reports')
    .select('id, created_at, reporter_id, reported_user_id, message_id, conversation_id, content', { count: 'exact' })
    .is('reviewed_at', null)
    .order('created_at', { ascending: true })
    .limit(PAGE)
  if (error) throw new Error(error.message)
  return { reports: (data ?? []) as OpenReport[], total: count ?? data?.length ?? 0 }
}

export async function markReportReviewed(id: number): Promise<void> {
  const { data, error } = await getSupabaseAdmin()
    .from('content_reports')
    .update({ reviewed_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('report not found')
}
