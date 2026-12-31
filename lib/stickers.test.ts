import test from 'node:test'
import assert from 'node:assert/strict'

import { isStickerId, stickerPath } from './stickers'

const id = '0B9F6C1E-2D3A-4F5B-8C7D-9E0F1A2B3C4D'

test('only a UUID is a sticker id', () => {
  assert.equal(isStickerId(id), true)
  assert.equal(isStickerId(`${id}/..`), false)
  assert.equal(isStickerId(''), false)
  assert.equal(isStickerId(null), false)
  assert.equal(isStickerId([id]), false)
})

test('the file name only holds the sticker id', () => {
  assert.equal(stickerPath(id), `${id.toLowerCase()}.webp`)
})
