import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getBearerUser } from '@/lib/bearerUser'
import { MAX_STICKERS_PER_USER, STICKER_BUCKET, isStickerId, stickerPath } from '@/lib/stickers'

type Params = { params: { id: string } }

function serverError(step: string, error: unknown) {
  console.error(`[stickers] ${step} failed:`, error)
  return NextResponse.json({ error: 'server_error' }, { status: 500 })
}

/** POST: adds a sticker I can see in one of my conversations to my collection. */
export async function POST(req: NextRequest, { params }: Params) {
  const user = await getBearerUser(req)
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })
  if (!isStickerId(params.id)) return NextResponse.json({ error: 'sticker_not_found' }, { status: 404 })

  const { data: seen, error: seenError } = await supabaseAdmin
    .from('conversation_messages')
    .select('id, conversations!inner(id), stickers!inner(id, url)')
    .eq('sticker_id', params.id)
    .or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`, { referencedTable: 'conversations' })
    .limit(1)
  if (seenError) return serverError('lookup', seenError)
  if (!seen?.length) return NextResponse.json({ error: 'sticker_not_found' }, { status: 404 })

  const { count, error: countError } = await supabaseAdmin
    .from('user_stickers')
    .select('sticker_id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .neq('sticker_id', params.id)
  if (countError) return serverError('count', countError)
  if ((count ?? 0) >= MAX_STICKERS_PER_USER) return NextResponse.json({ error: 'too_many_stickers' }, { status: 409 })

  const { error } = await supabaseAdmin
    .from('user_stickers')
    .upsert({ user_id: user.id, sticker_id: params.id }, { onConflict: 'user_id,sticker_id', ignoreDuplicates: true })
  if (error) return serverError('add', error)
  return NextResponse.json({ sticker: seen[0].stickers })
}

/** DELETE: removes a sticker from my collection. Messages already sent keep it. */
export async function DELETE(req: NextRequest, { params }: Params) {
  const user = await getBearerUser(req)
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })
  if (!isStickerId(params.id)) return NextResponse.json({ ok: true })

  const { data: goneUrl, error } = await supabaseAdmin.rpc('remove_user_sticker', { p_user: user.id, p_sticker: params.id })
  if (error) return serverError('remove', error)
  if (goneUrl) {
    const { error: fileError } = await supabaseAdmin.storage.from(STICKER_BUCKET).remove([stickerPath(params.id)])
    // The sticker is gone for the user, so this is not a failure for them.
    if (fileError) console.error('[stickers] file left in storage:', params.id, fileError)
  }
  return NextResponse.json({ ok: true })
}
