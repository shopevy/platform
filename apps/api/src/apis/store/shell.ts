import { GraphQLError } from 'graphql'
import { isMerchantRole, isSupplierRole, isSupplierTier, storePermissions, storeRoleHas, type StoreRole } from '#auth/storePermissions'
import { recordCrossing, standingPerson } from '#auth/storeCaller'
import { selectMemberships } from '#db/scoped/storeCaller'
import { pageOf } from '#core/paging'
import { withScope, withSystemScope } from '#db/scoped/index'
import { selectPortalBrand } from '#db/scoped/portalBrand'
import { selectMyMemberships, selectMyPausedStores, selectOpenSupportSession, selectStoreState, selectTrialPlan, type MembershipChoiceRow } from '#db/scoped/storeShell'
import { selectOpenStoreImpersonation } from '#db/scoped/storeStaff'
import { selectOpenStoreSupportSession, type StoreSupportRow } from '#db/scoped/storeSupport'
import { noCodeChannels } from '#saas/portalCodes/index'
import { writeRequestOf } from '#saas/storeSupport/index'
import { openPlanNotice, type PlanNoticeDto } from '#saas/storeBilling/index'
import { supportAccessOf, type SupportSeat } from '#auth/storeSupport'
import { forbidden } from '../graphql/scope'
import { actingCaller, readOnlyFor, type StoreContext } from './access'
import { codeChannelsType, pageInfoType, type StoreBuilder } from './builder'
import { storePage } from './refusals'

// The portal's shell (FIRST-RELEASE §3, §19; #290): the brand before sign-in, who is signed in and
// as what, the stores they may act in, and the acting store's state for the banners. A supplier's
// is masked to what the shell needs: never the plan, trial or billing state (§19).

export const brandFiles = { 'logo-light': 'logo_light_key', 'logo-dark': 'logo_dark_key', mark: 'mark_key', favicon: 'favicon_key' } as const
export type BrandFile = keyof typeof brandFiles

interface Brand {
  productName: string
  primaryColor: string | null
  accentColor: string | null
  font: string | null
  corner: string | null
  background: string | null
  files: Record<BrandFile, string | null>
  supportEmail: string | null
  supportUrl: string | null
  helpUrl: string | null
  termsUrl: string | null
  privacyUrl: string | null
  poweredBy: boolean
  googleSignIn: boolean
}

interface Choice {
  membershipId: string
  storeId: string
  storeName: string
  role: StoreRole
  sellerId: string | null
  sellerName: string | null
}

const roleOf = (row: MembershipChoiceRow): StoreRole | null => {
  if (row.seller_id === null) return isMerchantRole(row.role_key) ? { side: 'merchant', role: row.role_key } : null
  return isSupplierRole(row.role_key) && row.access_level !== null && isSupplierTier(row.access_level) ? { side: 'supplier', role: row.role_key, tier: row.access_level } : null
}

const choiceOf = (row: MembershipChoiceRow): Choice | null => {
  const role = roleOf(row)
  return role ? { membershipId: row.membership_id, storeId: row.store_id, storeName: row.store_name, role, sellerId: row.seller_id, sellerName: row.seller_name } : null
}

const roleName = (role: StoreRole) => role.role
const tierOf = (role: StoreRole) => (role.side === 'supplier' ? role.tier : null)

interface Banner {
  partnerName: string
  agentFirstName: string
  endsAt: string
  /** The merchant side's only: what Allow / Deny answers (ACCESS.md §8). */
  sessionId: string | null
  access: string | null
  allowedBy: string | null
  writeRequest: { note: string; requestedAt: string; state: string } | null
  /** The agent's own banner: its one extension is still to take (ACCESS.md §8). */
  extendable: boolean | null
}

/** What the support banner shows (0036): the partner, the agent's first name and when the session ends. */
const bannerOf = (s: { partner_name: string; agent_name: string; expires_at: Date }): Banner => ({
  partnerName: s.partner_name,
  agentFirstName: s.agent_name.split(' ')[0] ?? s.agent_name,
  endsAt: s.expires_at.toISOString(),
  sessionId: null,
  access: null,
  allowedBy: null,
  writeRequest: null,
  extendable: null,
})

/** A support caller's own session, from its seat: no read of the store's other sessions. */
const ownBannerOf = (seat: SupportSeat): Banner => ({
  partnerName: seat.partnerName,
  agentFirstName: seat.agent.name.split(' ')[0] ?? seat.agent.name,
  endsAt: seat.expiresAt.toISOString(),
  sessionId: seat.sessionId,
  access: seat.access,
  allowedBy: null,
  writeRequest: seat.writeRequest && { ...seat.writeRequest, requestedAt: seat.writeRequest.requestedAt.toISOString() },
  extendable: seat.extendable,
})

/** The merchant side's banner (0160, 0388), with the agent's request for writes to Allow or Deny. */
const merchantBannerOf = (s: StoreSupportRow): Banner => {
  const asked = writeRequestOf(s)
  return {
    ...bannerOf(s),
    sessionId: s.id,
    access: supportAccessOf(s),
    allowedBy: s.access === 'write' ? s.write_decided_by_name : null,
    writeRequest: asked && { ...asked, requestedAt: asked.requestedAt.toISOString() },
  }
}

export const registerShell = (builder: StoreBuilder) => {
  const PageInfo = pageInfoType(builder)
  const CodeChannels = codeChannelsType(builder)

  const BrandFiles = builder.objectRef<Brand['files']>('BrandFiles').implement({
    fields: (t) => ({
      logoLight: t.string({ nullable: true, resolve: (f) => f['logo-light'] }),
      logoDark: t.string({ nullable: true, resolve: (f) => f['logo-dark'] }),
      mark: t.string({ nullable: true, resolve: (f) => f.mark }),
      favicon: t.string({ nullable: true, resolve: (f) => f.favicon }),
    }),
  })

  const BrandType = builder.objectRef<Brand>('Brand').implement({
    fields: (t) => ({
      productName: t.exposeString('productName'),
      primaryColor: t.exposeString('primaryColor', { nullable: true }),
      accentColor: t.exposeString('accentColor', { nullable: true }),
      font: t.exposeString('font', { nullable: true }),
      corner: t.exposeString('corner', { nullable: true }),
      background: t.exposeString('background', { nullable: true }),
      files: t.field({ type: BrandFiles, resolve: (b) => b.files }),
      supportEmail: t.exposeString('supportEmail', { nullable: true }),
      supportUrl: t.exposeString('supportUrl', { nullable: true }),
      helpUrl: t.exposeString('helpUrl', { nullable: true }),
      termsUrl: t.exposeString('termsUrl', { nullable: true }),
      privacyUrl: t.exposeString('privacyUrl', { nullable: true }),
      poweredBy: t.exposeBoolean('poweredBy'),
      // Whether Sign in and Create your store offer Google: the partner's own client is on (#1046).
      googleSignIn: t.exposeBoolean('googleSignIn'),
      // Whether a portal code can go by the partner's WhatsApp, and by SMS on some route (ACCESS.md §4): read when asked for.
      codeChannels: t.field({
        type: CodeChannels,
        resolve: async (_, __, ctx) => {
          const { sql, partnerId } = ctx
          if (!sql || !partnerId) return { whatsapp: false, sms: false }
          return withSystemScope(sql, (tx) => (ctx.codeChannels ?? noCodeChannels).forPartner(tx, partnerId, null))
        },
      }),
    }),
  })

  const Named = builder.objectRef<{ id: string; name: string }>('Named').implement({ fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name') }) })

  const ChoiceType = builder.objectRef<Choice>('StoreChoice').implement({
    fields: (t) => ({
      membershipId: t.exposeID('membershipId'),
      store: t.field({ type: Named, resolve: (c) => ({ id: c.storeId, name: c.storeName }) }),
      role: t.string({ resolve: (c) => roleName(c.role) }),
      tier: t.string({ nullable: true, resolve: (c) => tierOf(c.role) }),
      seller: t.field({ type: Named, nullable: true, resolve: (c) => (c.sellerId && c.sellerName ? { id: c.sellerId, name: c.sellerName } : null) }),
    }),
  })

  const Choices = builder.objectRef<{ nodes: Choice[]; pageInfo: { startCursor: string | null; endCursor: string | null; hasPreviousPage: boolean; hasNextPage: boolean } }>('StoreChoices').implement({
    fields: (t) => ({ nodes: t.field({ type: [ChoiceType], resolve: (p) => p.nodes }), pageInfo: t.field({ type: PageInfo, resolve: (p) => p.pageInfo }) }),
  })

  interface Acting {
    store: { id: string; name: string }
    role: StoreRole
    seller: { id: string; name: string } | null
    plan: { id: string; name: string } | null
  }
  const ActingType = builder.objectRef<Acting>('ActingStore').implement({
    fields: (t) => ({
      store: t.field({ type: Named, resolve: (a) => a.store }),
      role: t.string({ resolve: (a) => roleName(a.role) }),
      tier: t.string({ nullable: true, resolve: (a) => tierOf(a.role) }),
      seller: t.field({ type: Named, nullable: true, resolve: (a) => a.seller }),
      // A supplier never reads the store's plan (FIRST-RELEASE §19).
      plan: t.field({ type: Named, nullable: true, resolve: (a) => (a.role.side === 'merchant' ? a.plan : null) }),
      permissions: t.stringList({ resolve: (a) => storePermissions.filter((p) => storeRoleHas(a.role, p)) }),
    }),
  })

  interface MeShape {
    id: string
    name: string
    email: string
    acting: Acting | null
  }
  const MeType = builder.objectRef<MeShape>('Me').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      name: t.exposeString('name'),
      email: t.exposeString('email'),
      acting: t.field({ type: ActingType, nullable: true, resolve: (m) => m.acting }),
    }),
  })

  interface StateShape {
    readOnly: boolean
    status: string | null
    trialEndsAt: string | null
    trialPlan: string | null
    pastDueSince: string | null
    provisioning: { state: string; step: string } | null
    support: Banner | null
    planNotice: PlanNoticeDto | null
  }
  const Provisioning = builder.objectRef<NonNullable<StateShape['provisioning']>>('Provisioning').implement({ fields: (t) => ({ state: t.exposeString('state'), step: t.exposeString('step') }) })
  const WriteRequest = builder.objectRef<NonNullable<Banner['writeRequest']>>('SupportWriteRequest').implement({
    // pending, allowed or denied
    fields: (t) => ({ note: t.exposeString('note'), requestedAt: t.exposeString('requestedAt'), state: t.exposeString('state') }),
  })
  const Support = builder.objectRef<Banner>('SupportBanner').implement({
    fields: (t) => ({
      partnerName: t.exposeString('partnerName'),
      agentFirstName: t.exposeString('agentFirstName'),
      endsAt: t.exposeString('endsAt'),
      sessionId: t.exposeID('sessionId', { nullable: true }),
      // read or write
      access: t.exposeString('access', { nullable: true }),
      allowedBy: t.exposeString('allowedBy', { nullable: true }),
      writeRequest: t.field({ type: WriteRequest, nullable: true, resolve: (b) => b.writeRequest }),
      extendable: t.exposeBoolean('extendable', { nullable: true }),
    }),
  })
  const PausedCounts = builder.objectRef<PlanNoticeDto['paused']>('PlanNoticePaused').implement({
    fields: (t) => ({ products: t.exposeInt('products'), staff: t.exposeInt('staff'), suppliers: t.exposeInt('suppliers'), riders: t.exposeInt('riders') }),
  })
  const PlanNotice = builder.objectRef<PlanNoticeDto>('PlanNotice').implement({
    fields: (t) => ({
      plan: t.field({ type: Named, resolve: (n) => n.plan }),
      changedAt: t.string({ resolve: (n) => n.changedAt.toISOString() }),
      // Plan keys (SAAS §6.1) the new plan turns on or raises, and those it turns off or lowers.
      included: t.exposeStringList('included'),
      lowered: t.exposeStringList('lowered'),
      paused: t.field({ type: PausedCounts, resolve: (n) => n.paused }),
    }),
  })
  const StateType = builder.objectRef<StateShape>('StoreState').implement({
    fields: (t) => ({
      readOnly: t.exposeBoolean('readOnly'),
      status: t.exposeString('status', { nullable: true }),
      trialEndsAt: t.exposeString('trialEndsAt', { nullable: true }),
      // The plan paid for in the trial, starting when it ends; for the Owner only (#1862).
      trialPlan: t.exposeString('trialPlan', { nullable: true }),
      pastDueSince: t.exposeString('pastDueSince', { nullable: true }),
      provisioning: t.field({ type: Provisioning, nullable: true, resolve: (s) => s.provisioning }),
      support: t.field({ type: Support, nullable: true, resolve: (s) => s.support }),
      // The partner's last plan change made now, for the Owner only, until an Owner dismisses it (#1942).
      planNotice: t.field({ type: PlanNotice, nullable: true, resolve: (s) => s.planNotice }),
    }),
  })
  const StaffNotice = builder.objectRef<{ staffName: string; actingAs: string | null; endsAt: Date }>('StaffSessionNotice').implement({
    fields: (t) => ({
      kind: t.string({ resolve: () => 'impersonation' }),
      staffName: t.exposeString('staffName'),
      actingAs: t.exposeString('actingAs', { nullable: true }),
      endsAt: t.string({ resolve: (n) => n.endsAt.toISOString() }),
    }),
  })

  const sqlOf = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    return ctx.sql
  }

  builder.queryFields((t) => ({
    // Public: the sign-in screen draws the partner's look before anyone signs in (FIRST-RELEASE §4).
    brand: t.field({
      type: BrandType,
      nullable: true,
      extensions: { access: { api: 'store', scope: 'public', permission: null } },
      resolve: async (_, __, ctx) => {
        if (!ctx.sql || !ctx.partnerId) return null
        const partnerId = ctx.partnerId
        const row = await withSystemScope(ctx.sql, (tx) => selectPortalBrand(tx, partnerId, ctx.now()))
        if (!row) return null
        const file = (f: BrandFile) => (row[brandFiles[f]] ? `/api/brand/${f}` : null)
        return {
          productName: row.product_name ?? row.partner_name,
          primaryColor: row.primary_color,
          accentColor: row.accent_color,
          font: row.font,
          corner: row.corner,
          background: row.background,
          files: { 'logo-light': file('logo-light'), 'logo-dark': file('logo-dark'), mark: file('mark'), favicon: file('favicon') },
          supportEmail: row.support_email,
          supportUrl: row.support_url,
          helpUrl: row.help_url,
          termsUrl: row.terms_url,
          privacyUrl: row.privacy_url,
          poweredBy: row.powered_by,
          googleSignIn: row.google_sign_in,
        }
      },
    }),
    // Null when signed out, so the portal knows to show sign-in rather than an error.
    me: t.field({
      type: MeType,
      nullable: true,
      extensions: { access: { api: 'store', scope: 'public', permission: null } },
      resolve: (_, __, { standing }) => {
        const person = standingPerson(standing)
        if (!person) return null
        const acting = standing.kind === 'acting' ? { store: { id: standing.caller.store.id, name: standing.caller.store.name }, role: standing.caller.role, seller: standing.caller.seller, plan: standing.caller.plan } : null
        return { id: person.id, name: person.name, email: person.email, acting }
      },
    }),
    myStores: t.field({
      type: Choices,
      args: { first: t.arg.int(), after: t.arg.string(), before: t.arg.string() },
      extensions: { access: { api: 'store', scope: 'session', permission: null } },
      resolve: async (_, args, ctx) => {
        const person = standingPerson(ctx.standing)
        if (!person) throw forbidden()
        const window = storePage(args)
        // An impersonation is bound to the one seat it was started in (ACCESS.md §8.1).
        if (ctx.standing.kind === 'acting' && ctx.standing.caller.staff) {
          const { membershipId, store, role, seller } = ctx.standing.caller
          return { nodes: [{ membershipId, storeId: store.id, storeName: store.name, role, sellerId: seller?.id ?? null, sellerName: seller?.name ?? null }], pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null } }
        }
        const rows = await withSystemScope(sqlOf(ctx), (tx) => selectMyMemberships(tx, person.id, person.partnerId, window))
        const page = pageOf(rows, window, (r) => ({ occurredAt: r.created_at, id: r.membership_id }))
        return { nodes: page.nodes.map(choiceOf).filter((c): c is Choice => c !== null), pageInfo: page.pageInfo }
      },
    }),
    // The stores whose plan has paused this person's seat, for the chooser to say so without naming the plan (#1841).
    myPausedStores: t.field({
      type: ['String'],
      extensions: { access: { api: 'store', scope: 'session', permission: null } },
      resolve: async (_, __, ctx) => {
        const person = standingPerson(ctx.standing)
        if (!person) throw forbidden()
        if (ctx.standing.kind === 'acting' && ctx.standing.caller.staff) return []
        return withSystemScope(sqlOf(ctx), (tx) => selectMyPausedStores(tx, person.id, person.partnerId))
      },
    }),
    storeState: t.field({
      type: StateType,
      extensions: { access: { api: 'store', scope: 'store-seller', permission: 'catalog.read', target: 'none' } },
      resolve: async (_, __, ctx) => {
        const caller = actingCaller(ctx)
        const sql = sqlOf(ctx)
        // A supplier hears whether the store is read-only and who from support is in it (§19 "masked"), so it
        // reads nothing of the store row: the support banner comes from its definer function (0036).
        // A support session hears only of itself, never of another agent in the store (ACCESS.md §8).
        const own = caller.support ? ownBannerOf(caller.support) : null
        if (caller.role.side !== 'merchant') {
          const open = own ? null : await withScope(sql, caller.context, (tx) => selectOpenSupportSession(tx, ctx.now()))
          return { readOnly: readOnlyFor(caller.role.side, caller.store.status), status: null, trialEndsAt: null, trialPlan: null, pastDueSince: null, provisioning: null, support: own ?? (open ? bannerOf(open) : null), planNotice: null }
        }
        const { row, support } = await withScope(sql, caller.context, async (tx) => ({
          row: await selectStoreState(tx, caller.store.id),
          support: own ? null : await selectOpenStoreSupportSession(tx, ctx.now()),
        }))
        // Owners only (#1942): never a Manager, Staff or a partner's support agent.
        const owner = storeRoleHas(caller.role, 'billing') && !caller.support
        const planNotice = owner ? await withSystemScope(sql, (tx) => openPlanNotice(tx, caller.store.id)) : null
        const status = row?.status ?? caller.store.status
        const trialPlan = owner && status === 'trial' ? await withSystemScope(sql, (tx) => selectTrialPlan(tx, caller.store.id)) : null
        return {
          readOnly: readOnlyFor(caller.role.side, status),
          status,
          trialEndsAt: row?.trial_ends_at ? row.trial_ends_at.toISOString() : null,
          trialPlan,
          pastDueSince: row?.past_due_since ? row.past_due_since.toISOString() : null,
          provisioning: row?.job_state && row.job_step && row.job_state !== 'done' ? { state: row.job_state, step: row.job_step } : null,
          support: own ?? (support ? merchantBannerOf(support) : null),
          planNotice,
        }
      },
    }),
    // Staff in the store as one of its people, read every 15 seconds and on focus (ACCESS.md §8.1, §8.3).
    // Staff see their own bar instead; a supplier hears only of its own company's seats.
    staffSessionNotice: t.field({
      type: StaffNotice,
      nullable: true,
      extensions: { access: { api: 'store', scope: 'store-seller', permission: 'catalog.read', target: 'none' } },
      resolve: async (_, __, ctx) => {
        const caller = actingCaller(ctx)
        if (caller.staff || caller.support) return null
        const row = await withSystemScope(sqlOf(ctx), (tx) => selectOpenStoreImpersonation(tx, caller.store.id, caller.seller?.id ?? null, ctx.now()))
        if (!row) return null
        return { staffName: row.staff_name, actingAs: row.user_name, endsAt: row.expires_at }
      },
    }),
  }))

  builder.mutationFields((t) => ({
    // The chooser's answer (ACCESS.md §4): confirms the person holds it and records the switch;
    // the portal then names it in `X-Store` (and `X-Supplier`) on every request.
    switchStore: t.field({
      type: ChoiceType,
      args: { storeId: t.arg.id({ required: true }), supplierId: t.arg.id() },
      extensions: { access: { api: 'store', scope: 'session', permission: null, audit: 'person.switched_store', whileReadOnly: true, blockedFor: ['impersonation'] } },
      resolve: async (_, { storeId, supplierId }, ctx) => {
        const person = standingPerson(ctx.standing)
        if (!person) throw forbidden()
        const sql = sqlOf(ctx)
        // Null is a store not held: logged as a crossing in this transaction, refused once it commits.
        const switched = await withSystemScope(sql, async (tx): Promise<Choice | null> => {
          const memberships = /^[0-9a-f-]{36}$/i.test(String(storeId)) ? await selectMemberships(tx, person.id, person.partnerId, String(storeId)) : []
          if (memberships.length === 0) {
            await recordCrossing(tx, person, String(storeId), ctx.activity, ctx.facts, ctx.now())
            return null
          }
          const row = supplierId ? memberships.find((m) => m.seller_id === supplierId) : memberships.length === 1 ? memberships[0] : undefined
          if (!row && memberships.length > 1 && !supplierId) throw new GraphQLError('Choose which supplier you are acting for.', { extensions: { code: 'SUPPLIER_REQUIRED' } })
          const choice = row ? choiceOf({ membership_id: row.membership_id, store_id: row.store_id, store_name: row.store_name, role_key: row.role_key, seller_id: row.seller_id, seller_name: row.seller_name, access_level: row.access_level, created_at: new Date() }) : null
          if (!choice) throw forbidden()
          await ctx.activity.record(tx, {
            category: 'auth',
            action: 'person.switched_store',
            result: 'success',
            actorKind: 'person',
            actorId: person.id,
            actorLabel: null,
            partnerId: person.partnerId,
            storeId: choice.storeId,
            sellerId: choice.sellerId,
            target: { type: 'store', id: choice.storeId, label: choice.storeName },
            reason: null,
            api: 'store',
            visibility: 'self',
            ...ctx.facts,
          })
          return choice
        })
        if (!switched) throw forbidden()
        return switched
      },
    }),
  }))
}
