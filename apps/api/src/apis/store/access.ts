import { type ShopDomain } from '#core/shopHosts'
import type { LinkSigner } from '#auth/signedLink'
import type postgres from 'postgres'
import { GraphQLError } from 'graphql'
import type { PreviewLinks } from '#auth/previewLink'
import type { SecretBox } from '#auth/secretBox'
import type { RazorpayBilling } from '#integrations/payments/index'
import type { AssetStore, ShopConnect } from '#engine/modules/catalog/index'
import type { ActivityLog, RequestFacts } from '#auth/activity'
import type { CodeCheck } from '#auth/codeCheck'
import type { StoreCaller, StoreStanding } from '#auth/storeCaller'
import { isStorePermission, storePermissions, storeRoleHas, type StorePermission, type StoreRole } from '#auth/storePermissions'
import { supportActor, type SupportSeat } from '#auth/storeSupport'
import { isUuid } from '#core/ids'
import { withScope } from '#db/scoped/index'
import { machineScopes } from '#auth/apiKeys'
import type { MachineCaller } from '#auth/machineCaller'
import type { TenantContext } from '#core/tenancy'
import type { StudioApi } from '#saas/studio/index'
import type { DesignRuns, StudioDeps } from '#saas/ai-designer/index'
import type { StoreRepos } from '#integrations/github/index'
import type { DnsLookup } from '#integrations/dns/doh'
import { accessErrorCode, blockedIn, forbidden, unauthenticated, type Access, type AccessPolicy } from '../graphql/scope'
import type { CourierDirectory } from '#core/couriers'
import type { PaymentWiring } from '#engine/modules/checkout/index'
import type { StoreBillingStripe, StripeApi, StripePlanBilling } from '#integrations/stripe/index'
import type { AiOAuth } from '#saas/aiOAuth/index'
import type { CodeChannelCheck } from '#saas/portalCodes/index'

export interface StoreContext extends Record<string, unknown> {
  /** Where the request stands on this portal host (auth/storeCaller.ts). */
  standing: StoreStanding
  /** The host's partner; null only when the Worker has no database to tell. */
  partnerId: string | null
  activity: ActivityLog
  /** Null when the Worker has no database: every guarded field then answers UNAUTHENTICATED. */
  sql: postgres.Sql | null
  facts: RequestFacts
  /** The credential key (THIRD-PARTY-ACCESS §5): My profile's authenticator set-up needs it. */
  secrets?: SecretBox | null
  /** The portal host, which Connect Shopify comes back to. */
  host?: string
  /** Connect Shopify's app, or null where none is set up (CATALOG K7). */
  shopify?: ShopConnect | null
  /** The stores' couriers (THIRD-PARTY-ACCESS §4), or null where none can be reached. */
  couriers?: CourierDirectory | null
  /** Shopevy's own Stripe account, which bills the store's plan (SAAS §7.2); null where its keys aren't set. */
  billing?: (StripeApi & StoreBillingStripe) | null
  /** Razorpay's calls for a plan paid to the partner (#1744); tests pass a stand-in, the Worker the real one. */
  razorpayBilling?: RazorpayBilling
  /** Stripe on the partner's own key for a plan paid to the partner (#1943); tests pass a stand-in, the Worker the real one. */
  stripePlanBilling?: StripePlanBilling
  /** The Worker's `ASSETS` bucket, where a booked label's file is kept; null where it isn't bound. */
  files?: AssetStore | null
  /** The card adapters and Connect Stripe (SAPI 10); null where none is set up. */
  payments?: PaymentWiring | null
  codeCheck?: CodeCheck
  /** Which channels reach a number (ACCESS.md §4): the brand's and My profile's `codeChannels`, and the phone method's code; none where unset. */
  codeChannels?: CodeChannelCheck | null
  /** DNS for checking a merchant's webhook address (SSRF, AGENTS.md "Security"); null where none can be asked. */
  lookup?: DnsLookup | null
  /** The offer-code limiter (OFFER_CODE_RATE_LIMITER) by key; "Check a code" refuses everything where it isn't bound. */
  allowCodeCheck?: (key: string) => Promise<boolean>
  /** The stock-photo limiter (STOCK_RATE_LIMITER) by key; those calls are refused everywhere it isn't bound. */
  allowStock?: (key: string) => Promise<boolean>
  /** The public-read limiter (SHOP_RATE_LIMITER) by key; `pricing` refuses everything where it isn't bound. */
  allowPublicRead?: (key: string) => Promise<boolean>
  /** "Open preview" (storefront PREVIEW.md §5 step 1): the preview domain and the link's key; null where either isn't set. */
  preview?: { domain: ShopDomain; links: PreviewLinks } | null
  /** Site settings › Domains: the zone domains point at (EDGE_ZONE), whether `*.localhost` names are taken (DNS_LOCAL), and the free address's domain (SHOP_DOMAIN). */
  domains?: { edgeZone: string; localHosts: boolean; shopDomain: ShopDomain | null } | null
  /** The store repos through the GitHub App, asked for only when a file's use in the theme is checked; null where there is no App. */
  siteRepos?: (() => Promise<StoreRepos | null>) | null
  /** The store's StudioSession, by the session's TenantContext only (AI-STUDIO §3 step 2); null where none is bound. */
  studio?: ((context: TenantContext) => StudioApi) | null
  /** Asks a provider whether an AI key works (Storefront › AI); the real providers where unset. */
  checkAiKey?: (provider: 'anthropic' | 'openai', key: string) => Promise<'ok' | 'rejected' | 'unavailable'>
  /** The AI sign-in flow (SAAS §9.3); null where the Worker has none. */
  aiOauth?: AiOAuth | null
  /** The designer's model, a sample site's screenshot and a pasted image's bytes (storefront ARCHITECTURE §6.2). */
  design?: Pick<StudioDeps, 'ai' | 'models' | 'screenshots' | 'reference' | 'lookCache' | 'readAsset'> & { stock?: StudioDeps['stock']; aiPhotos?: readonly string[] } | null
  /** The DesignRun Workflow askDesign and buildDesignPlan start (storefront AI-STUDIO §4); null where it isn't bound. */
  designRuns?: DesignRuns | null
  /** A store's "Pin on map" frame address (hooks/mapFrame.ts); null without a usable Maps key, which hides it (#1612). */
  mapFrame?: (storeId: string) => Promise<string | null>
  /** Signs the 10-minute links to shoppers' files on orders (#1369); null where CREDENTIALS_KEK isn't set. */
  uploadLinks?: LinkSigner | null
  /** Signs the shop's invoice links (engine/modules/invoices) for the order page (#1951); null where it can't. */
  invoiceLinks?: LinkSigner | null
  now: () => Date
}

export const signedOutStoreContext = (facts: RequestFacts, activity: ActivityLog): StoreContext => ({ standing: { kind: 'signed-out' }, partnerId: null, sql: null, activity, facts, now: () => new Date() })

// One message per code, whatever the store: a refusal must not say whether a store exists.
const refusal = (message: string, code: string, facts: Record<string, unknown> = {}) => new GraphQLError(message, { extensions: { code, ...facts } })
export const storeRequired = () => refusal('Choose a store.', accessErrorCode.storeRequired)
export const supplierRequired = () => refusal('Choose which supplier you are acting for.', accessErrorCode.supplierRequired)
export const storeSuspended = () => refusal('This store is suspended.', accessErrorCode.storeSuspended)
export const readOnly = () => refusal('This store is read-only.', accessErrorCode.readOnly)

/** Past due or cancelled for the merchant side; a supplier keeps working while past due and isn't told (FIRST-RELEASE §1). */
export const readOnlyFor = (side: StoreRole['side'], status: string): boolean => status === 'cancelled' || (status === 'past_due' && side === 'merchant')

// The decision's "stock, shipping" (#337): what a past-due store's supplier still writes; the rest waits as the merchant's does.
const supplierWorkWhilePastDue: readonly StorePermission[] = ['stock.write', 'warehouses.write', 'orders.fulfil']

const writeRefused = (side: StoreRole['side'], status: string, permission: StorePermission): boolean =>
  readOnlyFor(side, status) || (status === 'past_due' && side === 'supplier' && !supplierWorkWhilePastDue.includes(permission))

export const rateLimited = (retryAfterSeconds: number) => refusal('Too many requests. Try again later.', 'RATE_LIMITED', { retryAfterSeconds })

export const supportBlocked = () => refusal('Only someone in the store can change this.', accessErrorCode.blockedForSupport)
export const supportReadOnly = () => refusal('This support session is read-only until the store allows changes.', accessErrorCode.supportReadOnly)

// ACCESS.md §8 "Never", by permission: who works here, where payouts go, its own access, the shoppers, the data and log.
export const supportNeverWrites: readonly StorePermission[] = ['invite', 'manage-vendors', 'supplier.team', 'payments.configure', 'support.allow_write', 'customers.write', 'customers.export', 'store.export', 'activity.export']

/** What a support session may not do in its seat; `supportOwn` fields are its own, so its read-only state never refuses them. */
const admitSupport = (access: Access, seat: SupportSeat, permission: StorePermission, operation: string) => {
  if (access.blockedFor?.includes('support')) throw supportBlocked()
  if (operation !== 'mutation' || access.supportOwn) return
  if (supportNeverWrites.includes(permission)) throw supportBlocked()
  if (seat.access === 'read') throw supportReadOnly()
}

// The shell's poll reads only the banner and the store's status (ACCESS.md §8.3), not a page support opened.
const unloggedSupportReads = new Set(['storeState', 'staffSessionNotice'])

/** LOGGING.md §3: a support session's reads are logged, by field and the id it named, never its other arguments. */
const logSupportRead = async (ctx: StoreContext, caller: StoreCaller, seat: SupportSeat, field: string, args: Record<string, unknown>) => {
  if (!ctx.sql) return
  const id = args['id']
  await withScope(ctx.sql, caller.context, (tx) =>
    ctx.activity.record(tx, {
      category: 'support',
      action: 'support_session.viewed',
      result: 'success',
      ...supportActor(seat),
      partnerId: caller.context.partnerId,
      storeId: caller.store.id,
      sellerId: caller.seller?.id ?? null,
      target: { type: 'query', id: typeof id === 'string' && isUuid(id) ? id : field, label: field },
      reason: null,
      api: 'store',
      visibility: 'store',
      ...ctx.facts,
    }),
  )
}

/**
 * ACCESS.md §5.1–5.2 per role and tier, within the acting store only. `store` fields are the
 * merchant side's; `store-seller` fields admit suppliers too, on their own rows. Read-only, every
 * write is refused but the few declared `whileReadOnly` (SAAS.md §4.2).
 */
export const storePolicy: AccessPolicy<StoreContext> = {
  api: 'store',
  scopes: ['public', 'session', 'store', 'store-seller'],
  permissions: storePermissions,
  machinePermissions: machineScopes,
  authorize: async (access, ctx, args, operation, field) => {
    const { standing } = ctx
    if (standing.kind === 'signed-out') throw unauthenticated()
    if (standing.kind === 'limited') throw rateLimited(standing.retryAfterSeconds)
    if (standing.kind === 'machine') return authorizeMachine(access, standing.caller, operation)
    const support = standing.kind === 'acting' ? standing.caller.support : undefined
    // ACCESS.md §8.1, §8.3: the blocked list is refused before the role is looked at.
    if (standing.kind === 'acting' && standing.caller.staff && access.blockedFor?.includes('impersonation')) throw blockedIn('impersonation')
    // A support session is not a person: nothing of the account it acts as is its own (ACCESS.md §8).
    if (access.scope === 'session') {
      if (support && !access.openToSupport) throw supportBlocked()
      return
    }
    if (standing.kind === 'no-store') throw storeRequired()
    if (standing.kind === 'supplier-required') throw supplierRequired()
    if (standing.kind === 'crossing') throw forbidden()
    const { caller } = standing
    if (caller.store.status === 'suspended') throw storeSuspended()
    if (access.scope === 'store' && caller.role.side === 'supplier') throw forbidden()
    if (access.permission === null || !isStorePermission(access.permission) || !storeRoleHas(caller.role, access.permission)) throw forbidden()
    if (access.supportOwn && !support) throw forbidden()
    if (support) admitSupport(access, support, access.permission, operation)
    if (operation === 'mutation' && writeRefused(caller.role.side, caller.store.status, access.permission) && !access.whileReadOnly) throw readOnly()
    if (support && operation === 'query' && field.root && !unloggedSupportReads.has(field.name)) await logSupportRead(ctx, caller, support, field.name, args)
  },
}

/** A key reaches only the fields declared for it, within its scopes, and a supplier-bound key only `store-seller` ones. */
const authorizeMachine = (access: Access, caller: MachineCaller, operation: 'query' | 'mutation' | 'subscription') => {
  if (caller.store.status === 'suspended') throw storeSuspended()
  if (!access.machine || access.scope === 'session') throw forbidden()
  if (access.scope === 'store' && caller.seller !== null) throw forbidden()
  if (access.permission === null || !isStorePermission(access.permission) || !caller.scopes.has(access.permission)) throw forbidden()
  if (operation === 'mutation' && writeRefused(caller.seller ? 'supplier' : 'merchant', caller.store.status, access.permission) && !access.whileReadOnly) throw readOnly()
}

/** Who acts in a store: a person or a key (LOGGING.md §4's actor). */
export interface TenantCaller {
  context: TenantContext
  store: { id: string; name: string }
  seller: { id: string; name: string } | null
  actor: { kind: 'person' | 'api_key' | 'app_grant'; id: string; label: string | null; partnerId: string }
}

/** The caller of a field open to keys (`machine`): a person or a key alike. */
export const tenantCaller = ({ standing }: StoreContext): TenantCaller => {
  if (standing.kind === 'machine') return standing.caller
  if (standing.kind !== 'acting') throw forbidden()
  const { caller } = standing
  return { context: caller.context, store: caller.store, seller: caller.seller, actor: { kind: 'person', id: caller.person.id, label: null, partnerId: caller.person.partnerId } }
}

/** The caller a guarded resolver runs for; the policy has already admitted it. */
export const actingCaller = ({ standing }: StoreContext): StoreCaller => {
  if (standing.kind !== 'acting') throw forbidden()
  return standing.caller
}
