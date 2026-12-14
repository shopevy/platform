import { ApiError } from '@dripfunnel/mobile-shared/graphql'
import { act } from 'react-test-renderer'
import { t } from '../../../messages'
import { fakeShop, flush, hasText, press, render, type Request } from '../../../testing/harness'
import { FastrrCheckout } from './FastrrCheckout'
import { FastrrWindow, type WindowEnd } from './FastrrWindow'

jest.setTimeout(60_000)

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
const mockReplace = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockReplace, canGoBack: () => true }) }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

type WebProps = {
  source: { html: string; baseUrl: string }
  onMessage: (event: { nativeEvent: { data: string } }) => void
  onShouldStartLoadWithRequest: (request: { url: string; isTopFrame?: boolean }) => boolean
  onNavigationStateChange: (state: { url: string }) => void
}
// The web view is native: the stub keeps its props so a test can send what the page would.
const mockWeb: { props: WebProps | null } = { props: null }
jest.mock('react-native-webview', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native')
  return {
    WebView: (props: WebProps) => {
      mockWeb.props = props
      return <View testID="fastrr-web" />
    },
  }
})

const offered = { fastrrCheckout: { scriptUrl: 'https://fastrr.test/headless.js', stylesUrl: 'https://fastrr.test/headless.css' } }

const shopFor = ({ offer = () => offered, start, signedIn = true }: { offer?: () => unknown; start?: () => unknown; signedIn?: boolean } = {}) =>
  fakeShop(
    ({ query }: Request) => {
      if (query.startsWith('{ fastrrCheckout')) return offer()
      if (query.includes('startFastrrCheckout')) return start ? start() : { startFastrrCheckout: { token: 'tok_1' } }
      throw new Error(`Unexpected request: ${query}`)
    },
    { signedIn },
  )

const web = (): WebProps => {
  if (!mockWeb.props) throw new Error('The web view is not open.')
  return mockWeb.props
}
const isOpen = (screen: Awaited<ReturnType<typeof render>>) => screen.root.findAll((node) => node.props.testID === 'fastrr-web').length > 0
const post = async (type: string) => {
  await act(async () => web().onMessage({ nativeEvent: { data: JSON.stringify({ type }) } }))
  await flush()
}

beforeEach(() => {
  mockReplace.mockClear()
  mockWeb.props = null
})

describe('Checkout with Shiprocket', () => {
  it('is not offered by a store that has not connected it, or when the API cannot say', async () => {
    expect(hasText(await render(<FastrrCheckout />, shopFor({ offer: () => ({ fastrrCheckout: null }) })), t('checkout.fastrr.action'))).toBe(false)
    expect(hasText(await render(<FastrrCheckout />, shopFor({ offer: () => Promise.reject(new ApiError('NO_RESPONSE', 'offline')) })), t('checkout.fastrr.action'))).toBe(false)
  })

  it('starts a Fastrr checkout as the app and opens its window on the store’s origin with the token', async () => {
    const shop = shopFor()
    const screen = await render(<FastrrCheckout />, shop)
    await press(screen, t('checkout.fastrr.action'))
    expect(shop.requests.find((r) => r.query.includes('startFastrrCheckout'))?.variables).toEqual({ app: true, age: false })
    expect(isOpen(screen)).toBe(true)
    expect(web().source.baseUrl).toBe('https://acme.my-store.one/')
    expect(web().source.html).toContain('"token":"tok_1"')
    expect(web().source.html).toContain('https://fastrr.test/headless.js')
  })

  it('closes the window and stays on checkout when the shopper closes Fastrr', async () => {
    const screen = await render(<FastrrCheckout />, shopFor())
    await press(screen, t('checkout.fastrr.action'))
    await post('opened')
    await post('exit')
    expect(isOpen(screen)).toBe(false)
    expect(hasText(screen, t('checkout.fastrr.failed'))).toBe(false)
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('goes to the paid order, waiting for it, when Fastrr sends the shopper to the order page', async () => {
    const screen = await render(<FastrrCheckout />, shopFor())
    await press(screen, t('checkout.fastrr.action'))
    let allowed = true
    await act(async () => void (allowed = web().onShouldStartLoadWithRequest({ url: 'https://acme.my-store.one/order/cart-1/?oid=SR1&ost=SUCCESS', isTopFrame: true })))
    await flush()
    expect(allowed).toBe(false)
    expect(isOpen(screen)).toBe(false)
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/orders/[id]', params: { id: 'cart-1', confirming: '1' } })
  })

  it('keeps a guest’s cart token for the order before showing it', async () => {
    const shop = shopFor({ signedIn: false })
    const screen = await render(<FastrrCheckout />, shop)
    await press(screen, t('checkout.fastrr.action'))
    await act(async () => web().onNavigationStateChange({ url: 'https://acme.my-store.one/order/cart-1/' }))
    await flush()
    expect(shop.keptOrders).toEqual(['cart-1'])
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/orders/[id]', params: { id: 'cart-1', confirming: '1' } })
  })

  it('lets Fastrr’s own frames and pages load', async () => {
    const screen = await render(<FastrrCheckout />, shopFor())
    await press(screen, t('checkout.fastrr.action'))
    expect(web().onShouldStartLoadWithRequest({ url: 'https://fastrr.test/checkout', isTopFrame: false })).toBe(true)
    expect(web().onShouldStartLoadWithRequest({ url: 'https://bank.test/3ds', isTopFrame: true })).toBe(true)
  })

  it('closes and says so when Fastrr’s script fails, or it falls back to a store page', async () => {
    const screen = await render(<FastrrCheckout />, shopFor())
    await press(screen, t('checkout.fastrr.action'))
    await post('failed')
    expect(isOpen(screen)).toBe(false)
    expect(hasText(screen, t('checkout.fastrr.failed'))).toBe(true)

    await press(screen, t('checkout.fastrr.action'))
    expect(hasText(screen, t('checkout.fastrr.failed'))).toBe(false)
    await act(async () => void web().onShouldStartLoadWithRequest({ url: 'https://acme.my-store.one/cart/', isTopFrame: true }))
    await flush()
    expect(isOpen(screen)).toBe(false)
    expect(hasText(screen, t('checkout.fastrr.failed'))).toBe(true)
  })

  it('explains a cart Fastrr cannot take and leaves the store’s own checkout to the shopper', async () => {
    const screen = await render(<FastrrCheckout />, shopFor({ start: () => Promise.reject(new ApiError('METHOD_UNAVAILABLE', 'no')) }))
    await press(screen, t('checkout.fastrr.action'))
    expect(isOpen(screen)).toBe(false)
    expect(hasText(screen, t('checkout.fastrr.methodUnavailable'))).toBe(true)
  })

  it('asks the shopper to confirm their age when the cart needs it, then sends that confirmation', async () => {
    let calls = 0
    const shop = shopFor({ start: () => (++calls === 1 ? Promise.reject(new ApiError('AGE_CONFIRMATION_REQUIRED', 'age')) : { startFastrrCheckout: { token: 'tok_1' } }) })
    const screen = await render(<FastrrCheckout />, shop)
    expect(hasText(screen, t('checkout.fastrr.ageConfirm'))).toBe(false)
    await press(screen, t('checkout.fastrr.action'))
    expect(hasText(screen, t('checkout.fastrr.ageRequired'))).toBe(true)
    const box = screen.root.find((node) => node.props.accessibilityRole === 'checkbox' && node.props.accessibilityLabel === t('checkout.fastrr.ageConfirm'))
    expect(box.props.accessibilityState).toEqual({ checked: false })
    await act(async () => box.props.onPress())
    await press(screen, t('checkout.fastrr.action'))
    expect(shop.requests.filter((r) => r.query.includes('startFastrrCheckout')).map((r) => r.variables)).toEqual([{ app: true, age: false }, { app: true, age: true }])
    expect(isOpen(screen)).toBe(true)
  })

  it('words the other refusals by their codes', async () => {
    const refused = async (code: string) => {
      const screen = await render(<FastrrCheckout />, shopFor({ start: () => Promise.reject(new ApiError(code, 'no')) }))
      await press(screen, t('checkout.fastrr.action'))
      return screen
    }
    expect(hasText(await refused('NOT_CONNECTED'), t('checkout.fastrr.unavailable'))).toBe(true)
    expect(hasText(await refused('PAYMENT_UNAVAILABLE'), t('errors.PAYMENT_UNAVAILABLE'))).toBe(true)
    expect(hasText(await refused('NOT_READY'), t('errors.NOT_READY'))).toBe(true)
    expect(hasText(await refused('NO_RESPONSE'), t('errors.NO_RESPONSE'))).toBe(true)
  })
})

describe('Fastrr’s window', () => {
  it('ends as failed when the script has not opened the window in time, and only once', async () => {
    const ends: WindowEnd[] = []
    await render(<FastrrWindow offer={offered.fastrrCheckout} token="tok_1" host="acme.my-store.one" limitMs={20} onEnd={(end) => ends.push(end)} />, shopFor())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 60)))
    await post('exit')
    expect(ends).toEqual([{ kind: 'failed' }])
  })

  it('does not time out once the window has opened', async () => {
    const ends: WindowEnd[] = []
    await render(<FastrrWindow offer={offered.fastrrCheckout} token="tok_1" host="acme.my-store.one" limitMs={40} onEnd={(end) => ends.push(end)} />, shopFor())
    await post('opened')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 80)))
    expect(ends).toEqual([])
  })
})
