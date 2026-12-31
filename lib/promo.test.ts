import test from 'node:test'
import assert from 'node:assert/strict'
import { generatePromoCode, normalizePromoCode, parseNewPromoCodes } from './promo'

const NOW = Date.parse('2027-01-10T12:00:00Z')
const parse = (fields: Record<string, string>) => parseNewPromoCodes((n) => fields[n] ?? '', NOW)

test('normalizePromoCode ignores case and spaces, refuses anything else', () => {
  assert.equal(normalizePromoCode(' tbh 2027 '), 'TBH2027')
  assert.equal(normalizePromoCode('abc'), null)
  assert.equal(normalizePromoCode('TBH<2027>'), null)
  assert.equal(normalizePromoCode(undefined), null)
})

test('generated codes are valid and keep their prefix', () => {
  const random = (max: number) => max - 1
  assert.equal(generatePromoCode(random), '9999999999')
  assert.equal(generatePromoCode(random, 'TBH'), 'TBH-9999999999')
  assert.ok(normalizePromoCode(generatePromoCode(random, 'A'.repeat(29))))
})

test('parseNewPromoCodes reads the form', () => {
  assert.deepEqual(parse({ code: 'tbh2027', days: '30', max_uses: '', expires_on: '2027-01-10', quantity: '1' }), {
    code: 'TBH2027', quantity: 1, days: 30, maxUses: null, expiresAt: '2027-01-10T23:59:59.000Z',
  })
})

test('parseNewPromoCodes refuses bad values', () => {
  assert.ok('error' in parse({ days: '0' }))
  assert.ok('error' in parse({ days: '30', max_uses: '0' }))
  assert.ok('error' in parse({ days: '30', max_uses: '1.5' }))
  assert.ok('error' in parse({ days: '30', quantity: '501' }))
  assert.ok('error' in parse({ days: '30', expires_on: '2027-01-09' }))
  assert.ok('error' in parse({ days: '30', expires_on: '2027-13-40' }))
  assert.ok('error' in parse({ days: '30', quantity: '2', code: 'A'.repeat(30) }))
})
