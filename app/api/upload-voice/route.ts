import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { VOICE_BUCKET, VOICE_MAX_BYTES, buildVoicePath, normalizeAudioMime } from '@/lib/voice'

// POST multipart: file (audio blob), conversation_id
// Only the conversation owner (participant_1) may upload: the anonymous side's voice would identify them.
export async function POST(req: NextRequest) {
  try {
    const token = req.headers.get('authorization')?.split(' ')[1]
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const authClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: `Bearer ${token}` } } }
    )
    const { data: { user }, error: userError } = await authClient.auth.getUser()
    if (userError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const formData = await req.formData()
    const file = formData.get('file')
    const conversationId = formData.get('conversation_id')
    if (!(file instanceof Blob) || typeof conversationId !== 'string' || !conversationId) {
      return NextResponse.json({ error: 'Missing file or conversation_id' }, { status: 400 })
    }

    const mime = normalizeAudioMime(file.type)
    if (!mime) return NextResponse.json({ error: 'Invalid audio type' }, { status: 400 })
    if (file.size === 0 || file.size > VOICE_MAX_BYTES) {
      return NextResponse.json({ error: 'File too large' }, { status: 400 })
    }

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('participant_1')
      .eq('id', conversationId)
      .maybeSingle()
    if (!conv) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (conv.participant_1 !== user.id) {
      return NextResponse.json({ error: 'voice_not_allowed' }, { status: 403 })
    }

    const path = buildVoicePath(user.id, conversationId, mime)
    const { error: uploadError } = await supabaseAdmin.storage
      .from(VOICE_BUCKET)
      .upload(path, file, { upsert: false, contentType: mime })
    if (uploadError) {
      console.error('[upload-voice] storage error:', uploadError)
      return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
    }

    return NextResponse.json({ path, mime })
  } catch (e) {
    console.error('[upload-voice] error:', e)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }
}
