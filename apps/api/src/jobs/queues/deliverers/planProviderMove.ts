import { z } from 'zod'
import { moveToChosenProvider, queueProviderMoves, type PlanBillingDeps } from '#saas/storeBilling/index'
import type { Deliverer } from '../outbox-relay'

const switchPayload = z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), at: z.iso.datetime() })
const movePayload = z.strictObject({ storeId: z.guid(), at: z.iso.datetime() })

/** `plan.provider_switch`: one `plan.provider_move` per store in the currency still on the old provider (SAAS §7.6). */
export const planProviderSwitchDeliverer = (deps: PlanBillingDeps): Deliverer => ({
  deliver: async (effect) => {
    const parsed = switchPayload.safeParse(effect.payload)
    if (!parsed.success || !effect.partnerId) throw new Error('plan.provider_switch: bad payload')
    await queueProviderMoves(deps.sql, effect.partnerId, parsed.data.currency, parsed.data.at)
  },
})

/** `plan.provider_move`: one store's old subscription ended and forgotten; a provider down is retried by the relay. */
export const planProviderMoveDeliverer = (deps: PlanBillingDeps): Deliverer => ({
  deliver: async (effect) => {
    const parsed = movePayload.safeParse(effect.payload)
    if (!parsed.success) throw new Error('plan.provider_move: bad payload')
    await moveToChosenProvider(deps, parsed.data.storeId)
  },
})
