import test from 'node:test'
import assert from 'node:assert/strict'

import { EDIT_WINDOW_MS, canDeleteMessage, canEditMessage, isNewerVersion, messageActionError, ownedMediaFiles } from './chatMessageActions'

const now = Date.parse('2026-01-01T12:00:00Z')
const msg = { sender_id: 'me', content: 'hello', created_at: '2026-01-01T11:50:00Z', deleted_at: null }

test('only the sender can edit, within 15 minutes, and only text', () => {
  assert.equal(canEditMessage(msg, 'me', now), true)
  assert.equal(canEditMessage(msg, 'other', now), false)
  assert.equal(canEditMessage(msg, null, now), false)
  assert.equal(canEditMessage(msg, 'me', Date.parse(msg.created_at) + EDIT_WINDOW_MS), false)
  assert.equal(canEditMessage({ ...msg, content: ' ' }, 'me', now), false)
  assert.equal(canEditMessage({ ...msg, deleted_at: 'x' }, 'me', now), false)
})

test('only the sender can delete, at any time, once', () => {
  assert.equal(canDeleteMessage({ ...msg, created_at: '2020-01-01T00:00:00Z' }, 'me'), true)
  assert.equal(canDeleteMessage(msg, 'other'), false)
  assert.equal(canDeleteMessage({ ...msg, deleted_at: 'x' }, 'me'), false)
})

test('an older copy never replaces an edited or deleted message', () => {
  const t1 = '2026-01-01T12:00:01Z'
  const t2 = '2026-01-01T12:00:02+00:00'
  assert.equal(isNewerVersion({}, { edited_at: t1 }), true)
  assert.equal(isNewerVersion({ edited_at: t1 }, { edited_at: t2 }), true)
  assert.equal(isNewerVersion({ edited_at: t2 }, { edited_at: t1 }), false)
  assert.equal(isNewerVersion({ edited_at: t1 }, {}), false)
  assert.equal(isNewerVersion({ edited_at: t1 }, { deleted_at: t2 }), true)
  assert.equal(isNewerVersion({ deleted_at: t1 }, { edited_at: t2 }), false)
})

test('unknown database errors are not leaked', () => {
  assert.deepEqual(messageActionError('edit_window_expired'), { error: 'edit_window_expired', status: 409 })
  assert.deepEqual(messageActionError('relation "x" does not exist'), { error: 'server_error', status: 500 })
  assert.deepEqual(messageActionError('toString'), { error: 'server_error', status: 500 })
})

test('only files that belong to the sender and message are removed', () => {
  const base = 'https://p.supabase.co'
  const pub = `${base}/storage/v1/object/public`
  const m = { id: 'm1', sender_id: 'me', conversation_id: 'c1', audio_path: 'me/c1/1.m4a' }
  assert.deepEqual(
    ownedMediaFiles(m, [
      `${pub}/chat_images/me/1_a%20b.jpg?x=1`,
      `${pub}/images/chat_m1.jpg`,
      `${pub}/chat_images/someone/1.jpg`,
      `${pub}/chat_images/me/../someone/1.jpg`,
      `${pub}/images/chat_m2.jpg`,
      `${pub}/avatars/me/1.jpg`,
      'https://evil.example/chat_images/me/1.jpg',
      `${pub}/chat_images/me/%E0%A4%A`,
    ], base),
    [
      { bucket: 'chat_images', path: 'me/1_a b.jpg' },
      { bucket: 'images', path: 'chat_m1.jpg' },
      { bucket: 'chat_voice', path: 'me/c1/1.m4a' },
    ],
  )
  assert.deepEqual(ownedMediaFiles({ ...m, audio_path: 'someone/c1/1.m4a' }, [], base), [])
})
