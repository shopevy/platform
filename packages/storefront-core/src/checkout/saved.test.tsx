// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cartOf, line } from '../../test/cart'
import { later, Provided, shopAnswering } from '../../test/shop'
import { createShopClient } from '../platform/api/client'
import { storedShopState } from '../platform/api/tokens'
import { BaselineCheckout } from './baseline'

const place = { name: 'Maya Chen', line1: '350 Fifth Avenue', line2: null, city: 'New York', region: 'NY', postalCode: '10118', country: 'US', phone: '+12125550100' }
const home = { ...place, id: 'a-1', isDefault: true, label: { kind: 'HOME', name: null } }
const markets = [
  { id: 'm-de', countries: ['DE'], primary: false },
  { id: 'm-in', countries: ['IN'], primary: true },
  { id: 'm-uk', countries: ['GB'], primary: false },
  { id: 'm-us', countries: ['US'], primary: false },
]

/** A Shop API on the delivery address step; `account` holds the account's answer back when it is a promise. */
const engine = ({ saved = [], marketId = null, cart: extra = {}, account, everywhereElse }: { saved?: object[]; marketId?: string | null; cart?: object; account?: Promise<unknown>; everywhereElse?: string } = {}) => {
  const cart = { ...cartOf([line('v1', 1)]), email: 'maya@example.com', ...extra }
  return shopAnswering(async (a) => {
    if (a.query.startsWith('query Account')) {
      await account
      return { data: { account: { id: 'me', addresses: saved }, store: null } }
    }
    if (a.query.includes('paymentOptions')) return { data: { paymentOptions: [], store: { marketId, markets: markets.map((m) => ({ ...m, everywhereElse: m.id === everywhereElse })) } } }
    if (a.query.includes('setShippingAddress')) return (Object.assign(cart, { shippingAddress: a.variables['address'] }), { data: { setShippingAddress: { cart } } })
    return { data: { cart } }
  })
}

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))
const show = async () => {
  render(
    <Provided mode="live" client={createShopClient({ state: storedShopState })}>
      <BaselineCheckout />
    </Provided>,
  )
  await settle()
}
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const saved = () => screen.queryByRole('radio') as HTMLInputElement | null
const country = () => (screen.getByLabelText('Country *') as HTMLSelectElement).value
const phoneCode = () => (screen.getByLabelText('Country code') as HTMLSelectElement).selectedOptions[0]?.textContent
const field = (label: string) => (screen.getByLabelText(label, { exact: false }) as HTMLInputElement).value
const sent = (asked: ReturnType<typeof engine>) => asked.filter((a) => a.query.includes('setShippingAddress')).map((a) => a.variables['address'])

beforeEach(() => {
  localStorage.setItem('df-cart', 'tok')
  localStorage.setItem('df-session', 'sess')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('where Country starts (#2037)', () => {
  beforeEach(() => localStorage.removeItem('df-session'))

  it('is the market the shopper is in, with its phone code', async () => {
    engine({ marketId: 'm-uk' })
    await show()
    expect([country(), phoneCode()]).toEqual(['GB', '+44'])
  })

  it('is the primary market on the main address, and every other country is still listed once', async () => {
    engine()
    await show()
    expect([country(), phoneCode()]).toEqual(['IN', '+91'])
    expect([...(screen.getByLabelText('Country *') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['IN', 'DE', 'GB', 'US'])
  })

  it.each([
    ['the main address', null, ['IN', 'DE', 'GB', 'US']],
    ['a market’s path', 'm-uk', ['GB', 'DE', 'IN', 'US']],
  ])('is unchanged on %s when a market is "Everywhere else", and every other country follows by name (#1991)', async (_, marketId, named) => {
    engine({ marketId, everywhereElse: 'm-uk' })
    await show()
    const options = [...(screen.getByLabelText('Country *') as HTMLSelectElement).options]
    const others = options.slice(named.length).map((o) => o.text)
    expect(country()).toBe(named[0])
    expect(options.slice(0, named.length).map((o) => o.value)).toEqual(named)
    expect(others).toEqual(expect.arrayContaining(['Canada', 'Japan', 'Zimbabwe']))
    expect(others).toEqual([...others].sort((a, b) => a.localeCompare(b, 'en')))
    expect(new Set(options.map((o) => o.value)).size).toBe(options.length)
  })
})

describe('the saved address at checkout (#2037)', () => {
  it('is offered already selected, without the form or the keep box, and Continue sends it', async () => {
    const asked = engine({ saved: [{ ...home, id: 'a-0', line1: '1 Other St', isDefault: false }, home], marketId: 'm-uk' })
    await show()
    expect(saved()?.checked).toBe(true)
    expect(saved()?.closest('label')?.textContent).toBe('Home350 Fifth Avenue, New York, NY, 10118, United States')
    expect(screen.queryByLabelText('Country *')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    await press('Continue')
    expect(sent(asked)).toEqual([expect.objectContaining({ name: 'Maya Chen', line1: '350 Fifth Avenue', postalCode: '10118', country: 'US', phone: '+12125550100' })])
    expect(asked.some((a) => a.query.includes('mutation SaveAddress'))).toBe(false)
  })

  it('opens an empty form at the shopper’s market for a different address, with focus in it', async () => {
    engine({ saved: [home], marketId: 'm-uk' })
    await show()
    await press('Use a different address')
    expect(saved()).toBeNull()
    expect([country(), phoneCode(), field('City')]).toEqual(['GB', '+44', ''])
    expect(document.activeElement).toBe(screen.getByLabelText('Full name *'))
    expect(screen.getByRole('checkbox', { name: 'Save this address to my account' })).toBeTruthy()
  })

  it('is the first one when none is the default, named "Saved address" without a label', async () => {
    engine({ saved: [{ ...home, isDefault: false, label: null }, { ...home, id: 'a-2', line1: '2 Other St', isDefault: false }] })
    await show()
    expect(saved()?.closest('label')?.textContent).toContain('Saved address350 Fifth Avenue')
  })

  it('isn’t offered in a country this checkout doesn’t deliver to', async () => {
    engine({ saved: [{ ...home, country: 'FR', region: null }], marketId: 'm-uk' })
    await show()
    expect(saved()).toBeNull()
    expect([country(), field('City')]).toEqual(['GB', ''])
  })

  it('fills the form instead when something delivery needs is missing from it', async () => {
    engine({ saved: [{ ...home, phone: null }], marketId: 'm-uk' })
    await show()
    expect(saved()).toBeNull()
    expect([country(), field('City'), field('Phone for delivery')]).toEqual(['US', 'New York', ''])
  })

  it('gives way to a different address the cart already holds, and stays for the same one', async () => {
    engine({ saved: [home], cart: { shippingAddress: { ...place, line1: '88 Neil Ave', city: 'Columbus' } } })
    await show()
    await press('Change Delivery address')
    expect(saved()).toBeNull()
    expect(field('City')).toBe('Columbus')
    cleanup()
    engine({ saved: [home], marketId: 'm-uk', cart: { shippingAddress: place } })
    await show()
    await press('Change Delivery address')
    expect(saved()?.checked).toBe(true)
    await press('Use a different address')
    expect([country(), field('City')]).toEqual(['GB', ''])
  })

  it('shows no form that would be swapped away while the account loads', async () => {
    const account = later<null>()
    engine({ saved: [home], account: account.promise })
    await show()
    expect(screen.queryByLabelText('Country *')).toBeNull()
    account.settle(null)
    await settle()
    expect(saved()?.checked).toBe(true)
  })
})
