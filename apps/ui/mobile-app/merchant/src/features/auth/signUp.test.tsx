import { act, type ReactTestRenderer } from 'react-test-renderer'
import { t } from '../../messages'
import { hasText, press, pressableNamed, renderShell } from '../../testing/harness'
import { pendingStore, type Pending } from './pending'
import { SignUpScreen } from './SignUpScreen'

// The app's Google sign-up from the store step (#1972, ACCESS.md §2; PortalAuth su3, su4), against answers shaped as the
// Store API's sign-up routes give them.
jest.setTimeout(120_000)

type Answer = Record<string, unknown> | null
const mockNetwork: { answer: (path: string, body: Record<string, unknown>) => Answer; calls: { path: string; body: Record<string, unknown> }[] } = { answer: () => null, calls: [] }
const mockOpen = jest.fn()

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), Redirect: () => null }))
jest.mock('expo-image', () => ({ Image: 'ExpoImage' }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => undefined } }))
jest.mock('../../session', () => ({ useSession: () => ({ status: 'signedOut', notice: null }), session: () => ({}), restOptions: () => ({ domain: 'store.example.com' }) }))
jest.mock('./deps', () => ({
  flowDeps: () => ({
    rest: {
      domain: 'store.example.com',
      fetchImpl: (url: string, init: { body: string }) => {
        const path = new URL(url).pathname
        const body = JSON.parse(init.body) as Record<string, unknown>
        mockNetwork.calls.push({ path, body })
        const answer = mockNetwork.answer(path, body)
        return answer ? Promise.resolve({ json: () => Promise.resolve(answer) }) : Promise.reject(new TypeError('Network request failed'))
      },
    },
    session: { open: mockOpen },
    pending: jest.requireActual<typeof import('./pending')>('./pending').pendingStore,
  }),
}))

const both = { whatsapp: true, sms: true }
const made = { ok: true, step: 'done', storeId: 's1', token: 'owner-token' }
const refusal = (code: string, more: Record<string, unknown> = {}) => ({ ok: false, code, ...more })

const open = async (change: Partial<Extract<Pending, { step: 'sign-up' }>> = {}): Promise<ReactTestRenderer> => {
  await act(async () =>
    pendingStore.set({
      step: 'sign-up',
      token: 'signup-token',
      phase: 'store',
      email: 'nadia@gmail.example',
      countries: [{ code: 'IN', name: 'India', currency: 'INR' }, { code: 'DE', name: 'Germany', currency: 'EUR' }],
      shopDomain: 'northstar.shop',
      channels: both,
      draft: { storeName: '', subdomain: '', country: 'IN' },
      sent: null,
      ...change,
    }),
  )
  return renderShell(<SignUpScreen />)
}

const type = async (renderer: ReactTestRenderer, label: string, value: string) => {
  const found = renderer.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onChangeText === 'function')[0]
  if (!found) throw new Error(`No field labelled ${label}`)
  await act(async () => found.props.onChangeText(value))
}

beforeEach(() => {
  mockNetwork.calls = []
  mockOpen.mockClear()
})

describe('the store step', () => {
  it('suggests the web address from the name, and goes on to the number while WhatsApp is on', async () => {
    mockNetwork.answer = (path) => (path === '/api/auth/sign-up/store' ? { ok: true, step: 'phone', codeChannels: both } : null)
    const renderer = await open()
    await type(renderer, t('auth.signUp.storeName'), 'Juniper & Co.')
    expect(hasText(renderer, t('auth.signUp.addressHelp', { address: 'juniper-co.northstar.shop' }))).toBe(true)
    await press(pressableNamed(renderer, t('auth.signUp.storeContinue')))
    expect(mockNetwork.calls[0]).toEqual({ path: '/api/auth/sign-up/store', body: { storeName: 'Juniper & Co.', subdomain: 'juniper-co', country: 'IN' } })
    expect(hasText(renderer, t('auth.signUp.phoneTitle'))).toBe(true)
  })

  it('shows dev’s address with its label suffix (#2139)', async () => {
    const renderer = await open({ shopDomain: 'my-store.one', shopLabelSuffix: '-dev' })
    await type(renderer, t('auth.signUp.storeName'), 'Juniper & Co.')
    expect(hasText(renderer, t('auth.signUp.addressHelp', { address: 'juniper-co-dev.my-store.one' }))).toBe(true)
  })

  it('creates the store here while WhatsApp is off, and opens the Owner’s session', async () => {
    mockNetwork.answer = () => made
    const renderer = await open({ channels: { whatsapp: false, sms: true } })
    await type(renderer, t('auth.signUp.storeName'), 'Juniper')
    await press(pressableNamed(renderer, t('auth.signUp.storeBuild')))
    expect(mockOpen).toHaveBeenCalledWith('owner-token')
  })

  it('asks for a name before sending, and names the free addresses when one is taken', async () => {
    mockNetwork.answer = () => refusal('SUBDOMAIN_TAKEN', { suggestions: ['juniper-co', 'juniper-shop'] })
    const renderer = await open()
    await press(pressableNamed(renderer, t('auth.signUp.storeContinue')))
    expect(hasText(renderer, t('auth.signUp.nameMissing'))).toBe(true)
    expect(mockNetwork.calls).toEqual([])
    await type(renderer, t('auth.signUp.storeName'), 'Juniper')
    await press(pressableNamed(renderer, t('auth.signUp.storeContinue')))
    expect(hasText(renderer, t('auth.signUp.taken', { suggestions: `juniper-co ${t('auth.signUp.or')} juniper-shop` }))).toBe(true)
  })
})

describe('the number’s step', () => {
  const atPhone = { phase: 'phone' as const, draft: { storeName: 'Juniper', subdomain: '', country: 'IN' } }

  it('sends the code, then verifies it and opens the Owner’s session', async () => {
    mockNetwork.answer = (path) => (path === '/api/auth/sign-up/send-phone' ? { ok: true, hint: '•••• 1234', channel: 'whatsapp', codeChannels: both } : made)
    const renderer = await open(atPhone)
    await type(renderer, t('auth.phone'), '+919845011234')
    await press(pressableNamed(renderer, t('auth.signUp.phoneSend')))
    expect(mockNetwork.calls[0]).toEqual({ path: '/api/auth/sign-up/send-phone', body: { phone: '+919845011234' } })
    expect(hasText(renderer, t('auth.signUp.codeTitle'))).toBe(true)
    await type(renderer, t('auth.code'), '123456')
    await press(pressableNamed(renderer, t('auth.signUp.codeVerify')))
    expect(mockNetwork.calls[1]).toEqual({ path: '/api/auth/sign-up/verify-phone', body: { code: '123456' } })
    expect(mockOpen).toHaveBeenCalledWith('owner-token')
  })

  it('goes back to the store step, saying so, when WhatsApp went off meanwhile', async () => {
    mockNetwork.answer = () => refusal('STEP_SKIPPED')
    const renderer = await open(atPhone)
    await type(renderer, t('auth.phone'), '+919845011234')
    await press(pressableNamed(renderer, t('auth.signUp.phoneSend')))
    expect(hasText(renderer, t('auth.signUp.skipped'))).toBe(true)
    expect(hasText(renderer, t('auth.signUp.storeTitle'))).toBe(true)
    expect(pressableNamed(renderer, t('auth.signUp.storeBuild'))).toBeTruthy()
  })
})
