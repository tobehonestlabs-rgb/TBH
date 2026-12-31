import { X509Certificate, createHash, verify } from 'crypto'

// Server-only. Checks a StoreKit 2 signed transaction (VerificationResult.jwsRepresentation):
// the certificates in its header must lead to Apple's root, and the last one must have signed it.

/** SHA-256 of "Apple Root CA - G3" (https://www.apple.com/certificateauthority/). */
const APPLE_ROOT_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179'
/** Marks the certificates Apple uses to sign App Store receipts, and their issuer. */
const LEAF_OID = Buffer.from('060a2a864886f76364060b01', 'hex')         // 1.2.840.113635.100.6.11.1
const INTERMEDIATE_OID = Buffer.from('060a2a864886f76364060201', 'hex') // 1.2.840.113635.100.6.2.1

export type AppStoreTransaction = {
  bundleId: string
  productId: string
  transactionId: string
  originalTransactionId: string
  purchaseDate: number
  expiresDate?: number
  revocationDate?: number
  signedDate: number
  environment: string
}

/** Returns the transaction, or null when Apple did not sign it. */
export function verifyAppStoreTransaction(
  jws: string,
  rootSha256: string = APPLE_ROOT_G3_SHA256,
): AppStoreTransaction | null {
  try {
    const parts = jws.split('.')
    if (parts.length !== 3) return null
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3) return null

    const [leaf, intermediate, root] = (header.x5c as string[])
      .map((der) => new X509Certificate(Buffer.from(der, 'base64')))
    if (createHash('sha256').update(root.raw).digest('hex') !== rootSha256) return null
    if (!intermediate.ca || !intermediate.checkIssued(root) || !intermediate.verify(root.publicKey)) return null
    if (!leaf.checkIssued(intermediate) || !leaf.verify(intermediate.publicKey)) return null
    if (!leaf.raw.includes(LEAF_OID) || !intermediate.raw.includes(INTERMEDIATE_OID)) return null

    const signed = verify(
      'sha256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(parts[2], 'base64url'),
    )
    if (!signed) return null

    const tx = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as AppStoreTransaction
    // The certificates only need to have been valid when Apple signed.
    for (const cert of [leaf, intermediate, root]) {
      if (!(Date.parse(cert.validFrom) <= tx.signedDate && tx.signedDate <= Date.parse(cert.validTo))) return null
    }
    return tx
  } catch {
    return null
  }
}
