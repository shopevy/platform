// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { cartOf, line, shownCart, usd } from '../../test/cart'
import { Provided } from '../../test/shop'
import type { Order } from '../orders/order'
import { createI18n } from '../platform/i18n/i18n'
import { sealedCss } from './styles'
import { OrderSummary } from './summary'

const { t } = createI18n('en-US')
// The studio frame's session path, as the frame's own script address would give it (AI-STUDIO §3 step 6).
vi.mock('../platform/render/studio', async (actual) => ({ ...(await actual<object>()), studioBasePath: () => '/__studio/abcdefghijklmnopqrstuv/' }))

describe('OrderSummary', () => {
  it('shows every amount as the engine answered it, sealed, with the lines only at checkout', () => {
    const cart = shownCart(cartOf([line('v1', 2)], { discounts: [{ name: 'Autumn', code: 'AUTUMN', amount: usd(560) }], shipping: usd(0), tax: { amount: usd(400), pricesIncludeTax: false }, total: usd(5440) }))
    const atCart = renderToStaticMarkup(<OrderSummary cart={cart} at="cart" locale="en-US" t={t} />)
    expect(atCart).toContain('data-df-sealed="summary"')
    expect(atCart).toContain('$56.00')
    expect(atCart).toContain('−$5.60')
    expect(atCart).toContain('Free')
    expect(atCart).toContain('Tax')
    expect(atCart).toContain('Estimated total')
    expect(atCart).toContain('$54.40')
    expect(atCart).not.toContain('Organic Cotton Tee')
    const atCheckout = renderToStaticMarkup(<OrderSummary cart={cart} at="checkout" locale="en-US" t={t} />)
    expect(atCheckout).toContain('Organic Cotton Tee × 2')
    expect(atCheckout).toContain('>Total<')
  })

  it('says when delivery is still to choose, and names tax a price already includes', () => {
    const cart = shownCart(cartOf([line('v1', 1)], { tax: { amount: usd(300), pricesIncludeTax: true } }))
    const html = renderToStaticMarkup(<OrderSummary cart={cart} at="cart" locale="en-US" t={t} />)
    expect(html).toContain('Chosen at checkout')
    expect(html).toContain('Includes $3.00 tax.')
    expect(renderToStaticMarkup(<OrderSummary cart={cart} at="checkout" locale="en-US" t={t} />)).toContain('Next step')
  })

  it('shows a flat delivery price on the first step as the engine carries it, Free for nothing, and Next step with none (#1521)', () => {
    const at = (shipping: ReturnType<typeof usd> | null) => renderToStaticMarkup(<OrderSummary cart={shownCart(cartOf([line('v1', 1)], { shipping, total: usd(1000) }))} at="checkout" locale="en-US" t={t} />)
    expect(at(usd(500))).toContain('$5.00')
    expect(at(usd(500))).not.toContain('Next step')
    expect(at(usd(0))).toContain('Free')
    expect(at(null)).toContain('Next step')
  })

  it('lists Delivery above the discounts, so a saving never shows before the charge it removes (#1679)', () => {
    const rows = (html: string) => [...html.matchAll(/<dt>([^<]*)<\/dt>/g)].map((m) => m[1])
    const cart = (shipping: ReturnType<typeof usd> | null) => shownCart(cartOf([line('v1', 1)], { discounts: [{ name: 'Free delivery', code: null, amount: usd(500) }], shipping, total: usd(1000) }))
    const atCheckout = renderToStaticMarkup(<OrderSummary cart={cart(usd(500))} at="checkout" locale="en-US" t={t} />)
    expect(rows(atCheckout).slice(0, 3)).toEqual(['Subtotal', 'Delivery', 'Free delivery'])
    expect(atCheckout).toContain('$10.00')
    expect(rows(renderToStaticMarkup(<OrderSummary cart={cart(usd(500))} at="cart" locale="en-US" t={t} />)).slice(0, 3)).toEqual(['Subtotal', 'Delivery', 'Free delivery'])
    expect(rows(renderToStaticMarkup(<OrderSummary cart={cart(null)} at="checkout" locale="en-US" t={t} />)).slice(0, 3)).toEqual(['Subtotal', 'Delivery', 'Free delivery'])
    const money = (n: number) => usd(n) as Order['total']
    const order: Order = { id: 'o-1', number: '1051', cancelled: false, payment: 'paid', method: 'stripe', instructions: null, payBy: null, delivery: null, placedAt: null, lines: [], subtotal: money(1000), discounts: [{ name: 'Free delivery', amount: money(500) }], shipping: money(500), tax: null, total: money(1000), giftCard: null, downloads: [], licenceKeys: [] }
    expect(rows(renderToStaticMarkup(<OrderSummary order={order} locale="en-US" t={t} />)).slice(0, 3)).toEqual(['Subtotal', 'Delivery', 'Free delivery'])
  })

  it('says the totals are being updated while a change waits, and lists a line that can’t be bought', () => {
    const cart = { ...shownCart(cartOf([line('v1', 2)])), pending: true }
    const html = renderToStaticMarkup(<OrderSummary cart={cart} at="checkout" locale="en-US" t={t} />)
    expect(html).toContain('Updating the totals…')
    expect(html).toContain('aria-busy="true"')
    const settled = renderToStaticMarkup(<OrderSummary cart={shownCart(cartOf([{ ...line('v1', 1), problem: 'unavailable' }]))} at="checkout" locale="en-US" t={t} />)
    expect(settled).not.toContain('Updating')
    expect(settled).toContain('Organic Cotton Tee × 1')
  })

  it('clips a line’s picture to its box, which the locked overflow on every part would otherwise lift (#1669)', () => {
    const css = sealedCss('summary').replace(/\s+/g, '')
    expect(css).toMatch(/\[part~=photo\]\{[^}]*width:56px;height:70px;[^}]*overflow:hidden!important/)
  })

  it('shows a line’s picture resized on the live site, and the original in a preview or on its own', () => {
    const original = 'https://shop.example/shop-api/assets/a'
    const cart = shownCart(cartOf([{ ...line('v1', 1), photoUrl: original }]))
    const summary = <OrderSummary cart={cart} at="checkout" locale="en-US" t={t} />
    expect(renderToStaticMarkup(<Provided mode="live">{summary}</Provided>)).toContain(`src="/cdn-cgi/image/width=320,quality=82,format=auto,onerror=redirect/${original}"`)
    expect(renderToStaticMarkup(<Provided mode="preview">{summary}</Provided>)).toContain(`src="${original}"`)
    expect(renderToStaticMarkup(summary)).toContain(`src="${original}"`)
  })

  it('asks for a line’s picture under the studio frame’s session path, since the frame carries no cookie', () => {
    const cart = shownCart(cartOf([{ ...line('v1', 1), photoUrl: 'https://shop.example/shop-api/assets/a' }]))
    expect(renderToStaticMarkup(<Provided mode="studio"><OrderSummary cart={cart} at="checkout" locale="en-US" t={t} /></Provided>)).toContain('src="/__studio/abcdefghijklmnopqrstuv/shop-api/assets/a"')
  })

  it('shows a placed order’s lines and what was charged, without an estimate or a next step', () => {
    const money = (n: number) => usd(n) as Order['total']
    const order: Order = { id: 'o-1', number: '1051', cancelled: false, payment: 'paid', method: 'stripe', instructions: null, payBy: null, delivery: 'Standard delivery', placedAt: null, lines: [{ name: 'Organic Cotton Tee', versionName: 'Sand / M', quantity: 2, unitPrice: money(2800), lineTotal: money(5600), gift: null }], subtotal: money(5600), discounts: [{ name: 'Autumn', amount: money(560) }], shipping: money(900), tax: { amount: money(300), includesTax: true }, total: money(5940), giftCard: null, downloads: [], licenceKeys: [] }
    const html = renderToStaticMarkup(<OrderSummary order={order} locale="en-US" t={t} />)
    expect(html).toContain('data-df-sealed="summary"')
    expect(html).toContain('Organic Cotton Tee × 2')
    expect(html).toContain('Sand / M')
    expect(html).toContain('−$5.60')
    expect(html).toContain('$9.00')
    expect(html).toContain('>Total<')
    expect(html).toContain('$59.40')
    expect(html).toContain('Includes $3.00 tax.')
    expect(html).not.toContain('Estimated')
    expect(html).not.toContain('Next step')
  })

  it('shows a gift card’s part and what is left after it, for a cart and for a placed order', () => {
    const cart = shownCart(cartOf([line('v1', 2)], { total: usd(5600), amountDue: usd(3600), giftCard: { applied: usd(2000), balance: usd(0), expiresAt: null, last4: '4321' } }))
    const html = renderToStaticMarkup(<OrderSummary cart={cart} at="checkout" locale="en-US" t={t} />)
    expect(html).toContain('Gift card ending 4321')
    expect(html).toContain('−$20.00')
    expect(html).toContain('After the gift card')
    expect(html).toContain('$36.00')
    const money = (n: number) => usd(n) as Order['total']
    const order: Order = { id: 'o-1', number: '1051', cancelled: false, payment: 'paid', method: 'stripe', instructions: null, payBy: null, delivery: null, placedAt: null, lines: [], subtotal: money(5600), discounts: [], shipping: null, tax: null, total: money(5600), giftCard: money(2000), downloads: [], licenceKeys: [] }
    // A placed order shows what the gift card paid; the rest isn't given by the Shop API and isn't worked out in the browser.
    const placed = renderToStaticMarkup(<OrderSummary order={order} locale="en-US" t={t} />)
    expect(placed).toContain('>Gift card<')
    expect(placed).toContain('−$20.00')
    expect(placed).not.toContain('After the gift card')
  })
})
