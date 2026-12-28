import type { DomainKind } from '#db/schema/saas'

// The records each partner address needs (SAAS §3.5–3.6); the apex address waits on SAAS §8.

export type RecordPurpose = 'pointer' | 'ownership' | 'spf' | 'dkim' | 'dmarc'

export interface PlannedRecord {
  purpose: RecordPurpose
  recordType: 'CNAME' | 'TXT' | 'A'
  name: string
  expected: string
}

// Registrable two-level suffixes, so "northstar.co.uk" reads as bare like "northstar.com".
const twoLevelSuffixes = ['co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'co.nz', 'co.in', 'co.jp', 'com.br', 'com.mx', 'co.za', 'com.sg', 'com.my', 'com.ng', 'com.tr', 'co.kr']

export const registrableLabels = (host: string): number => (twoLevelSuffixes.includes(host.split('.').slice(-2).join('.')) ? 3 : 2)

const senderKindOrder = ['portal', 'email']

/**
 * The label of the partner's fallback sender, `no-reply@<label>.<sender domain>` (SAAS §3.6):
 * "northstar" for the host "store.northstar.co.uk", its portal host first. Null with no host.
 */
export const senderLabel = (domains: readonly { kind: string; host: string }[]): string | null => {
  const first = [...domains].sort((a, b) => senderKindOrder.indexOf(a.kind) - senderKindOrder.indexOf(b.kind))[0]
  if (!first) return null
  const bare = first.host.replace(/^\*\./, '')
  return bare.split('.').at(-registrableLabels(bare)) ?? null
}

/** Where a host's DNS is managed: "store.northstar.co.uk" → "northstar.co.uk". */
export const zoneOf = (host: string): string => {
  const bare = host.replace(/^\*\./, '')
  return bare.split('.').slice(-registrableLabels(bare)).join('.')
}

/** A record's name as DNS providers take it, without the address's zone: "df1._domainkey.mail", "@" for the zone itself. */
export const recordHost = (name: string, address: string): string => {
  const zone = zoneOf(address)
  return name === zone ? '@' : name.endsWith(`.${zone}`) ? name.slice(0, -zone.length - 1) : name
}

/** A registrable domain itself, with no subdomain: "northstar.com", "northstar.co.uk". */
export const isBareDomain = (host: string): boolean => host.split('.').length <= registrableLabels(host)

/** A wildcard is checked through a probe name under it, since DNS answers for names, not patterns. */
export const nameToResolve = (host: string): string => (host.startsWith('*.') ? `df-probe.${host.slice(2)}` : host)

/** The Cloudflare for SaaS fallback origins, on the environment's own zone (SAAS §8). */
export const edgeTargets = (zone: string) =>
  ({ portal: `portal.edge.${zone}`, shops: `shops.edge.${zone}` }) as const
export const apexAddress: string | null = null
/** A name on the environment's own zone (the house partner's `mystore.shopevy.com`): no CNAME and no custom hostname (#2140). */
export const isOnEdgeZone = (host: string, edgeZone: string): boolean => host.toLowerCase().endsWith(`.${edgeZone.toLowerCase()}`)
/** The email sender's records, on the sender domain SES sends from (SAAS §3.6). */
export const emailRecords = (senderDomain: string) =>
  ({
    spf: `v=spf1 include:spf.${senderDomain} ~all`,
    dkim: `df1.dkim.${senderDomain}`,
    dmarc: 'v=DMARC1; p=quarantine',
  }) as const

/** The TXT record that proves this partner controls the host: a token per address (SAAS §8 step 2). */
export const ownershipRecord = (host: string, token: string): PlannedRecord => ({
  purpose: 'ownership',
  recordType: 'TXT',
  name: `_shopevy.${host.replace(/^\*\./, '')}`,
  expected: `shopevy-verify=${token}`,
})

/**
 * Whether what DNS returned is what the record needs. SPF and DMARC are one record per host that a
 * partner may already have, so ours is included in theirs rather than equal to it. The include is
 * the record's own, since an address keeps the records it was given (DATA-MODEL, partner addresses).
 */
export const recordMatches = (purpose: RecordPurpose, expected: string, found: string): boolean => {
  const value = found.trim().toLowerCase()
  if (purpose === 'spf') {
    const include = expected.toLowerCase().split(/\s+/).find((term) => term.startsWith('include:'))
    return include !== undefined && value.startsWith('v=spf1') && value.split(/\s+/).includes(include)
  }
  if (purpose === 'dmarc') return /^v=dmarc1\s*(;|$)/.test(value)
  return value === expected.toLowerCase()
}

/** Null for a root portal domain while there is no apex address to give, and for an email sender with no sender domain. */
export const recordsFor = (kind: DomainKind, host: string, apex: boolean, edgeZone: string, senderDomain: string | null): PlannedRecord[] | null => {
  const targets = edgeTargets(edgeZone)
  switch (kind) {
    case 'portal':
      if (!apex) return [{ purpose: 'pointer', recordType: 'CNAME', name: host, expected: targets.portal }]
      return apexAddress === null ? null : [{ purpose: 'pointer', recordType: 'A', name: host, expected: apexAddress }]
    case 'email': {
      if (senderDomain === null) return null
      const email = emailRecords(senderDomain)
      return [
        { purpose: 'spf', recordType: 'TXT', name: host, expected: email.spf },
        { purpose: 'dkim', recordType: 'CNAME', name: `df1._domainkey.${host}`, expected: email.dkim },
        { purpose: 'dmarc', recordType: 'TXT', name: `_dmarc.${host}`, expected: email.dmarc },
      ]
    }
  }
}

const ownDomains = ['shopevy.com', 'dripfunnel.ai', 'dripfunnel.net', 'dripfunnel-mail.com']

// Prod-only by design: the house partner is a production partner, and on dev no shopevy.com name passes this and devNameRefusal (#907, #2140).
const houseDomain = 'shopevy.com'
const reservedHouseHosts = [houseDomain, ...['www', 'admin', 'platform', 'hooks'].map((label) => `${label}.${houseDomain}`)]
/** The names the house partner may add (SAAS §3.5): under shopevy.com, not its apex, the hosts the platform serves (ARCHITECTURE §2), dev's `-dev` hosts or the fallback origins under `edge.` on the environment's zone. */
export const isHouseHost = (host: string, edgeZone: string): boolean => {
  const edge = `edge.${edgeZone}`
  return host.endsWith(`.${houseDomain}`) && !reservedHouseHosts.includes(host) && !firstLabel(host).endsWith(devLabelSuffix) && host !== edge && !host.endsWith(`.${edge}`)
}
/** Shopevy's own names and the environment's zone, which no partner or merchant may claim (FIRST-RELEASE §9.2). */
export const isDripfunnelHost = (host: string, edgeZone: string): boolean => [...ownDomains, edgeZone].some((d) => host === d || host.endsWith(`.${d}`))

const devLabelSuffix = '-dev'
const firstLabel = (host: string): string => host.slice(0, host.indexOf('.') === -1 ? host.length : host.indexOf('.'))

/**
 * Dev and production share shopevy.com's custom hostnames (SAAS §8, #2140): with SHOP_LABEL_SUFFIX set (dev), a host's first
 * label must end in it; without it (production), a first label ending in `-dev` is dev's.
 */
export const devNameRefusal = (host: string, labelSuffix: string): 'DEV_NAME_REQUIRED' | 'DEV_NAME_RESERVED' | null => {
  const label = firstLabel(host)
  if (labelSuffix) return label.endsWith(labelSuffix) && label.length > labelSuffix.length ? null : 'DEV_NAME_REQUIRED'
  return label.endsWith(devLabelSuffix) ? 'DEV_NAME_RESERVED' : null
}
