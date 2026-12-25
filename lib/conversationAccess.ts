import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

/**
 * The conversation routes use the service-role client, which bypasses RLS.
 * Every route that reads or writes a conversation must call this first, or any
 * signed-in account that knows a conversation id can read and post in it.
 *
 * Returns null when userId is participant_1 or participant_2, otherwise the
 * 404/403 response to send back.
 */
export async function requireConversationParticipant(
  conversationId: string,
  userId: string,
): Promise<NextResponse | null> {
  const { data: conv, error } = await supabaseAdmin
    .from('conversations')
    .select('participant_1, participant_2')
    .eq('id', conversationId)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!conv) return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
  if (conv.participant_1 !== userId && conv.participant_2 !== userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  return null
}
