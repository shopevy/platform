// @vitest-environment happy-dom
import { ApiError } from '@dripfunnel/shared/graphql'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Order, OrderLine, OrderPart } from '../../api/order'
import type { Acting } from '../../api/shell'
import { fill, messages } from '../../messages'
import { eventText, freeToReturn, leftInReturn, leftToShip, transactionIdOf } from './orderDetail'

// An order's page driven as each seat would (FIRST-RELEASE §6): what it shows, and what shipping, marking paid,
// cancelling, tracking, notes, returns and refunds send.

const words = messages.orders.detail
const cancelWords = messages.orders.cancel

const api = vi.hoisted(() => ({ loadOrder: vi.fn(), shipItems: vi.fn(), bookLabel: vi.fn(), requestPickup: vi.fn(), loadBookableCouriers: vi.fn(), addTracking: vi.fn(), markOrderPaid: vi.fn(), cancelOrder: vi.fn(), addOrderNote: vi.fn(), startReturn: vi.fn(), receiveReturn: vi.fn(), cancelReturn: vi.fn(), refund: vi.fn() }))
vi.mock('../../api/order', async (actual) => ({ ...(await actual<typeof import('../../api/order')>()), ...api }))
const listApi = vi.hoisted(() => ({ loadStoreTimeZone: vi.fn() }))
vi.mock('../../api/orders', async (actual) => ({ ...(await actual<typeof import('../../api/orders')>()), ...listApi }))
const stockApi = vi.hoisted(() => ({ loadShipFrom: vi.fn() }))
vi.mock('../../api/stock', async (actual) => ({ ...(await actual<typeof import('../../api/stock')>()), ...stockApi }))

const { OrderPage } = await import('./OrderPage')

const inr = (amount: string) => ({ amount, currency: 'INR' })
const line = (l: Partial<OrderLine> & Pick<OrderLine, 'id' | 'name'>): OrderLine => ({
  productId: 'p1',
  answers: null,
  versionName: null,
  sku: null,
  quantity: 1,
  unitPrice: inr('249900'),
  amount: inr('249900'),
  total: inr('249900'),
  fulfilledQuantity: 0,
  returnedQuantity: 0,
  refundedQuantity: 0,
  sentToStoreQuantity: 0,
  ...l,
})
const part = (p: Partial<OrderPart> & Pick<OrderPart, 'id' | 'lines'>): OrderPart => ({ supplierId: null, supplierName: null, shippingMode: 'store', state: 'to_ship', ...p })

const shirt = line({ id: 'l1', name: 'Mara Linen Shirt', versionName: 'M' })
const cushion = line({ id: 'l2', name: 'Cushion Cover', quantity: 2, total: inr('179800') })
const dupatta = line({ id: 'l3', name: 'Handloom Dupatta', total: inr('149900') })

const placed: Order = {
  id: 'o1',
  number: 'KT-1042',
  state: 'placed',
  placedAt: '2026-10-10T07:30:00.000Z',
  customerName: 'Ananya Rao',
  shippingAddress: { name: 'Ananya Rao', line1: '14 3rd Cross', line2: null, city: 'Bengaluru', region: 'KA', postalCode: '560038', country: 'IN', phone: null },
  parts: [part({ id: 'own', lines: [shirt, cushion] }), part({ id: 'nw', supplierId: 'v1', supplierName: 'Northwind Textiles', shippingMode: 'to-store', lines: [dupatta] })],
  history: [{ id: 'e1', action: 'order.placed', at: '2026-10-10T07:30:00.000Z', actorKind: 'shopper', actorName: null, note: null }],
  shipments: [],
  returns: [],
  refunds: [],
  paymentState: 'paid',
  fulfilmentState: 'unfulfilled',
  paymentMethod: 'razorpay',
  payments: [],
  test: false,
  customerId: 'c1',
  email: 'ananya@example.in',
  phone: '+91 98450 12345',
  marketName: 'India',
  taxInclusive: true,
  subtotal: inr('579600'),
  discount: null,
  shipping: inr('0'),
  tax: inr('62100'),
  duties: null,
  total: inr('579600'),
  refunded: null,
  shippingOption: 'flat',
  shippingMethodLabel: null,
  shopperNote: null,
  delivery: null,
  invoice: null,
}

const owner: Acting = { store: { id: 's1', name: 'Kesari Threads' }, role: 'owner', tier: null, seller: null, plan: null, permissions: ['orders.read', 'orders.write', 'orders.fulfil', 'orders.refund', 'orders.mark_paid', 'exports'] }
const staff: Acting = { ...owner, role: 'staff', permissions: ['orders.read', 'orders.write', 'orders.fulfil', 'exports'] }
const supplier: Acting = { ...owner, role: 'supplier-member', tier: 'vendor-orders-fulfil', seller: { id: 'v1', name: 'Northwind Textiles' }, permissions: ['orders.read', 'orders.fulfil', 'orders.refund', 'exports.orders'] }

const show = async (acting: Acting, order: Order | null, readOnly = false) => {
  api.loadOrder.mockResolvedValue(order)
  const root = createRootRoute({ component: Outlet })
  const app = createRoute({ getParentRoute: () => root, id: '_app', loader: () => ({ acting, state: { readOnly } }), component: Outlet })
  const list = createRoute({ getParentRoute: () => app, path: '/orders', component: () => null })
  const page = createRoute({ getParentRoute: () => app, path: '/orders/$orderId', component: OrderPage })
  const router = createRouter({ routeTree: root.addChildren([app.addChildren([list, page])]), history: createMemoryHistory({ initialEntries: ['/orders/o1'] }) })
  await act(async () => {
    render(<RouterProvider router={router} />)
  })
  await settle()
  return router
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const button = (name: string | RegExp) => screen.getByRole('button', { name })

beforeEach(() => {
  listApi.loadStoreTimeZone.mockResolvedValue('Asia/Kolkata')
  stockApi.loadShipFrom.mockResolvedValue([
    { id: 'w2', name: 'Pop-up', isDefault: false },
    { id: 'w1', name: 'Main location', isDefault: true },
  ])
  for (const write of [api.shipItems, api.addTracking, api.markOrderPaid, api.cancelOrder, api.addOrderNote, api.receiveReturn, api.cancelReturn]) write.mockResolvedValue(undefined)
  api.startReturn.mockResolvedValue('r9')
  api.bookLabel.mockResolvedValue(undefined)
  api.requestPickup.mockResolvedValue(undefined)
  api.loadBookableCouriers.mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('what an order page works out', () => {
  it('counts what the caller can send now: the store its own lines and handed-over ones; a supplier its own by its mode', () => {
    const toStore = part({ id: 'nw', shippingMode: 'to-store', lines: [] })
    const toShopper = part({ id: 'nw', shippingMode: 'to-shopper', lines: [] })
    const own = part({ id: 'own', lines: [] })
    expect(leftToShip(line({ id: 'a', name: 'a', quantity: 3, fulfilledQuantity: 1 }), own, false)).toBe(2)
    expect(leftToShip(line({ id: 'a', name: 'a', quantity: 3, sentToStoreQuantity: 2, fulfilledQuantity: 1 }), toStore, false)).toBe(1)
    expect(leftToShip(line({ id: 'a', name: 'a', quantity: 3 }), toShopper, false)).toBe(0)
    expect(leftToShip(line({ id: 'a', name: 'a', quantity: 3, sentToStoreQuantity: 1 }), toStore, true)).toBe(2)
    expect(leftToShip(line({ id: 'a', name: 'a', quantity: 3, fulfilledQuantity: 3 }), toShopper, true)).toBe(0)
  })

  it('adds the provider’s transaction id to a paid line, only when one captured payment has it', () => {
    const paid = { id: '1', action: 'order.paid', at: '', actorKind: 'provider', actorName: 'Razorpay', note: null }
    expect(eventText(paid, 'pay_Qm4xT8vKz2LrBn')).toBe('Paid · Razorpay · pay_Qm4xT8vKz2LrBn')
    expect(eventText(paid)).toBe('Paid · Razorpay')
    expect(eventText({ ...paid, action: 'order.placed' }, 'pay_Qm4xT8vKz2LrBn')).toBe('Order placed · Razorpay')
    expect(transactionIdOf({ payments: [{ state: 'captured', transactionId: 'pay_1' }, { state: 'pending', transactionId: null }] })).toBe('pay_1')
    expect(transactionIdOf({ payments: [{ state: 'captured', transactionId: 'pay_1' }, { state: 'captured', transactionId: 'pay_2' }] })).toBeNull()
    expect(transactionIdOf({ payments: [{ state: 'captured', transactionId: null }] })).toBeNull()
  })

  it('words the history: a note as written, a cancellation’s reason, and who did it', () => {
    expect(eventText({ id: '1', action: 'order.note_added', at: '', actorKind: 'person', actorName: 'Farhan Ali', note: 'Gift wrap' })).toBe('Note · Gift wrap · Farhan Ali')
    expect(eventText({ id: '1', action: 'order.cancelled', at: '', actorKind: 'system', actorName: 'Unpaid transfer', note: 'unpaid_transfer' })).toBe('Cancelled · Transfer not paid in time · Unpaid transfer')
    // An agent's name is its own claim: said to be an agent's, even one named like the team.
    expect(eventText({ id: '1', action: 'order.placed', at: '', actorKind: 'agent', actorName: 'Farhan Ali', note: null })).toBe('Order placed · AI agent “Farhan Ali”')
    expect(eventText({ id: '1', action: 'something.new', at: '', actorKind: 'system', actorName: null, note: 'x' })).toBe(messages.orders.history.actions.other)
  })
})

describe('an order’s page', () => {
  it('shows the transaction id under Payment and in the history, copies it, and shows nothing for an order without one', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => (copied.push(text), Promise.resolve()) } })
    const history = [{ id: 'e2', action: 'order.paid', at: '2026-10-28T09:00:00Z', actorKind: 'provider', actorName: 'Razorpay', note: null }]
    await show(owner, { ...placed, history, payments: [{ state: 'captured', transactionId: 'pay_Qm4xT8vKz2LrBn' }] })
    const totals = screen.getByRole('region', { name: words.totals.title })
    expect(within(totals).getByText(words.totals.transactionId)).toBeTruthy()
    expect(within(totals).getByText('pay_Qm4xT8vKz2LrBn')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: words.history.title })).getByText(/Paid · Razorpay · pay_Qm4xT8vKz2LrBn/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(totals).getByRole('button', { name: words.totals.copy }))
    })
    expect(copied).toEqual(['pay_Qm4xT8vKz2LrBn'])
    expect(within(totals).getByRole('button', { name: words.totals.copied })).toBeTruthy()
    cleanup()
    await show(owner, { ...placed, history })
    expect(screen.queryByText(words.totals.transactionId)).toBeNull()
    expect(within(screen.getByRole('region', { name: words.history.title })).getByText('Paid · Razorpay')).toBeTruthy()
  })

  it('opens the invoice in a new tab from a button with its number, never showing the link, and shows none without one', async () => {
    const url = 'https://trends.my-shop.dev/shop-api/invoices/o1.1798000000.c2lnbmF0dXJl'
    await show(owner, { ...placed, invoice: { number: '2026-27/0012', url } })
    const link = screen.getByRole('link', { name: fill(words.actions.invoiceOpens, { number: '2026-27/0012' }) })
    expect(link.textContent).toBe('Invoice 2026-27/0012')
    expect(link.getAttribute('href')).toBe(url)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(screen.queryByText(url)).toBeNull()
    cleanup()
    await show(owner, { ...placed, test: true })
    expect(screen.queryByRole('link', { name: /^Invoice/ })).toBeNull()
  })

  it('shows the lines by who packs them, the payment, the customer and the history', async () => {
    await show(owner, placed)
    expect(screen.getByRole('heading', { level: 1, name: 'KT-1042' })).toBeTruthy()
    expect(screen.getByText(words.pay.paid)).toBeTruthy()
    const own = screen.getByRole('region', { name: words.groups.mine })
    expect(within(own).getByText('Mara Linen Shirt · M')).toBeTruthy()
    expect(within(own).getByText('3 to ship')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Northwind Textiles packs these' })).toBeTruthy()
    const totals = screen.getByRole('region', { name: words.totals.title })
    expect(within(totals).getByText('Total (Inclusive of ₹621.00 tax)')).toBeTruthy()
    expect(within(totals).queryByText('Includes tax')).toBeNull()
    expect(within(totals).queryByText(words.totals.tax)).toBeNull()
    expect(within(totals).getByText(words.totals.free)).toBeTruthy()
    expect(within(totals).getByText('Razorpay')).toBeTruthy()
    const customer = screen.getByRole('region', { name: words.customer.title })
    expect(within(customer).getByText('14 3rd Cross, Bengaluru, KA 560038, IN')).toBeTruthy()
    expect(within(customer).getByText('Market: India')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: words.history.title })).getByText('Order placed')).toBeTruthy()
    expect(api.loadOrder).toHaveBeenCalledWith('o1')
  })

  it('keeps a Tax row above a plain Total when the tax is added, and shows neither when there is none', async () => {
    await show(owner, { ...placed, taxInclusive: false })
    const totals = within(screen.getByRole('region', { name: words.totals.title }))
    expect(totals.getByText(words.totals.tax)).toBeTruthy()
    expect(totals.getByText(words.totals.total)).toBeTruthy()
    expect(totals.queryByText(/Inclusive of/)).toBeNull()
    cleanup()
    await show(owner, { ...placed, tax: null })
    const untaxed = within(screen.getByRole('region', { name: words.totals.title }))
    expect(untaxed.queryByText(words.totals.tax)).toBeNull()
    expect(untaxed.queryByText(/Inclusive of/)).toBeNull()
    expect(untaxed.getByText(words.totals.total)).toBeTruthy()
  })

  it('ships the picked items from the chosen location with the courier and tracking, and says the shopper is told', async () => {
    await show(owner, placed)
    fireEvent.click(button(words.actions.ship))
    await settle()
    expect(screen.getByRole('heading', { name: 'Ship 3 items' })).toBeTruthy()
    // The supplier's line isn't the store's to send until it's handed over.
    expect(screen.queryByRole('button', { name: 'More of Handloom Dupatta' })).toBeNull()
    fireEvent.click(button('Fewer of Cushion Cover'))
    expect(screen.getByRole('heading', { name: 'Ship 2 items' })).toBeTruthy()
    const form = within(screen.getByRole('region', { name: 'Ship 2 items' }))
    expect((form.getByRole('combobox', { name: words.ship.location }) as HTMLSelectElement).value).toBe('w1')
    fireEvent.change(form.getByRole('textbox', { name: words.ship.courier }), { target: { value: 'Delhivery' } })
    fireEvent.change(form.getByRole('textbox', { name: new RegExp(words.ship.tracking) }), { target: { value: '1490 2210' } })
    fireEvent.change(form.getByRole('textbox', { name: new RegExp(words.ship.link) }), { target: { value: 'track.example/1490' } })
    fireEvent.click(form.getByRole('button', { name: words.ship.confirm }))
    expect(form.getByRole('alert').textContent).toBe(words.ship.linkInvalid)
    expect(api.shipItems).not.toHaveBeenCalled()
    fireEvent.change(form.getByRole('textbox', { name: new RegExp(words.ship.link) }), { target: { value: 'https://track.example/1490' } })
    fireEvent.click(form.getByRole('button', { name: words.ship.confirm }))
    await settle()
    expect(api.shipItems).toHaveBeenCalledWith({
      orderId: 'o1',
      warehouseId: 'w1',
      lines: [
        { lineId: 'l1', quantity: 1 },
        { lineId: 'l2', quantity: 1 },
      ],
      courierName: 'Delhivery',
      trackingNumber: '1490 2210',
      trackingUrl: 'https://track.example/1490',
    })
    expect(screen.getByText('2 items shipped — Ananya gets an email')).toBeTruthy()
    expect(api.loadOrder).toHaveBeenCalledTimes(2)
  })

  it('books a label with the connected courier by default, and offers the tracking by hand instead', async () => {
    api.loadBookableCouriers.mockResolvedValue([{ provider: 'shiprocket', pickupMode: 'scheduled' }])
    await show(owner, placed)
    fireEvent.click(button(words.actions.ship))
    await settle()
    const form = within(screen.getByRole('region', { name: 'Ship 3 items' }))
    expect((form.getByRole('radio', { name: 'Book Shiprocket' }) as HTMLInputElement).checked).toBe(true)
    expect(form.queryByRole('textbox', { name: words.ship.courier })).toBeNull()
    expect(form.getByText(/Shiprocket collects it on its next pickup/)).toBeTruthy()
    fireEvent.click(form.getByRole('radio', { name: words.ship.own }))
    expect(form.getByRole('textbox', { name: words.ship.courier })).toBeTruthy()
    fireEvent.click(form.getByRole('radio', { name: 'Book Shiprocket' }))
    fireEvent.click(form.getByRole('button', { name: words.ship.confirmBook }))
    await settle()
    expect(api.bookLabel).toHaveBeenCalledWith({ orderId: 'o1', warehouseId: 'w1', lines: [{ lineId: 'l1', quantity: 1 }, { lineId: 'l2', quantity: 2 }], courier: 'shiprocket' })
    expect(api.shipItems).not.toHaveBeenCalled()
    expect(screen.getByText('3 items shipped — Shiprocket label booked')).toBeTruthy()
  })

  it('sends an order to Shipping Xpress, saying the courier is picked there', async () => {
    api.loadBookableCouriers.mockResolvedValue([{ provider: 'shippingxpress', pickupMode: 'scheduled' }])
    await show(owner, placed)
    fireEvent.click(button(words.actions.ship))
    await settle()
    const form = within(screen.getByRole('region', { name: 'Ship 3 items' }))
    expect((form.getByRole('radio', { name: 'Send to Shipping Xpress' }) as HTMLInputElement).checked).toBe(true)
    expect(form.getByText(/where you pick the courier and print the label/)).toBeTruthy()
    fireEvent.click(form.getByRole('button', { name: 'Send to Shipping Xpress' }))
    await settle()
    expect(api.bookLabel).toHaveBeenCalledWith(expect.objectContaining({ courier: 'shippingxpress' }))
    expect(screen.getByText('3 items sent to Shipping Xpress. Pick their courier there.')).toBeTruthy()
  })

  it('waits for the tracking number of an order sent to its courier, with no label, pickup or tracking by hand', async () => {
    const sent = { id: 'f1', kind: 'booked', supplierId: null, warehouseName: 'Main location', courier: 'shippingxpress', courierName: 'Shipping Xpress', trackingNumber: null, trackingUrl: null, shippedAt: '2026-10-10T08:00:00.000Z', labelDocumentId: null, pickupRequestedAt: null, pickupDate: null, lines: [{ lineId: 'l1', quantity: 1 }] }
    await show(owner, { ...placed, shipments: [sent] })
    const shipments = within(screen.getByRole('region', { name: words.shipments.title }))
    expect(shipments.getByText(words.shipments.awaitingTracking)).toBeTruthy()
    expect(shipments.queryAllByRole('button')).toEqual([])
  })

  it('names Shipping Xpress only on its own shipments, keeping the pickup of another whose label is missing', async () => {
    const booked = { id: 'f1', kind: 'booked', supplierId: null, warehouseName: 'Main location', courier: 'shiprocket', courierName: 'Shiprocket', trackingNumber: null, trackingUrl: null, shippedAt: '2026-10-10T08:00:00.000Z', labelDocumentId: null, pickupRequestedAt: null, pickupDate: null, lines: [{ lineId: 'l1', quantity: 1 }] }
    await show(owner, { ...placed, shipments: [booked] })
    const shipments = within(screen.getByRole('region', { name: words.shipments.title }))
    expect(shipments.getByText(words.shipments.noTracking)).toBeTruthy()
    expect(shipments.queryByText(words.shipments.awaitingTracking)).toBeNull()
    expect(shipments.getByRole('button', { name: words.shipments.requestPickup })).toBeTruthy()
  })

  it('says why a cash-on-delivery parcel can’t be booked in part', async () => {
    api.loadBookableCouriers.mockResolvedValue([{ provider: 'shiprocket', pickupMode: 'on_request' }])
    api.bookLabel.mockRejectedValue(new ApiError('COD_SPLIT', 'no'))
    await show(owner, placed)
    fireEvent.click(button(words.actions.ship))
    await settle()
    fireEvent.click(button(words.ship.confirmBook))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(words.refused.COD_SPLIT)
  })

  it('asks the courier to collect a booked label once, and shows the day it comes', async () => {
    const booked = { id: 'f1', kind: 'booked', supplierId: null, warehouseName: 'Main location', courier: 'shiprocket', courierName: 'Delhivery Surface', trackingNumber: 'AWB1', trackingUrl: 'https://shiprocket.co/tracking/AWB1', shippedAt: '2026-10-10T08:00:00.000Z', labelDocumentId: 'd1', pickupRequestedAt: null, pickupDate: null, lines: [{ lineId: 'l1', quantity: 1 }] }
    await show(owner, { ...placed, shipments: [booked, { ...booked, id: 'f2', pickupRequestedAt: '2026-10-10T09:00:00.000Z', pickupDate: '2026-10-11' }] })
    const shipments = within(screen.getByRole('region', { name: words.shipments.title }))
    expect(shipments.getAllByRole('button', { name: words.shipments.label })).toHaveLength(2)
    expect(shipments.getByText(/Pickup on Oct 11, 2026/)).toBeTruthy()
    fireEvent.click(shipments.getByRole('button', { name: words.shipments.requestPickup }))
    await settle()
    expect(api.requestPickup).toHaveBeenCalledWith('f1')
    expect(screen.getByText(words.shipments.pickupDone)).toBeTruthy()
  })

  it('keeps the form and says why when the API refuses the shipment', async () => {
    api.shipItems.mockRejectedValue(new ApiError('NOT_ENOUGH_STOCK', 'no'))
    await show(owner, placed)
    fireEvent.click(button(words.actions.ship))
    await settle()
    fireEvent.click(button(words.ship.confirm))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(words.refused.NOT_ENOUGH_STOCK)
    expect(screen.getByRole('heading', { name: 'Ship 3 items' })).toBeTruthy()
  })

  it('hands a pickup order over with no courier or tracking', async () => {
    await show(owner, { ...placed, shippingOption: 'pickup', parts: [part({ id: 'own', lines: [shirt] })] })
    fireEvent.click(button(words.actions.ship))
    await settle()
    expect(screen.queryByRole('textbox', { name: words.ship.courier })).toBeNull()
    expect(screen.getByText(words.customer.pickup)).toBeTruthy()
    fireEvent.click(button(words.ship.confirmPickup))
    await settle()
    expect(api.shipItems).toHaveBeenCalledWith(expect.objectContaining({ courierName: null, trackingNumber: null, trackingUrl: null, lines: [{ lineId: 'l1', quantity: 1 }] }))
    expect(screen.getByText('1 item handed over')).toBeTruthy()
  })

  it('lets a to-store supplier send its own items to the store, and shows it no shopper or money', async () => {
    const own: Order = { ...placed, customerName: null, shippingAddress: null, email: null, phone: null, total: null, subtotal: null, tax: null, shipping: null, paymentState: null, paymentMethod: null, parts: [part({ id: 'nw', supplierId: 'v1', supplierName: 'Northwind Textiles', shippingMode: 'to-store', lines: [dupatta] })], history: [] }
    await show(supplier, own)
    expect(screen.getByText(words.supplierNote)).toBeTruthy()
    expect(screen.getByRole('region', { name: words.sendTo.title })).toBeTruthy()
    expect(screen.queryByRole('region', { name: words.totals.title })).toBeNull()
    expect(screen.queryByRole('button', { name: words.actions.cancel })).toBeNull()
    expect(screen.queryByRole('button', { name: words.note.add })).toBeNull()
    fireEvent.click(button(words.actions.ship))
    await settle()
    expect(stockApi.loadShipFrom).toHaveBeenCalledWith(true)
    expect(screen.getByRole('heading', { name: 'Send 1 item to the store' })).toBeTruthy()
    fireEvent.click(button(words.ship.confirmToStore))
    await settle()
    expect(screen.getByText('1 item marked as sent to Kesari Threads')).toBeTruthy()
  })

  it('marks a cash-on-delivery order paid once the owner confirms the money arrived', async () => {
    await show(owner, { ...placed, paymentState: 'pending', paymentMethod: 'cod' })
    expect(screen.getByText(words.pay.pending)).toBeTruthy()
    fireEvent.click(button(words.actions.markPaid))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Only once the ₹5,796.00 has actually reached you (Cash on delivery).')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: words.markPaid.confirm }))
    await settle()
    expect(api.markOrderPaid).toHaveBeenCalledWith('o1')
    expect(screen.getByText('KT-1042 marked as paid')).toBeTruthy()
  })

  it('shows staff Mark as paid disabled with who can, and never a card order’s', async () => {
    await show(staff, { ...placed, paymentState: 'pending', paymentMethod: 'cod' })
    expect((button(words.actions.markPaid) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(words.staffOnly)).toBeTruthy()
    // Staff read the order's money (ACCESS §5.1), so the Payment card is theirs too.
    expect(within(screen.getByRole('region', { name: words.totals.title })).getByText('Cash on delivery')).toBeTruthy()
    cleanup()
    await show(owner, { ...placed, paymentState: 'pending', paymentMethod: 'stripe' })
    expect(screen.queryByRole('button', { name: words.actions.markPaid })).toBeNull()
  })

  it('gives a supplier no Cancel and no team note, even for a to-shopper part', async () => {
    const own: Order = { ...placed, total: null, subtotal: null, tax: null, shipping: null, paymentState: null, paymentMethod: null, email: null, phone: null, parts: [part({ id: 'nw', supplierId: 'v1', supplierName: 'Northwind Textiles', shippingMode: 'to-shopper', lines: [dupatta] })] }
    await show(supplier, own)
    expect(screen.getByText(words.supplierNoteShopper)).toBeTruthy()
    expect(screen.queryByRole('button', { name: words.actions.cancel })).toBeNull()
    expect(screen.queryByRole('button', { name: words.note.add })).toBeNull()
    expect(screen.queryByRole('button', { name: words.actions.markPaid })).toBeNull()
    expect(within(screen.getByRole('region', { name: words.customer.title })).queryByText('ananya@example.in')).toBeNull()
  })

  it('refuses a tracking link without its number, or one that isn’t https, before sending anything', async () => {
    await show(owner, placed)
    fireEvent.click(button(words.actions.ship))
    await settle()
    const form = within(screen.getByRole('region', { name: 'Ship 3 items' }))
    fireEvent.change(form.getByRole('textbox', { name: new RegExp(words.ship.link) }), { target: { value: 'https://track.example/1' } })
    fireEvent.click(form.getByRole('button', { name: words.ship.confirm }))
    expect(form.getByRole('alert').textContent).toBe(words.ship.linkNeedsNumber)
    fireEvent.change(form.getByRole('textbox', { name: new RegExp(words.ship.tracking) }), { target: { value: 'DL1' } })
    fireEvent.change(form.getByRole('textbox', { name: new RegExp(words.ship.link) }), { target: { value: 'http://track.example/1' } })
    fireEvent.click(form.getByRole('button', { name: words.ship.confirm }))
    expect(form.getByRole('alert').textContent).toBe(words.ship.linkInvalid)
    expect(api.shipItems).not.toHaveBeenCalled()
  })

  it('keeps each refusal in its own form, and clears a dialog’s when it opens again', async () => {
    api.shipItems.mockRejectedValue(new ApiError('NOT_YOURS', 'no'))
    api.cancelOrder.mockRejectedValue(new ApiError('NOT_CANCELLABLE', 'no'))
    await show(owner, { ...placed, shipments: [{ id: 'f1', kind: 'manual', supplierId: null, warehouseName: 'Main location', courier: null, courierName: null, trackingNumber: null, trackingUrl: null, shippedAt: '2026-10-10T08:00:00.000Z', labelDocumentId: null, pickupRequestedAt: null, pickupDate: null, lines: [{ lineId: 'l1', quantity: 1 }] }] })
    fireEvent.click(button(words.actions.ship))
    await settle()
    fireEvent.click(button(words.ship.confirm))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(words.refused.NOT_YOURS)
    fireEvent.click(within(screen.getByRole('region', { name: 'Ship 3 items' })).getByRole('button', { name: words.ship.cancel }))
    fireEvent.click(button(words.shipments.add))
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(button(words.actions.ship))
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(button(words.actions.cancel))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.orders.cancel.confirm }))
    await settle()
    expect(within(screen.getByRole('dialog')).getByText(words.refused.NOT_CANCELLABLE)).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.orders.cancel.keep }))
    fireEvent.click(button(words.note.add))
    expect(within(screen.getByRole('dialog')).queryByText(words.refused.NOT_CANCELLABLE)).toBeNull()
  })

  it('cancels an unshipped order with a reason, saying the shopper gets their money back', async () => {
    await show(owner, placed)
    fireEvent.click(button(words.actions.cancel))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Ananya Rao gets ₹5,796.00 back through Razorpay. The items go back in stock.')).toBeTruthy()
    fireEvent.change(dialog.getByRole('combobox', { name: cancelWords.reason }), { target: { value: 'shopper' } })
    fireEvent.click(dialog.getByRole('button', { name: cancelWords.confirm }))
    await settle()
    expect(api.cancelOrder).toHaveBeenCalledWith('o1', 'shopper')
    expect(screen.getByText('KT-1042 cancelled')).toBeTruthy()
  })

  it('keeps the cancel dialog open with the API’s reason when something has already left', async () => {
    api.cancelOrder.mockRejectedValue(new ApiError('NOT_CANCELLABLE', 'no'))
    await show(owner, placed)
    fireEvent.click(button(words.actions.cancel))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: cancelWords.confirm }))
    await settle()
    expect(within(screen.getByRole('dialog')).getByText(words.refused.NOT_CANCELLABLE)).toBeTruthy()
  })

  it('never records a cancel reason nobody picked', async () => {
    await show(owner, placed)
    fireEvent.click(button(words.actions.cancel))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByRole('combobox', { name: cancelWords.reason }), { target: { value: 'nope' } })
    fireEvent.click(dialog.getByRole('button', { name: cancelWords.confirm }))
    await settle()
    expect(api.cancelOrder).not.toHaveBeenCalled()
  })

  it('offers no cancel once anything has shipped', async () => {
    await show(owner, { ...placed, fulfilmentState: 'partly_fulfilled', parts: [part({ id: 'own', lines: [{ ...shirt, fulfilledQuantity: 1 }, cushion] })] })
    expect(screen.queryByRole('button', { name: words.actions.cancel })).toBeNull()
    expect(button(words.actions.ship)).toBeTruthy()
  })

  it('links tracking only when it is https, whatever a shipment carries', async () => {
    const shipment = (id: string, trackingUrl: string) => ({ id, kind: 'manual', supplierId: 'v1', warehouseName: 'Northwind', courier: null, courierName: 'Delhivery', trackingNumber: `DL-${id}`, trackingUrl, shippedAt: '2026-10-10T08:00:00.000Z', labelDocumentId: null, pickupRequestedAt: null, pickupDate: null, lines: [{ lineId: 'l3', quantity: 1 }] })
    await show(owner, { ...placed, shipments: [shipment('a', 'javascript:alert(1)'), shipment('b', 'http://track.example/b'), shipment('c', 'https://track.example/c')] })
    const links = within(screen.getByRole('region', { name: words.shipments.title })).getAllByRole('link', { name: words.shipments.track })
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['https://track.example/c'])
  })

  it('adds tracking to a shipment sent without it', async () => {
    await show(owner, { ...placed, shipments: [{ id: 'f1', kind: 'manual', supplierId: null, warehouseName: 'Main location', courier: null, courierName: 'Delhivery', trackingNumber: null, trackingUrl: null, shippedAt: '2026-10-10T08:00:00.000Z', labelDocumentId: null, pickupRequestedAt: null, pickupDate: null, lines: [{ lineId: 'l1', quantity: 1 }] }] })
    const shipments = within(screen.getByRole('region', { name: words.shipments.title }))
    expect(shipments.getByText('1× Mara Linen Shirt · M')).toBeTruthy()
    fireEvent.click(shipments.getByRole('button', { name: words.shipments.add }))
    fireEvent.click(shipments.getByRole('button', { name: words.shipments.save }))
    expect(shipments.getByRole('alert').textContent).toBe(words.shipments.numberMissing)
    fireEvent.change(shipments.getByRole('textbox', { name: words.ship.tracking }), { target: { value: 'DL123' } })
    fireEvent.change(shipments.getByRole('textbox', { name: new RegExp(words.ship.link) }), { target: { value: 'http://track.example/DL123' } })
    fireEvent.click(shipments.getByRole('button', { name: words.shipments.save }))
    expect(shipments.getByRole('alert').textContent).toBe(words.ship.linkInvalid)
    fireEvent.change(shipments.getByRole('textbox', { name: new RegExp(words.ship.link) }), { target: { value: '' } })
    fireEvent.click(shipments.getByRole('button', { name: words.shipments.save }))
    await settle()
    expect(api.addTracking).toHaveBeenCalledWith('f1', 'Delhivery', 'DL123', null)
    expect(screen.getByText(words.shipments.added)).toBeTruthy()
  })

  it('names the order in the note window’s title', async () => {
    await show(owner, placed)
    fireEvent.click(button(words.note.add))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('heading', { name: 'Add a note to order KT-1042' })).toBeTruthy()
    expect(dialog.queryByText('Order KT-1042')).toBeNull()
    expect(dialog.getByText(words.note.body).closest('.df-dialog-body--spaced')).not.toBeNull()
  })

  it('adds a team note to the history', async () => {
    await show(owner, placed)
    fireEvent.click(button(words.note.add))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByRole('textbox', { name: words.note.label }), { target: { value: '  Gift wrap  ' } })
    fireEvent.click(dialog.getByRole('button', { name: words.note.confirm }))
    await settle()
    expect(api.addOrderNote).toHaveBeenCalledWith('o1', 'Gift wrap')
  })

  it('leaves every change disabled on a read-only store, saying why', async () => {
    await show(owner, placed, true)
    expect(screen.getByText(words.readOnly)).toBeTruthy()
    expect((button(words.actions.ship) as HTMLButtonElement).disabled).toBe(true)
    expect((button(words.actions.cancel) as HTMLButtonElement).disabled).toBe(true)
    expect((button(words.note.add) as HTMLButtonElement).disabled).toBe(true)
  })

  it('says it can’t find an order that isn’t there, and shows the error state when it fails to load', async () => {
    await show(owner, null)
    expect(screen.getByRole('heading', { name: words.notFound.title })).toBeTruthy()
    cleanup()
    api.loadOrder.mockRejectedValue(new Error('offline'))
    const root = createRootRoute({ component: Outlet })
    const app = createRoute({ getParentRoute: () => root, id: '_app', loader: () => ({ acting: owner, state: { readOnly: false } }), component: Outlet })
    const page = createRoute({ getParentRoute: () => app, path: '/orders/$orderId', component: OrderPage })
    const list = createRoute({ getParentRoute: () => app, path: '/orders', component: () => null })
    const router = createRouter({ routeTree: root.addChildren([app.addChildren([list, page])]), history: createMemoryHistory({ initialEntries: ['/orders/o1'] }) })
    await act(async () => {
      render(<RouterProvider router={router} />)
    })
    await settle()
    expect(screen.getByRole('heading', { name: words.error.title })).toBeTruthy()
  })
})

const refundWords = words.refund
const returnWords = words.returns

const shipped: Order = {
  ...placed,
  fulfilmentState: 'fulfilled',
  parts: [
    part({ id: 'own', state: 'shipped', lines: [{ ...shirt, fulfilledQuantity: 1 }, { ...cushion, fulfilledQuantity: 2 }] }),
    part({ id: 'nw', supplierId: 'v1', supplierName: 'Northwind Textiles', shippingMode: 'to-shopper', state: 'shipped', lines: [{ ...dupatta, fulfilledQuantity: 1 }] }),
  ],
}

const withReturns: Order = {
  ...shipped,
  parts: [part({ id: 'own', state: 'shipped', lines: [{ ...shirt, fulfilledQuantity: 1, returnedQuantity: 1 }, { ...cushion, fulfilledQuantity: 2, returnedQuantity: 1 }] }), shipped.parts[1] ?? part({ id: 'x', lines: [] })],
  returns: [
    { id: 'r2', number: 'R-2', state: 'requested', reason: 'damaged', startedAt: '2026-10-10T09:00:00.000Z', lines: [{ lineId: 'l2', quantity: 1 }] },
    { id: 'r1', number: 'R-1', state: 'received', reason: 'doesnt_fit', startedAt: '2026-10-10T08:30:00.000Z', lines: [{ lineId: 'l1', quantity: 1 }] },
  ],
}

describe('returns and refunds', () => {
  it('counts what can still go back: shipped, not in a return, not refunded outside one; and what a return still owes', () => {
    const line = { ...cushion, fulfilledQuantity: 2, returnedQuantity: 1 }
    const order: Order = { ...withReturns, refunds: [{ id: 'f1', supplierId: null, returnId: null, amount: inr('89900'), lines: [{ lineId: 'l2', quantity: 1 }] }] }
    expect(freeToReturn(order, line)).toBe(0)
    expect(freeToReturn(withReturns, line)).toBe(1)
    const received = withReturns.returns[1]
    if (!received) throw new Error('fixture')
    expect(leftInReturn(withReturns, received, 'l1')).toBe(1)
    expect(leftInReturn({ ...withReturns, refunds: [{ id: 'f2', supplierId: null, returnId: 'r1', amount: inr('249900'), lines: [{ lineId: 'l1', quantity: 1 }] }] }, received, 'l1')).toBe(0)
  })

  it('starts a return for the picked shipped units with a reason, naming the supplier who refunds its own', async () => {
    await show(owner, shipped)
    fireEvent.click(button(words.actions.return))
    const form = within(screen.getByRole('region', { name: returnWords.start.title }))
    expect(form.getByText('Northwind Textiles · 1 shipped')).toBeTruthy()
    fireEvent.click(form.getByRole('button', { name: returnWords.start.confirm }))
    expect(form.getByRole('alert').textContent).toBe(returnWords.start.pickNone)
    fireEvent.click(form.getByRole('button', { name: 'More of Handloom Dupatta' }))
    fireEvent.change(form.getByRole('combobox', { name: returnWords.start.reason }), { target: { value: 'damaged' } })
    fireEvent.click(form.getByRole('button', { name: returnWords.start.confirm }))
    await settle()
    expect(api.startReturn).toHaveBeenCalledWith('o1', [{ lineId: 'l3', quantity: 1 }], 'damaged')
    expect(screen.getByText('Return started — Northwind Textiles will refund their items once they’re back')).toBeTruthy()
  })

  it('marks a return received, and cancels one the shopper keeps', async () => {
    await show(owner, withReturns)
    const coming = within(screen.getByRole('region', { name: 'Return R-2' }))
    expect(coming.getByText(returnWords.states.requested)).toBeTruthy()
    expect(coming.getByText('1× Cushion Cover')).toBeTruthy()
    fireEvent.click(coming.getByRole('button', { name: returnWords.receive }))
    await settle()
    expect(api.receiveReturn).toHaveBeenCalledWith('r2')
    fireEvent.click(within(screen.getByRole('region', { name: 'Return R-2' })).getByRole('button', { name: returnWords.cancel }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(returnWords.cancelBody)).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: returnWords.cancelConfirm }))
    await settle()
    expect(api.cancelReturn).toHaveBeenCalledWith('r2')
    expect(screen.getByText('Return R-2 cancelled')).toBeTruthy()
  })

  it('refunds a received return’s items, back in stock, and says what went back as the API recorded it', async () => {
    api.refund.mockResolvedValue(['f9'])
    await show(owner, withReturns)
    api.loadOrder.mockResolvedValue({ ...withReturns, refunds: [{ id: 'f9', supplierId: null, returnId: 'r1', amount: inr('249900'), lines: [{ lineId: 'l1', quantity: 1 }] }] })
    fireEvent.click(within(screen.getByRole('region', { name: 'Return R-1' })).getByRole('button', { name: returnWords.refundThese }))
    const form = within(screen.getByRole('region', { name: refundWords.title }))
    expect(form.getByText('1 / 1')).toBeTruthy()
    expect((form.getByRole('checkbox', { name: refundWords.restock }) as HTMLInputElement).checked).toBe(true)
    expect((form.getByRole('combobox', { name: refundWords.reason }) as HTMLSelectElement).value).toBe('returned')
    expect((form.getByRole('textbox', { name: /^Amount/ }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(form.getByRole('button', { name: refundWords.confirmPicked }))
    await settle()
    expect(api.refund).toHaveBeenCalledWith({ orderId: 'o1', returnId: 'r1', lines: [{ lineId: 'l1', quantity: 1 }], extra: null, reason: 'returned', restock: true, override: false })
    expect(screen.getByText('₹2,499.00 refunded to Ananya Rao')).toBeTruthy()
    expect(screen.queryByRole('region', { name: refundWords.title })).toBeNull()
  })

  it('gives a goodwill amount on its own, and checks it before sending', async () => {
    api.refund.mockResolvedValue(['f9'])
    await show(owner, shipped)
    fireEvent.click(button(words.actions.refund))
    const form = within(screen.getByRole('region', { name: refundWords.title }))
    const amount = form.getByRole('textbox', { name: 'Amount · up to ₹5,796.00' })
    fireEvent.change(amount, { target: { value: '25.5.0' } })
    fireEvent.click(form.getByRole('button', { name: refundWords.confirmPicked }))
    expect(form.getByRole('alert').textContent).toBe(refundWords.amountInvalid)
    fireEvent.change(amount, { target: { value: '9000' } })
    fireEvent.click(form.getByRole('button', { name: 'Refund ₹9,000.00' }))
    expect(form.getByRole('alert').textContent).toBe('That’s more than is left to refund (₹5,796.00).')
    fireEvent.change(amount, { target: { value: '250' } })
    fireEvent.click(form.getByRole('button', { name: 'Refund ₹250.00' }))
    await settle()
    expect(api.refund).toHaveBeenCalledWith({ orderId: 'o1', returnId: null, lines: [], extra: '25000', reason: 'goodwill', restock: false, override: false })
  })

  it('names a Shiprocket Checkout order’s payment, and records its refund as given back there', async () => {
    await show(owner, { ...shipped, paymentMethod: 'fastrr' })
    expect(within(screen.getByRole('region', { name: words.totals.title })).getByText('Shiprocket Checkout')).toBeTruthy()
    fireEvent.click(button(words.actions.refund))
    const form = within(screen.getByRole('region', { name: refundWords.title }))
    expect(form.getByText(/You give the money back yourself \(Shiprocket Checkout\)/)).toBeTruthy()
  })

  it('refunds a supplier’s items only as an override, saying it’s recorded against them', async () => {
    api.refund.mockResolvedValue(['f9'])
    await show(owner, shipped)
    api.loadOrder.mockResolvedValue({ ...shipped, refunds: [{ id: 'f9', supplierId: 'v1', returnId: null, amount: inr('149900'), lines: [{ lineId: 'l3', quantity: 1 }] }] })
    fireEvent.click(button(words.actions.refund))
    const theirs = within(screen.getByRole('group', { name: 'Northwind Textiles’s items' }))
    expect(theirs.getByText('Northwind Textiles refunds these')).toBeTruthy()
    fireEvent.click(theirs.getByRole('button', { name: 'More of Handloom Dupatta' }))
    expect(theirs.getByText(/Refunding here overrides them/)).toBeTruthy()
    fireEvent.click(button(refundWords.confirmPicked))
    await settle()
    expect(api.refund).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ lineId: 'l3', quantity: 1 }], override: true, extra: null }))
    expect(screen.getByText('₹1,499.00 refunded to Ananya Rao — recorded against Northwind Textiles to settle with them')).toBeTruthy()
  })

  it('lets a supplier refund its own shipped items, with no amount field or returns to manage', async () => {
    api.refund.mockResolvedValue(['f9'])
    const own: Order = { ...shipped, customerName: 'Ananya Rao', total: null, subtotal: null, tax: null, shipping: null, paymentState: null, paymentMethod: null, email: null, phone: null, parts: [shipped.parts[1] ?? part({ id: 'x', lines: [] })], history: [] }
    await show(supplier, own)
    api.loadOrder.mockResolvedValue({ ...own, refunds: [{ id: 'f9', supplierId: 'v1', returnId: null, amount: inr('149900'), lines: [{ lineId: 'l3', quantity: 1 }] }] })
    expect(screen.queryByRole('button', { name: words.actions.return })).toBeNull()
    fireEvent.click(button(words.actions.refund))
    const form = within(screen.getByRole('region', { name: refundWords.title }))
    expect(form.queryByRole('textbox', { name: /^Amount/ })).toBeNull()
    expect(form.getByText(refundWords.noteSupplier)).toBeTruthy()
    fireEvent.click(form.getByRole('button', { name: 'More of Handloom Dupatta' }))
    fireEvent.click(form.getByRole('button', { name: refundWords.confirmPicked }))
    await settle()
    expect(api.refund).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ lineId: 'l3', quantity: 1 }], override: false }))
    expect(screen.getByText('₹1,499.00 refunded for your items')).toBeTruthy()
  })

  it('keeps the refund form and says why when the payment provider doesn’t answer', async () => {
    api.refund.mockRejectedValue(new ApiError('PROVIDER_UNAVAILABLE', 'down'))
    await show(owner, withReturns)
    fireEvent.click(within(screen.getByRole('region', { name: 'Return R-1' })).getByRole('button', { name: returnWords.refundThese }))
    fireEvent.click(button(refundWords.confirmPicked))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(words.refused.PROVIDER_UNAVAILABLE)
    expect(screen.getByRole('region', { name: refundWords.title })).toBeTruthy()
  })

  it('says a refund went through without an amount when the order can’t be read back', async () => {
    api.refund.mockResolvedValue(['f9'])
    await show(owner, withReturns)
    api.loadOrder.mockRejectedValue(new Error('offline'))
    fireEvent.click(within(screen.getByRole('region', { name: 'Return R-1' })).getByRole('button', { name: returnWords.refundThese }))
    fireEvent.click(button(refundWords.confirmPicked))
    await settle()
    expect(screen.getByText('Refunded to Ananya Rao')).toBeTruthy()
  })

  it('leaves returns and refunds disabled on a read-only store', async () => {
    await show(owner, withReturns, true)
    expect((button(words.actions.return) as HTMLButtonElement).disabled).toBe(true)
    expect((button(words.actions.refund) as HTMLButtonElement).disabled).toBe(true)
    const coming = within(screen.getByRole('region', { name: 'Return R-2' }))
    expect((coming.getByRole('button', { name: returnWords.receive }) as HTMLButtonElement).disabled).toBe(true)
    expect((coming.getByRole('button', { name: returnWords.cancel }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(screen.getByRole('region', { name: 'Return R-1' })).getByRole('button', { name: returnWords.refundThese }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers no refund on a received return once the whole order is refunded, but keeps it while partly refunded', async () => {
    const outside = [{ id: 'f3', supplierId: null, returnId: null, amount: inr('100000'), lines: [] }]
    await show(owner, { ...withReturns, paymentState: 'refunded', refunds: outside })
    expect(within(screen.getByRole('region', { name: 'Return R-1' })).queryByRole('button', { name: returnWords.refundThese })).toBeNull()
    cleanup()
    await show(owner, { ...withReturns, paymentState: 'partly_refunded', refunds: outside })
    expect(within(screen.getByRole('region', { name: 'Return R-1' })).getByRole('button', { name: returnWords.refundThese })).toBeTruthy()
  })

  it('gives staff no Receive or Cancel on a return, nor its refund', async () => {
    await show(staff, withReturns)
    const coming = within(screen.getByRole('region', { name: 'Return R-2' }))
    expect(coming.getByText(returnWords.states.requested)).toBeTruthy()
    expect(coming.queryByRole('button', { name: returnWords.receive })).toBeNull()
    expect(coming.queryByRole('button', { name: returnWords.cancel })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Return R-1' })).queryByRole('button', { name: returnWords.refundThese })).toBeNull()
  })

  it('shows a supplier the returns of its own lines to refund once received, but never to receive or cancel', async () => {
    const nw = shipped.parts[1] ?? part({ id: 'x', lines: [] })
    const own: Order = {
      ...shipped,
      total: null,
      paymentState: null,
      paymentMethod: null,
      parts: [{ ...nw, lines: [{ ...dupatta, fulfilledQuantity: 1, returnedQuantity: 1 }] }],
      returns: [
        { id: 'r3', number: 'R-3', state: 'requested', reason: 'damaged', startedAt: '2026-10-10T09:00:00.000Z', lines: [{ lineId: 'l3', quantity: 1 }] },
        { id: 'r4', number: 'R-4', state: 'received', reason: 'damaged', startedAt: '2026-10-10T09:00:00.000Z', lines: [{ lineId: 'l3', quantity: 1 }] },
      ],
    }
    await show(supplier, own)
    const coming = within(screen.getByRole('region', { name: 'Return R-3' }))
    expect(coming.queryByRole('button', { name: returnWords.receive })).toBeNull()
    expect(coming.queryByRole('button', { name: returnWords.cancel })).toBeNull()
    expect(screen.queryByRole('button', { name: words.actions.return })).toBeNull()
    fireEvent.click(within(screen.getByRole('region', { name: 'Return R-4' })).getByRole('button', { name: returnWords.refundThese }))
    expect(screen.getByRole('region', { name: refundWords.title })).toBeTruthy()
  })

  it('shows staff Start a return and Refund disabled, with who can', async () => {
    await show(staff, shipped)
    expect((button(words.actions.return) as HTMLButtonElement).disabled).toBe(true)
    expect((button(words.actions.refund) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(words.staffOnly)).toBeTruthy()
  })

  it('shows a customised line’s answers with each extra; text as typed, never as HTML; files as thumbnails or downloads', async () => {
    const answers: NonNullable<OrderLine['answers']> = [
      { question: 'Toppings', kind: 'CHOICE', text: null, per: 'item', amount: inr('8000'), choices: [{ label: 'Cheese', quantity: 2, free: 1 }, { label: 'Olives', quantity: 1, free: 0 }], files: [] },
      { question: 'Message on the cake', kind: 'TEXT', text: '<b>Happy 30</b> Asha', per: 'line', amount: inr('1100'), choices: [], files: [] },
      {
        question: 'Your photos',
        kind: 'UPLOAD',
        text: null,
        per: 'line',
        amount: inr('0'),
        choices: [],
        files: [
          { id: 'f1', mime: 'image/png', bytes: 10, url: '/api/shopper-uploads/s1/f1.1.sig' },
          { id: 'f2', mime: 'image/heic', bytes: 10, url: '/api/shopper-uploads/s1/f2.1.sig' },
          { id: 'f3', mime: 'application/pdf', bytes: 10, url: '/api/shopper-uploads/s1/f3.1.sig' },
        ],
      },
    ]
    const customised = { ...placed, parts: [part({ id: 'own', lines: [{ ...shirt, answers }] })] }
    await show(owner, customised)
    const list = screen.getByLabelText(words.line.answers.label)
    expect(within(list).getByText('Cheese × 2 (free), Olives')).toBeTruthy()
    // Typed by a shopper: shown as text, the tags as characters.
    expect(within(list).getByText('<b>Happy 30</b> Asha')).toBeTruthy()
    expect(list.querySelector('b')).toBeNull()
    expect(within(list).getByText(/once per line/)).toBeTruthy()
    expect(within(list).getByRole('img', { name: 'Photo 1' })).toBeTruthy()
    expect(within(list).getByRole('link', { name: 'Download Photo 2' }).getAttribute('href')).toBe('/api/shopper-uploads/s1/f2.1.sig')
    expect(within(list).getByRole('link', { name: 'Download PDF 3' })).toBeTruthy()
  })

  it('shows a support session the hidden text and no file link, and a supplier its answers without money', async () => {
    const answers: NonNullable<OrderLine['answers']> = [
      { question: 'Name to engrave', kind: 'TEXT', text: '•••••', per: 'item', amount: inr('500'), choices: [], files: [] },
      { question: 'Your photo', kind: 'UPLOAD', text: null, per: 'line', amount: inr('0'), choices: [], files: [{ id: 'f1', mime: 'image/png', bytes: 10, url: null }] },
    ]
    await show(owner, { ...placed, parts: [part({ id: 'own', lines: [{ ...shirt, answers }] })] })
    const list = screen.getByLabelText(words.line.answers.label)
    expect(within(list).getByText('•••••')).toBeTruthy()
    expect(within(list).getByText('Photo 1 (hidden)')).toBeTruthy()
    expect(within(list).queryByRole('link')).toBeNull()
    cleanup()
    await show(supplier, { ...placed, parts: [part({ id: 'nw', supplierId: 'v1', supplierName: 'Northwind Textiles', shippingMode: 'to-store', lines: [{ ...dupatta, answers: answers.slice(0, 1).map((a) => ({ ...a, text: 'Asha' })) }] })] })
    const own = screen.getByLabelText(words.line.answers.label)
    expect(within(own).getByText('Asha')).toBeTruthy()
    expect(within(own).queryByText(/500/)).toBeNull()
  })

  it('draws a line without answers exactly as before', async () => {
    await show(owner, placed)
    expect(screen.queryByLabelText(words.line.answers.label)).toBeNull()
  })
})
