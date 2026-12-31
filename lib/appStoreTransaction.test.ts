import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, createPrivateKey, sign, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyAppStoreTransaction } from './appStoreTransaction'

// A stand-in for Apple's chain: root > intermediate > leaf, with Apple's two marker extensions.
const dir = mkdtempSync(join(tmpdir(), 'tbh-jws-'))
const f = (name: string) => join(dir, name)
const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' })

function issue(name: string, issuer: string | null, extensions: string) {
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`)
  openssl('req', '-new', '-key', `${name}.key`, '-subj', `/CN=${name}`, '-out', `${name}.csr`)
  writeFileSync(f(`${name}.ext`), extensions)
  const by = issuer ? ['-CA', `${issuer}.crt`, '-CAkey', `${issuer}.key`, '-CAcreateserial'] : ['-signkey', `${name}.key`]
  openssl('x509', '-req', '-in', `${name}.csr`, ...by, '-days', '30', '-extfile', `${name}.ext`, '-out', `${name}.crt`)
}
issue('root', null, 'basicConstraints=critical,CA:TRUE')
issue('mid', 'root', 'basicConstraints=critical,CA:TRUE\n1.2.840.113635.100.6.2.1=DER:0500')
issue('leaf', 'mid', 'basicConstraints=critical,CA:FALSE\n1.2.840.113635.100.6.11.1=DER:0500')
issue('plain', 'mid', 'basicConstraints=critical,CA:FALSE')

const der = (name: string) => new X509Certificate(readFileSync(f(`${name}.crt`))).raw
const rootHash = createHash('sha256').update(der('root')).digest('hex')
const keys = Object.fromEntries(['leaf', 'plain', 'mid'].map((n) => [n, createPrivateKey(readFileSync(f(`${n}.key`)))]))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
function jws({ chain = ['leaf', 'mid', 'root'], key = 'leaf', alg = 'ES256', signedDate = Date.now() + 1000 } = {}) {
  const body = `${b64({ alg, x5c: chain.map((n) => der(n).toString('base64')) })}.${b64({ productId: 'tbh_pro_week', signedDate })}`
  return `${body}.${sign('sha256', Buffer.from(body), { key: keys[key], dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

test('accepts a transaction signed through the trusted root', () => {
  assert.equal(verifyAppStoreTransaction(jws(), rootHash)?.productId, 'tbh_pro_week')
})

test('refuses everything else', () => {
  assert.equal(verifyAppStoreTransaction(jws()), null, 'a root that is not Apple’s')
  assert.equal(verifyAppStoreTransaction(jws({ key: 'mid' }), rootHash), null, 'signed with another key')
  assert.equal(verifyAppStoreTransaction(jws({ chain: ['plain', 'mid', 'root'], key: 'plain' }), rootHash), null, 'not a receipt certificate')
  assert.equal(verifyAppStoreTransaction(jws({ chain: ['leaf', 'root', 'root'] }), rootHash), null, 'broken chain')
  assert.equal(verifyAppStoreTransaction(jws({ alg: 'none' }), rootHash), null, 'other algorithm')
  assert.equal(verifyAppStoreTransaction(jws({ signedDate: 0 }), rootHash), null, 'signed outside the validity dates')
  const [h, , s] = jws().split('.')
  assert.equal(verifyAppStoreTransaction(`${h}.${b64({ productId: 'x', signedDate: Date.now() })}.${s}`, rootHash), null, 'changed content')
  assert.equal(verifyAppStoreTransaction('garbage', rootHash), null)
})
