import test from 'node:test'
import assert from 'node:assert/strict'

import { hasOwnPhoto, DEFAULT_PFP_FILE } from './avatarPhoto'

test('hasOwnPhoto is false for empty values', () => {
  assert.equal(hasOwnPhoto(null), false)
  assert.equal(hasOwnPhoto(undefined), false)
  assert.equal(hasOwnPhoto(''), false)
  assert.equal(hasOwnPhoto('   '), false)
})

test('hasOwnPhoto is false for the database default placeholder', () => {
  assert.equal(
    hasOwnPhoto(`https://xtbnfcxukzvvdhgkcuhz.supabase.co/storage/v1/object/public/avatars/${DEFAULT_PFP_FILE}`),
    false,
  )
})

test('hasOwnPhoto is true for an uploaded photo', () => {
  assert.equal(
    hasOwnPhoto('https://xtbnfcxukzvvdhgkcuhz.supabase.co/storage/v1/object/public/avatars/abc_1796000000000_pfp.jpg'),
    true,
  )
})
