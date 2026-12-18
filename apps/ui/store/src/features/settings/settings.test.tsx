// @vitest-environment happy-dom
import { ApiError } from '@dripfunnel/shared/graphql'
import { optionalParam } from '@dripfunnel/shared/search'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Market } from '../../api/markets'
import type { StoreInfo, StoreLocale } from '../../api/settings'
import type { Acting } from '../../api/shell'
import { fill as fillWords, messages } from '../../messages'

// Settings › Store info driven as the Owner would (SetStore): the store's details, currencies and languages.

const words = messages.settings
const w = words.store

const api = vi.hoisted(() => ({ loadStoreInfo: vi.fn(), saveStoreInfo: vi.fn(), loadLocale: vi.fn(), saveCurrencies: vi.fn(), saveLanguages: vi.fn(), loadTranslationProgress: vi.fn(), changeMainCurrency: vi.fn() }))
vi.mock('../../api/settings', () => api)
const marketsApi = vi.hoisted(() => ({ loadAllMarkets: vi.fn() }))
vi.mock('../../api/markets', async (actual) => ({ ...(await actual<typeof import('../../api/markets')>()), ...marketsApi }))
const editorApi = vi.hoisted(() => ({ uploadPhoto: vi.fn(), loadProductBasics: vi.fn() }))
vi.mock('../../api/productEditor', () => editorApi)
vi.mock('../../api/team', async (actual) => ({ ...(await actual<typeof import('../../api/team')>()), loadPeople: vi.fn(), loadSuppliers: vi.fn(), loadApproval: vi.fn() }))

const { SettingsPage } = await import('./SettingsPage')

const owner: Acting = { store: { id: 's1', name: 'Kesari' }, role: 'owner', tier: null, seller: null, plan: null, permissions: ['catalog.read', 'settings'] }
const manager: Acting = { ...owner, role: 'manager', permissions: ['catalog.read', 'catalog.write'] }

const info: StoreInfo = {
  name: 'Kesari Threads',
  legalName: 'Kesari Threads Pvt Ltd',
  description: 'Handloom from Jaipur',
  logoAssetId: null,
  address: { street: '14 Johari Bazaar', city: 'Jaipur', postal: '302003', region: 'Rajasthan' },
  contactEmail: 'hello@kesari.in',
  contactPhone: '',
  country: 'IN',
  taxId: '',
  timeZone: 'Asia/Kolkata',
  unitSystem: 'metric',
  orderPrefix: 'KT-',
  nextOrderNumber: '1042',
}
const loc: StoreLocale = {
  pricingCurrency: 'INR',
  pricingCurrencyLocked: false,
  mainLanguage: 'en-IN',
  offeredLanguages: ['en-IN', 'en-US', 'hi-IN', 'ta-IN', 'fr-FR'],
  currencies: [
    { code: 'USD', mode: 'convert', rounding: 'ends-99', status: 'active', pausedByPlan: false },
    { code: 'AED', mode: 'manual', rounding: 'none', status: 'active', pausedByPlan: false },
    { code: 'GBP', mode: 'convert', rounding: 'none', status: 'removed', pausedByPlan: false },
  ],
  languages: [
    { code: 'en-IN', status: 'active', pausedByPlan: false },
    { code: 'hi-IN', status: 'active', pausedByPlan: false },
  ],
  rates: [
    { currency: 'INR', perEuro: '100', publishedOn: '2026-10-05' },
    { currency: 'USD', perEuro: '1.2', publishedOn: '2026-10-05' },
    { currency: 'AED', perEuro: '4', publishedOn: '2026-10-05' },
    { currency: 'GBP', perEuro: '0.84', publishedOn: '2026-10-05' },
  ],
  examples: [
    { currency: 'USD', publishedOn: '2026-10-05', from: { amount: '10000', currency: 'INR' }, none: { amount: '120' }, nearest: { amount: '100' }, ends99: { amount: '199' } },
    { currency: 'AED', publishedOn: '2026-10-05', from: { amount: '10000', currency: 'INR' }, none: { amount: '400' }, nearest: { amount: '400' }, ends99: { amount: '499' } },
    { currency: 'EUR', publishedOn: '2026-10-05', from: { amount: '10000', currency: 'INR' }, none: { amount: '100' }, nearest: { amount: '100' }, ends99: { amount: '199' } },
    { currency: 'GBP', publishedOn: '2026-10-04', from: { amount: '10000', currency: 'INR' }, none: { amount: '84' }, nearest: { amount: '100' }, ends99: { amount: '199' } },
  ],
}

const market = (name: string, currency: string, active = true): Pick<Market, 'name' | 'currency' | 'active'> => ({ name, currency, active })

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const dialog = () => within(document.querySelector('dialog') as HTMLElement)

const show = async (acting: Acting = owner, readOnly = false) => {
  const root = createRootRoute({ component: Outlet })
  const app = createRoute({ getParentRoute: () => root, id: '_app', loader: () => ({ acting, state: { readOnly } }), component: Outlet })
  const page = createRoute({ getParentRoute: () => app, path: '/settings', validateSearch: z.looseObject({ tab: optionalParam(z.enum(['store', 'people', 'supplier'])) }), component: SettingsPage })
  const router = createRouter({ routeTree: root.addChildren([app.addChildren([page])]), history: createMemoryHistory({ initialEntries: ['/settings'] }) })
  await act(async () => {
    render(<RouterProvider router={router} />)
  })
  await settle()
  await settle()
}

const card = (title: string) => within(screen.getByRole('region', { name: title }))

beforeEach(() => {
  api.loadStoreInfo.mockResolvedValue(info)
  api.loadLocale.mockResolvedValue(loc)
  api.loadTranslationProgress.mockResolvedValue(new Map([['hi-IN', { products: 40, untranslated: 12 }]]))
  api.saveStoreInfo.mockResolvedValue(undefined)
  api.saveCurrencies.mockResolvedValue(undefined)
  api.saveLanguages.mockResolvedValue(undefined)
  marketsApi.loadAllMarkets.mockResolvedValue([market('India', 'INR')])
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('settings', () => {
  it('are the Owner’s: anyone else is told so and nothing is read', async () => {
    await show(manager)
    expect(screen.getByRole('heading', { name: words.denied.title })).toBeTruthy()
    expect(api.loadStoreInfo).not.toHaveBeenCalled()
  })

  it('show the error with a retry that reads them again', async () => {
    api.loadStoreInfo.mockRejectedValueOnce(new Error('offline'))
    await show()
    expect(screen.getByText(words.error.title)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: words.error.retry }))
    await settle()
    expect((screen.getByLabelText(w.name) as HTMLInputElement).value).toBe('Kesari Threads')
  })

  it('let a read-only store look without changing anything', async () => {
    await show(owner, true)
    expect(screen.getByText(words.readOnly)).toBeTruthy()
    expect((screen.getByLabelText(w.name) as HTMLInputElement).readOnly).toBe(true)
    expect(screen.queryByRole('button', { name: w.saveInfo })).toBeNull()
    expect(screen.queryByRole('button', { name: w.saveCurrencies })).toBeNull()
  })
})

describe('store info', () => {
  it('names the address and tax fields in the home country’s words, and saves the card as typed', async () => {
    await show()
    expect(screen.getByLabelText('PIN code')).toBeTruthy()
    expect(screen.getByLabelText('GSTIN')).toBeTruthy()
    expect((screen.getByLabelText(w.countryLabel) as HTMLInputElement).readOnly).toBe(true)
    expect(screen.getByText('Next order: KT-1042')).toBeTruthy()
    expect((screen.getByRole('button', { name: w.saveInfo }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(w.prefix), { target: { value: 'kt2' } })
    fireEvent.change(screen.getByLabelText(w.units), { target: { value: 'imperial' } })
    fireEvent.change(screen.getByLabelText('GSTIN'), { target: { value: '08ABCDE1234F1Z5' } })
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    await settle()
    expect(api.saveStoreInfo).toHaveBeenCalledWith(expect.objectContaining({ name: 'Kesari Threads', orderPrefix: 'KT2', unitSystem: 'imperial', taxId: '08ABCDE1234F1Z5', nextOrderNumber: 1042, timeZone: 'Asia/Kolkata', address: info.address }))
    expect(screen.getByText(w.savedInfo)).toBeTruthy()
    // Saved is the card's new line: nothing left to save, and the tab isn't read again.
    expect((screen.getByRole('button', { name: w.saveInfo }) as HTMLButtonElement).disabled).toBe(true)
    expect(api.loadStoreInfo).toHaveBeenCalledTimes(1)
  })

  it('keeps what’s typed in one card when another saves', async () => {
    await show()
    fireEvent.change(screen.getByLabelText(w.name), { target: { value: 'Kesari Threads & Co' } })
    const c = card(w.currencies)
    fireEvent.change(c.getByRole('combobox', { name: w.addCurrency }), { target: { value: 'GBP' } })
    fireEvent.click(c.getByRole('button', { name: w.saveCurrencies }))
    await settle()
    expect(api.saveCurrencies).toHaveBeenCalled()
    expect((screen.getByLabelText(w.name) as HTMLInputElement).value).toBe('Kesari Threads & Co')
    expect((screen.getByRole('button', { name: w.saveInfo }) as HTMLButtonElement).disabled).toBe(false)
    expect((c.getByRole('button', { name: w.saveCurrencies }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('lets the next order number be cleared and retyped, and won’t save it empty', async () => {
    await show()
    const next = screen.getByLabelText(w.nextNumber) as HTMLInputElement
    fireEvent.change(next, { target: { value: '' } })
    expect(next.value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    expect(api.saveStoreInfo).not.toHaveBeenCalled()
    expect(document.getElementById(next.getAttribute('aria-describedby') ?? '')?.textContent).toBe(w.nextMissing)
    fireEvent.change(next, { target: { value: '2000' } })
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    await settle()
    expect(api.saveStoreInfo).toHaveBeenCalledWith(expect.objectContaining({ nextOrderNumber: 2000 }))
  })

  it('needs a name, and says why the API refused a save, keeping what was typed', async () => {
    api.saveStoreInfo.mockRejectedValue(new ApiError('INVALID_TAX_ID', 'tax'))
    await show()
    const name = screen.getByLabelText(w.name)
    fireEvent.change(name, { target: { value: ' ' } })
    // With no name the logo shows no letter, rather than one in some language.
    expect(document.querySelector('.df-set-logo-initial')?.textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    expect(api.saveStoreInfo).not.toHaveBeenCalled()
    expect(document.getElementById(name.getAttribute('aria-describedby') ?? '')?.textContent).toBe(w.nameMissing)
    fireEvent.change(name, { target: { value: 'Kesari' } })
    fireEvent.change(screen.getByLabelText('GSTIN'), { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    await settle()
    const gstin = screen.getByLabelText('GSTIN') as HTMLInputElement
    expect(document.getElementById(gstin.getAttribute('aria-describedby') ?? '')?.textContent).toBe(w.refused.INVALID_TAX_ID)
    expect(gstin.value).toBe('123')
  })

  it('shows each GSTIN refusal under the field, highlighted and scrolled to (#1865)', async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    await show()
    const gstin = screen.getByLabelText('GSTIN') as HTMLInputElement
    // 15 characters at most, a paste's spaces dropped before counting.
    fireEvent.change(gstin, { target: { value: ' 08ABCDE 1234F1Z0 ' } })
    expect(gstin.value).toBe('08ABCDE1234F1Z0')
    fireEvent.change(gstin, { target: { value: '08ABCDE1234F1Z0XYZ' } })
    expect(gstin.value).toBe('08ABCDE1234F1Z0')
    const refusals: [ApiError, string][] = [
      [new ApiError('INVALID_GSTIN_STATE', 'state', { stateCode: '99' }), 'There’s no state with code 99. Check the first two digits.'],
      [new ApiError('INVALID_GSTIN_CHECK', 'check'), w.refused.INVALID_GSTIN_CHECK],
      [new ApiError('GSTIN_OTHER_STATE', 'state', { gstinState: 'Maharashtra', storeState: 'Odisha' }), 'This GSTIN is for Maharashtra, but your store’s state is Odisha.'],
      [new ApiError('INVALID_TAX_ID', 'format'), w.refused.INVALID_TAX_ID],
    ]
    for (const [error, text] of refusals) {
      api.saveStoreInfo.mockRejectedValueOnce(error)
      fireEvent.change(gstin, { target: { value: `27ABCDE1234F1Z${refusals.findIndex(([e]) => e === error)}` } })
      fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
      await settle()
      expect(gstin.getAttribute('aria-invalid')).toBe('true')
      expect(document.getElementById(gstin.getAttribute('aria-describedby') ?? '')?.textContent).toBe(text)
      expect(document.activeElement).toBe(gstin)
      expect(card(w.title).queryByRole('alert')).toBeNull()
    }
    expect(scrolled).toHaveBeenCalledTimes(refusals.length)
  })

  it('shows the GSTIN as saved, in capitals', async () => {
    await show()
    const gstin = screen.getByLabelText('GSTIN') as HTMLInputElement
    fireEvent.change(gstin, { target: { value: '08abcde1234f1z0' } })
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    await settle()
    expect(api.saveStoreInfo).toHaveBeenCalledWith(expect.objectContaining({ taxId: '08ABCDE1234F1Z0' }))
    expect(gstin.value).toBe('08ABCDE1234F1Z0')
    expect(gstin.getAttribute('aria-invalid')).toBe('false')
  })

  it('uploads a new logo, and refuses one over 5 MB before sending it', async () => {
    editorApi.uploadPhoto.mockResolvedValue({ ok: true, assetId: 'a1' })
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
    await show()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([new Uint8Array(6_000_000)], 'big.png', { type: 'image/png' })] } })
    expect(screen.getByText('That image is 6.0 MB — the limit is 5 MB.')).toBeTruthy()
    expect(editorApi.uploadPhoto).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] } })
    await settle()
    expect(screen.getByText(w.logoNew)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: w.saveInfo }))
    await settle()
    expect(api.saveStoreInfo).toHaveBeenCalledWith(expect.objectContaining({ logoAssetId: 'a1' }))
    vi.unstubAllGlobals()
  })
})

describe('currencies', () => {
  const expectStopDialog = (code: string) => {
    expect(dialog().getByRole('heading', { name: `Stop automatic ${code} conversion?` })).toBeTruthy()
    expect(dialog().getByText(`${code} prices will no longer update automatically. You’ll need to enter a ${code} price for each product manually. Until you add a ${code} price, those products won’t be available for purchase in ${code}.`)).toBeTruthy()
    expect(dialog().getByText('Note: Previously converted prices will be kept as starting prices, so you can edit them if needed.')).toBeTruthy()
    expect(dialog().getAllByRole('button').map((b) => b.textContent)).toEqual([w.cancel, w.stopConfirm])
  }

  it('name the currency being added in the dialog that stops converting it', async () => {
    await show()
    const c = card(w.currencies)
    fireEvent.change(c.getByRole('combobox', { name: w.addCurrency }), { target: { value: 'GBP' } })
    fireEvent.click(c.getByRole('switch', { name: fillWords(w.convertNamed, { code: 'GBP' }) }))
    expectStopDialog('GBP')
  })

  it('show each one’s mode and a converted example at the reference rate, the removed ones left out', async () => {
    await show()
    const c = card(w.currencies)
    expect(c.getAllByRole('strong').map((x) => x.textContent)).toEqual(['INR', 'USD', 'AED'])
    expect(c.getByText(/₹100\.00 → \$1\.99 · reference rates from the European Central Bank, published Oct 5, 2026/)).toBeTruthy()
    expect(c.getByText(fill(w.typedNote, 'AED'))).toBeTruthy()
  })

  it('ask before typing prices instead of converting, then save the list as it stands', async () => {
    await show()
    const c = card(w.currencies)
    // Each switch names its own currency, so a screen reader can tell them apart.
    expect(['USD', 'AED'].map((code) => c.getByRole('switch', { name: fillWords(w.convertNamed, { code }) }).getAttribute('aria-checked'))).toEqual(['true', 'false'])
    fireEvent.click(c.getByRole('switch', { name: fillWords(w.convertNamed, { code: 'USD' }) }))
    expectStopDialog('USD')
    fireEvent.click(dialog().getByRole('button', { name: w.stopConfirm }))
    fireEvent.click(c.getByRole('button', { name: 'Remove AED' }))
    // Any currency with a rate can be added, the euro among them, and shows its example before it's saved.
    expect(within(c.getByRole('combobox', { name: w.addCurrency })).getByRole('option', { name: /EUR/ })).toBeTruthy()
    fireEvent.change(c.getByRole('combobox', { name: w.addCurrency }), { target: { value: 'GBP' } })
    // Dated by the rates it used, not by whichever rate the store happened to have saved.
    expect(c.getByText(/₹100\.00 → £1\.99 · reference rates from the European Central Bank, published Oct 4, 2026/)).toBeTruthy()
    fireEvent.click(c.getByRole('button', { name: w.saveCurrencies }))
    await settle()
    expect(api.saveCurrencies).toHaveBeenCalledWith([
      { code: 'USD', mode: 'manual', rounding: 'ends-99' },
      { code: 'GBP', mode: 'convert', rounding: 'ends-99' },
    ])
  })

  it('keep the chosen rounding when converting is turned off and back on (#2046)', async () => {
    await show()
    const c = card(w.currencies)
    fireEvent.change(c.getByRole('combobox', { name: w.addCurrency }), { target: { value: 'GBP' } })
    const round = () => c.getAllByRole('combobox', { name: w.round }).at(-1) as HTMLSelectElement
    expect(round().value).toBe('ends-99')
    fireEvent.change(round(), { target: { value: 'nearest' } })
    const gbp = () => c.getByRole('switch', { name: fillWords(w.convertNamed, { code: 'GBP' }) })
    fireEvent.click(gbp())
    fireEvent.click(dialog().getByRole('button', { name: w.stopConfirm }))
    fireEvent.click(gbp())
    expect(round().value).toBe('nearest')
    expect(c.getByText(/₹100\.00 → £1\.00/)).toBeTruthy()
    fireEvent.click(c.getByRole('button', { name: w.saveCurrencies }))
    await settle()
    expect(api.saveCurrencies).toHaveBeenCalledWith(expect.arrayContaining([{ code: 'GBP', mode: 'convert', rounding: 'nearest' }]))
  })

  const removeAndSave = async (...codes: string[]) => {
    const c = card(w.currencies)
    for (const code of codes) fireEvent.click(c.getByRole('button', { name: `Remove ${code}` }))
    fireEvent.click(c.getByRole('button', { name: w.saveCurrencies }))
    await settle()
    return c
  }

  it('name the markets a removed currency switches before saving, and save nothing on Cancel (#2038)', async () => {
    marketsApi.loadAllMarkets.mockResolvedValue([market('India', 'INR'), market('US', 'USD'), market('Gulf', 'AED'), market('Qatar', 'AED', false)])
    await show()
    const c = await removeAndSave('AED')
    expect(api.saveCurrencies).not.toHaveBeenCalled()
    expect(dialog().getByRole('heading', { name: 'Switch markets to INR?' })).toBeTruthy()
    expect(dialog().getByText('Markets selling in AED will switch to INR: Gulf and Qatar.')).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: w.cancel }))
    await settle()
    expect(api.saveCurrencies).not.toHaveBeenCalled()
    expect(document.querySelector('dialog')).toBeNull()
    expect(c.queryByRole('button', { name: 'Remove AED' })).toBeNull()
    const save = c.getByRole('button', { name: w.saveCurrencies }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    expect(document.activeElement).toBe(save)
  })

  it('save once the switch is agreed to, with every removed currency’s markets named (#2038)', async () => {
    marketsApi.loadAllMarkets.mockResolvedValue([market('US', 'USD'), market('Gulf', 'AED')])
    await show()
    await removeAndSave('USD', 'AED')
    expect(dialog().getByText('Markets selling in USD will switch to INR: US. Markets selling in AED will switch to INR: Gulf.')).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: w.switchConfirm }))
    await settle()
    expect(api.saveCurrencies).toHaveBeenCalledExactlyOnceWith([])
    expect(screen.getByText(w.savedCurrencies)).toBeTruthy()
  })

  it('save with no dialog when no market sells in the removed currency (#2038)', async () => {
    marketsApi.loadAllMarkets.mockResolvedValue([market('India', 'INR'), market('US', 'USD')])
    await show()
    await removeAndSave('AED')
    expect(document.querySelector('dialog')).toBeNull()
    expect(api.saveCurrencies).toHaveBeenCalledExactlyOnceWith([{ code: 'USD', mode: 'convert', rounding: 'ends-99' }])
  })

  it('save nothing when the markets can’t be read, and say so (#2038)', async () => {
    marketsApi.loadAllMarkets.mockRejectedValue(new Error('offline'))
    await show()
    const c = await removeAndSave('AED')
    expect(api.saveCurrencies).not.toHaveBeenCalled()
    expect(c.getByRole('alert').textContent).toBe(w.refused.other)
  })

  it('say what the plan allows when it refuses one more', async () => {
    api.saveCurrencies.mockRejectedValue(new ApiError('PLAN_LIMIT', 'limit', { key: 'currencies', limit: 3 }))
    await show()
    const c = card(w.currencies)
    fireEvent.change(c.getByRole('combobox', { name: w.addCurrency }), { target: { value: 'GBP' } })
    fireEvent.click(c.getByRole('button', { name: w.saveCurrencies }))
    await settle()
    expect(c.getByRole('alert').textContent).toBe('Your plan includes 3 currencies, your main one among them. Remove one, or see plans for more.')
  })
})

describe('the main currency (#1825)', () => {
  const change = () => card(w.currencies).queryByRole('button', { name: fillWords(w.changeMainNamed, { code: 'INR' }) })

  it('can change before the first order: the dialog warns, shows an example, converts and reads the tab again', async () => {
    api.changeMainCurrency.mockResolvedValue(undefined)
    await show()
    fireEvent.click(change() as HTMLElement)
    // Any currency with a rate but the main one; a manual one rounds to the nearest whole, a converted one as it rounds.
    expect(within(dialog().getByRole('combobox', { name: w.changeMainPick })).getAllByRole('option').map((o) => o.textContent)).toEqual(['AED', 'EUR', 'GBP', 'USD'])
    fireEvent.change(dialog().getByRole('combobox', { name: w.changeMainPick }), { target: { value: 'USD' } })
    expect(dialog().getByText(/^Every price will be converted from INR to USD at today’s reference rate and rounded\. This can’t be undone\. For example: ₹100\.00 → \$1\.99/)).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: w.changeMainConfirm }))
    await settle()
    await settle()
    expect(api.changeMainCurrency).toHaveBeenCalledWith('USD')
    expect(api.loadLocale).toHaveBeenCalledTimes(2)
    expect(screen.getByText(fillWords(w.changedMain, { code: 'USD' }))).toBeTruthy()
  })

  it('keeps the dialog open with the reason when the server refuses', async () => {
    api.changeMainCurrency.mockRejectedValue(new ApiError('MAIN_CURRENCY_LOCKED', 'locked'))
    await show()
    fireEvent.click(change() as HTMLElement)
    fireEvent.click(dialog().getByRole('button', { name: w.changeMainConfirm }))
    await settle()
    expect(dialog().getByText(w.refused.MAIN_CURRENCY_LOCKED)).toBeTruthy()
  })

  it('has no Change after the first order, or while the store is read-only (a Manager never sees the tab)', async () => {
    api.loadLocale.mockResolvedValue({ ...loc, pricingCurrencyLocked: true })
    await show()
    expect(change()).toBeNull()
    expect(card(w.currencies).getByText(fillWords(w.mainFixed, { code: 'INR' }))).toBeTruthy()
    cleanup()
    api.loadLocale.mockResolvedValue(loc)
    await show(owner, true)
    expect(change()).toBeNull()
  })
})

describe('languages', () => {
  it('show how much is translated, ask before removing one, and save with the main language kept', async () => {
    await show()
    const l = card(w.languages)
    expect(api.loadTranslationProgress).toHaveBeenCalledTimes(1)
    expect(api.loadTranslationProgress).toHaveBeenCalledWith(['hi-IN'])
    expect(l.getByText('28 of 40 products translated')).toBeTruthy()
    expect(l.getByText(w.mainLanguage)).toBeTruthy()
    pick(l, 'American English')
    expect(l.getByText(w.notYet)).toBeTruthy()
    fireEvent.click(l.getAllByRole('button', { name: /^Remove / })[0] as HTMLElement)
    expect(dialog().getByText(w.removeLanguageBody)).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: w.removeLanguage }))
    fireEvent.click(l.getByRole('button', { name: w.saveLanguages }))
    await settle()
    expect(api.saveLanguages).toHaveBeenCalledWith(['en-IN', 'en-US'], 'en-IN')
  })

  it('grey out Add a language and say so once every offered language is added', async () => {
    await show()
    const l = card(w.languages)
    const add = () => l.getByRole('combobox', { name: w.addLanguage }) as HTMLInputElement
    expect(add().disabled).toBe(false)
    expect(add().placeholder).toBe(w.addLanguage)
    for (const name of ['American English', 'Tamil (India)', 'French (France)']) pick(l, name)
    expect(add().disabled).toBe(true)
    expect(add().placeholder).toBe(w.noLanguagesLeft)
    fireEvent.click(l.getByRole('button', { name: 'Remove American English' }))
    fireEvent.click(dialog().getByRole('button', { name: w.removeLanguage }))
    expect(add().disabled).toBe(false)
  })

  it('list every other language A to Z, filter as you type and leave out the ones already added', async () => {
    await show()
    const l = card(w.languages)
    const field = l.getByRole('combobox', { name: w.addLanguage })
    fireEvent.click(field)
    const names = l.getAllByRole('option').map((o) => o.textContent ?? '')
    expect(names).toEqual(['American English', 'French (France)', 'Tamil (India)'])
    fireEvent.change(field, { target: { value: 'tam' } })
    expect(l.getAllByRole('option').map((o) => o.textContent)).toEqual(['Tamil (India)'])
    fireEvent.change(field, { target: { value: 'zzz' } })
    expect(l.getByText(w.noMatchingLanguage)).toBeTruthy()
  })

  it('say what the plan allows when it refuses one more language', async () => {
    api.saveLanguages.mockRejectedValue(new ApiError('PLAN_LIMIT', 'limit', { key: 'languages', limit: 2 }))
    await show()
    const l = card(w.languages)
    pick(l, 'Tamil (India)')
    fireEvent.click(l.getByRole('button', { name: w.saveLanguages }))
    await settle()
    expect(l.getByRole('alert').textContent).toBe(fillWords(w.planLimit.languages, { count: '2' }))
  })

  it('label a currency and a language paused over the plan, and keep them in the list (#1842)', async () => {
    api.loadLocale.mockResolvedValue({
      ...loc,
      currencies: loc.currencies.map((c) => (c.code === 'AED' ? { ...c, pausedByPlan: true } : c)),
      languages: loc.languages.map((l) => (l.code === 'hi-IN' ? { ...l, pausedByPlan: true } : l)),
    })
    await show()
    expect(card(w.currencies).getAllByText(w.pausedByPlan)).toHaveLength(1)
    expect(card(w.languages).getAllByRole('listitem').filter((li) => li.textContent?.includes(w.pausedByPlan)).map((li) => li.querySelector('strong')?.textContent)).toEqual(['Hindi (India)'])
  })

  it('say when the translation count couldn’t be read', async () => {
    api.loadTranslationProgress.mockRejectedValue(new Error('offline'))
    await show()
    expect(card(w.languages).getByText(w.progressFailed)).toBeTruthy()
  })
})

function pick(within: ReturnType<typeof card>, name: string) {
  const field = within.getByRole('combobox', { name: w.addLanguage })
  fireEvent.click(field)
  fireEvent.mouseDown(within.getByRole('option', { name }))
}

function fill(template: string, code: string) {
  return template.replaceAll('{code}', code)
}
