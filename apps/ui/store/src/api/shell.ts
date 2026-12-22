import { identityChanged } from '@dripfunnel/shared/ui'
import { z } from 'zod'
import { rememberActing } from '../acting'
import { forgetDrafts } from '../drafts'
import { merchantRoles, supplierTiers, type NavBadgeSource, type Seat } from '../nav'
import { allPages, type PageOf } from './allPages'
import { query, queryPartial } from './client'

// The shell's reads (FIRST-RELEASE.md §3, §19; apps/api/schema/store.graphql): who is signed in and
// as what, their stores under this partner, and the acting store's state for the banners.

const named = z.object({ id: z.string(), name: z.string() })

const actingSchema = z.object({
  store: named,
  role: z.string(),
  tier: z.string().nullable(),
  seller: named.nullable(),
  plan: named.nullable(),
  permissions: z.array(z.string()),
})

const meSchema = z.object({ me: z.object({ id: z.string(), name: z.string(), email: z.string(), acting: actingSchema.nullable() }).nullable() })

export type Me = NonNullable<z.infer<typeof meSchema>['me']>
export type Acting = z.infer<typeof actingSchema>

/** The seat the menu follows; null for a role or tier this release doesn't know, which sees no menu. */
export const seatOf = (acting: Acting): Seat | null => {
  if (acting.seller) {
    const tier = supplierTiers.find((t) => t === acting.tier)
    if (!tier) return null
    return { side: 'supplier', tier, admin: acting.role === 'supplier-admin' }
  }
  const role = merchantRoles.find((r) => r === acting.role)
  return role ? { side: 'merchant', role } : null
}

const meFields = 'id name email acting { store { id name } role tier seller { id name } plan { id name } permissions }'

export const loadMe = async (): Promise<Me | null> => (await query(`{ me { ${meFields} } }`, meSchema)).me

const choiceSchema = z.object({ membershipId: z.string(), store: named, role: z.string(), tier: z.string().nullable(), seller: named.nullable() })
const choicesSchema = z.object({ myStores: z.object({ nodes: z.array(choiceSchema), pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }) }) })

export type StoreChoice = z.infer<typeof choiceSchema>

const choicesFields = 'nodes { membershipId store { id name } role tier seller { id name } } pageInfo { hasNextPage endCursor }'

const storesPage = async (after: string | null): Promise<PageOf<StoreChoice>> => {
  const { myStores }: z.infer<typeof choicesSchema> = await query(`query Mine($after: String) { myStores(first: 50, after: $after) { ${choicesFields} } }`, choicesSchema, { after })
  return myStores
}

/** Every store the person holds under this partner: the switcher and the chooser need the whole list. */
export const loadMyStores = (): Promise<StoreChoice[]> => allPages(storesPage)

/** The stores whose plan has no room for this person now (SAAS §6.2), by name; the chooser says so. */
export const loadMyPausedStores = async (): Promise<string[]> => (await query('{ myPausedStores }', z.object({ myPausedStores: z.array(z.string()) }))).myPausedStores

/** Every store from a first page already read (the shell's), the later pages fetched as `loadMyStores` does. */
export const storesFrom = (first: PageOf<StoreChoice>): Promise<StoreChoice[]> => allPages((after) => (after === null ? Promise.resolve(first) : storesPage(after)))

const stateSchema = z.object({
  storeState: z
    .object({
      readOnly: z.boolean(),
      status: z.string().nullable(),
      trialEndsAt: z.string().nullable(),
      // The plan paid for in the trial, starting when it ends (#1862); the Owner's only.
      trialPlan: z.string().nullish(),
      pastDueSince: z.string().nullable(),
      provisioning: z.object({ state: z.string(), step: z.string() }).nullable(),
      support: z
        .object({
          partnerName: z.string(),
          agentFirstName: z.string(),
          endsAt: z.string(),
          sessionId: z.string().nullable(),
          access: z.enum(['read', 'write']).nullable(),
          allowedBy: z.string().nullable(),
          writeRequest: z.object({ note: z.string(), state: z.enum(['pending', 'allowed', 'denied']) }).nullable(),
          extendable: z.boolean().nullable(),
        })
        .nullable(),
      // The partner's last plan change made now, for an Owner only (#1942): plan keys turned on or raised, and lowered.
      planNotice: z
        .object({
          plan: named,
          changedAt: z.string(),
          included: z.array(z.string()),
          lowered: z.array(z.string()),
          paused: z.object({ products: z.number().int(), staff: z.number().int(), suppliers: z.number().int(), riders: z.number().int() }),
        })
        .nullable(),
    })
    .nullable(),
})

export type StoreState = NonNullable<z.infer<typeof stateSchema>['storeState']>
export type PlanNotice = NonNullable<StoreState['planNotice']>

/** Hides the plan-change notice for every Owner of the store; false when it was already gone. */
export const dismissPlanNotice = async (): Promise<boolean> =>
  (await query('mutation { dismissPlanNotice }', z.object({ dismissPlanNotice: z.boolean().nullable() }))).dismissPlanNotice ?? false

const supportFields = 'partnerName agentFirstName endsAt sessionId access allowedBy writeRequest { note state } extendable'
const planNoticeFields = 'plan { id name } changedAt included lowered paused { products staff suppliers riders }'
const stateFields = `readOnly status trialEndsAt trialPlan pastDueSince provisioning { state step } support { ${supportFields} } planNotice { ${planNoticeFields} }`

const badgesSchema = z.object({ navBadges: z.object({ products: z.number().int().nullable(), toShip: z.number().int().nullable() }).nullable() })

/** The menu's counts (FIRST-RELEASE §3.1, §19): orders to ship and products to approve; none for a count left out or refused. */
export const badgesOf = (navBadges: z.infer<typeof badgesSchema>['navBadges']): Record<NavBadgeSource, number> => ({ ordersToShip: navBadges?.toShip ?? 0, productsToApprove: navBadges?.products ?? 0 })

const shellSchema = z.object({ me: meSchema.shape.me, myStores: choicesSchema.shape.myStores.nullable(), storeState: stateSchema.shape.storeState, navBadges: badgesSchema.shape.navBadges })

/** The shell's four reads in one request, so one session check (#1111); each field answers or is refused on its own. */
export const readShell = () =>
  queryPartial(`query Shell { me { ${meFields} } myStores(first: 50) { ${choicesFields} } storeState { ${stateFields} } navBadges { products toShip } }`, shellSchema)

const switchSchema = z.object({ switchStore: choiceSchema })

/** Confirms the person holds the store (and supplier) and records the switch (ACCESS.md §4). */
export const switchStore = async (storeId: string, supplierId: string | null): Promise<StoreChoice> =>
  (await query(`mutation Switch($storeId: ID!, $supplierId: ID) { switchStore(storeId: $storeId, supplierId: $supplierId) { membershipId store { id name } role tier seller { id name } } }`, switchSchema, { storeId, supplierId })).switchStore

/** Opens a store: remembered only once the server confirms the person holds it, so a refusal leaves the old one. */
export const openStore = async (choice: Pick<StoreChoice, 'store' | 'seller'>): Promise<StoreChoice> => {
  const confirmed = await switchStore(choice.store.id, choice.seller?.id ?? null)
  rememberActing({ storeId: confirmed.store.id, supplierId: confirmed.seller?.id ?? null })
  return confirmed
}

/**
 * Ends the one session on this device, in every store (FIRST-RELEASE §3.2): the acting store is
 * forgotten first, then a plain form post the browser follows, so the page that comes next is the
 * server's answer and never one drawn while the cookie still works (as the partner console does).
 */
export const signOut = (): void => {
  rememberActing(null)
  forgetDrafts()
  identityChanged()
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/api/auth/sign-out'
  document.body.append(form)
  form.submit()
}

/** The support banner alone, polled while a session is open so a request or an answer shows (ACCESS §8.3). */
export const loadSupportBanner = async (): Promise<StoreState['support']> =>
  (await query(`{ storeState { support { ${supportFields} } } }`, z.object({ storeState: z.object({ support: stateSchema.shape.storeState.unwrap().shape.support }).nullable() }))).storeState?.support ?? null
