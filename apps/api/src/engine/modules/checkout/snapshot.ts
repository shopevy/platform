import type { SnapshotLine, SnapshotVersionRow } from '#db/scoped/orders'
import { snapshotOf, type CartView } from '#engine/modules/cart/index'

/** The cart's lines as the order keeps them; `heldAt` is each line's reserving warehouse, by cart line. Null when a line can't be bought. */
export const snapshotLinesOf = (cart: CartView, versions: ReadonlyMap<string, SnapshotVersionRow>, heldAt: ReadonlyMap<string, string | null>): SnapshotLine[] | null => {
  const lines: SnapshotLine[] = []
  for (const l of cart.lines) {
    const v = versions.get(l.versionId)
    if (!v || !l.item || !l.unitPrice || !l.lineTotal) return null
    const tax = cart.tax?.lines.find((t) => t.id === (l.lineId ?? l.versionId))
    lines.push({
      versionId: v.id,
      productId: v.product_id,
      sellerId: v.seller_id,
      name: l.item.product.name,
      versionName: l.item.versionLabel,
      sku: l.item.version.sku,
      hsCode: v.hs_code,
      taxClassId: l.item.taxClassId,
      taxRateBps: tax?.rateBps ?? null,
      quantity: l.quantity,
      unitAmount: l.unitPrice.amount,
      discountAmount: l.discount?.amount ?? 0n,
      taxAmount: tax?.amount ?? 0n,
      lineTotalAmount: l.lineTotal.amount - (l.discount?.amount ?? 0n),
      weightGrams: v.weight_grams,
      reservedWarehouseId: heldAt.get(l.lineId ?? v.id) ?? null,
      gift: l.gift,
      answers: l.answers.length > 0 ? snapshotOf(l.answers) : null,
      unitExtrasAmount: l.unitExtras,
      lineExtrasAmount: l.lineExtras,
    })
  }
  return lines
}
