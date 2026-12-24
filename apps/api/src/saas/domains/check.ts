import type { HostStatus, PartnerDomainRow } from '#db/schema/saas'
import type { DnsLookup, DnsRecordType } from '#integrations/dns/doh'
import { nameToResolve, recordMatches, type RecordPurpose } from './records'

// SAAS.md §8: waiting for DNS → live once the record points at us; a record that points
// elsewhere fails, and one that stops pointing at us after being live is broken. Certificate
// issuance (verifying, issuing) is Cloudflare's once DNS passes (hostnames.ts).

export interface DomainCheck {
  status: HostStatus
  found: string | null
}

/** `expected` may list the stored target and the environment's current one, so a host re-pointed at either stays live (#2140). */
export const judge = (previous: HostStatus, expected: string | readonly string[], found: string[]): DomainCheck => {
  const targets = (typeof expected === 'string' ? [expected] : expected).map((t) => t.toLowerCase())
  const match = found.find((value) => targets.includes(value.toLowerCase()))
  if (match) return { status: 'live', found: match }
  const other = found[0] ?? null
  if (other === null) return { status: previous === 'live' || previous === 'broken' ? 'broken' : 'waiting', found: null }
  return { status: previous === 'live' || previous === 'broken' ? 'broken' : 'failed', found: other }
}

export const checkDomain = async (domain: Pick<PartnerDomainRow, 'host' | 'status' | 'record_type' | 'expected'>, lookup: DnsLookup, signal: AbortSignal): Promise<DomainCheck> => {
  const found = await lookup.resolve(nameToResolve(domain.host), domain.record_type, signal)
  return judge(domain.status, domain.expected, found)
}

export interface RecordToCheck {
  id: string
  purpose: RecordPurpose
  record_type: DnsRecordType
  name: string
  expected: string
}

/**
 * An address with several records (the email sender's SPF, DKIM and DMARC, and every address's
 * ownership token) is live once every one matches; any record pointing elsewhere fails it
 * (broken once it was live); otherwise it waits.
 */
export const checkRecords = async (
  previous: HostStatus,
  records: readonly RecordToCheck[],
  lookup: DnsLookup,
  signal: AbortSignal,
  /** Another value a record of this purpose may hold: the current portal target for a pointer stored with an older one (#2140). */
  alsoExpected: Partial<Record<RecordPurpose, string>> = {},
): Promise<{ status: HostStatus; found: string | null; records: { id: string; found: string | null }[] }> => {
  const results: { id: string; status: 'live' | 'waiting' | 'failed'; found: string | null }[] = []
  for (const record of records) {
    const values = await lookup.resolve(record.name, record.record_type, signal)
    const other = alsoExpected[record.purpose]
    const match = values.find((v) => recordMatches(record.purpose, record.expected, v) || (other !== undefined && recordMatches(record.purpose, other, v)))
    results.push({ id: record.id, status: match ? 'live' : values.length === 0 ? 'waiting' : 'failed', found: match ?? values[0] ?? null })
  }
  const wasLive = previous === 'live' || previous === 'broken'
  // No records means nothing was proved: never live (an empty `every` would say it was).
  if (results.length === 0) return { status: wasLive ? 'broken' : 'waiting', found: null, records: [] }
  const status: HostStatus = results.every((r) => r.status === 'live') ? 'live' : wasLive ? 'broken' : results.some((r) => r.status === 'failed') ? 'failed' : 'waiting'
  return { status, found: results[0]?.found ?? null, records: results.map((r) => ({ id: r.id, found: r.found })) }
}
