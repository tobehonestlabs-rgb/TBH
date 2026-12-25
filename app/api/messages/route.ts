import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

const BUCKET = process.env.NEXT_PUBLIC_SUPABASE_BUCKET || 'images'
const TABLE = process.env.NEXT_PUBLIC_SUPABASE_MESSAGE_TABLE || 'messages'
const USERS_TABLE = process.env.NEXT_PUBLIC_SUPABASE_USERS_TABLE || 'users_table'

export async function POST(req: NextRequest) {
  const reqId = Math.random().toString(36).slice(2, 8)
  const log = (...args: any[]) => console.log(`[messages ${reqId}]`, ...args)
  const logErr = (...args: any[]) => console.error(`[messages ${reqId}]`, ...args)

  try {
    const formData = await req.formData()
    const slug = formData.get('slug')
    const message = formData.get('message')
    const image = formData.get('image') as File | null

    log('start', { slug, hasImage: !!image, imageSize: image?.size, msgLen: typeof message === 'string' ? message.length : 0 })

    if (!slug || typeof slug !== 'string') {
      return NextResponse.json({ error: 'Missing slug' }, { status: 400 })
    }

    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json({ error: 'Message is required' }, { status: 400 })
    }

    // Extract IP and country from headers
    const ipAddress =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      req.headers.get('cf-connecting-ip') ||
      null

    let country   = (formData.get('country')   as string | null) || req.headers.get('x-vercel-ip-country') || null
    let city      = (formData.get('city')      as string | null) || req.headers.get('x-vercel-ip-city') || null
    let region    = (formData.get('region')    as string | null) || req.headers.get('x-vercel-ip-country-region') || null
    let latitude  = (formData.get('latitude')  as string | null) || req.headers.get('x-vercel-ip-latitude') || null
    let longitude = (formData.get('longitude') as string | null) || req.headers.get('x-vercel-ip-longitude') || null
    const browser_name       = (formData.get('browser_name')       as string | null) || null
    const device_fingerprint = (formData.get('device_fingerprint') as string | null) || null
    const phone_type         = (formData.get('phone_type')         as string | null) || null
    // Sender's device language (navigator.language), falling back to Accept-Language.
    const rawLanguage =
      (formData.get('sender_language') as string | null) ||
      req.headers.get('accept-language')?.split(',')[0]?.split(';')[0] ||
      null
    const sender_language = rawLanguage && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(rawLanguage.trim())
      ? rawLanguage.trim().slice(0, 35)
      : null

    // If coordinates or city are missing, fallback to IP-based lookup
    if (!latitude || !longitude || !city) {
      try {
        const isPrivate = !ipAddress ||
          ipAddress === '127.0.0.1' ||
          ipAddress === '::1' ||
          ipAddress === 'localhost' ||
          ipAddress.startsWith('192.168.') ||
          ipAddress.startsWith('10.')

        const geoUrl = !isPrivate
          ? `http://ip-api.com/json/${ipAddress}?fields=status,country,regionName,city,lat,lon`
          : 'http://ip-api.com/json/?fields=status,country,regionName,city,lat,lon'

        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 2500)
        const res = await fetch(geoUrl, { signal: controller.signal })
        clearTimeout(timeoutId)

        if (res.ok) {
          const data = await res.json()
          if (data && data.status === 'success') {
            country   = country   || data.country || null
            city      = city      || data.city || null
            region    = region    || data.regionName || null
            latitude  = latitude  || (data.lat != null ? String(data.lat) : null)
            longitude = longitude || (data.lon != null ? String(data.lon) : null)
          }
        }
      } catch {
        // Fallback silently
      }
    }

    // 1) Look up receiverId from slug
    const cleanSlug = decodeURIComponent(slug.trim())
    const { data: user, error: userError } = await supabaseAdmin
      .from(USERS_TABLE)
      .select('user_id')
      .eq('slug', cleanSlug)
      .single()

    if (userError || !user) {
      logErr('user lookup failed', { slug, userError })
      return NextResponse.json({ error: 'User not found for this username', details: userError?.message }, { status: 404 })
    }

    const receiverId = user.user_id as string

    // 2) Optional image upload
    let imageUrl: string | null = null

    if (image && image.size > 0) {
      const extension = image.name?.split('.').pop() || 'jpg'
      const filePath = `${slug}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`

      log('uploading image', { filePath, size: image.size, type: image.type })
      const { error: uploadError } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(filePath, image, {
          contentType: image.type || 'image/jpeg',
          upsert: false,
        })

      if (uploadError) {
        logErr('upload failed', uploadError)
        return NextResponse.json({ error: 'Upload failed', details: uploadError.message }, { status: 500 })
      }

      const { data: publicUrl } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(filePath)
      imageUrl = publicUrl.publicUrl
    }

    // 3) Insert
    const messageId = randomUUID().slice(0, 12)

    const row: Record<string, any> = {
        to_user: receiverId,
        type: imageUrl ? 'image' : 'text_message',
        from_user: null,
        content: message,
        media_url: imageUrl ?? null,
        photos: imageUrl ?? null,
        contains_media: imageUrl != null,
        message_id: messageId,
        ip_address: ipAddress,
        country,
        city,
        region,
        latitude,
        longitude,
        browser_name,
        device_fingerprint,
        phone_type,
        sender_language,
      }

    let { error: insertError } = await supabaseAdmin.from(TABLE).insert(row)

    // Database not migrated yet (supabase/migrations/0007): save the message without the language.
    if (insertError && /sender_language/.test(insertError.message)) {
      logErr('sender_language column missing, retrying without it')
      const { sender_language: _omit, ...rest } = row
      ;({ error: insertError } = await supabaseAdmin.from(TABLE).insert(rest))
    }

    if (insertError) {
      console.error('[messages] insert error:', insertError)
      return NextResponse.json({ error: 'Database insert failed', details: insertError.message }, { status: 500 })
    }

    log('ok', { messageId })
    return NextResponse.json({ ok: true })
  } catch (error: any) {
    logErr('unexpected', error?.stack || error)
    return NextResponse.json({ error: 'Unexpected error', details: error?.message }, { status: 500 })
  }
}