import type postgres from 'postgres'
import type { ActivityEntry, ActivityLog } from '#auth/activity'
import type { CourierAccountKind, CourierProvider, FollowedParcel, TrackingEvent } from '#core/couriers'
import { withSystemScope } from '#db/scoped/index'
import { queueOrderUpdate } from '#db/scoped/orderUpdates'
import { fillTracking, lockTrackedShipment, setTrackingStatus, type TrackedShipmentRow } from '#db/scoped/tracking'

// Tracking sync (SAPI 12; FIRST-RELEASE §19): a courier's verified hook moves its booked parcel on. Each event applies
// only after the one it holds, so a hook sent twice, or one arriving late, changes nothing (AGENTS.md Reliability).

export const trackingAudit = { delivered: 'order.delivered', numbered: 'order.tracking_added' } as const

const providersOf: Record<CourierAccountKind, readonly CourierProvider[]> = { shiprocket: ['shiprocket'], shippingxpress: ['shippingxpress'], easypost: ['usps', 'ups', 'fedex'] }

export interface TrackingDeps {
  sql: postgres.Sql
  activity: ActivityLog
}

/** The store's entry, and on a supplier's parcel its own thin one too (LOGGING §3). */
const entriesOf = (action: string, partnerId: string, shipment: TrackedShipmentRow): ActivityEntry[] => {
  const entry: ActivityEntry = {
    category: 'system',
    action,
    result: 'success',
    actorKind: 'job',
    actorId: null,
    actorLabel: 'Courier tracking',
    partnerId,
    storeId: shipment.store_id,
    target: { type: 'order', id: shipment.order_id, label: shipment.number },
    reason: null,
    api: null,
    visibility: 'store',
    requestId: null,
    ip: null,
    userAgent: null,
  }
  return shipment.seller_id ? [entry, { ...entry, sellerId: shipment.seller_id }] : [entry]
}

/** What asking after sent orders found: a parcel's first tracking number, which the shopper then hears of, and its status. */
export const applyFollowed = async (deps: TrackingDeps, scope: { partnerId: string; storeId: string }, account: CourierAccountKind, found: readonly FollowedParcel[]): Promise<void> => {
  for (const { providerRef, trackingNumber, courierName } of found) {
    if (!trackingNumber) continue
    await withSystemScope(deps.sql, async (tx) => {
      const shipment = await lockTrackedShipment(tx, scope, providersOf[account], { providerRef, trackingNumber: null })
      if (!shipment || !(await fillTracking(tx, shipment.id, { trackingNumber, courierName }))) return
      await deps.activity.recordAll(tx, entriesOf(trackingAudit.numbered, scope.partnerId, shipment))
      if (!shipment.quiet) await queueOrderUpdate(tx, shipment.store_id, { event: 'shipped', orderId: shipment.order_id, fulfilmentId: shipment.id }, `shipped:${shipment.id}`)
    })
  }
  await applyTracking(deps, scope, account, found.flatMap((f) => (f.event ? [f.event] : [])))
}

/** Applies a store's courier events to that store's own parcels only; answers how many moved a parcel on. */
export const applyTracking = async ({ sql, activity }: TrackingDeps, { partnerId, storeId }: { partnerId: string; storeId: string }, account: CourierAccountKind, events: readonly TrackingEvent[]): Promise<number> => {
  let applied = 0
  for (const event of events) {
    const moved = await withSystemScope(sql, async (tx) => {
      const shipment = await lockTrackedShipment(tx, { partnerId, storeId }, providersOf[account], event)
      if (!shipment || (shipment.tracking_status_at && event.at <= shipment.tracking_status_at)) return false
      await setTrackingStatus(tx, shipment.id, event.status, event.at)
      if (event.status !== 'delivered' || shipment.delivered_at) return true
      await activity.recordAll(tx, entriesOf(trackingAudit.delivered, partnerId, shipment))
      // The shopper hears once, unless the store switched this courier's tracking emails off (SetOps Manage).
      if (shipment.tracking_emails && !shipment.quiet) await queueOrderUpdate(tx, shipment.store_id, { event: 'delivered', orderId: shipment.order_id, fulfilmentId: shipment.id }, `delivered:${shipment.id}`)
      return true
    })
    if (moved) applied += 1
  }
  return applied
}
