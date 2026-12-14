import { GraphQLError } from 'graphql'
import { fastrrAssets } from '#core/fastrr'
import { logEvent } from '#core/log'
import { fastrrOffered, startFastrr, type FastrrRefusal } from '#engine/modules/fastrr/index'
import { paymentModeOf, shopOf, type ShopContext } from './access'
import type { ShopBuilder } from './builder'
import { checkoutDepsOf } from './checkout'

// Shiprocket Checkout beside the store's own checkout (THIRD-PARTY-ACCESS §3.1): whether the store offers it, and the
// token that opens Fastrr's window for this cart. Fastrr's order places ours later, by its webhook (hooks/fastrr.ts).

const words: Record<FastrrRefusal, string> = {
  NOT_CONNECTED: 'This shop doesn’t take that payment.',
  NOT_READY: 'There’s something to finish before you pay.',
  METHOD_UNAVAILABLE: 'This cart can’t be paid this way. Use the shop’s own checkout.',
  AGE_CONFIRMATION_REQUIRED: 'Please confirm you’re 18 or over before you order.',
  PAYMENT_UNAVAILABLE: 'We couldn’t reach the payment provider. Try again in a minute.',
  NOT_FOUND: 'Your cart has expired. Add something to start again.',
}

interface Offered {
  scriptUrl: string
  stylesUrl: string
}

export const registerFastrr = (shop: ShopBuilder) => {
  const { builder } = shop
  const access = { api: 'shop', scope: 'shop', permission: null } as const
  const offered: Offered = { scriptUrl: fastrrAssets.script, stylesUrl: fastrrAssets.styles }

  const Fastrr = builder.objectRef<Offered>('ShopFastrr').implement({
    fields: (t) => ({
      // Fastrr's script and styles, which open its window with `HeadlessCheckout.addToCart`.
      scriptUrl: t.exposeString('scriptUrl'),
      stylesUrl: t.exposeString('stylesUrl'),
    }),
  })
  const Start = builder.objectRef<{ token: string }>('ShopFastrrStart').implement({
    fields: (t) => ({
      // Fastrr's checkout token, about 25 minutes long; opens its window for this cart.
      token: t.exposeString('token'),
    }),
  })

  builder.queryFields((t) => ({
    // Null where the store hasn't connected Shiprocket Checkout, and on a preview: Fastrr takes only real orders.
    fastrrCheckout: t.field({
      type: Fastrr,
      nullable: true,
      extensions: { access },
      resolve: async (_, __, ctx) => {
        const { sql, shopper } = shopOf(ctx)
        return ctx.payments?.fastrr && (await fastrrOffered(sql, shopper.context.storeId, paymentModeOf(shopper))) ? offered : null
      },
    }),
  }))
  builder.mutationFields((t) => ({
    // Freezes the cart as priced and opens a Fastrr checkout for it; `app` when the shop app opens it.
    startFastrrCheckout: t.field({
      type: Start,
      args: { ageConfirmed: t.arg.boolean(), app: t.arg.boolean() },
      extensions: { access: { ...access, unlogged: 'cart' } },
      resolve: async (_, args, ctx: ShopContext) => {
        const deps = await checkoutDepsOf(ctx)
        const started = await startFastrr({ ...deps, api: ctx.payments?.fastrr?.api ?? null, redirectUrl: (orderId) => `${ctx.origin}/order/${orderId}/` }, { ageConfirmed: args.ageConfirmed === true, mobileApp: args.app === true })
        if (started.ok) return started.value
        logEvent({ event: 'checkout_refused', api: 'shop', requestId: ctx.facts.requestId, storeId: deps.context.storeId, code: `startFastrrCheckout:${started.reason}` })
        throw new GraphQLError(words[started.reason], { extensions: { code: started.reason } })
      },
    }),
  }))
}
