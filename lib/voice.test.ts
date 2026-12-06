import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeAudioMime, buildVoicePath, isOwnVoicePath, parseDurationMs, formatVoiceDuration,
} from './voice'

test('normalizeAudioMime strips codecs and rejects non-audio', () => {
  assert.equal(normalizeAudioMime('audio/webm;codecs=opus'), 'audio/webm')
  assert.equal(normalizeAudioMime('Audio/MP4'), 'audio/mp4')
  assert.equal(normalizeAudioMime('image/png'), null)
  assert.equal(normalizeAudioMime(undefined), null)
})

test('buildVoicePath and isOwnVoicePath agree', () => {
  const p = buildVoicePath('u1', 'c1', 'audio/mp4', 123)
  assert.equal(p, 'u1/c1/123.m4a')
  assert.ok(isOwnVoicePath(p, 'u1', 'c1'))
  assert.ok(!isOwnVoicePath(p, 'u2', 'c1'))
  assert.ok(!isOwnVoicePath('u1/c1/../../u2/c2/x.m4a', 'u1', 'c1'))
})

test('parseDurationMs enforces the 60 s cap', () => {
  assert.equal(parseDurationMs(4200.4), 4200)
  assert.equal(parseDurationMs('59000'), 59000)
  assert.equal(parseDurationMs(61_000), 61000)
  assert.equal(parseDurationMs(62_000), null)
  assert.equal(parseDurationMs(0), null)
  assert.equal(parseDurationMs('abc'), null)
})

test('formatVoiceDuration', () => {
  assert.equal(formatVoiceDuration(0), '0:00')
  assert.equal(formatVoiceDuration(65_000), '1:05')
})
