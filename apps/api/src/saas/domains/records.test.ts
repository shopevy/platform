import { describe, expect, it } from 'vitest'
import type { DnsLookup } from '#integrations/dns/doh'
import { checkRecords } from './check'
import { devNameRefusal, edgeTargets, emailRecords, isBareDomain, isDripfunnelHost, isHouseHost, isOnEdgeZone, ownershipRecord, recordHost, recordMatches, recordsFor, senderLabel, zoneOf } from './records'

describe('the partner addresses (#518: no preview kind, #745: no shops kind)', () => {
  it('points the portal address at its edge target, and a merchant domain at shops.edge', () => {
    expect(edgeTargets('dripfunnel.net')).toEqual({ portal: 'portal.edge.dripfunnel.net', shops: 'shops.edge.dripfunnel.net' })
    expect(recordsFor('portal', 'store.northstar.com', false, 'dripfunnel.net', 'shopevy.com')).toEqual([{ purpose: 'pointer', recordType: 'CNAME', name: 'store.northstar.com', expected: 'portal.edge.dripfunnel.net' }])
  })

  it('asks an email sender for SPF and DKIM on the sender domain, and gives none without one (#2137)', () => {
    expect(recordsFor('email', 'mail.northstar.com', false, 'dripfunnel.net', 'shopevy.com')).toEqual([
      { purpose: 'spf', recordType: 'TXT', name: 'mail.northstar.com', expected: 'v=spf1 include:spf.shopevy.com ~all' },
      { purpose: 'dkim', recordType: 'CNAME', name: 'df1._domainkey.mail.northstar.com', expected: 'df1.dkim.shopevy.com' },
      { purpose: 'dmarc', recordType: 'TXT', name: '_dmarc.mail.northstar.com', expected: 'v=DMARC1; p=quarantine' },
    ])
    expect(recordsFor('email', 'mail.northstar.com', false, 'dripfunnel.net', null)).toBeNull()
  })

  it('proves ownership with a _shopevy TXT record (#2137)', () => {
    expect(ownershipRecord('*.store.northstar.com', 'abc')).toEqual({ purpose: 'ownership', recordType: 'TXT', name: '_shopevy.store.northstar.com', expected: 'shopevy-verify=abc' })
  })

  it('takes the fallback sender’s label from the portal, then the email address', () => {
    expect(senderLabel([{ kind: 'email', host: 'mail.other.com' }, { kind: 'portal', host: 'store.first.co.uk' }])).toBe('first')
    expect(senderLabel([{ kind: 'email', host: 'mail.other.com' }])).toBe('other')
  })
})

describe('recordMatches', () => {
  it.each([
    ['spf', 'v=spf1 include:spf.shopevy.com ~all', true],
    ['spf', 'v=spf1 include:_spf.google.com include:spf.shopevy.com -all', true],
    ['spf', 'v=spf1 include:spf.shopevy.com.evil.com ~all', false],
    ['spf', 'v=spf1 include:spf.dripfunnel.net ~all', false],
    ['spf', 'include:spf.shopevy.com', false],
    ['dmarc', 'v=DMARC1; p=quarantine', true],
    ['dmarc', 'v=DMARC1; p=reject; rua=mailto:d@x.example', true],
    ['dmarc', 'v=DMARC1', true],
    ['dmarc', 'v=DMARC10; p=none', false],
    ['dkim', 'DF1.DKIM.SHOPEVY.COM', true],
    ['dkim', 'df2.dkim.shopevy.com', false],
  ] as const)('%s %s → %s', (purpose, found, expected) => {
    const email = emailRecords('shopevy.com')
    const want = purpose === 'spf' ? email.spf : purpose === 'dmarc' ? email.dmarc : email.dkim
    expect(recordMatches(purpose, want, found)).toBe(expected)
  })

  it('matches SPF against the include the record itself asked for, so stored older records still verify', () => {
    const older = 'v=spf1 include:spf.dripfunnel.net ~all'
    expect(recordMatches('spf', older, 'v=spf1 include:spf.dripfunnel.net -all')).toBe(true)
    expect(recordMatches('spf', older, 'v=spf1 include:spf.shopevy.com ~all')).toBe(false)
  })
})

describe('zoneOf', () => {
  it.each([
    ['store.northstar.com', 'northstar.com'],
    ['*.shops.northstar.co.uk', 'northstar.co.uk'],
    ['mail.northstar.com.au', 'northstar.com.au'],
    ['northstar.com', 'northstar.com'],
  ])('%s → %s', (host, zone) => expect(zoneOf(host)).toBe(zone))
})

describe('recordHost: the name as a DNS provider takes it, without the zone (#2143)', () => {
  it.each([
    ['kshitijshop.gauravkunal.com', 'kshitijshop.gauravkunal.com', 'kshitijshop'],
    ['df1._domainkey.mail.northstar.com', 'mail.northstar.com', 'df1._domainkey.mail'],
    ['_shopevy.store.northstar.co.uk', 'store.northstar.co.uk', '_shopevy.store'],
    ['northstar.com', 'northstar.com', '@'],
    ['_df-verify.www.juniper.example', 'www.juniper.example', '_df-verify.www'],
    ['*.shops.northstar.com', '*.shops.northstar.com', '*.shops'],
  ])('%s (address %s) → %s', (name, address, host) => expect(recordHost(name, address)).toBe(host))
})

describe('isBareDomain', () => {
  it.each([
    ['northstar.com', true],
    ['northstar.co.uk', true],
    ['northstar.com.sg', true],
    ['mail.northstar.com', false],
    ['shops.northstar.co.uk', false],
  ])('%s → %s', (host, bare) => expect(isBareDomain(host)).toBe(bare))
})

describe('isHouseHost (#2140)', () => {
  it('admits names under shopevy.com except the apex, www, the served hosts, dev’s -dev hosts and the edge fallback origins', () => {
    for (const zone of ['dripfunnel.ai', 'shopevy.com']) {
      expect(isHouseHost('mystore.shopevy.com', zone)).toBe(true)
      for (const host of ['shopevy.com', 'www.shopevy.com', 'admin.shopevy.com', 'platform.shopevy.com', 'hooks.shopevy.com', 'store-dev.shopevy.com', 'admin-dev.shopevy.com', 'db-dev.shopevy.com']) expect(isHouseHost(host, zone)).toBe(false)
    }
    for (const host of ['edge.shopevy.com', 'portal.edge.shopevy.com', 'shops.edge.shopevy.com']) expect(isHouseHost(host, 'shopevy.com')).toBe(false)
  })
  it('no longer admits dripfunnel.ai names, which stay refused to everyone', () => {
    expect(isHouseHost('mystore.dripfunnel.ai', 'shopevy.com')).toBe(false)
    for (const host of ['store.dripfunnel.ai', 'dripfunnel.ai', 'mail.dripfunnel-mail.com', 'x.dripfunnel.net', 'shopevy.com', 'store.shopevy.com']) expect(isDripfunnelHost(host, 'edge.example')).toBe(true)
    expect(isDripfunnelHost('evilshopevy.com', 'edge.example')).toBe(false)
  })
})

describe('devNameRefusal: dev and production share shopevy.com’s custom hostnames (#2140)', () => {
  it('on dev, wants the first label to end in the suffix', () => {
    expect(devNameRefusal('kshitijshop-dev.gauravkunal.com', '-dev')).toBeNull()
    expect(devNameRefusal('kshitijshop.gauravkunal.com', '-dev')).toBe('DEV_NAME_REQUIRED')
    expect(devNameRefusal('www.shop-dev.example.com', '-dev')).toBe('DEV_NAME_REQUIRED')
    expect(devNameRefusal('-dev.example.com', '-dev')).toBe('DEV_NAME_REQUIRED')
  })
  it('in production, refuses a first label ending in -dev and nothing else', () => {
    expect(devNameRefusal('kshitijshop-dev.gauravkunal.com', '')).toBe('DEV_NAME_RESERVED')
    expect(devNameRefusal('www.aryobo.com', '')).toBeNull()
    expect(devNameRefusal('www.shop-dev.example.com', '')).toBeNull()
    expect(devNameRefusal('developer.example.com', '')).toBeNull()
  })
})

describe('isOnEdgeZone', () => {
  it('is a name under the zone, not the zone or a lookalike', () => {
    expect(isOnEdgeZone('mystore.shopevy.com', 'shopevy.com')).toBe(true)
    expect(isOnEdgeZone('MyStore.Shopevy.com', 'shopevy.com')).toBe(true)
    expect(isOnEdgeZone('shopevy.com', 'shopevy.com')).toBe(false)
    expect(isOnEdgeZone('mystore.evilshopevy.com', 'shopevy.com')).toBe(false)
    expect(isOnEdgeZone('mystore.shopevy.com', 'dripfunnel.ai')).toBe(false)
  })
})

describe('checkRecords', () => {
  const email = emailRecords('shopevy.com')
  const records = [
    { id: 'spf', purpose: 'spf' as const, record_type: 'TXT' as const, name: 'mail.x.example', expected: email.spf },
    { id: 'dkim', purpose: 'dkim' as const, record_type: 'CNAME' as const, name: 'df1._domainkey.mail.x.example', expected: email.dkim },
  ]
  const lookup = (answers: Record<string, string[]>): DnsLookup => ({ resolve: async (name) => answers[name] ?? [] })
  const signal = new AbortController().signal
  const both = { 'mail.x.example': [email.spf], 'df1._domainkey.mail.x.example': [email.dkim] }

  it('is live only when every record matches', async () => {
    expect((await checkRecords('waiting', records, lookup(both), signal)).status).toBe('live')
  })

  it('waits while one is missing, fails when one points elsewhere, and is broken once it was live', async () => {
    expect((await checkRecords('waiting', records, lookup({ 'mail.x.example': [email.spf] }), signal)).status).toBe('waiting')
    expect((await checkRecords('waiting', records, lookup({ ...both, 'df1._domainkey.mail.x.example': ['other.example'] }), signal)).status).toBe('failed')
    expect((await checkRecords('live', records, lookup({ 'mail.x.example': [email.spf] }), signal)).status).toBe('broken')
    expect((await checkRecords('broken', records, lookup(both), signal)).status).toBe('live')
  })

  it('also takes the current portal target for a pointer stored with an older one (#2140)', async () => {
    const pointer = [{ id: 'p', purpose: 'pointer' as const, record_type: 'CNAME' as const, name: 'store.x.example', expected: 'portal.edge.dripfunnel.ai' }]
    const answer = (value: string) => lookup({ 'store.x.example': [value] })
    expect((await checkRecords('live', pointer, answer('portal.edge.dripfunnel.ai'), signal, { pointer: 'portal.edge.shopevy.com' })).status).toBe('live')
    expect((await checkRecords('live', pointer, answer('portal.edge.shopevy.com'), signal, { pointer: 'portal.edge.shopevy.com' })).status).toBe('live')
    expect((await checkRecords('live', pointer, answer('portal.edge.shopevy.com'), signal)).status).toBe('broken')
    expect((await checkRecords('live', pointer, answer('elsewhere.example'), signal, { pointer: 'portal.edge.shopevy.com' })).status).toBe('broken')
  })

  it('never makes an address with no records live', async () => {
    let looked = 0
    const counting: DnsLookup = { resolve: async () => ((looked += 1), []) }
    expect((await checkRecords('waiting', [], counting, signal)).status).toBe('waiting')
    expect((await checkRecords('live', [], counting, signal)).status).toBe('broken')
    expect(looked).toBe(0)
  })
})
