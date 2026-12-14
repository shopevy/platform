// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cartOf, line } from '../../test/cart'
import { Provided, shopAnswering, type Asked } from '../../test/shop'
import { createShopClient } from '../platform/api/client'
import { storedShopState } from '../platform/api/tokens'
import type { RenderMode } from '../platform/store/context'
import { rootOf } from '../sealed/element'
import { cameFromFastrr, FastrrButton, fastrrLoader, type FastrrLoader } from './fastrr'

const assets = { scriptUrl: 'https://checkout-ui.shiprocket.com/fastrr.js', stylesUrl: 'https://checkout-ui.shiprocket.com/fastrr.css' }
const realLoader = fastrrLoader.current

/** A Shop API offering Fastrr (or not), with the cart and what startFastrrCheckout answers. */
const shop = ({ offered = true, refusal = null as string | null, cart = cartOf([line('v1', 1)]) } = {}) =>
  shopAnswering((a: Asked) => {
    if (a.query.includes('startFastrrCheckout')) return refusal ? { errors: [{ message: 'no', extensions: { code: refusal } }] } : { data: { startFastrrCheckout: { token: 'tok_fastrr' } } }
    if (a.query.includes('fastrrCheckout')) return { data: { fastrrCheckout: offered ? assets : null } }
    return { data: { cart } }
  })

/** Fastrr's script as the test drives it: what was loaded, and each window opened. */
const fakeFastrr = () => {
  const loaded: string[] = []
  const opened: { token: string; fallbackUrl: string }[] = []
  const loader: FastrrLoader = {
    script: async (url) => {
      loaded.push(url)
      ;(globalThis as Record<string, unknown>)['HeadlessCheckout'] = { addToCart: (_: undefined, token: string, o: { fallbackUrl: string }) => void opened.push({ token, fallbackUrl: o.fallbackUrl }) }
    },
    styles: async (url) => void loaded.push(url),
  }
  fastrrLoader.current = loader
  return { loaded, opened }
}

const settle = () => act(async () => undefined)
const show = async (mode: RenderMode = 'preview') => {
  render(
    <Provided mode={mode} client={createShopClient({ state: storedShopState })}>
      <FastrrButton />
    </Provided>,
  )
  await settle()
  await settle()
}
const button = () => screen.queryByRole('button', { name: 'Checkout with Shiprocket' })

beforeEach(() => {
  localStorage.setItem('df-cart', 'tok')
  vi.stubGlobal('location', { ...location, pathname: '/cart/', search: '', origin: 'https://k7f3q9f2xa.webpreview.store' })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  fastrrLoader.current = realLoader
  Reflect.deleteProperty(globalThis, 'HeadlessCheckout')
})

describe('FastrrButton', () => {
  it('draws nothing where the store doesn’t offer Shiprocket Checkout, and loads nothing', async () => {
    shop({ offered: false })
    const { loaded } = fakeFastrr()
    await show()
    expect(button()).toBeNull()
    expect(loaded).toEqual([])
  })

  it('loads Fastrr only when pressed, and opens its window for the cart with the checkout as the way back', async () => {
    const asked = shop()
    const { loaded, opened } = fakeFastrr()
    await show()
    expect(loaded).toEqual([])
    fireEvent.click(button() as HTMLElement)
    await settle()
    expect(asked.filter((a) => a.query.includes('startFastrrCheckout')).map((a) => a.variables)).toEqual([{}])
    expect(loaded.sort()).toEqual([assets.scriptUrl, assets.stylesUrl].sort())
    expect(opened).toEqual([{ token: 'tok_fastrr', fallbackUrl: 'https://k7f3q9f2xa.webpreview.store/checkout/' }])
    expect(cameFromFastrr('c1')).toBe(true)
  })

  it('says why on METHOD_UNAVAILABLE and leaves the store’s own checkout to the shopper', async () => {
    shop({ refusal: 'METHOD_UNAVAILABLE' })
    const { loaded, opened } = fakeFastrr()
    await show()
    fireEvent.click(button() as HTMLElement)
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('This cart can’t be paid with Shiprocket Checkout. Use the shop’s own checkout instead.')
    expect(loaded).toEqual([])
    expect(opened).toEqual([])
    expect(cameFromFastrr('c1')).toBe(false)
  })

  it('says it couldn’t open when Fastrr’s script doesn’t load', async () => {
    shop()
    fastrrLoader.current = { script: async () => Promise.reject(new Error('blocked')), styles: async () => undefined }
    await show()
    fireEvent.click(button() as HTMLElement)
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('We couldn’t open Shiprocket Checkout. Try again, or use the shop’s own checkout.')
  })

  it('waits for an age-restricted cart’s box, then starts with ageConfirmed (#1443)', async () => {
    const asked = shop({ cart: cartOf([line('v1', 1)], { needsAgeConfirmation: true }) })
    const { opened } = fakeFastrr()
    await show()
    expect((button() as HTMLButtonElement).disabled).toBe(true)
    const box = rootOf(document.querySelector('[data-df-sealed="age"]') as Element)?.querySelector('input')
    fireEvent.click(box as HTMLInputElement)
    await settle()
    expect((button() as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(button() as HTMLElement)
    await settle()
    expect(asked.filter((a) => a.query.includes('startFastrrCheckout')).map((a) => a.variables)).toEqual([{ ageConfirmed: true }])
    expect(opened).toHaveLength(1)
  })

  it('in the studio frame starts nothing and loads nothing', async () => {
    const asked = shop()
    const { loaded } = fakeFastrr()
    await show('studio')
    expect((button() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(button() as HTMLElement)
    await settle()
    expect(asked.some((a) => a.query.includes('startFastrrCheckout'))).toBe(false)
    expect(loaded).toEqual([])
  })
})
