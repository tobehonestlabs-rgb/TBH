import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getServerSupabase } from '@/lib/serverSupabase'
import { createClient } from '@supabase/supabase-js'
import { VOICE_BUCKET } from '@/lib/voice'
import { extractPhotoUrls } from '@/lib/chatImages'
import { STICKER_BUCKET, stickerPath } from '@/lib/stickers'

const MESSAGES_TABLE = process.env.NEXT_PUBLIC_SUPABASE_MESSAGE_TABLE || 'messages'
const USERS_TABLE = process.env.NEXT_PUBLIC_SUPABASE_USERS_TABLE || 'users_table'
const SHARE_LINKS_TABLE = process.env.NEXT_PUBLIC_SUPABASE_SHARE_LINKS_TABLE || 'share_links'
const MESSAGE_IMAGES_BUCKET = process.env.NEXT_PUBLIC_SUPABASE_BUCKET || 'images'
const CHAT_IMAGES_BUCKET = 'chat_images'
const AVATARS_BUCKET = process.env.NEXT_PUBLIC_SUPABASE_AVATAR_BUCKET || 'avatars'

type CleanupError = {
  step: string
  message: string
  code?: string
}

type SupabaseLikeError = {
  message: string
  code?: string
}

function storagePathFromPublicUrl(url: string | null, bucket: string) {
  if (!url) return null

  const marker = `/storage/v1/object/public/${bucket}/`
  const index = url.indexOf(marker)
  if (index === -1) return null

  return decodeURIComponent(url.slice(index + marker.length))
}

async function deleteStep(
  step: string,
  query: PromiseLike<{ error: SupabaseLikeError | null }>,
  errors: CleanupError[],
  options: { optional?: boolean } = {}
) {
  const { error } = await query
  if (error) {
    if (options.optional && (error.code === '42P01' || error.code === '42703')) {
      console.warn('[delete-account] skipped optional cleanup:', { step, error })
      return
    }

    errors.push({ step, message: error.message, code: error.code })
  }
}

const STORAGE_REMOVE_BATCH = 500
const STORAGE_LIST_PAGE = 1000
const ROWS_PAGE = 1000

async function removeStorageFiles(bucket: string, paths: Array<string | null>, errors: CleanupError[]) {
  const uniquePaths = Array.from(new Set(paths.filter((path): path is string => Boolean(path))))

  for (let i = 0; i < uniquePaths.length; i += STORAGE_REMOVE_BATCH) {
    const { error } = await supabaseAdmin.storage.from(bucket).remove(uniquePaths.slice(i, i + STORAGE_REMOVE_BATCH))
    if (error) errors.push({ step: `storage ${bucket}`, message: error.message })
  }
}

async function removeStoragePrefix(bucket: string, prefix: string, errors: CleanupError[]) {
  const paths: string[] = []
  for (let offset = 0; ; offset += STORAGE_LIST_PAGE) {
    const { data, error } = await supabaseAdmin.storage.from(bucket).list(prefix, { limit: STORAGE_LIST_PAGE, offset })
    if (error) {
      errors.push({ step: `storage list ${bucket}`, message: error.message })
      return
    }
    // Folders come back without an id; only files can be removed.
    paths.push(...(data ?? []).filter(item => item.id).map(item => `${prefix}/${item.name}`))
    if (!data || data.length < STORAGE_LIST_PAGE) break
  }

  await removeStorageFiles(bucket, paths, errors)
}

type ChatFileRow = {
  id: string
  sender_id: string | null
  image_url: string | null
  photos: unknown
  audio_path: string | null
}

/**
 * Removes the photos and voice notes of the given conversations. The URLs come from the
 * clients, so a photo is only removed when its name shows that it belongs to the message:
 *   chat_images/<sender id>/…     uploaded by the website
 *   images/chat_<message id>.jpg  uploaded by the apps
 */
async function removeChatFiles(conversationIds: string[], errors: CleanupError[]) {
  const voice: Array<string | null> = []
  const webPhotos: string[] = []
  const appPhotos: string[] = []

  for (let from = 0; ; from += ROWS_PAGE) {
    const { data, error } = await supabaseAdmin
      .from('conversation_messages')
      .select('id, sender_id, image_url, photos, audio_path')
      .in('conversation_id', conversationIds)
      .order('id')
      .range(from, from + ROWS_PAGE - 1)
    if (error) {
      errors.push({ step: 'read chat files', message: error.message, code: error.code })
      return
    }
    for (const row of (data ?? []) as ChatFileRow[]) {
      voice.push(row.audio_path)
      for (const url of extractPhotoUrls(row.photos, row.image_url)) {
        const webPath = storagePathFromPublicUrl(url, CHAT_IMAGES_BUCKET)
        if (webPath && row.sender_id && webPath.startsWith(`${row.sender_id}/`)) webPhotos.push(webPath)
        const appPath = storagePathFromPublicUrl(url, MESSAGE_IMAGES_BUCKET)
        if (appPath?.toLowerCase() === `chat_${row.id}.jpg`.toLowerCase()) appPhotos.push(appPath)
      }
    }
    if (!data || data.length < ROWS_PAGE) break
  }

  await removeStorageFiles(VOICE_BUCKET, voice, errors)
  await removeStorageFiles(CHAT_IMAGES_BUCKET, webPhotos, errors)
  await removeStorageFiles(MESSAGE_IMAGES_BUCKET, appPhotos, errors)
}

/**
 * Deletes the stickers this person made, for everyone who added them: a sticker is often a photo
 * of its maker. The database turns the messages that show one into deleted messages.
 */
async function removeOwnStickers(userId: string, errors: CleanupError[]) {
  for (;;) {
    const { data, error } = await supabaseAdmin.from('stickers').select('id').eq('creator_id', userId).limit(STORAGE_REMOVE_BATCH)
    if (error) {
      // The table comes with migration 0014.
      if (error.code !== '42P01' && error.code !== 'PGRST205') errors.push({ step: 'read stickers', message: error.message, code: error.code })
      return
    }
    if (!data?.length) return
    const ids = data.map((row: { id: string }) => row.id)
    const before = errors.length
    await removeStorageFiles(STICKER_BUCKET, ids.map(stickerPath), errors)
    if (errors.length > before) return
    await deleteStep('stickers', supabaseAdmin.from('stickers').delete().in('id', ids), errors)
    if (errors.length > before) return
  }
}

// The iOS app sends its session as a Bearer token; the website uses cookies.
async function getAuthenticatedUser(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const token = authHeader?.replace(/^Bearer\s+/i, '').trim() || null

  if (token) {
    const tokenClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { data } = await tokenClient.auth.getUser(token)
    if (data?.user) return data.user
  }

  const supabase = getServerSupabase()
  const { data } = await supabase.auth.getUser()
  return data?.user ?? null
}

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req)
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Not authenticated' }, { status: 401 })
    }

    const errors: CleanupError[] = []

    const { data: profile, error: profileReadError } = await supabaseAdmin
      .from(USERS_TABLE)
      .select('slug, pfp')
      .eq('user_id', user.id)
      .maybeSingle()

    if (profileReadError) {
      return NextResponse.json({ ok: false, error: profileReadError.message }, { status: 500 })
    }

    const slug = typeof profile?.slug === 'string' ? profile.slug : null
    const avatarPath = storagePathFromPublicUrl(
      typeof profile?.pfp === 'string' ? profile.pfp : null,
      AVATARS_BUCKET
    )

    const { data: conversations, error: conversationsReadError } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`)

    if (conversationsReadError) {
      if (conversationsReadError.code === '42P01' || conversationsReadError.code === '42703') {
        console.warn('[delete-account] skipped optional conversations lookup:', conversationsReadError)
      } else {
        errors.push({
          step: 'read conversations',
          message: conversationsReadError.message,
          code: conversationsReadError.code,
        })
      }
    }

    const conversationIds = (conversations ?? [])
      .map((conversation: { id: string | null }) => conversation.id)
      .filter((id): id is string => Boolean(id))

    // Files first: their paths are only known from the rows deleted below. If a file can't be
    // removed, stop here so that the account still exists and the person can try again.
    if (conversationIds.length > 0) await removeChatFiles(conversationIds, errors)
    await removeStoragePrefix(CHAT_IMAGES_BUCKET, user.id, errors)
    await removeOwnStickers(user.id, errors)
    if (slug) await removeStoragePrefix(MESSAGE_IMAGES_BUCKET, slug, errors)
    if (avatarPath) {
      // Many profiles share the default avatar: only remove a file nobody else uses.
      const { count, error: avatarError } = await supabaseAdmin
        .from(USERS_TABLE)
        .select('user_id', { count: 'exact', head: true })
        .eq('pfp', profile!.pfp)
        .neq('user_id', user.id)
      if (avatarError) errors.push({ step: 'avatar in use', message: avatarError.message, code: avatarError.code })
      else if (count === 0) await removeStorageFiles(AVATARS_BUCKET, [avatarPath], errors)
    }
    if (errors.length > 0) {
      console.error('[delete-account] file cleanup failed:', errors)
      return NextResponse.json({ ok: false, error: 'Account cleanup failed', details: errors }, { status: 500 })
    }

    if (conversationIds.length > 0) {
      await deleteStep(
        'conversation_messages by conversation',
        supabaseAdmin.from('conversation_messages').delete().in('conversation_id', conversationIds),
        errors,
        { optional: true }
      )
      await deleteStep(
        'conversations',
        supabaseAdmin.from('conversations').delete().in('id', conversationIds),
        errors,
        { optional: true }
      )
    }

    await deleteStep(
      'conversation_messages by sender',
      supabaseAdmin.from('conversation_messages').delete().eq('sender_id', user.id),
      errors,
      { optional: true }
    )
    await deleteStep(
      'messages to user',
      supabaseAdmin.from(MESSAGES_TABLE).delete().eq('to_user', user.id),
      errors
    )
    await deleteStep(
      'messages from user',
      supabaseAdmin.from(MESSAGES_TABLE).delete().eq('from_user', user.id),
      errors
    )
    await deleteStep(
      SHARE_LINKS_TABLE,
      supabaseAdmin.from(SHARE_LINKS_TABLE).delete().eq('user_id', user.id),
      errors
    )
    await deleteStep(
      'user_ip_mapping',
      supabaseAdmin.from('user_ip_mapping').delete().eq('user_id', user.id),
      errors,
      { optional: true }
    )

    // users_data references users_table without ON DELETE CASCADE, so it must go first
    // or the profile delete below fails with a foreign key error.
    await deleteStep(
      'users_data',
      supabaseAdmin.from('users_data').delete().eq('user_id', user.id),
      errors,
      { optional: true }
    )
    await deleteStep(
      'ghost_notification_state',
      supabaseAdmin.from('ghost_notification_state').delete().eq('user_id', user.id),
      errors,
      { optional: true }
    )

    await deleteStep(
      USERS_TABLE,
      supabaseAdmin.from(USERS_TABLE).delete().eq('user_id', user.id),
      errors
    )

    if (errors.length > 0) {
      console.error('[delete-account] cleanup failed:', errors)
      return NextResponse.json(
        { ok: false, error: 'Account cleanup failed', details: errors },
        { status: 500 }
      )
    }

    // Delete auth user last so DB cleanup can still identify ownership by user.id.
    const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(user.id)
    if (authError) {
      return NextResponse.json({ ok: false, error: authError.message }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 })
  }
}
