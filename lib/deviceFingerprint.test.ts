import test from 'node:test'
import assert from 'node:assert/strict'

import { hashFingerprint, fallbackFingerprintHash } from './deviceFingerprint'

const androidA = 'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 Chrome/120 Mobile|id-ID|393x873|-480|8'
const androidB = 'Mozilla/5.0 (Linux; Android 12; Redmi Note 11) AppleWebKit/537.36 Chrome/119 Mobile|id-ID|360x800|-480|8'

test('two different Android devices get different fingerprints', async () => {
  assert.notEqual(await hashFingerprint(androidA), await hashFingerprint(androidB))
})

test('the same device always gets the same fingerprint', async () => {
  assert.equal(await hashFingerprint(androidA), await hashFingerprint(androidA))
})

test('fingerprints are 32 hex characters', async () => {
  assert.match(await hashFingerprint(androidA), /^[0-9a-f]{32}$/)
  assert.match(fallbackFingerprintHash(androidA), /^[0-9a-f]{32}$/)
})

test('fallback hash also separates Android devices', () => {
  assert.notEqual(fallbackFingerprintHash(androidA), fallbackFingerprintHash(androidB))
})
