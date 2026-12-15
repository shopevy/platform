import { z } from 'zod'
import { isFastrrOrderId } from '#core/fastrr'
import { logEvent } from '#core/log'
import { PaymentRefused } from '#core/payments'
import { placeFromFastrr, type FastrrPlaceDeps } from '#engine/modules/fastrr/index'
import { GiveUp, type Deliverer } from '../outbox-relay'

// One Fastrr order webhook (hooks/fastrr.ts): the order read back over Fastrr's signed API and placed (THIRD-PARTY-ACCESS
// §3.3). Not final yet, or Fastrr down: thrown, so the relay tries again with its backoff.

const payload = z.strictObject({ fastrrOrderId: z.string().refine(isFastrrOrderId) })

export const fastrrOrderDeliverer = (deps: FastrrPlaceDeps): Deliverer => ({
  deliver: async (effect) => {
    const read = payload.safeParse(effect.payload)
    if (!read.success || !effect.storeId) throw new GiveUp('bad_payload')
    let placed
    try {
      placed = await placeFromFastrr(deps, effect.storeId, read.data.fastrrOrderId)
    } catch (error) {
      // The store's keys stopped working: no retry will read it, and the order stays in Fastrr's dashboard.
      if (error instanceof PaymentRefused) throw new GiveUp('keys_refused')
      throw error
    }
    logEvent({ event: 'fastrr_order', api: 'system', storeId: effect.storeId, partnerId: effect.partnerId, code: placed })
    if (placed === 'waiting') throw new Error('fastrr order not final yet')
    if (placed === 'unknown') throw new GiveUp('unknown_checkout')
  },
})
