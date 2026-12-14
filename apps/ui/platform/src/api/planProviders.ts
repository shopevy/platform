import { ApiError } from '@dripfunnel/shared/graphql'
import { z } from 'zod'
import { query } from './client'

// Billing › How merchants pay (SAAS §7.6): Razorpay or Stripe for each currency the partner's plans are priced in.

const providerSchema = z.enum(['razorpay', 'stripe'])
export type PlanProvider = z.infer<typeof providerSchema>

const providersSchema = z.object({
  razorpayConnected: z.boolean(),
  stripeConnected: z.boolean(),
  currencies: z.array(z.object({ currency: z.string(), provider: providerSchema, stores: z.object({ razorpay: z.number(), stripe: z.number() }) })),
})
export type PlanProviders = z.infer<typeof providersSchema>

const refusals = ['INVALID_INPUT', 'NOT_FOUND', 'NOT_CONNECTED'] as const
export type PlanProviderRefusal = (typeof refusals)[number]
export type PlanProviderResult = { ok: true } | { ok: false; reason: PlanProviderRefusal }

export const loadPlanProviders = async (): Promise<PlanProviders> =>
  (await query('{ planProviders { razorpayConnected stripeConnected currencies { currency provider stores { razorpay stripe } } } }', z.object({ planProviders: providersSchema }))).planProviders

export const setPlanProvider = async (currency: string, provider: PlanProvider): Promise<PlanProviderResult> => {
  const r = (
    await query(
      'mutation Set($currency: String!, $provider: String!) { setPlanProvider(currency: $currency, provider: $provider) { ok reason } }',
      z.object({ setPlanProvider: z.object({ ok: z.boolean(), reason: z.string().nullable() }) }),
      { currency, provider },
    )
  ).setPlanProvider
  if (r.ok) return { ok: true }
  const known = refusals.find((code) => code === r.reason)
  if (!known) throw new ApiError(r.reason ?? 'UNKNOWN', 'The API refused with a code this console does not know.')
  return { ok: false, reason: known }
}
