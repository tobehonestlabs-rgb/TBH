import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { extractPhotoUrls } from '@/lib/chatImages'
import { messageActionError, ownedMediaFiles } from '@/lib/chatMessageActions'

type Params = { params: { id: string; messageId: string } }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * A client that acts as the caller. The database functions check auth.uid() themselves, so the
 * service-role client must not be used to call them.
 */
function callerClient(req: NextRequest): SupabaseClient | null {
  const token = req.headers.get('Authorization')?.split(' ')[1]
  if (!token) return null
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } },
  )
}

function failure(error: { message?: string; code?: string }) {
  // PGRST3xx: the token is missing, malformed or expired.
  if (error.code?.startsWith('PGRST3')) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })
  const { error: code, status } = messageActionError(error.message)
  if (status === 500) console.error('[chat message action]', error)
  return NextResponse.json({ error: code }, { status })
}

/** The message as its sender sees it, or null when it is not theirs or not in this conversation. */
async function findOwnMessage(client: SupabaseClient, { id, messageId }: Params['params']) {
  if (!UUID.test(id) || !UUID.test(messageId)) return { message: null, error: null }
  const { data, error } = await client
    .from('conversation_messages')
    .select('id, conversation_id, sender_id, photos, image_url, audio_path')
    .eq('id', messageId)
    .eq('conversation_id', id)
    .maybeSingle()
  return { message: data, error }
}

/** True when a report on this conversation is waiting for review (migration 0012), or when we cannot tell. */
async function hasOpenReport(conversationId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('content_reports')
    .select('id')
    .eq('conversation_id', conversationId)
    .is('reviewed_at', null)
    .limit(1)
  if (error) console.error('[chat message delete] report lookup failed:', error)
  return !!error || (data ?? []).length > 0
}

/** PATCH { content }: edit the text of your own message, up to 15 minutes after sending it. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const client = callerClient(req)
  if (!client) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (typeof body?.content !== 'string') return NextResponse.json({ error: 'empty_message' }, { status: 400 })

  const { message, error: findError } = await findOwnMessage(client, params)
  if (findError) return failure(findError)
  if (!message) return NextResponse.json({ error: 'message_not_found' }, { status: 404 })

  const { data, error } = await client.rpc('edit_chat_message', { p_message_id: message.id, p_content: body.content })
  if (error) return failure(error)
  return NextResponse.json({ message: { ...data, photos: extractPhotoUrls(data.photos, data.image_url) } })
}

/** DELETE: remove your own message for both people, with its photo or voice file. */
export async function DELETE(req: NextRequest, { params }: Params) {
  const client = callerClient(req)
  if (!client) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })

  // Read the media links first: the function wipes them.
  const { message, error: findError } = await findOwnMessage(client, params)
  if (findError) return failure(findError)
  if (!message) return NextResponse.json({ error: 'message_not_found' }, { status: 404 })

  const { data, error } = await client.rpc('delete_chat_message', { p_message_id: message.id })
  if (error) return failure(error)

  const files = ownedMediaFiles(
    message,
    extractPhotoUrls(message.photos, message.image_url),
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
  )
  if (files.length > 0 && await hasOpenReport(message.conversation_id)) {
    // The report links to this file. Whoever handles the report still has to see it.
    console.warn('[chat message delete] file kept for an open report:', files)
    return NextResponse.json({ message: { ...data, photos: [] } })
  }
  for (const { bucket, path } of files) {
    const { error: removeError } = await supabaseAdmin.storage.from(bucket).remove([path])
    // The message itself is gone, so this is not a failure for the user, but the file must be cleaned up.
    if (removeError) console.error('[chat message delete] file left in storage:', bucket, path, removeError)
  }

  return NextResponse.json({ message: { ...data, photos: [] } })
}
