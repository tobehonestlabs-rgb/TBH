// Supabase Edge Function: notify_ghost_chat_message
//
// Called by the `trg_notify_ghost_conversation_message` trigger every time a chat message
// is written to a web-only ("ghost") user, i.e. someone who started a chat from a /send link
// without the app (users_table.is_profile_complete = false).
//
// It sends the ghost:
//   1. a web push through OneSignal (the website logs them in with external_id = user_id),
//   2. an email through Resend, at most once per conversation every EMAIL_COOLDOWN_MINUTES
//      so a burst of replies does not flood their inbox.
//
// The request only carries a message id. Everything else is read from the database, and
// messages older than a few minutes are ignored, so calling it by hand cannot be used to
// send arbitrary emails.
//
// Deploy: supabase functions deploy notify_ghost_chat_message --no-verify-jwt --project-ref xtbnfcxukzvvdhgkcuhz
// Secrets used: ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY (already set for send_message_notifications),
//               RESEND_API_KEY (optional: falls back to the `resend_api_key` Vault secret).
import { createClient } from 'npm:@supabase/supabase-js@2.54.0'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ONESIGNAL_APP_ID = Deno.env.get('ONESIGNAL_APP_ID') ?? ''
const ONESIGNAL_REST_API_KEY = Deno.env.get('ONESIGNAL_REST_API_KEY') ?? ''
const SITE_URL = Deno.env.get('GHOST_SITE_URL') ?? 'https://tbht.link'
const EMAIL_FROM = Deno.env.get('GHOST_EMAIL_FROM') ?? 'TBH <no-reply@tbhonest.net>'
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.tbhonest.app'
const EMAIL_COOLDOWN_MINUTES = 30
const MAX_MESSAGE_AGE_MS = 10 * 60 * 1000

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

let cachedResendKey: string | null = null
async function getResendKey(): Promise<string | null> {
  if (cachedResendKey) return cachedResendKey
  const fromEnv = Deno.env.get('RESEND_API_KEY')
  if (fromEnv) return (cachedResendKey = fromEnv)
  const { data, error } = await supabase.rpc('get_resend_api_key')
  if (error) console.error('[ghost-notify] could not read resend key from vault:', error.message)
  cachedResendKey = typeof data === 'string' && data ? data : null
  return cachedResendKey
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

function previewOf(msg: any): string {
  const text = typeof msg.content === 'string' ? msg.content.trim() : ''
  if (text) return text.length > 120 ? text.slice(0, 117) + '…' : text
  if (msg.audio_path) return 'Message vocal'
  if (msg.sticker_id) return 'Sticker'
  if (msg.gif_url) return 'GIF'
  if (msg.image_url || (Array.isArray(msg.photos) && msg.photos.length)) return '📷 Photo'
  return 'Nouveau message'
}

async function sendPush(userId: string, title: string, body: string, url: string, conversationId: string) {
  if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_API_KEY) return 'skipped: no onesignal keys'
  const res = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${ONESIGNAL_REST_API_KEY}` },
    body: JSON.stringify({
      app_id: ONESIGNAL_APP_ID,
      include_aliases: { external_id: [userId] },
      target_channel: 'push',
      headings: { en: title },
      contents: { en: body },
      url,
      data: { type: 'conversation_message', conversation_id: conversationId },
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) console.error('[ghost-notify] onesignal error:', res.status, json)
  return res.ok ? 'sent' : `failed ${res.status}`
}

async function sendEmail(to: string, senderName: string, preview: string, chatUrl: string) {
  const key = await getResendKey()
  if (!key) return 'skipped: no resend key'
  const who = escapeHtml(senderName)
  const html = `
  <div style="background:#000;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <div style="max-width:460px;margin:0 auto;background:#0d0d0f;border:1px solid #222;border-radius:24px;padding:32px 24px;color:#fff;">
      <p style="text-align:center;font-size:28px;font-weight:800;letter-spacing:-0.03em;margin:0 0 4px;">TBH</p>
      <p style="text-align:center;color:#888;font-size:13px;margin:0 0 28px;">Conversations anonymes</p>
      <p style="font-size:17px;font-weight:700;margin:0 0 14px;text-align:center;">${who} t'a répondu 💬</p>
      <div style="background:#1a1a1d;border-radius:16px;padding:18px;margin:0 0 24px;">
        <p style="font-size:15px;color:#ddd;margin:0;line-height:1.5;">${escapeHtml(preview)}</p>
      </div>
      <div style="text-align:center;margin:0 0 24px;">
        <a href="${chatUrl}" style="display:inline-block;background:#fff;color:#000;font-weight:800;font-size:15px;padding:14px 30px;border-radius:99px;text-decoration:none;">Lire et répondre</a>
      </div>
      <p style="font-size:12px;color:#777;text-align:center;margin:0 0 6px;">
        Tu veux tes propres discussions anonymes ?
        <a href="${PLAY_STORE_URL}" style="color:#fff;">Télécharge TBH sur Android</a>
      </p>
      <p style="font-size:11px;color:#555;text-align:center;margin:16px 0 0;">
        ${who} replied to your anonymous chat. You get this email because you started a chat on TBH.
      </p>
    </div>
  </div>`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [to],
      subject: `${senderName} t'a répondu sur TBH 💬`,
      html,
    }),
  })
  if (!res.ok) console.error('[ghost-notify] resend error:', res.status, await res.text().catch(() => ''))
  return res.ok ? 'sent' : `failed ${res.status}`
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })

  let messageId: string | undefined
  try {
    const body = await req.json()
    messageId = body?.message_id
  } catch {
    return new Response('Invalid JSON', { status: 400 })
  }
  if (!messageId) return new Response('Missing message_id', { status: 400 })

  try {
    const { data: msg } = await supabase
      .from('conversation_messages')
      .select('id, conversation_id, sender_id, content, gif_url, sticker_id, image_url, photos, audio_path, created_at')
      .eq('id', messageId)
      .maybeSingle()
    if (!msg) return Response.json({ skipped: 'message not found' })
    if (Date.now() - new Date(msg.created_at).getTime() > MAX_MESSAGE_AGE_MS) {
      return Response.json({ skipped: 'message too old' })
    }

    const { data: conv } = await supabase
      .from('conversations')
      .select('participant_1, participant_2')
      .eq('id', msg.conversation_id)
      .maybeSingle()
    if (!conv) return Response.json({ skipped: 'conversation not found' })
    const recipientId = conv.participant_1 === msg.sender_id ? conv.participant_2 : conv.participant_1
    if (!recipientId || recipientId === msg.sender_id) return Response.json({ skipped: 'no recipient' })

    const [{ data: recipient }, { data: sender }] = await Promise.all([
      supabase.from('users_table').select('user_id, email, username, is_profile_complete').eq('user_id', recipientId).maybeSingle(),
      supabase.from('users_table').select('username').eq('user_id', msg.sender_id).maybeSingle(),
    ])
    const isGhost = recipient && (recipient.is_profile_complete === false || !recipient.username)
    if (!isGhost) return Response.json({ skipped: 'recipient is not a ghost' })

    const senderName = sender?.username ? `@${sender.username}` : 'Quelqu’un'
    const preview = previewOf(msg)
    const chatUrl = `${SITE_URL}/chat?c=${encodeURIComponent(msg.conversation_id)}`

    const push = await sendPush(recipientId, `${senderName} t'a répondu 💬`, preview, chatUrl, msg.conversation_id)

    let email = 'skipped: no email'
    if (recipient.email) {
      // Atomically claims the email slot for this conversation (false while in cooldown).
      const { data: claimed, error: claimError } = await supabase.rpc('claim_ghost_email_slot', {
        p_user_id: recipientId,
        p_conversation_id: msg.conversation_id,
        p_cooldown_minutes: EMAIL_COOLDOWN_MINUTES,
      })
      if (claimError) console.error('[ghost-notify] claim error:', claimError.message)
      email = claimed ? await sendEmail(recipient.email, senderName, preview, chatUrl) : 'skipped: cooldown'
    }

    console.log(`[ghost-notify] message=${messageId} push=${push} email=${email}`)
    return Response.json({ push, email })
  } catch (err) {
    console.error('[ghost-notify] error:', err)
    return new Response('Internal error', { status: 500 })
  }
})
