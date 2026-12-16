import { describe, expect, it } from 'vitest'
import type { Offer, OfferTargets } from '../../api/offers'
import { messages } from '../../messages'
import { blankAction, blankCondition, blankDraft, seasonCode, convertedMinor, convertedText, draftOf, endInstantOf, errorsOf, inputOf, instantOf, localOf, newTier, noTargets, suggestedName, tierProblemsOf, type StoreFacts } from './offerDraft'

// The editor's form and the record it saves (OFFERS-DESIGN §3.1): the store's time zone, money per currency, what each
// kind of offer sends, and what stops it saving.

const words = messages.offers.editor.errors
const india: StoreFacts = { timeZone: 'Asia/Kolkata', country: 'IN', main: 'INR', others: [], perEuro: {}, hasCustomisation: false, mainLanguage: 'en-IN', otherLanguages: [] }
const multi: StoreFacts = { timeZone: 'America/New_York', country: 'US', main: 'USD', others: ['EUR', 'JPY'], perEuro: { USD: 1.1, EUR: 1, JPY: 160 }, hasCustomisation: false, mainLanguage: 'en-US', otherLanguages: [] }
const ctx = (facts: StoreFacts) => ({ facts, now: new Date('2026-10-10T06:30:00.000Z'), ship: 'delivery', season: { name: 'Diwali', on: new Date('2026-11-08T00:00:00.000Z') } })
const base: Offer = { id: 'o1', name: 'Offer', internalName: null, description: null, trigger: 'automatic', code: null, status: 'off', enabled: false, startsAt: null, endsAt: null, totalUsesLimit: null, perCustomerLimit: null, usesCount: 0, combines: { product: false, order: false, shipping: false }, conditions: [], action: blankAction({ operation: 'free_shipping' }), pausedByPlan: false, revision: 1 }

describe('dates in the store’s time zone', () => {
  it('reads and writes the store’s wall clock, daylight saving included', () => {
    expect(instantOf('2026-10-12T09:00', 'Asia/Kolkata')).toBe('2026-10-12T03:30:00.000Z')
    expect(localOf('2026-10-12T03:30:00.000Z', 'Asia/Kolkata')).toBe('2026-10-12T09:00')
    expect(instantOf('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z')
    expect(instantOf('2026-12-01T09:00', 'America/New_York')).toBe('2026-12-01T14:00:00.000Z')
    expect(instantOf('not a date', 'UTC')).toBeNull()
  })

  it('refuses a date the calendar hasn’t got rather than rolling it over', () => {
    for (const bad of ['2026-02-31T10:00', '2026-13-01T10:00', '2026-10-12T25:00', '2026-10-12T10:60']) expect(instantOf(bad, 'Asia/Kolkata')).toBeNull()
    expect(instantOf('2028-02-29T10:00', 'Asia/Kolkata')).toBe('2028-02-29T04:30:00.000Z')
    const d = { ...blankDraft('order', null, ctx(india)), code: 'OK1', startsAt: '2026-02-31T10:00' }
    expect(errorsOf(d, india)).toEqual({ ends: words.date })
  })

  it('moves a time the clocks skip on by the gap, and takes the first of a time they repeat', () => {
    expect(instantOf('2026-03-08T02:30', 'America/New_York')).toBe('2026-03-08T07:30:00.000Z')
    expect(localOf('2026-03-08T07:30:00.000Z', 'America/New_York')).toBe('2026-03-08T03:30')
    expect(instantOf('2026-11-01T01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z')
    expect(instantOf('2026-11-01T02:30', 'America/New_York')).toBe('2026-11-01T07:30:00.000Z')
  })

  it('ends a day ending at 23:59 at its last second (fact 9)', () => {
    expect(endInstantOf('2026-10-31T23:59', 'Asia/Kolkata')).toBe('2026-10-31T18:29:59.000Z')
    expect(endInstantOf('2026-10-31T18:00', 'Asia/Kolkata')).toBe('2026-10-31T12:30:00.000Z')
  })
})

describe('the name a discount suggests (#2058)', () => {
  const c = ctx(india)
  const order = blankDraft('order', null, c)
  const products = blankDraft('products', null, c)

  it('says the percentage, and no figure for a fixed amount', () => {
    expect(suggestedName({ ...order, percent: '25' }, null, c)).toBe('25% off your order')
    expect(suggestedName({ ...products, percent: '25' }, null, c)).toBe('25% off')
    expect(suggestedName({ ...order, kind: 'fixed' }, null, c)).toBe('Money off your order')
    expect(suggestedName({ ...products, kind: 'fixed' }, null, c)).toBe('Money off')
  })

  it('suggests nothing while the percentage is empty or outside 1–100', () => {
    for (const percent of ['', '0', '101']) expect(suggestedName({ ...order, percent }, null, c)).toBeNull()
    expect(suggestedName({ ...order, percent: '' }, 'welcome', c)).toBeNull()
  })

  it('keeps a recipe’s words around its percentage, and drops them for a fixed amount', () => {
    const at25 = { ...order, percent: '25' }
    expect((['welcome', 'seasonal', 'vip', 'winBack'] as const).map((r) => suggestedName(at25, r, c))).toEqual(['Welcome 25% off', 'Diwali 25% off', 'VIP 25% off', 'We miss you: 25% off'])
    expect(suggestedName(at25, 'seasonal', { ...c, season: null })).toBe('Sale 25% off')
    expect(suggestedName({ ...products, percent: '25' }, 'flash', c)).toBe('Flash sale 25% off')
    expect(suggestedName({ ...order, kind: 'fixed' }, 'welcome', c)).toBe('Money off your order')
  })

  it('names each recipe as it opens', () => {
    expect((['welcome', 'freeShipping', 'seasonal', 'buy2get1', 'flash', 'vip', 'winBack'] as const).map((r) => blankDraft('order', r, c).name)).toEqual(['Welcome 10% off', 'Free delivery', 'Diwali 20% off', 'Buy 2, get 1 free', 'Flash sale 20% off', 'VIP 15% off', 'We miss you: 15% off'])
  })
})

describe('a new offer', () => {
  it('combines with nothing and is a code with once per customer, as §5 and #337 decide', () => {
    const d = blankDraft('order', null, ctx(india))
    expect(d).toMatchObject({ combines: { product: false, order: false, shipping: false }, trigger: 'code', perCustomer: '1', name: '10% off your order' })
    expect(blankDraft('shipping', null, ctx(india))).toMatchObject({ trigger: 'automatic', perCustomer: '', name: 'Free delivery' })
  })

  it('fills the form from a recipe for the merchant to adjust (V)', () => {
    expect(blankDraft('order', 'welcome', ctx(india))).toMatchObject({ code: 'WELCOME10', who: 'first', percent: '10' })
    expect(blankDraft('order', 'seasonal', ctx(india))).toMatchObject({ code: 'DIWALI20', name: 'Diwali 20% off', startsAt: '2026-11-01T00:00', endsAt: '2026-11-08T23:59' })
    expect(blankDraft('order', 'vip', ctx(india))).toMatchObject({ who: 'groups', code: 'VIP15' })
  })

  it('makes a valid seasonal code from an occasion named in any script', () => {
    expect(seasonCode('Diwali')).toBe('DIWALI20')
    expect(seasonCode('Singles’ Day')).toBe('SINGLESDAY20')
    expect(seasonCode('Noël')).toBe('NOEL20')
    for (const name of ['春节', 'Рождество', 'दिवाली', '!!!', '']) {
      const code = seasonCode(name)
      expect(code).toMatch(/^SALE[A-Z2-9]{4}20$/)
      expect(errorsOf({ ...blankDraft('order', null, ctx(india)), code }, india)).toEqual({})
    }
    expect(blankDraft('order', 'seasonal', { ...ctx(india), season: { name: '春节', on: new Date('2027-02-06T00:00:00.000Z') } }).code).toMatch(/^SALE[A-Z2-9]{4}20$/)
    expect(blankDraft('order', 'winBack', ctx(india))).toMatchObject({ who: 'customers', totalLimited: true, totalUses: '1' })
    expect(blankDraft('order', null, ctx(india))).toMatchObject({ totalLimited: false, totalUses: '' })
    expect(blankDraft('order', 'buy2get1', ctx(india)).type).toBe('bxgy')
  })
})

describe('what Save sends', () => {
  it('sends only each operation’s own arguments, amounts in minor units in every currency the store sells', () => {
    const d = { ...blankDraft('products', null, ctx(multi)), kind: 'fixed' as const, amounts: { USD: '5', JPY: '900' }, productIds: ['p1'], excludeGiftCards: true, minimum: 'amount' as const, minAmounts: { USD: '50' }, startsAt: '2026-11-27T00:00', endsAt: '2026-11-30T23:59' }
    const input = inputOf(d, multi, true)
    expect(input.action).toEqual({ operation: 'line_fixed_discount', amounts: [{ currency: 'USD', amount: '500' }, { currency: 'EUR', amount: '455' }, { currency: 'JPY', amount: '900' }], targets: { productIds: ['p1'], collectionIds: undefined, filterValueIds: undefined }, exclude: { giftCards: true, onSale: false } })
    expect(input.conditions).toEqual([{ operation: 'minimum_order_amount', amounts: [{ currency: 'USD', amount: '5000' }, { currency: 'EUR', amount: '4545' }, { currency: 'JPY', amount: '7273' }] }])
    expect(input).toMatchObject({ enabled: true, trigger: 'code', startsAt: '2026-11-27T05:00:00.000Z', endsAt: '2026-12-01T04:59:59.000Z', perCustomerLimit: 1, totalUsesLimit: null })
    expect(inputOf({ ...d, totalLimited: true, totalUses: '5' }, multi, true).totalUsesLimit).toBe(5)
    expect(inputOf({ ...d, totalLimited: false, totalUses: '5' }, multi, true).totalUsesLimit).toBeNull()
    expect(convertedText('5', multi, 'EUR')).toBe('4.55')
  })

  it('sends buy X get Y, tiers, a cap, groups and a weekly repeat as the engine reads them', () => {
    const bxgy = inputOf({ ...blankDraft('bxgy', null, ctx(india)), buyIds: ['p11'], getPercent: '50', oncePerOrder: true }, india, false)
    expect(bxgy.action).toEqual({ operation: 'buy_x_get_y', buy: { quantity: 2, targets: { productIds: ['p11'], collectionIds: undefined, filterValueIds: undefined } }, get: { quantity: 1, targets: undefined }, percent: 50, oncePerOrder: true })
    expect(bxgy.code).toBeNull()
    const tiers = inputOf({ ...blankDraft('order', null, ctx(india)), code: 'BIG', tiers: [{ ...newTier('10'), minimum: '500', name: 'VIP 10% off' }, { ...newTier('15'), minimum: '1000', name: 'VIP 15% off' }] }, india, true)
    expect(tiers.action).toEqual({ operation: 'tiered_discount', kind: 'percent', tiers: [{ minimum: [{ currency: 'INR', amount: '50000' }], percent: 10, name: 'VIP 10% off', names: [] }, { minimum: [{ currency: 'INR', amount: '100000' }], percent: 15, name: 'VIP 15% off', names: [] }] })
    const capped = inputOf({ ...blankDraft('order', null, ctx(india)), code: 'VIP', capOn: true, cap: '300', who: 'groups', groupIds: ['g1', 'g2'], repeat: { days: [6, 5], from: '17:00', to: '21:00' } }, india, true)
    expect(capped.action).toEqual({ operation: 'order_percentage_discount', percent: 10, cap: [{ currency: 'INR', amount: '30000' }] })
    expect(capped.conditions).toEqual([{ operation: 'customer_group', groupIds: ['g1', 'g2'] }, { operation: 'recurrence', days: [5, 6], from: '17:00', to: '21:00' }])
  })

  it('reads an offer back into the same form, keeping conditions the form doesn’t draw', () => {
    const offer: Offer = {
      id: 'o1',
      name: 'VIP 15% off',
      internalName: 'Q4',
      description: 'Our thank-you to regulars',
      trigger: 'code',
      code: 'VIP15',
      status: 'live',
      enabled: true,
      startsAt: '2026-10-12T03:30:00.000Z',
      endsAt: null,
      totalUsesLimit: 100,
      perCustomerLimit: 2,
      usesCount: 0,
      combines: { product: true, order: false, shipping: true },
      conditions: [
        blankCondition({ operation: 'customer_group', groupIds: ['g1'] }),
        blankCondition({ operation: 'any_of', conditions: [blankCondition({ operation: 'first_order' }), blankCondition({ operation: 'minimum_quantity', minimum: 3 })] }),
      ],
      action: blankAction({ operation: 'products_percentage_discount', percent: 15, targets: { productIds: [], collectionIds: ['c1'], filterValueIds: [] }, cap: [{ currency: 'INR', amount: '25000' }] }),
      pausedByPlan: false,
      revision: 4,
    }
    const d = draftOf(offer, india)
    expect(d).toMatchObject({ type: 'products', kind: 'percent', percent: '15', target: 'collection', collectionIds: ['c1'], capOn: true, cap: '250.00', who: 'groups', note: 'Q4', startsAt: '2026-10-12T09:00', totalLimited: true, totalUses: '100', perCustomer: '2' })
    expect(draftOf({ ...offer, totalUsesLimit: null }, india)).toMatchObject({ totalLimited: false, totalUses: '' })
    const input = inputOf(d, india, true)
    expect(input.conditions).toEqual([{ operation: 'customer_group', groupIds: ['g1'] }, { operation: 'any_of', conditions: [{ operation: 'first_order' }, { operation: 'minimum_quantity', minimum: 3 }] }])
    expect(input.startsAt).toBe('2026-10-12T03:30:00.000Z')
  })
})

describe('money in other currencies', () => {
  it('converts on integer minor units, rounding a half up once', () => {
    const halves: StoreFacts = { ...multi, main: 'USD', others: ['EUR'], perEuro: { USD: 2, EUR: 1 } }
    expect(convertedMinor(3, halves, 'EUR')).toBe(2)
    expect(convertedMinor(1, halves, 'EUR')).toBe(1)
    expect(convertedMinor(2, halves, 'EUR')).toBe(1)
    expect(convertedText('0.03', halves, 'EUR')).toBe('0.02')
    expect(convertedMinor(500, multi, 'JPY')).toBe(727)
    expect(convertedMinor(500, { ...multi, perEuro: { USD: 1.1 } }, 'JPY')).toBeNull()
    expect(convertedMinor(500, { ...multi, perEuro: { USD: 1.1 } }, 'EUR')).toBe(455)
    expect(convertedMinor(500, { ...multi, main: 'EUR', others: ['USD'], perEuro: { USD: 1.1 } }, 'USD')).toBe(550)
  })

  it('reads a fixed and a tiered offer back to the same input', () => {
    const fixed: Offer = { ...base, action: blankAction({ operation: 'order_fixed_discount', amounts: [{ currency: 'USD', amount: '1000' }, { currency: 'EUR', amount: '900' }, { currency: 'JPY', amount: '1500' }] }), conditions: [blankCondition({ operation: 'minimum_order_amount', amounts: [{ currency: 'USD', amount: '5000' }, { currency: 'EUR', amount: '4500' }, { currency: 'JPY', amount: '7500' }] })] }
    const d = draftOf(fixed, multi)
    expect(d).toMatchObject({ kind: 'fixed', amounts: { USD: '10.00', EUR: '9.00', JPY: '1500' }, minimum: 'amount', minAmounts: { USD: '50.00', EUR: '45.00', JPY: '7500' } })
    const back = inputOf(d, multi, true)
    expect(back.action).toEqual({ operation: 'order_fixed_discount', amounts: fixed.action.amounts })
    expect(back.conditions).toEqual([{ operation: 'minimum_order_amount', amounts: fixed.conditions[0]?.amounts }])
    const tiered: Offer = { ...base, action: blankAction({ operation: 'tiered_discount', kind: 'fixed', tiers: [{ minimum: [{ currency: 'INR', amount: '50000' }], percent: null, amounts: [{ currency: 'INR', amount: '5000' }], name: '₹50 off', names: [] }, { minimum: [{ currency: 'INR', amount: '100000' }], percent: null, amounts: [{ currency: 'INR', amount: '15000' }], name: '₹150 off', names: [] }] }) }
    const t = draftOf(tiered, india)
    expect(t).toMatchObject({ type: 'order', kind: 'fixed', tiers: [{ off: '50.00', minimum: '500.00' }, { off: '150.00', minimum: '1000.00' }] })
    expect(inputOf(t, india, true).action).toEqual({ operation: 'tiered_discount', kind: 'fixed', tiers: [{ minimum: [{ currency: 'INR', amount: '50000' }], amounts: [{ currency: 'INR', amount: '5000' }], name: '₹50 off', names: [] }, { minimum: [{ currency: 'INR', amount: '100000' }], amounts: [{ currency: 'INR', amount: '15000' }], name: '₹150 off', names: [] }] })
  })

  it('keeps a cap’s and a step’s amounts in every currency while the main amount is unchanged', () => {
    const cap = [{ currency: 'USD', amount: '1200' }, { currency: 'EUR', amount: '1000' }, { currency: 'JPY', amount: '2000' }]
    const capped: Offer = { ...base, action: blankAction({ operation: 'order_percentage_discount', percent: 20, cap }) }
    const d = draftOf(capped, multi)
    expect(inputOf(d, multi, true).action).toEqual({ operation: 'order_percentage_discount', percent: 20, cap })
    expect(inputOf({ ...d, cap: '15' }, multi, true).action).toEqual({ operation: 'order_percentage_discount', percent: 20, cap: [{ currency: 'USD', amount: '1500' }, { currency: 'EUR', amount: '1364' }, { currency: 'JPY', amount: '2182' }] })
    const steps = [
      { minimum: [{ currency: 'USD', amount: '5000' }, { currency: 'EUR', amount: '4000' }, { currency: 'JPY', amount: '9000' }], percent: 10, amounts: [], name: '10% off', names: [] },
      { minimum: [{ currency: 'USD', amount: '9000' }, { currency: 'EUR', amount: '8000' }, { currency: 'JPY', amount: '15000' }], percent: 20, amounts: [], name: '20% off', names: [] },
    ]
    const tiered = draftOf({ ...base, action: blankAction({ operation: 'tiered_discount', kind: 'percent', tiers: steps }) }, multi)
    expect(inputOf(tiered, multi, true).action).toEqual({ operation: 'tiered_discount', kind: 'percent', tiers: steps.map((t) => ({ minimum: t.minimum, percent: t.percent, name: t.name, names: [] })) })
  })

  it('converts a kept amount into a currency added since it was saved, and leaves out one no longer sold', () => {
    const now: StoreFacts = { ...multi, others: ['EUR', 'GBP'], perEuro: { USD: 1.1, EUR: 1, GBP: 0.85 } }
    const cap = [{ currency: 'USD', amount: '1200' }, { currency: 'EUR', amount: '1000' }, { currency: 'JPY', amount: '2000' }]
    const d = draftOf({ ...base, action: blankAction({ operation: 'order_percentage_discount', percent: 20, cap }) }, now)
    expect(inputOf(d, now, true).action).toEqual({ operation: 'order_percentage_discount', percent: 20, cap: [{ currency: 'USD', amount: '1200' }, { currency: 'EUR', amount: '1000' }, { currency: 'GBP', amount: '927' }] })
  })

  it('keeps a second condition for a slot the form draws once, so an edit loses no restriction', () => {
    const conditions = [
      blankCondition({ operation: 'customer_group', groupIds: ['g1'] }),
      blankCondition({ operation: 'shipping_country', countries: ['IN'] }),
      blankCondition({ operation: 'minimum_order_amount', amounts: [{ currency: 'INR', amount: '99900' }] }),
      blankCondition({ operation: 'minimum_quantity', minimum: 3 }),
      blankCondition({ operation: 'recurrence', days: [5], from: '17:00', to: '21:00' }),
      blankCondition({ operation: 'recurrence', days: [6], from: '10:00', to: '12:00' }),
    ]
    const d = draftOf({ ...base, action: blankAction({ operation: 'order_percentage_discount', percent: 10 }), conditions }, india)
    expect(d).toMatchObject({ who: 'groups', groupIds: ['g1'], minimum: 'amount', repeat: { days: [5], from: '17:00', to: '21:00' } })
    expect(d.kept.map((c) => c.operation)).toEqual(['shipping_country', 'minimum_quantity', 'recurrence'])
    expect(inputOf(d, india, true).conditions).toEqual([
      { operation: 'minimum_order_amount', amounts: [{ currency: 'INR', amount: '99900' }] },
      { operation: 'customer_group', groupIds: ['g1'] },
      { operation: 'recurrence', days: [5], from: '17:00', to: '21:00' },
      { operation: 'shipping_country', countries: ['IN'] },
      { operation: 'minimum_quantity', minimum: 3 },
      { operation: 'recurrence', days: [6], from: '10:00', to: '12:00' },
    ])
  })

  it('keeps a repeat without both times as it came, never giving it times the merchant didn’t set', () => {
    const allDay = blankCondition({ operation: 'recurrence', days: [5], from: null, to: null })
    const d = draftOf({ ...base, action: blankAction({ operation: 'order_percentage_discount', percent: 10 }), conditions: [allDay] }, india)
    expect(d.repeat).toBeNull()
    expect(inputOf(d, india, true).conditions).toEqual([{ operation: 'recurrence', days: [5], from: null, to: null }])
  })

  it('keeps a “buys at least N” it can’t draw, as it came', () => {
    const these = blankCondition({ operation: 'contains_products', minimum: 2, productIds: ['p9'] })
    const onOrder = draftOf({ ...base, action: blankAction({ operation: 'order_percentage_discount', percent: 10 }), conditions: [these] }, india)
    expect(onOrder.minimum).toBe('none')
    expect(inputOf(onOrder, india, true).conditions).toEqual([{ operation: 'contains_products', minimum: 2, productIds: ['p9'] }])
    const otherIds = draftOf({ ...base, action: blankAction({ operation: 'products_percentage_discount', percent: 10, targets: { productIds: ['p1'], collectionIds: [], filterValueIds: [] } }), conditions: [these] }, india)
    expect(inputOf(otherIds, india, true).conditions).toEqual([{ operation: 'contains_products', minimum: 2, productIds: ['p9'] }])
    const drawn = draftOf({ ...base, action: blankAction({ operation: 'products_percentage_discount', percent: 10, targets: { productIds: ['p9'], collectionIds: [], filterValueIds: [] } }), conditions: [these] }, india)
    expect(drawn).toMatchObject({ minimum: 'these', minQuantity: '2', kept: [] })
    expect(inputOf(drawn, india, true).conditions).toEqual([{ operation: 'contains_products', minimum: 2, productIds: ['p9'] }])
  })

  it('keeps the collections and filter values a buy X get Y names, which the form doesn’t draw', () => {
    const t = (x: Partial<OfferTargets>): OfferTargets => ({ ...noTargets, ...x })
    const bxgy: Offer = { ...base, action: blankAction({ operation: 'buy_x_get_y', percent: 100, buy: { quantity: 2, targets: t({ productIds: ['p1'], collectionIds: ['c1'] }) }, get: { quantity: 1, targets: t({ filterValueIds: ['fv1'] }) } }) }
    const d = draftOf(bxgy, india)
    expect(errorsOf(d, india)).toEqual({})
    expect(inputOf(d, india, true).action).toEqual({ operation: 'buy_x_get_y', buy: { quantity: 2, targets: { productIds: ['p1'], collectionIds: ['c1'], filterValueIds: undefined } }, get: { quantity: 1, targets: { productIds: undefined, collectionIds: undefined, filterValueIds: ['fv1'] } }, percent: 100, oncePerOrder: false })
  })

  it('sends an offer’s description back as it came', () => {
    expect(inputOf(draftOf({ ...base, description: 'Thanks for coming back' }, india), india, true).description).toBe('Thanks for coming back')
    expect(inputOf(blankDraft('order', null, ctx(india)), india, true).description).toBeNull()
  })
})

describe('what stops it saving (C5)', () => {
  it('says each problem in plain words, within the API’s own limits', () => {
    const d = blankDraft('products', null, ctx(india))
    expect(errorsOf(d, india)).toEqual({ targets: words.products, code: words.codeMissing })
    expect(errorsOf({ ...d, percent: '120', code: 'a b', productIds: ['p1'] }, india)).toEqual({ value: words.percent, code: 'Use 3 to 32 letters, numbers, - or _. No spaces.' })
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'SUMMER20', startsAt: '2026-10-12T09:00', endsAt: '2026-10-11T09:00' }, india)).toEqual({ ends: words.endsBefore })
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'X1', singleUse: true, batch: { count: '9000', prefix: '', length: '8' } }, india)).toEqual({ batch: 'Make between 1 and 5,000 codes.' })
    for (const length of ['3', '40', 'abc']) expect(errorsOf({ ...d, productIds: ['p1'], singleUse: true, batch: { count: '500', prefix: 'VIP', length } }, india)).toEqual({ batch: 'Make the codes 6 to 16 characters long.' })
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'OK1', note: 'n'.repeat(121) }, india)).toEqual({ note: 'Keep the internal note to 120 characters.' })
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'OK1', note: 'n'.repeat(120) }, india)).toEqual({})
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'C'.repeat(33) }, india)).toEqual({ code: 'Use 3 to 32 letters, numbers, - or _. No spaces.' })
    const many = Array.from({ length: 251 }, (_, i) => `p${i}`)
    const tooMany = 'An offer can name up to 250. Remove some.'
    expect(errorsOf({ ...d, productIds: many, code: 'OK1' }, india)).toEqual({ targets: tooMany })
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'OK1', who: 'customers', customerIds: many }, india)).toEqual({ who: tooMany })
    expect(errorsOf({ ...blankDraft('bxgy', null, ctx(india)), code: 'OK1', buyIds: many, getSame: false, getIds: many }, india)).toEqual({ buy: tooMany, get: tooMany })
    expect(errorsOf({ ...d, productIds: ['p1'], code: 'OK1', who: 'groups', repeat: { days: [], from: '17:00', to: '21:00' }, totalLimited: true, totalUses: '0' }, india)).toEqual({ who: words.groups, repeat: words.repeatDays, total: words.total })
    // "Limit to" with an empty box is refused like 0 (#1580); the number is ignored while Unlimited is chosen.
    const blank = { ...blankDraft('order', null, ctx(india)), code: 'OK1' }
    for (const typed of ['', ' ', '0', '100000001', 'abc']) expect(errorsOf({ ...blank, totalLimited: true, totalUses: typed }, india)).toEqual({ total: words.total })
    for (const typed of ['1', '100', '100000000']) expect(errorsOf({ ...blank, totalLimited: true, totalUses: typed }, india)).toEqual({})
    expect(errorsOf({ ...blank, totalLimited: false, totalUses: '0' }, india)).toEqual({})
    expect(errorsOf({ ...blankDraft('order', null, ctx(india)), code: 'OK1', tiers: [{ ...newTier('10'), minimum: '500', name: 'VIP' }] }, india)).toEqual({ tiers: 'Give between 2 and 5 steps.' })
    const perCustomer = 'Uses per customer must be a whole number from 1 to 1,000, or Unlimited.'
    for (const typed of ['abc', '1.5', '-1', '0', '5000']) expect(errorsOf({ ...blankDraft('order', null, ctx(india)), code: 'OK1', perCustomer: typed }, india)).toEqual({ perCustomer })
    expect(errorsOf({ ...blankDraft('order', null, ctx(india)), code: 'OK1', perCustomer: '' }, india)).toEqual({})
  })

  it('stops at the most ids one offer can name', () => {
    const many = Array.from({ length: 251 }, (_, i) => `p${i}`)
    const tooMany = 'An offer can name up to 250. Remove some.'
    const d = { ...blankDraft('products', null, ctx(india)), code: 'OK1' }
    expect(errorsOf({ ...d, productIds: many.slice(0, 250) }, india)).toEqual({})
    expect(errorsOf({ ...d, productIds: many }, india)).toEqual({ targets: tooMany })
    expect(errorsOf({ ...d, who: 'customers', productIds: ['p1'], customerIds: many }, india)).toEqual({ who: tooMany })
    expect(errorsOf({ ...blankDraft('bxgy', null, ctx(india)), buyIds: many }, india)).toEqual({ buy: tooMany })
  })

  it('won’t leave a currency without an amount when there’s no rate to convert it', () => {
    const noJpy: StoreFacts = { ...multi, perEuro: { USD: 1.1 } }
    const order = { ...blankDraft('order', null, ctx(noJpy)), code: 'OK1' }
    const noRate = 'There’s no exchange rate for JPY today, so it can’t be converted: type the amount in each of them.'
    expect(errorsOf({ ...order, kind: 'fixed', amounts: { USD: '10' } }, noJpy)).toEqual({ value: noRate })
    expect(errorsOf({ ...order, kind: 'fixed', amounts: { USD: '10', JPY: '1500' } }, noJpy)).toEqual({})
    expect(errorsOf({ ...order, minimum: 'amount', minAmounts: { USD: '50' } }, noJpy)).toEqual({ minimum: noRate })
    expect(errorsOf({ ...order, capOn: true, cap: '30' }, noJpy)).toEqual({ cap: noRate })
    expect(errorsOf({ ...order, tiers: [{ ...newTier('10'), minimum: '50', name: 'A' }, { ...newTier('15'), minimum: '100', name: 'B' }] }, noJpy)).toEqual({ tiers: noRate })
  })

  it('needs no rate for a cap’s or a step’s amount kept as saved, only for one it would convert', () => {
    const noJpy: StoreFacts = { ...multi, perEuro: { USD: 1.1 } }
    const all = (usd: string, eur: string, jpy: string) => [{ currency: 'USD', amount: usd }, { currency: 'EUR', amount: eur }, { currency: 'JPY', amount: jpy }]
    const capped = draftOf({ ...base, code: 'OK1', trigger: 'code', action: blankAction({ operation: 'order_percentage_discount', percent: 20, cap: all('3000', '2700', '4800') }) }, noJpy)
    expect(errorsOf(capped, noJpy)).toEqual({})
    expect(errorsOf({ ...capped, cap: '35' }, noJpy)).toEqual({ cap: 'There’s no exchange rate for JPY today, so it can’t be converted: type the amount in each of them.' })
    const steps = [{ minimum: all('5000', '4500', '8000'), percent: null, amounts: all('500', '450', '800'), name: 'A', names: [] }, { minimum: all('9000', '8000', '14000'), percent: null, amounts: all('1500', '1300', '2400'), name: 'B', names: [] }]
    const tiered = draftOf({ ...base, code: 'OK1', trigger: 'code', action: blankAction({ operation: 'tiered_discount', kind: 'fixed', tiers: steps }) }, noJpy)
    expect(errorsOf(tiered, noJpy)).toEqual({})
  })

  it('checks every kind of offer’s own fields, and every currency’s box', () => {
    const order = { ...blankDraft('order', null, ctx(multi)), code: 'OK1' }
    expect(errorsOf({ ...order, kind: 'fixed', amounts: {} }, multi)).toEqual({ value: words.amount })
    expect(errorsOf({ ...order, kind: 'fixed', amounts: { USD: '10', EUR: 'abc' } }, multi)).toEqual({ value: words.otherAmount })
    expect(errorsOf({ ...order, kind: 'fixed', amounts: { USD: '10', JPY: '0' } }, multi)).toEqual({ value: words.otherAmount })
    expect(errorsOf({ ...order, kind: 'fixed', amounts: { USD: '10', EUR: '' } }, multi)).toEqual({})
    expect(errorsOf({ ...order, minimum: 'amount', minAmounts: { USD: '0' } }, multi)).toEqual({ minimum: words.minimumAmount })
    expect(errorsOf({ ...order, minimum: 'amount', minAmounts: { USD: '50', EUR: '-5' } }, multi)).toEqual({ minimum: words.otherAmount })
    expect(errorsOf({ ...order, minimum: 'items', minQuantity: '0' }, multi)).toEqual({ minimum: 'Enter how many items, from 1 to 999.' })
    const ship = blankDraft('shipping', null, ctx(multi))
    expect(errorsOf(ship, multi)).toEqual({})
    expect(errorsOf({ ...ship, shipMode: 'off', amounts: { USD: '' } }, multi)).toEqual({ value: words.amount })
    expect(errorsOf({ ...ship, shipMode: 'off', amounts: { USD: '5', EUR: 'x' } }, multi)).toEqual({ value: words.otherAmount })
    const bxgy = blankDraft('bxgy', null, ctx(multi))
    expect(errorsOf(bxgy, multi)).toEqual({ buy: words.buy })
    expect(errorsOf({ ...bxgy, buyIds: ['p1'], getSame: false }, multi)).toEqual({ get: words.get })
    expect(errorsOf({ ...bxgy, buyIds: ['p1'], buyQuantity: '100' }, multi)).toEqual({ value: 'Use whole numbers from 1 to 99.' })
    expect(errorsOf({ ...bxgy, buyIds: ['p1'], getPercent: '0' }, multi)).toEqual({ value: words.percent })
  })
})

describe('Include customisation extras (OFFERS §3.1, #1367)', () => {
  it('is on for a new offer, sent with every kind that takes money off goods, never with free shipping', () => {
    expect(blankDraft('products', null, ctx(india)).includeCustomisation).toBe(true)
    const off = { ...blankDraft('order', null, ctx(india)), code: 'OFF10', includeCustomisation: false }
    expect(inputOf(off, india, true)).toMatchObject({ includeCustomisation: false })
    expect(inputOf({ ...blankDraft('bxgy', null, ctx(india)), buyIds: ['p1'] }, india, true)).toMatchObject({ includeCustomisation: true })
    expect(inputOf(blankDraft('shipping', null, ctx(india)), india, true)).not.toHaveProperty('includeCustomisation')
  })

  it('reads an offer’s stored switch, on where an older offer has none', () => {
    const order: Offer = { ...base, action: blankAction({ operation: 'order_percentage_discount', percent: 10 }) }
    expect(draftOf({ ...order, includeCustomisation: false }, india).includeCustomisation).toBe(false)
    expect(draftOf(order, india).includeCustomisation).toBe(true)
  })
})

describe('a step offer’s names and rows (#1948)', () => {
  const bilingual: StoreFacts = { ...india, otherLanguages: ['hi-IN'] }
  const order = { ...blankDraft('order', null, ctx(bilingual)), code: 'VIP', name: '' }
  const vip10 = { ...newTier('10'), minimum: '5000', name: ' VIP 10% off ', names: { 'hi-IN': ' वीआईपी 10% छूट ', 'ta-IN': 'gone' } }
  const vip15 = { ...newTier('15'), minimum: '10000', name: 'VIP 15% off' }

  it('sends each step’s name, its names in the store’s other languages only, and names the offer by its first step', () => {
    const sent = inputOf({ ...order, tiers: [vip10, vip15] }, bilingual, true)
    expect(sent.name).toBe('VIP 10% off')
    expect(sent.action).toMatchObject({ tiers: [{ name: 'VIP 10% off', names: [{ language: 'hi-IN', name: 'वीआईपी 10% छूट' }] }, { name: 'VIP 15% off', names: [] }] })
    expect(errorsOf({ ...order, tiers: [vip10, vip15] }, bilingual)).toEqual({})
  })

  it('reads the names back, a step saved before names as empty', () => {
    const d = draftOf({ ...base, action: blankAction({ operation: 'tiered_discount', kind: 'percent', tiers: [{ minimum: [{ currency: 'INR', amount: '500000' }], percent: 10, amounts: [], name: 'VIP 10% off', names: [{ language: 'hi-IN', name: 'वीआईपी' }] }, { minimum: [{ currency: 'INR', amount: '1000000' }], percent: 15, amounts: [], name: null, names: [] }] }) }, bilingual)
    expect(d.tiers.map((t) => [t.name, t.names])).toEqual([['VIP 10% off', { 'hi-IN': 'वीआईपी' }], ['', {}]])
    expect(errorsOf(d, bilingual)).toEqual({ tiers: 'Step 2: Add the name shoppers see for this step.' })
  })

  it('drops a wholly empty step and marks a half-filled one with its own message', () => {
    const empty = newTier()
    const sent = inputOf({ ...order, tiers: [vip10, empty, vip15] }, bilingual, true)
    expect((sent.action as { tiers: unknown[] }).tiers).toHaveLength(2)
    expect(errorsOf({ ...order, tiers: [vip10, empty, vip15] }, bilingual)).toEqual({})
    const noTotal = { ...newTier('20'), name: 'VIP 20% off' }
    const noOff = { ...newTier(), minimum: '20000' }
    expect(tierProblemsOf({ ...order, tiers: [vip10, vip15, noTotal, noOff, empty] }, bilingual)).toEqual([null, null, { box: 'minimum', text: 'Add the order total for this step.' }, { box: 'off', text: 'Add the % off for this step.' }, null])
    expect(errorsOf({ ...order, tiers: [vip10, vip15, noTotal] }, bilingual)).toEqual({ tiers: 'Step 3: Add the order total for this step.' })
    expect(tierProblemsOf({ ...order, kind: 'fixed', tiers: [noOff] }, bilingual)).toEqual([{ box: 'off', text: 'Add the amount off for this step.' }])
    // Dropping the empty rows can leave too few steps.
    expect(errorsOf({ ...order, tiers: [vip10, empty] }, bilingual)).toEqual({ tiers: 'Give between 2 and 5 steps.' })
  })

  it('doesn’t ask for the offer’s own name while steps are on', () => {
    expect(errorsOf({ ...order, tiers: [vip10, vip15] }, bilingual).name).toBeUndefined()
    expect(errorsOf(order, bilingual).name).toBe(words.name)
  })
})
