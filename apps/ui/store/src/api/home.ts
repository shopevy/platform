import { z } from 'zod'
import { query } from './client'
import { moneySchema } from './orders'

// Home (FIRST-RELEASE §5, PortalHome; apps/api/schema/store.graphql, src/apis/store/home.ts): what a seat may not see
// comes back null from the server, so the screen leaves it out rather than hiding it.

const homeSchema = z.object({
  timeZone: z.string(),
  hasOrders: z.boolean(),
  toShip: z.number().int(),
  partlyShipped: z.number().int(),
  oldestToShipAt: z.string().nullable(),
  paymentsToCollect: z.object({ count: z.number().int(), firstOrderId: z.string().nullable() }).nullable(),
  awaitingApproval: z.number().int().nullable(),
  lowStock: z.object({ count: z.number().int(), names: z.array(z.string()) }).nullable(),
  rejectedCouriers: z.array(z.string()).nullable(),
  ordersToday: z.number().int(),
  ordersYesterday: z.number().int(),
  sales: z.array(z.object({ yesterday: moneySchema, dayBefore: moneySchema, averageWeek: moneySchema.nullable() })).nullable(),
  returningCustomers: z.number().int().nullable(),
  latestOrders: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      placedAt: z.string(),
      state: z.string(),
      paymentState: z.string().nullable(),
      fulfilmentState: z.string().nullable(),
      customerName: z.string().nullable(),
      items: z.number().int(),
      total: moneySchema.nullable(),
      test: z.boolean().nullable(),
    }),
  ),
  setup: z
    .object({
      category: z.boolean().nullable(),
      products: z.boolean().nullable(),
      collections: z.boolean().nullable(),
      brand: z.boolean().nullable(),
      brandSkipped: z.boolean().nullable(),
    })
    .nullable(),
})
export type StoreHome = z.infer<typeof homeSchema>
export type HomeOrder = StoreHome['latestOrders'][number]

export const loadHome = async (): Promise<StoreHome | null> =>
  (
    await query(
      `{ home { timeZone hasOrders toShip partlyShipped oldestToShipAt paymentsToCollect { count firstOrderId } awaitingApproval lowStock { count names }
        rejectedCouriers ordersToday ordersYesterday sales { yesterday { amount currency } dayBefore { amount currency } averageWeek { amount currency } }
        returningCustomers latestOrders { id number placedAt state paymentState fulfilmentState customerName items total { amount currency } test }
        setup { category products collections brand brandSkipped } } }`,
      z.object({ home: homeSchema.nullable() }),
    )
  ).home

/** The Owner puts the logo off for later (FIRST-RELEASE §5): the logo step then counts as done. */
export const skipBrand = async (skipped: boolean): Promise<void> => {
  await query('mutation S($skipped: Boolean!) { skipSetupStep(step: brand, skipped: $skipped) }', z.object({ skipSetupStep: z.boolean().nullable() }), { skipped })
}

/** Whether the store has taken an order: the sample catalog is offered only before the first (CATALOG-DESIGN A4). */
export const loadHasOrders = async (): Promise<boolean> => (await query('{ home { hasOrders } }', z.object({ home: z.object({ hasOrders: z.boolean() }) }))).home.hasOrders
