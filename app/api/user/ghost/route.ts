import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getServerSupabase } from '@/lib/serverSupabase'
import { createClient } from '@supabase/supabase-js'

// Starts (or reopens) a chat between a web visitor and the owner of a /send/[slug] link.
// Every failure returns a non-200 with an `error` code so the client never silently
// drops the visitor on an empty /chat page:
//   unauthorized        no valid session
//   profile_failed      could not create the visitor's users_table row
//   target_not_found    the link's owner does not exist
//   self_chat           the visitor opened their own link
//   conversation_blocked one of the two blocked the other
//   conversation_failed the conversations insert failed
function fail(error: string, status: number, detail?: string) {
  console.error(`[ghost-api] ${error}`, detail ?? '')
  return NextResponse.json({ ok: false, error, detail }, { status })
}

export async function POST(req: NextRequest) {
  try {
    // 1. Authenticate user from header or cookies
    const authHeader = req.headers.get('Authorization')
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null

    let user: any = null

    if (token) {
      const tokenClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { global: { headers: { Authorization: `Bearer ${token}` } } }
      )
      const { data: userData } = await tokenClient.auth.getUser()
      user = userData?.user
    }

    if (!user) {
      const supabase = getServerSupabase()
      const { data: userData } = await supabase.auth.getUser()
      user = userData?.user
    }

    if (!user) {
      return fail('unauthorized', 401)
    }

    const body = await req.json().catch(() => ({}))
    const { target_slug, target_user_id, draft_message } = body

    // 2. Make sure the visitor has a users_table row (conversations FK requires it)
    const { data: existingUser, error: lookupError } = await supabaseAdmin
      .from('users_table')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (lookupError) {
      return fail('profile_failed', 500, lookupError.message)
    }

    if (!existingUser) {
      // users_table: username NOT NULL (default ''), slug UNIQUE, email UNIQUE.
      const ghostRow = {
        user_id: user.id,
        email: user.email ?? null,
        is_profile_complete: false,
        username: '',
        slug: `ghost_${user.id.slice(0, 8)}`,
        created_at: new Date().toISOString(),
        active_subscription: false,
      }

      let { error: insertError } = await supabaseAdmin.from('users_table').insert(ghostRow)

      // The email can already belong to an older profile whose auth account was
      // deleted and recreated (different user_id). Don't let that block the chat.
      if (insertError?.code === '23505' && insertError.message.includes('email')) {
        console.warn('[ghost-api] email already used by another profile, inserting without email', user.id)
        ;({ error: insertError } = await supabaseAdmin
          .from('users_table')
          .insert({ ...ghostRow, email: null }))
      }

      // Ghost slug taken (extremely unlikely): use the full id.
      if (insertError?.code === '23505' && insertError.message.includes('slug')) {
        ;({ error: insertError } = await supabaseAdmin
          .from('users_table')
          .insert({ ...ghostRow, email: null, slug: `ghost_${user.id.replace(/-/g, '')}` }))
      }

      // Row created at the same moment by another request: fine.
      if (insertError?.code === '23505' && insertError.message.includes('pkey')) {
        insertError = null
      }

      if (insertError) {
        return fail('profile_failed', 500, `${insertError.code} ${insertError.message}`)
      }
    }

    // 3. Resolve target user id (always check it exists)
    let resolvedTargetId: string | undefined
    if (target_user_id) {
      const { data: t } = await supabaseAdmin
        .from('users_table').select('user_id').eq('user_id', target_user_id).maybeSingle()
      if (t?.user_id) resolvedTargetId = t.user_id
    }
    if (!resolvedTargetId && target_slug) {
      const { data: t } = await supabaseAdmin
        .from('users_table').select('user_id').eq('slug', String(target_slug).trim()).maybeSingle()
      if (t?.user_id) resolvedTargetId = t.user_id
    }

    if (!resolvedTargetId) {
      return fail('target_not_found', 404, `slug=${target_slug} id=${target_user_id}`)
    }
    if (resolvedTargetId === user.id) {
      return fail('self_chat', 400)
    }

    // 4. Create or retrieve conversation
    let conversationId: string | null = null

    const { data: existingConv, error: findError } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .or(`and(participant_1.eq.${resolvedTargetId},participant_2.eq.${user.id}),and(participant_1.eq.${user.id},participant_2.eq.${resolvedTargetId})`)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()

    if (findError) {
      return fail('conversation_failed', 500, findError.message)
    }

    if (existingConv) {
      conversationId = existingConv.id
    } else {
      const { data: newConv, error: convError } = await supabaseAdmin
        .from('conversations')
        .insert({
          participant_1: resolvedTargetId,
          participant_2: user.id,
          last_message_at: new Date().toISOString(),
        })
        .select('id')
        .single()

      if (convError?.message.includes('conversation_blocked')) {
        return fail('conversation_blocked', 403)
      }
      if (convError || !newConv) {
        return fail('conversation_failed', 500, `${convError?.code} ${convError?.message}`)
      }
      conversationId = newConv.id
    }

    // 5. Send draft message if present (a failure here must not lose the conversation)
    if (conversationId && typeof draft_message === 'string' && draft_message.trim()) {
      const trimmed = draft_message.trim()
      const { error: msgError } = await supabaseAdmin.from('conversation_messages').insert({
        conversation_id: conversationId,
        sender_id: user.id,
        content: trimmed,
      })
      if (msgError) {
        console.error('[ghost-api] draft message insert failed:', msgError.message)
      } else {
        await supabaseAdmin.from('conversations').update({
          last_message: trimmed,
          last_message_at: new Date().toISOString(),
        }).eq('id', conversationId)
      }
    }

    return NextResponse.json({ ok: true, conversation_id: conversationId })
  } catch (err: any) {
    console.error('[ghost-api] error:', err)
    return NextResponse.json({ ok: false, error: 'internal', detail: err?.message }, { status: 500 })
  }
}
