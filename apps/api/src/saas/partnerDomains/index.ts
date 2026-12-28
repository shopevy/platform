import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityLog, RequestFacts } from '#auth/activity'
import { type PartnerCaller, partnerContextOf } from '#auth/partnerCaller'
import { partnerRoleHas } from '#auth/partnerPermissions'
import { parseHostname } from '#core/hostname'
import type { ShopDomain } from '#core/shopHosts'
import { domainKinds, type HostStatus } from '#db/schema/saas'
import { withScope } from '#db/scoped/index'
import { deletePartnerAddress, hostClaimedElsewhere, insertPartnerAddress, selectIsHousePartner, selectMerchantDomains, selectPartnerDomainsWithRecords, type PartnerDomainRecordRow } from '#db/scoped/partnerDomains'
import { selectCustomDomains } from '#db/scoped/stores'
import { partnerEntry, type PageInfo } from '#saas/activity/index'
import { devNameRefusal, isBareDomain, isDripfunnelHost, isHouseHost, ownershipRecord, recordHost, recordMatches, recordsFor, senderLabel, zoneOf } from '#saas/domains/index'
import { queueSideEffect } from '#saas/outbox/index'
import { decodePage, pageOf, type PageRequest } from '#saas/staff/index'

// Domains on the Platform API (ui/platform/FIRST-RELEASE.md §9; card #197): the partner's three
// addresses, adding one, re-checking one, and its merchants' own domains.

export const domainAudit = {
  addPartnerDomain: 'partner.domain_added',
  removePartnerDomain: 'partner.domain_removed',
  recheckPartnerDomain: 'partner.domain_recheck_requested',
  recheckMerchantDomain: 'store.domain_recheck_requested',
} as const

export const merchantDomainPageSize = 25


export type AddRefusal =
  | 'INVALID_INPUT'
  | 'NOT_A_HOSTNAME'
  | 'DRIPFUNNEL_DOMAIN'
  | 'ALREADY_YOURS'
  | 'HOST_TAKEN'
  | 'BARE_DOMAIN_FOR_WILDCARD'
  | 'KIND_TAKEN'
  | 'APEX_NOT_AVAILABLE'
  | 'EMAIL_NOT_SET_UP'
  | 'DEV_NAME_REQUIRED'
  | 'DEV_NAME_RESERVED'

const addInput = z.strictObject({ kind: z.enum(domainKinds), host: z.string().max(260) })

export interface PartnerDomainsDeps {
  sql: postgres.Sql
  caller: PartnerCaller
  facts: RequestFacts
  activity: ActivityLog
  edgeZone: string
  /** The domain email is sent from (SAAS §3.6); null where email isn't set up. */
  senderDomain: string | null
  /** `*.localhost` hosts are accepted: the local DNS stand-in answers them (DNS_LOCAL). */
  localHosts?: boolean
  /** Its suffix is SHOP_LABEL_SUFFIX, which decides the `-dev` rule (devNameRefusal); absent is production's. */
  shopDomain?: ShopDomain | null
  now: () => Date
}

const recordDto = (address: string) => (r: PartnerDomainRecordRow) => ({
  purpose: r.purpose,
  type: r.record_type,
  name: r.name,
  host: recordHost(r.name, address),
  value: r.expected,
  found: r.found,
  matches: r.found !== null && recordMatches(r.purpose, r.expected, r.found),
})

export const createPartnerDomainsService = ({ sql, caller, facts, activity, edgeZone, senderDomain, localHosts = false, shopDomain = null, now }: PartnerDomainsDeps) => {
  const partnerId = caller.partner.id
  const context = partnerContextOf(caller)
  const entry = partnerEntry(caller, facts)
  const minute = (at: Date) => Math.floor(at.getTime() / 60_000)

  const partnerDomains = () =>
    withScope(sql, context, async (tx) => {
      const rows = await selectPartnerDomainsWithRecords(tx, partnerId)
      const email = rows.find((r) => r.domain.kind === 'email')?.domain ?? null
      const label = senderLabel(rows.map((r) => r.domain))
      const fallback = label === null || senderDomain === null ? null : `no-reply@${label}.${senderDomain}`
      return {
        addresses: domainKinds.map((kind) => {
          const row = rows.find((r) => r.domain.kind === kind)
          if (!row) return { kind, added: false as const }
          const d = row.domain
          return { kind, added: true as const, host: d.host, zone: zoneOf(d.host), status: d.status as HostStatus, since: d.created_at, checkedAt: d.checked_at, records: row.records.map(recordDto(d.host)) }
        }),
        // SAAS §3.6: until the sender is live, mail goes from the sender domain in the partner's name.
        fallbackSender: email?.status === 'live' ? null : fallback,
        // Where mail goes if the email sender is removed; the Remove dialog names it.
        fallbackAddress: fallback,
        add: partnerRoleHas(caller.role, 'domains.write') ? { allowed: rows.length < domainKinds.length } : { allowed: false },
      }
    })

  type AddResult = { ok: true; id: string; apex: boolean } | { ok: false; reason: AddRefusal }

  const addPartnerDomain = (raw: unknown): Promise<AddResult> => {
    const parsed = addInput.safeParse(raw)
    if (!parsed.success) return Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
    const { kind } = parsed.data
    const typed = parseHostname(parsed.data.host.trim().replace(/^\*\./, ''), { localhost: localHosts })
    if (!typed.ok || typed.wildcard) return Promise.resolve({ ok: false, reason: 'NOT_A_HOSTNAME' })
    const host = typed.host
    const devName = devNameRefusal(host, shopDomain?.suffix ?? '')
    if (devName) return Promise.resolve({ ok: false, reason: devName })
    return withScope(sql, context, async (tx): Promise<AddResult> => {
      // The house partner (SAAS §3.5) may add its shopevy.com names only, not the reserved, dripfunnel or edge-zone names (#890, #2140).
      if (isDripfunnelHost(host, edgeZone) && !(isHouseHost(host, edgeZone) && (await selectIsHousePartner(tx, partnerId)))) return { ok: false, reason: 'DRIPFUNNEL_DOMAIN' }
      // The email sender on a bare domain would clash with the partner's website.
      if (kind === 'email' && isBareDomain(host)) return { ok: false, reason: 'BARE_DOMAIN_FOR_WILDCARD' }
      const apex = kind === 'portal' && isBareDomain(host)
      const pointing = recordsFor(kind, host, apex, edgeZone, senderDomain)
      if (!pointing) return { ok: false, reason: kind === 'email' ? 'EMAIL_NOT_SET_UP' : 'APEX_NOT_AVAILABLE' }
      // The token is the partner's proof of control: another partner's claim on the host never verifies.
      const records = [...pointing, ownershipRecord(host, crypto.randomUUID().replaceAll('-', ''))]
      const existing = await selectPartnerDomainsWithRecords(tx, partnerId)
      if (existing.some((r) => r.domain.host.toLowerCase() === host)) return { ok: false, reason: 'ALREADY_YOURS' }
      if (existing.some((r) => r.domain.kind === kind)) return { ok: false, reason: 'KIND_TAKEN' }
      if (await hostClaimedElsewhere(tx, host)) return { ok: false, reason: 'HOST_TAKEN' }
      let id: string
      try {
        id = await tx.savepoint((sp) => insertPartnerAddress(sp, { partnerId, kind, host, records }))
      } catch (error) {
        // Two adds of one kind at once: the second meets partner_domain's (partner_id, kind) key.
        if (typeof error === 'object' && error !== null && 'constraint_name' in error && error.constraint_name === 'partner_domain_partner_id_kind_key') return { ok: false, reason: 'KIND_TAKEN' }
        throw error
      }
      await queueSideEffect(tx, { kind: 'domain.recheck', idempotencyKey: `${id}:added`, payload: { partnerId, domainId: id }, partnerId, storeId: null })
      await activity.record(tx, entry({ action: domainAudit.addPartnerDomain, target: { type: 'domain', id, label: host }, reason: null, changes: [{ field: kind, before: null, after: host }] }))
      return { ok: true, id, apex }
    })
  }

  type RecheckResult = { ok: true } | { ok: false; reason: 'NOT_FOUND' | 'INVALID_INPUT' | 'TOO_SOON' }
  // Re-check now is a nudge, not a loop: a minute after the last check, and logged only when queued.
  const recentlyChecked = (checkedAt: Date | null) => checkedAt !== null && now().getTime() - checkedAt.getTime() < 60_000

  const recheckPartnerDomain = (rawKind: unknown): Promise<RecheckResult> => {
    const kind = z.enum(domainKinds).safeParse(rawKind)
    if (!kind.success) return Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
    return withScope(sql, context, async (tx): Promise<RecheckResult> => {
      const domain = (await selectPartnerDomainsWithRecords(tx, partnerId)).find((r) => r.domain.kind === kind.data)?.domain
      if (!domain) return { ok: false, reason: 'NOT_FOUND' }
      if (recentlyChecked(domain.checked_at)) return { ok: false, reason: 'TOO_SOON' }
      const queued = await queueSideEffect(tx, { kind: 'domain.recheck', idempotencyKey: `${domain.id}:${minute(now())}`, payload: { partnerId, domainId: domain.id }, partnerId, storeId: null })
      if (queued) await activity.record(tx, entry({ action: domainAudit.recheckPartnerDomain, target: { type: 'domain', id: domain.id, label: domain.host }, reason: null }))
      return { ok: true }
    })
  }

  const recheckMerchantDomain = (storeId: string): Promise<RecheckResult> => {
    if (!z.guid().safeParse(storeId).success) return Promise.resolve({ ok: false, reason: 'NOT_FOUND' })
    return withScope(sql, context, async (tx): Promise<RecheckResult> => {
      // RLS shows a partner its own stores' domains only; another partner's store finds none.
      const domain = (await selectCustomDomains(tx, storeId))[0]
      if (!domain) return { ok: false, reason: 'NOT_FOUND' }
      if (recentlyChecked(domain.checked_at)) return { ok: false, reason: 'TOO_SOON' }
      const queued = await queueSideEffect(tx, { kind: 'custom_domain.recheck', idempotencyKey: `${domain.id}:${minute(now())}`, payload: { storeId, customDomainId: domain.id }, partnerId, storeId })
      if (queued) await activity.record(tx, entry({ action: domainAudit.recheckMerchantDomain, storeId, target: { type: 'domain', id: domain.id, label: domain.host }, reason: null }))
      return { ok: true }
    })
  }

  type RemoveResult = { ok: true } | { ok: false; reason: 'NOT_FOUND' | 'INVALID_INPUT' }

  const removePartnerDomain = (rawKind: unknown): Promise<RemoveResult> => {
    const kind = z.enum(domainKinds).safeParse(rawKind)
    if (!kind.success) return Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
    return withScope(sql, context, async (tx): Promise<RemoveResult> => {
      const domain = (await selectPartnerDomainsWithRecords(tx, partnerId)).find((r) => r.domain.kind === kind.data)?.domain
      if (!domain) return { ok: false, reason: 'NOT_FOUND' }
      await deletePartnerAddress(tx, domain.id)
      // After commit, so a Cloudflare outage never blocks the removal; the relay retries it.
      if (domain.kind === 'portal') await queueSideEffect(tx, { kind: 'domain.remove', idempotencyKey: `${domain.id}:removed`, payload: { host: domain.host }, partnerId, storeId: null })
      await activity.record(tx, entry({ action: domainAudit.removePartnerDomain, target: { type: 'domain', id: domain.id, label: domain.host }, reason: null, changes: [{ field: domain.kind, before: domain.host, after: null }] }))
      return { ok: true }
    })
  }

  /** Null for a cursor it cannot read. */
  const merchantDomains = (page: PageRequest): Promise<{ items: { storeId: string; storeName: string; host: string; status: HostStatus; since: Date }[]; pageInfo: PageInfo } | null> => {
    const decoded = decodePage(page, merchantDomainPageSize)
    if (!decoded.ok) return Promise.resolve(null)
    return withScope(sql, context, async (tx) => {
      const rows = await selectMerchantDomains(tx, partnerId, decoded, decoded.limit)
      const { rows: pageRows, pageInfo } = pageOf(rows, decoded, (r) => ({ occurredAt: r.created_at, id: r.id }))
      return { items: pageRows.map((r) => ({ storeId: r.store_id, storeName: r.store_name, host: r.host, status: r.status, since: r.created_at })), pageInfo }
    })
  }

  return { partnerDomains, addPartnerDomain, removePartnerDomain, recheckPartnerDomain, recheckMerchantDomain, merchantDomains }
}

export type PartnerDomainsService = ReturnType<typeof createPartnerDomainsService>
