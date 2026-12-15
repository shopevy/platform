import { GraphQLError } from 'graphql'
import { createFastrrSetup, fastrrAudit, type FastrrSetupRefusal, type FastrrSetupView } from '#engine/modules/fastrr/index'
import { forbidden } from '../graphql/scope'
import { actingCaller, type StoreContext } from './access'
import type { StoreBuilder } from './builder'

// Settings › Payment setup › Shiprocket Checkout (THIRD-PARTY-ACCESS §3.1; `payments.configure`, the Owner): the store's
// own Fastrr keys, checked with Fastrr, then sealed and never returned.

const words: Record<FastrrSetupRefusal, string> = {
  NOT_AVAILABLE: 'Connecting this provider isn’t set up here yet.',
  INVALID_KEYS: 'Those keys aren’t in the shape Shiprocket Checkout gives them. Copy them again from its dashboard.',
  KEYS_REFUSED: 'Shiprocket Checkout didn’t accept those keys. Check them in its dashboard and try again.',
  PROVIDER_UNAVAILABLE: 'We couldn’t reach Shiprocket Checkout to check those keys. Try again in a minute.',
  SUPPORT_SESSION: 'A support session can’t connect or disconnect payments. Someone in the store does it from their own account.',
  NOT_FOUND: 'That is no longer here.',
}

const answered = <T>(result: { ok: true; value: T } | { ok: false; reason: FastrrSetupRefusal }): T => {
  if (result.ok) return result.value
  throw new GraphQLError(words[result.reason], { extensions: { code: result.reason } })
}

export const registerFastrr = (builder: StoreBuilder) => {
  const setup = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    const wiring = ctx.payments?.fastrr ?? null
    return createFastrrSetup({
      sql: ctx.sql,
      context: caller.context,
      actor: { id: caller.person.id, partnerId: caller.person.partnerId },
      activity: ctx.activity,
      facts: ctx.facts,
      now: ctx.now,
      secrets: ctx.secrets ?? null,
      api: wiring?.api ?? null,
      webhookUrl: wiring?.webhookUrl ?? (() => ''),
    })
  }

  const Fastrr = builder.objectRef<FastrrSetupView>('FastrrConnection').implement({
    fields: (t) => ({
      // The API key's last four characters; neither key is ever returned.
      keyHint: t.exposeString('keyHint'),
      connectedAt: t.exposeString('connectedAt'),
      // Paste into Fastrr's webhook settings, for its order events.
      webhookUrl: t.exposeString('webhookUrl'),
    }),
  })

  const configure = { api: 'store', scope: 'store', permission: 'payments.configure', target: 'none' } as const

  builder.queryFields((t) => ({
    fastrrConnection: t.field({ type: Fastrr, nullable: true, extensions: { access: configure }, resolve: (_, __, ctx) => setup(ctx).view() }),
  }))
  builder.mutationFields((t) => ({
    connectFastrr: t.boolean({
      args: { apiKey: t.arg.string({ required: true }), secretKey: t.arg.string({ required: true }) },
      extensions: { access: { ...configure, audit: fastrrAudit.turnedOn, blockedFor: ['impersonation'] } },
      resolve: async (_, args, ctx) => answered(await setup(ctx).connect({ apiKey: args.apiKey, secretKey: args.secretKey })),
    }),
    // Shoppers stop seeing it; orders already placed aren't affected.
    disconnectFastrr: t.boolean({
      extensions: { access: { ...configure, audit: fastrrAudit.turnedOff } },
      resolve: async (_, __, ctx) => answered(await setup(ctx).disconnect()),
    }),
  }))
}
