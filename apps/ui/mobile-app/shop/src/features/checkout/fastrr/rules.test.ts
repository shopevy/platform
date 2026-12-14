import { fallbackUrlOf, fastrrPage, messageOf, navigationOf } from './rules'

const host = 'acme.my-store.one'

describe('what the Fastrr page tells the app', () => {
  it('reads its three messages and nothing else', () => {
    expect(messageOf('{"type":"opened"}')).toBe('opened')
    expect(messageOf('{"type":"exit"}')).toBe('exit')
    expect(messageOf('{"type":"failed"}')).toBe('failed')
    expect(messageOf('{"type":"paid"}')).toBeNull()
    expect(messageOf('exit')).toBeNull()
    expect(messageOf('null')).toBeNull()
  })
})

describe('the page that opens Fastrr’s window', () => {
  const page = fastrrPage({ scriptUrl: 'https://checkout-ui.shiprocket.com/assets/js/channels/shopify.js', stylesUrl: 'https://checkout-ui.shiprocket.com/assets/styles/shopify.css', token: 'tok_1', fallbackUrl: fallbackUrlOf(host) })

  it('loads the styles and the script, and opens the window for the token with the fallback', () => {
    expect(page).toContain('"scriptUrl":"https://checkout-ui.shiprocket.com/assets/js/channels/shopify.js"')
    expect(page).toContain('"stylesUrl":"https://checkout-ui.shiprocket.com/assets/styles/shopify.css"')
    expect(page).toContain('"token":"tok_1"')
    expect(page).toContain('"fallbackUrl":"https://acme.my-store.one/cart/"')
    expect(page).toContain('HeadlessCheckout.addToCart(undefined, facts.token, { fallbackUrl: facts.fallbackUrl }')
    expect(page).toContain('event.exitCheckout')
  })

  it('never lets a value close the script it is written into', () => {
    const hostile = fastrrPage({ scriptUrl: 'https://x/</script><script>alert(1)</script>', stylesUrl: 'https://x/s.css', token: 't', fallbackUrl: 'https://x/' })
    expect(hostile.match(/<\/script>/g)).toHaveLength(1)
  })
})

describe('where the web view goes', () => {
  it('takes the store’s order page as the paid order, with Fastrr’s query or none', () => {
    expect(navigationOf('https://acme.my-store.one/order/3f2a9c1e-7b1d-4c2a-9e8f-1a2b3c4d5e6f/', host)).toEqual({ kind: 'order', orderId: '3f2a9c1e-7b1d-4c2a-9e8f-1a2b3c4d5e6f' })
    expect(navigationOf('https://ACME.my-store.one/order/c1?oid=SR123&ost=SUCCESS', host)).toEqual({ kind: 'order', orderId: 'c1' })
  })

  it('takes any other page of the store as Fastrr giving up', () => {
    expect(navigationOf('https://acme.my-store.one/cart/', host)).toEqual({ kind: 'store' })
    expect(navigationOf('https://acme.my-store.one/order/c1/extra', host)).toEqual({ kind: 'store' })
  })

  it('loads the page itself, Fastrr’s pages and a bank’s, and another host’s order page is not ours', () => {
    expect(navigationOf('https://acme.my-store.one/', host)).toEqual({ kind: 'load' })
    expect(navigationOf('about:blank', host)).toEqual({ kind: 'load' })
    expect(navigationOf('https://checkout-ui.shiprocket.com/x', host)).toEqual({ kind: 'load' })
    expect(navigationOf('https://acme.my-store.one.evil.com/order/c1/', host)).toEqual({ kind: 'load' })
  })
})
