import { supabaseClient } from '@/lib/supabaseClient'

export { DEFAULT_PFP_FILE, hasOwnPhoto } from '@/lib/avatarPhoto'

/**
 * Shrinks a picked photo to at most `maxSide` px (JPEG) before upload. Phone photos
 * are often 3-8 MB, which fails or crawls on slow mobile data. Falls back to the
 * original file if the browser can't decode it.
 */
export async function shrinkImage(file: File, maxSide = 640, quality = 0.85): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const w = Math.round(bitmap.width * scale)
    const h = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close?.()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}

/** Uploads a profile photo to the avatars bucket and returns its public URL. */
export async function uploadAvatarFile(userId: string, file: File): Promise<string> {
  const body = await shrinkImage(file)
  const ext = body === file ? (file.name.split('.').pop() || 'jpg') : 'jpg'
  const fileName = `${userId}_${Date.now()}_pfp.${ext}`
  const { error } = await supabaseClient.storage
    .from('avatars')
    .upload(fileName, body, { upsert: true, contentType: body.type || 'image/jpeg' })
  if (error) throw error
  return supabaseClient.storage.from('avatars').getPublicUrl(fileName).data.publicUrl
}

/** Uploads a photo and saves it as the user's pfp. Returns the new URL. */
export async function saveProfilePhoto(userId: string, file: File): Promise<string> {
  const url = await uploadAvatarFile(userId, file)
  const { error } = await supabaseClient.from('users_table').update({ pfp: url }).eq('user_id', userId)
  if (error) throw error
  return url
}
