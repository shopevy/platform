import { createHash } from 'node:crypto'
import { jwtVerify } from 'jose'
import { describe, expect, it } from 'vitest'
import { presignGet, storefrontR2 } from './r2'

// INF 2b (#517): the R2 storefront upload credential's two uses.

const parent = { accountId: 'a'.repeat(32), accessKeyId: 'b'.repeat(32), secretAccessKey: 'c'.repeat(64) }

describe('presignGet', () => {
  it('signs as AWS’s own presigned-URL example does', async () => {
    // docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html, "An example".
    const url = await presignGet({
      host: 'examplebucket.s3.amazonaws.com',
      path: '/test.txt',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      expiresSeconds: 86400,
      now: new Date('2013-05-24T00:00:00Z'),
    })
    expect(url).toBe(
      'https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    )
  })
})

describe('storefrontR2', () => {
  it('signs a read-and-write credential on one prefix of one bucket, for the time given, as R2 documents', async () => {
    const r2 = storefrontR2(parent)
    const now = new Date('2026-10-11T10:00:00Z')
    const credential = await r2.mintPrefix('storefront-sites', 'stores/s1/uploads/b1/', 900, now)
    const session = atob(credential.sessionToken)
    expect(session.startsWith('jwt/')).toBe(true)
    const jwt = session.slice('jwt/'.length)
    const { payload, protectedHeader } = await jwtVerify(jwt, new TextEncoder().encode(parent.secretAccessKey), { currentDate: now })
    expect(protectedHeader).toEqual({ alg: 'HS256', typ: 'JWT' })
    const at = now.getTime() / 1000
    expect(payload).toEqual({
      bucket: 'storefront-sites',
      scope: 'object-read-write',
      paths: { prefixPaths: ['stores/s1/uploads/b1/'], objectPaths: [] },
      sub: parent.accountId,
      iss: parent.accessKeyId,
      aud: `${parent.accountId}.r2.cloudflarestorage.com`,
      iat: at,
      exp: at + 900,
    })
    expect(credential.accessKeyId).toBe(parent.accessKeyId)
    expect(credential.secretAccessKey).toBe(createHash('sha256').update(jwt).digest('hex'))
    expect(`${JSON.stringify(credential)}${session}`).not.toContain(parent.secretAccessKey)
    expect(r2.endpoint).toBe(`https://${parent.accountId}.r2.cloudflarestorage.com`)
  })

  it('links one object for the time given, signed with the parent key id and never its secret', async () => {
    const url = new URL(await storefrontR2(parent).readLink('storefront-drafts', 'sources/s1/b1.bundle', 900, new Date('2026-10-11T10:00:00Z')))
    expect(url.host).toBe(`${parent.accountId}.r2.cloudflarestorage.com`)
    expect(url.pathname).toBe('/storefront-drafts/sources/s1/b1.bundle')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(url.searchParams.get('X-Amz-Credential')).toBe(`${parent.accessKeyId}/20261011/auto/s3/aws4_request`)
    expect(url.href).not.toContain(parent.secretAccessKey)
  })
})
