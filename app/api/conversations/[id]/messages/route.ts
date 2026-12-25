import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { createClient } from '@supabase/supabase-js'
import { extractPhotoUrls } from '@/lib/chatImages'
import {
  VOICE_BUCKET, VOICE_PREVIEW_TEXT, VOICE_SIGNED_URL_TTL_S,
  isOwnVoicePath, normalizeAudioMime, parseDurationMs,
} from '@/lib/voice'

/** Adds a short-lived signed `audio_url` to every voice message (the bucket is private). */
async function withSignedAudio<T extends { audio_path?: string | null }>(messages: T[]): Promise<(T & { audio_url: string | null })[]> {
  const paths = messages.map(m => m.audio_path).filter((p): p is string => !!p)
  const signed: Record<string, string> = {}
  if (paths.length > 0) {
    const { data, error } = await supabaseAdmin.storage
      .from(VOICE_BUCKET)
      .createSignedUrls(paths, VOICE_SIGNED_URL_TTL_S)
    if (error) console.error('[voice] signing failed:', error)
    for (const row of data ?? []) {
      if (row.path && row.signedUrl) signed[row.path] = row.signedUrl
    }
  }
  return messages.map(m => ({ ...m, audio_url: m.audio_path ? signed[m.audio_path] ?? null : null }))
}
import { requireConversationParticipant } from '@/lib/conversationAccess'

const MAX_CONTENT_LENGTH = 1000

// --------------------------------------------------------------------
// GET : Récupère les messages d'une conversation
// --------------------------------------------------------------------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    // 1. Extraire le token du header Authorization
    const authHeader = req.headers.get('Authorization')
    const token = authHeader?.split(' ')[1]

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: missing token' }, { status: 401 })
    }

    // 2. Créer un client Supabase avec ce token pour vérifier l'utilisateur
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: `Bearer ${token}` } } }
    )

    const { data: { user }, error: userError } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized: invalid token' }, { status: 401 })
    }

    // 3. Vérifier que l'utilisateur fait partie de la conversation
    const denied = await requireConversationParticipant(id, user.id)
    if (denied) return denied

    // 4. Récupérer les messages (avec supabaseAdmin)
    //    ?after=<ISO date> ne renvoie que les messages envoyés, modifiés ou supprimés
    //    à partir de cette date (polling léger)
    const after = req.nextUrl.searchParams.get('after')
    let query = supabaseAdmin
      .from('conversation_messages')
      .select('*')
      .eq('conversation_id', id)
    if (after && !Number.isNaN(Date.parse(after))) {
      const since = new Date(after).toISOString()
      query = query.or(`created_at.gte.${since},edited_at.gte.${since},deleted_at.gte.${since}`)
    }
    const { data, error } = await query.order('created_at', { ascending: true })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const normalized = (data ?? []).map((msg: any) => {
      const parsedPhotos = extractPhotoUrls(msg.photos, msg.image_url)
      return {
        ...msg,
        photos: parsedPhotos,
        image_url: msg.image_url || (parsedPhotos.length > 0 ? parsedPhotos[0] : null),
      }
    })

    const messages = await withSignedAudio(normalized)

    return NextResponse.json({ messages })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

// --------------------------------------------------------------------
// POST : Envoie un nouveau message (texte, GIF, image, photos)
// --------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const authHeader = req.headers.get('Authorization')
    const token = authHeader?.split(' ')[1]

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: missing token' }, { status: 401 })
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: `Bearer ${token}` } } }
    )

    const { data: { user }, error: userError } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized: invalid token' }, { status: 401 })
    }

    const denied = await requireConversationParticipant(id, user.id)
    if (denied) return denied

    const {
      content, gif_url, image_url, photos, reply_to_id, reply_to_content,
      audio_path, audio_duration_ms, audio_mime,
    } = await req.json()

    if (typeof content === 'string' && content.length > MAX_CONTENT_LENGTH) {
      return NextResponse.json({ error: 'Message too long' }, { status: 400 })
    }

    const extractedPhotos = extractPhotoUrls(photos, image_url)
    const hasText = content?.trim()?.length > 0
    const hasGif = !!gif_url
    const hasPhotos = extractedPhotos.length > 0
    const hasAudio = !!audio_path

    if (!hasText && !hasGif && !hasPhotos && !hasAudio) {
      return NextResponse.json({ error: 'Empty message' }, { status: 400 })
    }

    let voice: { path: string; duration: number; mime: string } | null = null
    if (hasAudio) {
      // Voice is owner-only: the anonymous side (participant_2) would be recognised by their voice.
      // The DB trigger from migration 0010 enforces the same rule.
      const { data: conv } = await supabaseAdmin
        .from('conversations')
        .select('participant_1')
        .eq('id', id)
        .maybeSingle()
      if (!conv || conv.participant_1 !== user.id) {
        return NextResponse.json({ error: 'voice_not_allowed' }, { status: 403 })
      }
      const duration = parseDurationMs(audio_duration_ms)
      const mime = normalizeAudioMime(audio_mime)
      if (!isOwnVoicePath(audio_path, user.id, id) || duration === null || !mime) {
        return NextResponse.json({ error: 'Invalid voice message' }, { status: 400 })
      }
      voice = { path: audio_path, duration, mime }
    }

    const insertData: Record<string, any> = {
      conversation_id: id,
      sender_id: user.id,
      content: content?.trim() || '',
    }

    if (reply_to_id) insertData.reply_to_id = reply_to_id
    if (reply_to_content) insertData.reply_to_content = reply_to_content
    if (hasGif) insertData.gif_url = gif_url
    if (hasPhotos) {
      insertData.photos = extractedPhotos
      insertData.image_url = extractedPhotos[0]
    }
    if (voice) {
      insertData.audio_path = voice.path
      insertData.audio_duration_ms = voice.duration
      insertData.audio_mime = voice.mime
    }

    const { data, error } = await supabaseAdmin
      .from('conversation_messages')
      .insert(insertData)
      .select()
      .single()

    if (error) {
      // Raised by trg_refuse_blocked_chat_message when one side blocked the other.
      const blocked = error.message.includes('conversation_blocked')
      return NextResponse.json(
        { error: blocked ? 'conversation_blocked' : error.message },
        { status: blocked ? 403 : 500 },
      )
    }

    // Mettre à jour la conversation
    let lastMessageText = 'Photo'
    if (hasText) lastMessageText = content.trim()
    else if (hasGif) lastMessageText = 'GIF'
    else if (hasPhotos) lastMessageText = 'Photo'
    else if (voice) lastMessageText = VOICE_PREVIEW_TEXT

    await supabaseAdmin
      .from('conversations')
      .update({
        last_message: lastMessageText,
        last_message_at: new Date().toISOString(),
      })
      .eq('id', id)

    // Ghost recipients (web-only chatters) get their email + web push from the
    // trg_notify_ghost_conversation_message database trigger, which also covers
    // replies sent from the Android app. See supabase/migrations/0006.

    const parsedPhotos = extractPhotoUrls(data?.photos, data?.image_url)
    const normalizedMessage = data ? (await withSignedAudio([{
      ...data,
      photos: parsedPhotos,
      image_url: data.image_url || (parsedPhotos.length > 0 ? parsedPhotos[0] : null),
    }]))[0] : data

    return NextResponse.json({ message: normalizedMessage })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}