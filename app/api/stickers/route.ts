import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getBearerUser } from '@/lib/bearerUser'
import { MAX_STICKERS_PER_USER, STICKER_BUCKET, STICKER_MAX_UPLOAD_BYTES, STICKER_SIZE, stickerPath } from '@/lib/stickers'

/** GET: my collection, newest first. Never says who made a sticker. */
export async function GET(req: NextRequest) {
  const user = await getBearerUser(req)
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })

  const { data, error } = await supabaseAdmin
    .from('user_stickers')
    .select('stickers!inner(id, url)')
    .eq('user_id', user.id)
    .order('added_at', { ascending: false })
  if (error) {
    console.error('[stickers] list failed:', error)
    return NextResponse.json({ error: 'server_error' }, { status: 500 })
  }
  return NextResponse.json({ stickers: (data ?? []).map(row => row.stickers) })
}

/** POST multipart { file }: makes a sticker and adds it to my collection. */
export async function POST(req: NextRequest) {
  const user = await getBearerUser(req)
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 })

  const file = (await req.formData().catch(() => null))?.get('file')
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'invalid_image' }, { status: 400 })
  if (file.size > STICKER_MAX_UPLOAD_BYTES) return NextResponse.json({ error: 'image_too_large' }, { status: 413 })

  const { count, error: countError } = await supabaseAdmin
    .from('user_stickers')
    .select('sticker_id', { count: 'exact', head: true })
    .eq('user_id', user.id)
  if (countError) {
    console.error('[stickers] count failed:', countError)
    return NextResponse.json({ error: 'server_error' }, { status: 500 })
  }
  if ((count ?? 0) >= MAX_STICKERS_PER_USER) return NextResponse.json({ error: 'too_many_stickers' }, { status: 409 })

  // Re-encoding proves it is an image and drops its metadata (place, device), whatever the app sent.
  let image: Buffer
  try {
    image = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 4096 * 4096 })
      .rotate()
      .resize(STICKER_SIZE, STICKER_SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 85 })
      .toBuffer()
  } catch {
    return NextResponse.json({ error: 'invalid_image' }, { status: 400 })
  }

  const id = randomUUID()
  const path = stickerPath(id)
  const bucket = supabaseAdmin.storage.from(STICKER_BUCKET)
  const { error: uploadError } = await bucket.upload(path, image, { contentType: 'image/webp', cacheControl: '31536000' })
  if (uploadError) {
    console.error('[stickers] upload failed:', uploadError)
    return NextResponse.json({ error: 'server_error' }, { status: 500 })
  }

  const url = bucket.getPublicUrl(path).data.publicUrl
  const { error } = await supabaseAdmin.from('stickers').insert({ id, creator_id: user.id, url })
  const { error: addError } = error ? { error } : await supabaseAdmin.from('user_stickers').insert({ user_id: user.id, sticker_id: id })
  if (addError) {
    console.error('[stickers] save failed:', addError)
    await supabaseAdmin.from('stickers').delete().eq('id', id)
    await bucket.remove([path])
    return NextResponse.json({ error: 'server_error' }, { status: 500 })
  }
  return NextResponse.json({ sticker: { id, url } })
}
