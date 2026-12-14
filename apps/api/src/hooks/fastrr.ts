import type postgres from 'postgres'
import { z } from 'zod'
import { isFastrrOrderId } from '#core/fastrr'
import { readCapped } from '#core/http'
import { isUuid } from '#core/ids'
import { logEvent } from '#core/log'
import { selectFastrrCheckout } from '#db/scoped/fastrr'
import { withSystemScope } from '#db/scoped/index'
import { insertOutbox } from '#db/scoped/outbox'
import { fastrrOrderKind } from '#engine/modules/fastrr/index'

// hooks.<host>/checkout/fastrr/<store> (THIRD-PARTY-ACCESS §3.1): Fastrr signs nothing it sends, so the body only says which
// order to read back over its signed API; that read is queued, and only an order this store opened is taken.

const pathPattern = /^\/checkout\/fastrr\/([0-9a-f-]{36})$/
const maxBodyBytes = 64 * 1024

const bodySchema = z.object({ order_id: z.string().refine(isFastrrOrderId), status: z.string().max(40).nullish() }).loose()

export const fastrrHookOf = (pathname: string): { storeId: string } | null => {
  const storeId = pathPattern.exec(pathname)?.[1]
  return storeId && isUuid(storeId) ? { storeId } : null
}

export const handleFastrrHook = async (request: Request, hook: { storeId: string }, deps: { sql: postgres.Sql }, allow: (key: string) => Promise<boolean>): Promise<Response> => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  if (!(await allow(`fastrr-hook:${request.headers.get('cf-connecting-ip') ?? 'unknown'}:${hook.storeId}`))) return new Response(null, { status: 429 })
  const read = await readCapped(request, maxBodyBytes)
  if (!read.ok) return new Response(null, { status: 413 })
  let json: unknown
  try {
    json = JSON.parse(new TextDecoder().decode(read.bytes))
  } catch {
    return new Response(null, { status: 400 })
  }
  const body = bodySchema.safeParse(json)
  // A store that doesn't exist and an order it never opened answer alike, so the address can't be probed.
  const checkout = body.success ? await withSystemScope(deps.sql, (tx) => selectFastrrCheckout(tx, hook.storeId, body.data.order_id)) : null
  if (!body.success || !checkout) {
    logEvent({ event: 'fastrr_webhook', api: 'hooks', storeId: hook.storeId, code: 'invalid' })
    return new Response(null, { status: 400 })
  }
  // One read per order and status it reports, so a later status isn't taken for a repeat of an earlier one.
  const status = (body.data.status ?? '').replace(/[^A-Za-z_]/g, '').slice(0, 20) || 'none'
  await withSystemScope(deps.sql, (tx) =>
    insertOutbox(tx, { kind: fastrrOrderKind, idempotencyKey: `${checkout.fastrr_order_id}:${status}`, payload: { fastrrOrderId: checkout.fastrr_order_id }, partnerId: checkout.partner_id, storeId: hook.storeId }),
  )
  logEvent({ event: 'fastrr_webhook', api: 'hooks', partnerId: checkout.partner_id, storeId: hook.storeId, code: 'received' })
  return Response.json({ received: true })
}
