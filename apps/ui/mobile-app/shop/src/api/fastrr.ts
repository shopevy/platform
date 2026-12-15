import { z } from 'zod'
import { ApiError, decode, type ApiClient } from '@dripfunnel/mobile-shared/graphql'
import { operation, type Operation } from './operation'

// Shiprocket Checkout (Fastrr), the store's optional second checkout (api/PLATFORM-PROMPT.md, "Shiprocket Checkout").

/** Fastrr's window: its script and styles. */
export type FastrrOffer = { scriptUrl: string; stylesUrl: string }

/** Whether the store offers Shiprocket Checkout here; null when it doesn't. Never kept on the phone. */
export const fastrrOperation = (): Operation<FastrrOffer | null> =>
  operation(null, '{ fastrrCheckout { scriptUrl stylesUrl } }', {}, (data) => {
    const { fastrrCheckout: offer } = decode(z.object({ fastrrCheckout: z.object({ scriptUrl: z.string().nullable().optional(), stylesUrl: z.string().nullable().optional() }).nullable() }), data)
    return offer?.scriptUrl && offer.stylesUrl ? { scriptUrl: offer.scriptUrl, stylesUrl: offer.stylesUrl } : null
  })

/** Freezes the cart as priced and answers the token that opens Fastrr's window for it; refusals keep their codes. */
export const startFastrr = async (client: ApiClient, ageConfirmed = false): Promise<string> => {
  const { startFastrrCheckout: started } = decode(
    z.object({ startFastrrCheckout: z.object({ token: z.string().nullable().optional() }).nullable() }),
    await client.request<unknown>('mutation($app: Boolean, $age: Boolean) { startFastrrCheckout(app: $app, ageConfirmed: $age) { token } }', { app: true, age: ageConfirmed }),
  )
  if (!started?.token) throw new ApiError('BAD_RESPONSE', 'The API returned no Fastrr token.')
  return started.token
}
