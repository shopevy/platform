// @vitest-environment happy-dom
import { ApiError } from '@dripfunnel/shared/graphql'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StorefrontMeters, StorefrontOverview } from '../../api/storefront'
import type { DesignMessage, LiveEvent, PublishRun, StudioSession } from '../../api/studio'
import { fill, messages } from '../../messages'
import type { StorefrontApi } from './storefrontApi'
import { StudioView } from './StudioView'

// The studio (FIRST-RELEASE §14; storefront AI-STUDIO §3, §8): the sandbox's states, the frame and its messages, the chat, Edit text.

const words = messages.storefront.studio
const c = words.chat
const origin = 'https://k7f3q9f2xa.webpreview.store'
const frameUrl = `${origin}/__studio/abcdefghijklmnopqrstuv/`
const ready: StudioSession = { state: 'ready', place: null, session: 'abcdefghijklmnopqrstuv', models: [], frameUrl, access: 'change', expiresAt: '2026-10-12T09:00:00Z' }
const overview: StorefrontOverview = { status: 'unpublished_changes', template: 'linen', live: { number: 12, publishedAt: '2026-10-09T10:40:00Z', template: 'linen', portalOrigin: null }, draft: { template: 'linen', changedAt: null, previewReady: true }, lastPublish: null, publishing: null }
const line = (id: string, role: DesignMessage['role'], text: string, more: Partial<DesignMessage> = {}): DesignMessage => ({ id, role, text, changed: [], imageAssetId: null, sampleUrl: null, canUndo: false, undone: false, createdAt: '2026-10-12T08:00:00Z', questions: [], answers: [], plan: null, flowState: null, build: null, ...more })
const chat = [line('m3', 'ai', 'I warmed it up.', { changed: ['Colours'], canUndo: true }), line('m2', 'user', 'Make it warmer'), line('m1', 'note', 'template:linen')]

/** The live socket as the studio sees it: `send` delivers an event; it is down until `up` says otherwise (#1237). */
const socket: { send: (e: LiveEvent) => void; up: (up: boolean) => void } = { send: () => undefined, up: () => undefined }
let seq = 0
type Unnumbered = { [K in LiveEvent['type']]: Omit<Extract<LiveEvent, { type: K }>, 'seq' | 'run'> }[LiveEvent['type']]
const typeAndSend = (text: string) => {
  const box = screen.getByRole('textbox', { name: words.chat.prompt })
  fireEvent.change(box, { target: { value: text } })
  fireEvent.keyDown(box, { key: 'Enter' })
}
const send = (run: string, e: Unnumbered) => act(() => socket.send({ ...e, seq: (seq += 1), run } as LiveEvent))

const fakeApi = () =>
  ({
    openStudioLive: vi.fn((_session: string, onEvent: (e: LiveEvent) => void, onUp: (up: boolean) => void) => {
      socket.send = onEvent
      socket.up = onUp
      return { close: vi.fn() }
    }),
    loadStudioSession: vi.fn().mockResolvedValue(ready),
    renewStudioSession: vi.fn().mockResolvedValue(undefined),
    studioActivity: vi.fn().mockResolvedValue(undefined),
    loadDesignChat: vi.fn().mockResolvedValue({ messages: chat, next: null }),
    askDesign: vi.fn().mockResolvedValue('changed'),
    answerDesignQuestions: vi.fn().mockResolvedValue('asked'),
    changeDesignPlan: vi.fn().mockResolvedValue('asked'),
    buildDesignPlan: vi.fn().mockResolvedValue('changed'),
    importDesignImage: vi.fn().mockResolvedValue('a-web'),
    cancelDesign: vi.fn().mockResolvedValue(true),
    loadLibrary: vi.fn().mockResolvedValue({ assets: [{ id: 'a-own', kind: 'image', mime: 'image/png', bytes: 1000, width: 10, height: 10, name: 'Hero photo', uses: 0, createdAt: '2026-10-29T10:00:00Z' }], next: null }),
    loadStockAvailable: vi.fn().mockResolvedValue(false),
    searchStockImages: vi.fn().mockResolvedValue([{ id: '42', source: 'pixabay', thumb: 'https://cdn.pixabay.com/t.jpg', user: 'Ana', pageUrl: 'https://pixabay.com/p/42', tags: 'linen' }]),
    useStockImage: vi.fn().mockResolvedValue('a-stock'),
    undoDesignChange: vi.fn().mockResolvedValue(undefined),
    loadDesignText: vi.fn().mockImplementation((_page: string, l: string) => Promise.resolve([{ key: 'pages:home.lead', text: l === 'en' ? 'Warm layers' : '' }])),
    saveDesignText: vi.fn().mockResolvedValue(undefined),
    loadStudioPages: vi.fn().mockResolvedValue({ product: { name: 'Kurta', slug: 'kurta' }, content: [{ title: 'FAQ', path: '/faq' }], custom: ['/about'] }),
    loadStudioLanguages: vi.fn().mockResolvedValue(['en', 'fr']),
    loadOverview: vi.fn().mockResolvedValue(overview),
    discardDraft: vi.fn().mockResolvedValue(undefined),
    uploadImage: vi.fn().mockResolvedValue({ ok: true, assetId: 'a-photo' }),
    publishDesign: vi.fn().mockResolvedValue('r1'),
    publishBefore: vi.fn().mockResolvedValue('r2'),
    loadPublishRun: vi.fn(),
    previewLink: vi.fn().mockResolvedValue('https://k7f3q9f2xa.webpreview.store/?preview=signed'),
    endPreviewLinks: vi.fn().mockResolvedValue(undefined),
  }) satisfies Partial<StorefrontApi>

type Fake = ReturnType<typeof fakeApi>
let api: Fake

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const usageOf = (over: Partial<StorefrontMeters['usage']> = {}): StorefrontMeters['usage'] => ({ ownKey: false, aiRequests: 40, aiPromptsUsed: 40, aiPromptsAllowed: 1000, buildMinutes: 12, publishesLast30Days: 2, recent: [], ...over })
let usage = usageOf()
const show = async (over: Partial<Fake> = {}, run: string | null = null) => {
  Object.assign(api, over)
  const onOverview = vi.fn()
  const onRun = vi.fn()
  await act(async () => {
    render(<StudioView overview={overview} templates={[{ key: 'linen', name: 'Linen', tag: '', description: '', demoUrl: null, current: true, forCategory: false }]} storeName="Kesari" host="www.kesari.in" api={api as unknown as StorefrontApi} onExit={vi.fn()} onOverview={onOverview} usage={usage} run={run} onRun={onRun} />)
  })
  await settle()
  return { onOverview, onRun }
}
// Test frames never load (vite.config.ts), so each stands in with a window of its own that records what it is sent.
const frameWindows = new WeakMap<HTMLIFrameElement, { postMessage: ReturnType<typeof vi.fn> }>()
const frame = () => {
  const element = screen.getByTitle(words.frameTitle) as HTMLIFrameElement
  if (!frameWindows.has(element)) {
    const win = { postMessage: vi.fn() }
    frameWindows.set(element, win)
    Object.defineProperty(element, 'contentWindow', { value: win, configurable: true })
  }
  return element
}
const post = (data: unknown, from = origin, source: unknown = frame().contentWindow) => act(() => void window.dispatchEvent(new MessageEvent('message', { origin: from, data, source: source as Window })))
const prompt = () => screen.getByRole('textbox', { name: c.prompt }) as HTMLTextAreaElement

beforeEach(() => {
  api = fakeApi()
  usage = usageOf()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the studio’s frame', () => {
  it('loads the store’s preview origin with the studio-session id in its path, never the portal host', async () => {
    await show()
    expect(frame().getAttribute('src')).toBe(frameUrl)
    expect(new URL(frame().src).origin).not.toBe(window.location.origin)
    expect(api.loadStudioSession).toHaveBeenCalledWith(null)
  })

  it('refuses a frame address on the portal’s own origin', async () => {
    await show({ loadStudioSession: vi.fn().mockResolvedValue({ ...ready, frameUrl: `${window.location.origin}/__studio/abcdefghijklmnopqrstuv/` }) })
    expect(screen.queryByTitle(words.frameTitle)).toBeNull()
    expect(screen.getByText(words.sandbox.unavailable)).toBeTruthy()
  })

  it('shows another page by the frame’s own address, and hears the page it moved to from its origin only', async () => {
    await show()
    const picker = screen.getByRole('combobox', { name: words.page }) as HTMLSelectElement
    fireEvent.change(picker, { target: { value: '/products/kurta/' } })
    expect(frame().getAttribute('src')).toBe(`${frameUrl}products/kurta/`)
    post({ type: 'df-studio:page', path: '/faq' }, 'https://evil.example.com')
    post({ type: 'df-studio:page', path: '/faq' }, origin, window)
    expect(picker.value).toBe('/products/kurta/')
    post({ type: 'df-studio:page', path: '/faq' })
    expect(picker.value).toBe('/faq')
    expect(frame().getAttribute('src')).toBe(`${frameUrl}products/kurta/`)
  })

  it('takes the frame back to a page it left by itself', async () => {
    await show()
    const before = frame()
    post({ type: 'df-studio:page', path: '/cart/' })
    const picker = screen.getByRole('combobox', { name: words.page }) as HTMLSelectElement
    expect(picker.value).toBe('/cart/')
    fireEvent.change(picker, { target: { value: '/' } })
    expect(frame()).not.toBe(before)
    expect(frame().getAttribute('src')).toBe(frameUrl)
    expect(picker.value).toBe('/')
  })

  it('lists every page of the store: core’s, the content pages and the AI’s own', async () => {
    await show()
    const picker = screen.getByRole('combobox', { name: words.page })
    const labels = within(picker).getAllByRole('option').map((o) => o.textContent)
    expect(labels).toEqual(expect.arrayContaining([words.routes.home, fill(words.routes.product, { name: 'Kurta' }), words.routes.terms, 'FAQ', '/about']))
  })

  it('takes a brief up to 10,000 characters, counting from 8,000, and won’t send past it', async () => {
    await show()
    fireEvent.change(prompt(), { target: { value: 'a'.repeat(7999) } })
    expect(screen.queryByText(/ of .* characters$/)).toBeNull()
    fireEvent.change(prompt(), { target: { value: 'a'.repeat(10_000) } })
    expect(screen.getByText(fill(c.count, { count: '10,000', max: '10,000' }))).toBeTruthy()
    expect((screen.getByRole('button', { name: c.send }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.change(prompt(), { target: { value: 'a'.repeat(10_012) } })
    expect(screen.getByText(fill(c.tooLong, { count: '12', max: '10,000' }))).toBeTruthy()
    expect(prompt().getAttribute('aria-invalid')).toBe('true')
    expect((screen.getByRole('button', { name: c.send }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    await settle()
    expect(api.askDesign).not.toHaveBeenCalled()
  })

  it('keeps the same frame when a change is accepted: the frame reloads itself (AI-STUDIO §4 step 5)', async () => {
    await show()
    const before = frame()
    fireEvent.change(prompt(), { target: { value: 'Add a reviews section' } })
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith({ text: 'Add a reviews section', imageAssetId: null, sampleUrl: null, model: null, mode: 'change', page: '/', device: 'desktop' })
    expect(frame()).toBe(before)
    expect(frame().getAttribute('src')).toBe(frameUrl)
  })

  it('opens the chat at its newest message, and stays put when earlier ones load', async () => {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    const scrolled = vi.spyOn(Element.prototype, 'scrollTop', 'set')
    await show({ loadDesignChat: vi.fn((after: string | null) => Promise.resolve(after ? { messages: [line('m0', 'user', 'Older')], next: null } : { messages: chat, next: 'p2' })) })
    expect(scrolled).toHaveBeenLastCalledWith(900)
    scrolled.mockClear()
    fireEvent.click(screen.getByRole('button', { name: words.chat.earlier }))
    await settle()
    expect(screen.getByText('Older')).toBeTruthy()
    expect(scrolled).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('opens a new frame on the page shown once a change adds a photo, which is shown to shoppers only after the change', async () => {
    await show()
    post({ type: 'df-studio:page', path: '/about/' })
    const before = frame()
    api.loadDesignChat.mockResolvedValue({ messages: [line('n2', 'note', 'photo:unsplash:Ana'), ...chat], next: null })
    typeAndSend('Use a stock photo in the hero')
    await settle()
    expect(frame()).not.toBe(before)
    expect(frame().getAttribute('src')).toBe(`${frameUrl}about/`)
    const after = frame()
    typeAndSend('Make the heading bigger')
    await settle()
    expect(frame()).toBe(after)
  })

  it('sends the model picked in the composer, and shows no picker when there is no choice', async () => {
    await show({ loadStudioSession: vi.fn().mockResolvedValue({ ...ready, models: ['claude-opus-5-5', 'claude-haiku-5-5'] }) })
    fireEvent.change(screen.getByLabelText(c.model), { target: { value: 'claude-haiku-5-5' } })
    fireEvent.change(prompt(), { target: { value: 'Add a reviews section' } })
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-haiku-5-5' }))
    cleanup()
    await show({ loadStudioSession: vi.fn().mockResolvedValue(ready) })
    expect(screen.queryByLabelText(c.model)).toBeNull()
    expect(prompt().value).toBe('')
  })
})

describe('the sandbox’s states', () => {
  it('says "Opening your studio…" while the sandbox starts, then reads it again until ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const session = vi.fn().mockResolvedValueOnce({ ...ready, state: 'starting' }).mockResolvedValue(ready)
    await show({ loadStudioSession: session })
    expect(screen.getByText(words.sandbox.opening)).toBeTruthy()
    expect(prompt().readOnly).toBe(true)
    await act(async () => void vi.advanceTimersByTime(2_000))
    await settle()
    expect(session).toHaveBeenLastCalledWith(ready.session)
    expect(screen.queryByText(words.sandbox.opening)).toBeNull()
    expect(prompt().readOnly).toBe(false)
  })

  it('gives the place in the queue as seconds', async () => {
    await show({ loadStudioSession: vi.fn().mockResolvedValue({ ...ready, state: 'queued', place: 2 }) })
    expect(screen.getByText(fill(words.sandbox.queued, { seconds: '40' }))).toBeTruthy()
  })

  it('says "Finishing your previous change…" while another tab changes the store', async () => {
    await show({ loadStudioSession: vi.fn().mockResolvedValue({ ...ready, state: 'busy' }) })
    expect(screen.getByText(words.sandbox.finishing)).toBeTruthy()
    expect(screen.queryByRole('button', { name: c.undo })).toBeNull()
  })

  it('says "Checking your change…" while a change is checked, one at a time', async () => {
    let answer: (outcome: string) => void = () => undefined
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>((resolve) => (answer = resolve))) })
    typeAndSend('make it warmer')
    await settle()
    expect(screen.getByText(words.sandbox.checking)).toBeTruthy()
    await act(async () => answer('changed'))
    await settle()
    expect(screen.queryByText(words.sandbox.checking)).toBeNull()
  })

  it('renews the session every 2 minutes, and a refused renewal ends it with Reopen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const renew = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new ApiError('SESSION_ENDED', 'Ended.'))
    await show({ renewStudioSession: renew })
    await act(async () => void vi.advanceTimersByTime(120_000))
    expect(renew).toHaveBeenCalledWith(ready.session)
    expect(screen.queryByText(words.sandbox.ended)).toBeNull()
    await act(async () => void vi.advanceTimersByTime(120_000))
    await settle()
    expect(screen.getByText(words.sandbox.ended)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: words.sandbox.reopen }))
    await settle()
    expect(api.loadStudioSession).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(words.sandbox.ended)).toBeNull()
  })

  it('keeps the session when a renewal only failed to arrive', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await show({ renewStudioSession: vi.fn().mockRejectedValue(new Error('offline')) })
    await act(async () => void vi.advanceTimersByTime(120_000))
    await settle()
    expect(screen.queryByText(words.sandbox.ended)).toBeNull()
  })

  it('wakes the sandbox on focus and typing in the chat box, at most every 30 seconds (AI-STUDIO §7, #1241)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await show()
    fireEvent.focus(prompt())
    fireEvent.change(prompt(), { target: { value: 'Make it' } })
    expect(api.studioActivity).toHaveBeenCalledTimes(1)
    await act(async () => void vi.advanceTimersByTime(30_000))
    fireEvent.change(prompt(), { target: { value: 'Make it warmer' } })
    expect(api.studioActivity).toHaveBeenCalledTimes(2)
  })
})

describe('the chat', () => {
  it('shows the requests, what changed, notes, and Undo on the latest change only', async () => {
    await show()
    expect(screen.getByText('Make it warmer')).toBeTruthy()
    expect(screen.getByText('Colours')).toBeTruthy()
    expect(screen.getByText(fill(c.notes.template, { name: 'Linen' }))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: c.undo }))
    await settle()
    expect(api.undoDesignChange).toHaveBeenCalledWith('m3')
    expect(api.loadDesignChat).toHaveBeenCalledTimes(2)
  })

  it('says the conversation is loading, never that it is empty, until it is read', async () => {
    let answer: (page: { messages: DesignMessage[]; next: null }) => void = () => undefined
    await show({ loadDesignChat: vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))) })
    expect(screen.getByText(c.loading)).toBeTruthy()
    expect(screen.queryByText(c.empty)).toBeNull()
    await act(async () => answer({ messages: [], next: null }))
    expect(screen.queryByText(c.loading)).toBeNull()
    expect(screen.getByText(c.empty)).toBeTruthy()
  })

  it('keeps its list a list: the states inside the conversation carry their roles on an inner element', async () => {
    await show({ loadDesignChat: vi.fn().mockRejectedValue(new Error('offline')) })
    const list = screen.getAllByRole('list')[0] as HTMLElement
    expect(within(list).getAllByRole('listitem').length).toBe(list.children.length)
  })

  it('says when the conversation couldn’t be read, in the conversation', async () => {
    await show({ loadDesignChat: vi.fn().mockRejectedValue(new Error('offline')) })
    expect(screen.getByRole('alert').textContent).toBe(c.loadFailed)
    expect(screen.queryByText(c.empty)).toBeNull()
  })

  it('words each provider failure reason in the error line, and an unknown one as the plain error', async () => {
    for (const [reason, text] of Object.entries(c.errorReasons)) {
      await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [line('e1', 'error', `change_failed:${reason}`), ...chat], next: null }) })
      expect(screen.getByText(text)).toBeTruthy()
      cleanup()
    }
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [line('e1', 'error', 'change_failed:SOMETHING_NEW'), ...chat], next: null }) })
    expect(screen.getByText(c.error)).toBeTruthy()
  })

  it('offers Try again on a failed change, sending the same request again', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [line('e1', 'error', 'change_failed'), ...chat], next: null }) })
    expect(screen.queryByRole('button', { name: c.retry })).toBeNull()
    fireEvent.change(prompt(), { target: { value: 'Bigger logo' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: c.retry }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledTimes(2)
    expect(api.askDesign).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Bigger logo' }))
  })

  it('says a change failed in the error line, and keeps the words when the request was refused', async () => {
    await show({ askDesign: vi.fn().mockRejectedValue(new ApiError('AI_BUDGET_REACHED', 'No.')), loadDesignChat: vi.fn().mockResolvedValue({ messages: [line('e1', 'error', 'change_failed'), ...chat], next: null }) })
    expect(screen.getByText(c.error)).toBeTruthy()
    fireEvent.change(prompt(), { target: { value: 'Bigger logo' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(c.refused.AI_BUDGET_REACHED)
    expect(prompt().value).toBe('Bigger logo')
  })

  it('never calls a change that went through refused when the read after it fails', async () => {
    await show({ loadOverview: vi.fn().mockRejectedValue(new Error('offline')) })
    fireEvent.change(prompt(), { target: { value: 'Bigger logo' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(prompt().value).toBe('')
    expect(prompt().readOnly).toBe(false)
  })

  it('sends an uploaded image and a website address with the words', async () => {
    await show()
    fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [new File(['x'], 'mood.png', { type: 'image/png' })] } })
    await settle()
    expect(api.uploadImage).toHaveBeenCalled()
    expect(screen.getByText('mood.png')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: c.addSite }))
    fireEvent.change(screen.getByLabelText(c.siteLabel), { target: { value: 'example.com' } })
    fireEvent.click(screen.getByRole('button', { name: c.add }))
    expect(screen.getByRole('alert').textContent).toBe(c.siteInvalid)
    fireEvent.change(screen.getByLabelText(c.siteLabel), { target: { value: 'https://www.example.com/shop' } })
    fireEvent.click(screen.getByRole('button', { name: c.add }))
    expect(screen.getByText('www.example.com')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith(expect.objectContaining({ text: c.attachedOnly, imageAssetId: 'a-photo', sampleUrl: 'https://www.example.com/shop' }))
  })

  it('imports an image from a web address and sends it with the words, and says why one was refused', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: c.addImageUrl }))
    fireEvent.change(screen.getByLabelText(c.imageUrlLabel), { target: { value: 'not an address' } })
    fireEvent.click(screen.getByRole('button', { name: c.add }))
    expect(screen.getByRole('alert').textContent).toBe(c.imageUrlInvalid)
    fireEvent.change(screen.getByLabelText(c.imageUrlLabel), { target: { value: 'https://cdn.example.com/a.png' } })
    fireEvent.click(screen.getByRole('button', { name: c.add }))
    await settle()
    expect(api.importDesignImage).toHaveBeenCalledWith('https://cdn.example.com/a.png')
    fireEvent.change(prompt(), { target: { value: 'Use this' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith(expect.objectContaining({ text: 'Use this', imageAssetId: 'a-web' }))
    api.importDesignImage.mockRejectedValueOnce(new ApiError('INVALID_URL', 'No.'))
    fireEvent.click(screen.getByRole('button', { name: c.addImageUrl }))
    fireEvent.change(screen.getByLabelText(c.imageUrlLabel), { target: { value: 'https://10.0.0.1/a.png' } })
    fireEvent.click(screen.getByRole('button', { name: c.add }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(c.refused.INVALID_URL)
  })

  it('asks a question in Chat mode, sending mode chat, and changes back to Change', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: c.modeChat }))
    expect(prompt().placeholder).toBe(c.placeholderChat)
    fireEvent.change(prompt(), { target: { value: 'What suits linen?' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'chat' }))
    fireEvent.click(screen.getByRole('button', { name: c.modeChange }))
    fireEvent.change(prompt(), { target: { value: 'Bigger logo' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'change' }))
  })

  it('swaps Send for Stop while a change runs, and Stop asks the server to stop it', async () => {
    let finish: (outcome: string) => void = () => undefined
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>((resolve) => (finish = resolve))) })
    fireEvent.change(prompt(), { target: { value: 'Slow one' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(screen.queryByRole('button', { name: c.send })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(c.stop) }))
    await settle()
    expect(api.cancelDesign).toHaveBeenCalledTimes(1)
    finish('cancelled')
    await settle()
    expect(screen.getByRole('button', { name: c.send })).toBeTruthy()
  })

  it('hides the free photo search without a source, and with one searches and attaches the pick', async () => {
    await show()
    expect(screen.queryByRole('button', { name: c.stock })).toBeNull()
    cleanup()
    api = fakeApi()
    api.loadStockAvailable.mockResolvedValue(true)
    await show()
    fireEvent.click(screen.getByRole('button', { name: c.stock }))
    fireEvent.change(screen.getByLabelText(c.stockSearch), { target: { value: 'linen' } })
    fireEvent.click(screen.getByRole('button', { name: c.stockGo }))
    await settle()
    expect(api.searchStockImages).toHaveBeenCalledWith('linen', 1)
    expect(screen.getByText(c.stockCredit)).toBeTruthy()
    expect(screen.getByText('Pixabay')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: fill(c.stockUse, { user: 'Ana', source: 'Pixabay' }) }))
    await settle()
    expect(api.useStockImage).toHaveBeenCalledWith('42')
    fireEvent.change(prompt(), { target: { value: 'Use it' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith(expect.objectContaining({ imageAssetId: 'a-stock' }))
  })

  it('chooses an image from the store’s assets and sends it with the words', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: c.assets }))
    await settle()
    expect(screen.queryByRole('button', { name: c.addImage })).toBeNull()
    expect(screen.getByRole('button', { name: c.assetsUpload })).toBeTruthy()
    expect(api.loadLibrary).toHaveBeenCalledWith({ after: null, kind: 'image', search: '' })
    fireEvent.click(screen.getByRole('button', { name: fill(c.assetsUse, { name: 'Hero photo' }) }))
    fireEvent.change(prompt(), { target: { value: 'Put this in the hero' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith(expect.objectContaining({ imageAssetId: 'a-own' }))
  })

  it('loads the next page of the store’s assets when the grid is scrolled to its end', async () => {
    const asset = (id: string, name: string) => ({ id, kind: 'image', mime: 'image/png', bytes: 1000, width: 10, height: 10, name, uses: 0, createdAt: '2026-10-29T10:00:00Z' })
    await show({ loadLibrary: vi.fn().mockResolvedValueOnce({ assets: [asset('a1', 'First')], next: 'c2' }).mockResolvedValueOnce({ assets: [asset('a2', 'Second')], next: null }) })
    fireEvent.click(screen.getByRole('button', { name: c.assets }))
    await settle()
    const grid = document.querySelector('.df-studio-stock-grid') as HTMLElement
    for (const [key, value] of [['scrollHeight', 500], ['clientHeight', 300], ['scrollTop', 200]] as const) Object.defineProperty(grid, key, { value, configurable: true })
    fireEvent.scroll(grid)
    await settle()
    expect(api.loadLibrary).toHaveBeenLastCalledWith({ after: 'c2', kind: 'image', search: '' })
    expect(screen.getByRole('button', { name: fill(c.assetsUse, { name: 'Second' }) })).toBeTruthy()
  })

  it('shows the picked image as a thumbnail in its chip at once, and the same file once it is uploaded', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:picked', revokeObjectURL: () => undefined }))
    await show()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await act(async () => void fireEvent.change(input, { target: { files: [new File(['x'], 'hero.png', { type: 'image/png' })] } }))
    await settle()
    const chip = screen.getByText('hero.png').closest('.df-studio-chip') as HTMLElement
    expect(chip.querySelector('img.df-studio-thumb')?.getAttribute('src')).toBe('blob:picked')
  })

  it('gives a refused change its image back, shown from the upload since its in-memory preview is gone', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:picked', revokeObjectURL: () => undefined }))
    await show({ askDesign: vi.fn().mockRejectedValue(new ApiError('INVALID_IMAGE', 'No.')) })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await act(async () => void fireEvent.change(input, { target: { files: [new File(['x'], 'hero.png', { type: 'image/png' })] } }))
    await settle()
    fireEvent.change(prompt(), { target: { value: 'Use this' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    const chip = screen.getByText('hero.png').closest('.df-studio-chip') as HTMLElement
    expect(chip.querySelector('img[src="blob:picked"]')).toBeNull()
  })

  it('takes a pasted image, and refuses one of another kind', async () => {
    await show()
    const paste = (type: string) => fireEvent.paste(prompt(), { clipboardData: { items: [{ kind: 'file', type, getAsFile: () => new File(['x'], '', { type }) }] } })
    paste('image/gif')
    expect(screen.getByRole('alert').textContent).toBe(c.refused.INVALID_IMAGE)
    paste('image/jpeg')
    await settle()
    expect(api.uploadImage).toHaveBeenCalledTimes(1)
    expect(screen.getByText(c.imageName)).toBeTruthy()
  })
})

describe('a page that threw in the frame', () => {
  it('says so until the frame shows a page again, and ignores it from another origin', async () => {
    await show()
    post({ type: 'df-studio:problem', section: 'home' }, 'https://evil.example.com')
    expect(screen.queryByText(words.sandbox.pageFailed)).toBeNull()
    post({ type: 'df-studio:problem', section: 'home' })
    expect(screen.getByText(words.sandbox.pageFailed).closest('[role="alert"]')).not.toBeNull()
    post({ type: 'df-studio:page', path: '/about' })
    expect(screen.queryByText(words.sandbox.pageFailed)).toBeNull()
  })
})

describe('Edit text', () => {
  it('opens the words the frame picked, in every language, only in Edit text mode, and saves what changed', async () => {
    await show()
    const posted = frameWindows.get(frame())?.postMessage
    post({ type: 'df-studio:text', key: 'pages:home.lead' })
    await settle()
    expect(api.loadDesignText).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: words.edit.button }))
    expect(posted).toHaveBeenCalledWith({ type: 'df-studio:edit', on: true }, origin)
    post({ type: 'df-studio:text', key: 'pages:home.lead' }, 'https://evil.example.com')
    await settle()
    expect(api.loadDesignText).not.toHaveBeenCalled()
    post({ type: 'df-studio:text', key: 'pages:home.lead' })
    await settle()
    expect(api.loadDesignText).toHaveBeenCalledWith('home', 'en')
    expect(api.loadDesignText).toHaveBeenCalledWith('home', 'fr')
    const dialog = within(screen.getByRole('dialog', { name: words.edit.title }))
    const [main, other] = dialog.getAllByRole('textbox') as HTMLTextAreaElement[]
    expect(main?.value).toBe('Warm layers')
    fireEvent.change(main as HTMLTextAreaElement, { target: { value: '' } })
    fireEvent.click(dialog.getByRole('button', { name: words.edit.save }))
    expect(dialog.getByRole('alert').textContent).toContain('main language')
    fireEvent.change(main as HTMLTextAreaElement, { target: { value: 'Warm layers' } })
    fireEvent.change(other as HTMLTextAreaElement, { target: { value: 'Couches chaudes' } })
    fireEvent.click(dialog.getByRole('button', { name: words.edit.save }))
    await settle()
    expect(api.saveDesignText).toHaveBeenCalledTimes(1)
    expect(api.saveDesignText).toHaveBeenCalledWith('fr', 'pages:home.lead', 'Couches chaudes')
    expect(screen.getByText(words.edit.saved)).toBeTruthy()
  })

  it('keeps what saved when a later language is refused, and reads the studio again', async () => {
    const save = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError('CHANGE_REFUSED', 'No.')).mockResolvedValue(undefined)
    await show({ saveDesignText: save })
    fireEvent.click(screen.getByRole('button', { name: words.edit.button }))
    post({ type: 'df-studio:text', key: 'pages:home.lead' })
    await settle()
    const dialog = within(screen.getByRole('dialog', { name: words.edit.title }))
    const [main, other] = dialog.getAllByRole('textbox') as HTMLTextAreaElement[]
    fireEvent.change(main as HTMLTextAreaElement, { target: { value: 'Cosy layers' } })
    fireEvent.change(other as HTMLTextAreaElement, { target: { value: 'Couches douillettes' } })
    fireEvent.click(dialog.getByRole('button', { name: words.edit.save }))
    await settle()
    expect(dialog.getByRole('alert').textContent).toBe(words.edit.refused.CHANGE_REFUSED)
    expect(api.loadDesignChat).toHaveBeenCalledTimes(2)
    fireEvent.click(dialog.getByRole('button', { name: words.edit.save }))
    await settle()
    expect(save.mock.calls.map((c) => c[0])).toEqual(['en', 'fr', 'fr'])
  })

  it('says the words are loading while each language is read', async () => {
    await show({ loadDesignText: vi.fn().mockReturnValue(new Promise(() => undefined)) })
    fireEvent.click(screen.getByRole('button', { name: words.edit.button }))
    post({ type: 'df-studio:text', key: 'pages:home.lead' })
    await settle()
    expect(within(screen.getByRole('dialog', { name: words.edit.title })).getByRole('status').textContent).toBe(words.edit.loading)
  })

  it('turns Edit text off when a page is picked, since the new frame starts without it', async () => {
    await show()
    const toggle = screen.getByRole('button', { name: words.edit.button })
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(screen.getByRole('combobox', { name: words.page }), { target: { value: '/cart/' } })
    expect(screen.getByRole('button', { name: words.edit.button }).getAttribute('aria-pressed')).toBe('false')
    post({ type: 'df-studio:text', key: 'pages:home.lead' })
    await settle()
    expect(api.loadDesignText).not.toHaveBeenCalled()
  })

  it('sends the merchant to Products or Store info for words the theme doesn’t hold', async () => {
    await show({ loadDesignText: vi.fn().mockResolvedValue([]) })
    fireEvent.click(screen.getByRole('button', { name: words.edit.button }))
    post({ type: 'df-studio:text', key: 'common:product.title' })
    await settle()
    expect(screen.getByText(words.edit.notHere)).toBeTruthy()
  })
})

describe('where Edit text sits', () => {
  const inHeader = () => screen.getByRole('button', { name: words.edit.button }).closest('header') !== null
  const toolbar = () => document.querySelector('.df-studio-toolbar')

  it('is in the top bar on desktop, with no preview toolbar until Edit text is on, then only the hint', async () => {
    await show()
    expect(inHeader()).toBe(true)
    expect(toolbar()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: words.edit.button }))
    expect(toolbar()?.textContent).toBe(words.edit.hint)
    expect(inHeader()).toBe(true)
  })

  it('stays in the preview toolbar on a phone', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 639px'), addEventListener: () => undefined, removeEventListener: () => undefined }))
    await show()
    fireEvent.click(screen.getByRole('tab', { name: words.panes.preview }))
    expect(inHeader()).toBe(false)
    expect(screen.getByRole('button', { name: words.edit.button }).closest('.df-studio-toolbar')).not.toBeNull()
  })
})

describe('the studio on a phone', () => {
  it('has Chat and Preview tabs, and asks for the phone layout', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 639px'), addEventListener: () => undefined, removeEventListener: () => undefined }))
    await show()
    const panel = (name: string) => document.getElementById(screen.getByRole('tab', { name }).getAttribute('aria-controls') ?? '') as HTMLElement
    expect(panel(words.panes.preview).hidden).toBe(true)
    const before = frame()
    fireEvent.keyDown(screen.getByRole('tab', { name: words.panes.chat }), { key: 'ArrowRight' })
    expect(panel(words.panes.preview).hidden).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: words.panes.preview }))
    fireEvent.click(screen.getByRole('tab', { name: words.panes.chat }))
    expect(frame()).toBe(before)
    typeAndSend('make it warmer')
    await settle()
    expect(api.askDesign).toHaveBeenCalledWith(expect.objectContaining({ device: 'phone' }))
  })
})

describe('discarding in the studio', () => {
  it('asks first, then reads the design again', async () => {
    const { onOverview } = await show()
    fireEvent.click(screen.getByRole('button', { name: messages.storefront.overview.discard }))
    expect(api.discardDraft).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog', { name: messages.storefront.overview.discardTitle })).getByRole('button', { name: messages.storefront.overview.discardConfirm }))
    await settle()
    expect(api.discardDraft).toHaveBeenCalledTimes(1)
    expect(onOverview).toHaveBeenCalledWith(overview)
  })
})

describe('publishing from the studio', () => {
  const p = words.publish
  const runOf = (step: PublishRun['step'], more: Partial<PublishRun> = {}): PublishRun => ({ id: 'r1', step, error: null, version: 13, repairAttempts: 0, checks: [], bisectMessageId: null, ...more })

  it('asks first, naming the version, the address and the way back, then follows the publish', async () => {
    const { onRun } = await show()
    fireEvent.click(screen.getByRole('button', { name: p.button }))
    expect(api.publishDesign).not.toHaveBeenCalled()
    const ask = within(screen.getByRole('dialog', { name: fill(p.title, { number: '13' }) }))
    expect(ask.getByText(`${fill(p.body, { host: 'www.kesari.in' })} ${fill(p.back, { number: '12' })}`)).toBeTruthy()
    fireEvent.click(ask.getByRole('button', { name: p.confirm }))
    await settle()
    expect(api.publishDesign).toHaveBeenCalledTimes(1)
    expect(onRun).toHaveBeenCalledWith('r1')
  })

  it('shows a refusal to publish in the error line', async () => {
    await show({ publishDesign: vi.fn().mockRejectedValue(new ApiError('NOTHING_TO_PUBLISH', 'No.')) })
    fireEvent.click(screen.getByRole('button', { name: p.button }))
    fireEvent.click(within(screen.getByRole('dialog', { name: fill(p.title, { number: '13' }) })).getByRole('button', { name: p.confirm }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(p.refused.NOTHING_TO_PUBLISH)
  })

  it('shows the steps while it runs, locks the studio, and says when the version is live', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { onRun, onOverview } = await show({ loadPublishRun: vi.fn().mockResolvedValueOnce(runOf('queued')).mockResolvedValueOnce(runOf('checking')).mockResolvedValueOnce(runOf('going_live')).mockResolvedValue(runOf('live')) }, 'r1')
    expect(screen.getByText(p.steps.queued)).toBeTruthy()
    expect(screen.queryByRole('button', { name: p.button })).toBeNull()
    expect(prompt().readOnly).toBe(true)
    await act(async () => void vi.advanceTimersByTime(2_000))
    expect(screen.getByText(p.steps.checking)).toBeTruthy()
    await act(async () => void vi.advanceTimersByTime(2_000))
    expect(screen.getByText(p.steps.going_live)).toBeTruthy()
    await act(async () => void vi.advanceTimersByTime(2_000))
    await settle()
    expect(screen.getByText(fill(p.live, { number: '13' }))).toBeTruthy()
    expect(onRun).toHaveBeenCalledWith(null)
    expect(onOverview).toHaveBeenCalled()
  })

  it('says a version is live with suggestions when only advisory checks failed, listing each one’s words (#806)', async () => {
    const checks = [
      { name: 'axe', passed: true, words: null },
      { name: 'budgets', passed: false, words: 'Home page blocks for 290 ms while loading, over 150 ms.' },
      { name: 'crawl', passed: false, words: 'A link goes nowhere.' },
    ]
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('live', { checks })) }, 'r1')
    const card = within(screen.getAllByRole('status').find((el) => el.classList.contains('df-studio-suggestions')) as HTMLElement)
    expect(card.getByText(fill(p.liveWithSuggestions, { number: '13' }))).toBeTruthy()
    expect(card.getByText('Home page blocks for 290 ms while loading, over 150 ms.')).toBeTruthy()
    expect(card.getByText('A link goes nowhere.')).toBeTruthy()
  })
  it('shows no suggestions card when every check passed', async () => {
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('live', { checks: [{ name: 'axe', passed: true, words: null }] })) }, 'r1')
    expect(screen.queryAllByRole('status').some((el) => el.classList.contains('df-studio-suggestions'))).toBe(false)
  })
  it('says what failed in a refused publish, and offers to publish everything before the change to blame', async () => {
    const checks = [{ name: 'price', passed: false, words: 'On phones the buy bar covers the price.' }, { name: 'a11y', passed: true, words: null }]
    const { onRun } = await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('failed', { checks, repairAttempts: 3, bisectMessageId: 'm2' })) }, 'r1')
    const card = within(screen.getByRole('alert'))
    expect(card.getByText(fill(p.refusedTitle, { number: '13' }))).toBeTruthy()
    expect(card.getByText(`On phones the buy bar covers the price. ${p.tried} ${p.unchanged}`)).toBeTruthy()
    expect(card.getByText(fill(p.culprit, { text: 'Make it warmer' }))).toBeTruthy()
    fireEvent.click(card.getByRole('button', { name: p.before }))
    fireEvent.click(within(screen.getByRole('dialog', { name: fill(p.title, { number: '13' }) })).getByRole('button', { name: p.confirm }))
    await settle()
    expect(api.publishBefore).toHaveBeenCalledWith('m2')
    expect(onRun).toHaveBeenCalledWith('r2')
  })

  it('offers to publish before a change only when it can name that change', async () => {
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('failed', { bisectMessageId: 'older-than-the-page' })) }, 'r1')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('button', { name: p.before })).toBeNull()
  })

  it('clears a refused publish once another change is accepted', async () => {
    const { onRun } = await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('failed', { bisectMessageId: 'm2' })) }, 'r1')
    expect(screen.getByRole('button', { name: p.before })).toBeTruthy()
    fireEvent.change(prompt(), { target: { value: 'Move the buy bar up' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenCalledTimes(1)
    expect(onRun).toHaveBeenCalledWith(null)
  })

  it.each(['build_stopped', 'report_timed_out', 'upload_timed_out'])('blames us, not the site, when the build ended without a verdict (%s)', async (error) => {
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('failed', { error, repairAttempts: 1 })) }, 'r1')
    expect(within(screen.getByRole('alert')).getByText(`${p.stopped} ${p.unchanged}`)).toBeTruthy()
  })

  it('offers nothing to publish before when no one change is to blame', async () => {
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('failed')) }, 'r1')
    expect(within(screen.getByRole('alert')).getByText(`${p.refusedFallback} ${p.unchanged}`)).toBeTruthy()
    expect(screen.queryByRole('button', { name: p.before })).toBeNull()
  })

  it('says so when a publish was rolled back after going live', async () => {
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('rolled_back', { checks: [{ name: 'checkout', passed: false, words: 'your new version broke the checkout on phones.' }] })) }, 'r1')
    expect(screen.getByRole('alert').textContent).toBe(fill(p.rolledBack, { number: '12', reason: 'your new version broke the checkout on phones.' }))
  })

  it('stops asking after five failed reads but keeps the publish and the lock, and checks again on request', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const read = vi.fn().mockRejectedValue(new Error('offline'))
    const { onRun } = await show({ loadPublishRun: read }, 'r1')
    for (let i = 0; i < 4; i += 1) await act(async () => void vi.advanceTimersByTime(2_000))
    await settle()
    expect(read).toHaveBeenCalledTimes(5)
    await act(async () => void vi.advanceTimersByTime(10_000))
    expect(read).toHaveBeenCalledTimes(5)
    expect(onRun).not.toHaveBeenCalled()
    expect(prompt().readOnly).toBe(true)
    expect(within(screen.getByRole('alert')).getByText(p.lost)).toBeTruthy()
    read.mockResolvedValue(runOf('live'))
    fireEvent.click(screen.getByRole('button', { name: p.checkAgain }))
    await settle()
    expect(read).toHaveBeenCalledTimes(6)
    expect(onRun).toHaveBeenCalledWith(null)
  })

  // FORBIDDEN means the seat no longer publishes: reading stops at once, and the renewal (not this read) ends the session.
  it('stops reading at once when a read is forbidden, keeping the publish and the lock', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const read = vi.fn().mockRejectedValue(new ApiError('FORBIDDEN', 'No.'))
    const { onRun } = await show({ loadPublishRun: read }, 'r1')
    await act(async () => void vi.advanceTimersByTime(10_000))
    expect(read).toHaveBeenCalledTimes(1)
    expect(within(screen.getByRole('alert')).getByText(p.lost)).toBeTruthy()
    expect(prompt().readOnly).toBe(true)
    expect(onRun).not.toHaveBeenCalled()
    expect(screen.queryByText(words.sandbox.ended)).toBeNull()
  })

  it('keeps the chat a list with a publish notice in it', async () => {
    await show({ loadPublishRun: vi.fn().mockResolvedValue(runOf('failed', { bisectMessageId: 'm2' })) }, 'r1')
    const list = screen.getAllByRole('list')[0] as HTMLElement
    expect([...list.children].every((item) => item.tagName === 'LI' && !item.hasAttribute('role'))).toBe(true)
    expect(within(list).getByRole('alert')).toBeTruthy()
  })

  it('ends the session at once when a read of the publish is refused, keeping the publish to check after Reopen', async () => {
    const { onRun } = await show({ loadPublishRun: vi.fn().mockRejectedValue(new ApiError('SESSION_ENDED', 'Ended.')) }, 'r1')
    expect(screen.getByText(words.sandbox.ended)).toBeTruthy()
    expect(onRun).not.toHaveBeenCalled()
  })

  it('stops following a publish that isn’t this store’s', async () => {
    const { onRun } = await show({ loadPublishRun: vi.fn().mockResolvedValue(null) }, 'r9')
    expect(onRun).toHaveBeenCalledWith(null)
  })

  it('has nothing to publish without a draft', async () => {
    cleanup()
    api.loadOverview.mockResolvedValue(overview)
    await act(async () => {
      render(<StudioView overview={{ ...overview, status: 'same_as_live', draft: null }} templates={[]} storeName="Kesari" host="www.kesari.in" api={api as unknown as StorefrontApi} onExit={vi.fn()} onOverview={vi.fn()} usage={usage} run={null} onRun={vi.fn()} />)
    })
    await settle()
    expect((screen.getByRole('button', { name: p.button }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the studio’s AI line and preview links', () => {
  const pv = words.preview

  it('says how many AI requests are left, or that the store uses its own key', async () => {
    await show()
    expect(screen.getByText(fill(words.usageLine, { left: '960' }))).toBeTruthy()
    cleanup()
    usage = usageOf({ ownKey: true, aiPromptsAllowed: null })
    await show()
    expect(screen.getByText(words.usageOwn)).toBeTruthy()
  })

  it('opens the signed preview link in a new tab that carries nothing back', async () => {
    const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() }
    const open = vi.fn().mockReturnValue(tab)
    vi.stubGlobal('open', open)
    await show()
    fireEvent.click(screen.getByRole('button', { name: pv.open }))
    await settle()
    expect(open).toHaveBeenCalledWith('', '_blank')
    expect(tab.opener).toBeNull()
    expect(tab.location.href).toBe('https://k7f3q9f2xa.webpreview.store/?preview=signed')
  })

  it('never follows a link that isn’t https, and says why a link couldn’t be made', async () => {
    const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() }
    vi.stubGlobal('open', vi.fn().mockReturnValue(tab))
    await show({ previewLink: vi.fn().mockResolvedValueOnce('javascript:alert(1)').mockRejectedValueOnce(new ApiError('NOT_CONNECTED', 'No.')) })
    fireEvent.click(screen.getByRole('button', { name: pv.open }))
    await settle()
    expect(tab.close).toHaveBeenCalledTimes(1)
    expect(tab.location.href).toBe('')
    fireEvent.click(screen.getByRole('button', { name: pv.open }))
    await settle()
    expect(tab.close).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert').textContent).toBe(pv.refused.NOT_CONNECTED)
  })

  it('ends every preview link only after asking', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: pv.more }))
    expect(screen.getByRole('button', { name: pv.more }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(screen.getByRole('button', { name: pv.end }), { key: 'Escape' })
    expect(screen.queryByRole('button', { name: pv.end })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: pv.more }))
    fireEvent.click(screen.getByRole('button', { name: pv.more }))
    fireEvent.blur(screen.getByRole('button', { name: pv.end }), { relatedTarget: prompt() })
    expect(screen.queryByRole('button', { name: pv.end })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: pv.more }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: pv.end }))
    fireEvent.click(screen.getByRole('button', { name: pv.end }))
    expect(api.endPreviewLinks).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog', { name: pv.endTitle })).getByRole('button', { name: pv.endConfirm }))
    await settle()
    expect(api.endPreviewLinks).toHaveBeenCalledTimes(1)
    expect(screen.getByText(pv.ended)).toBeTruthy()
  })

  it('offers no preview before the draft has one', async () => {
    cleanup()
    await act(async () => {
      render(<StudioView overview={{ ...overview, draft: { template: 'linen', changedAt: null, previewReady: false } }} templates={[]} storeName="Kesari" host={null} api={api as unknown as StorefrontApi} onExit={vi.fn()} onOverview={vi.fn()} usage={usage} run={null} onRun={vi.fn()} />)
    })
    await settle()
    expect(screen.queryByRole('button', { name: pv.open })).toBeNull()
  })
})

describe('the live feed (#1237)', () => {
  it('shows each step of a change as it arrives, ticks the ones before, and the AI’s summary, in place of "Checking your change…"', async () => {
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>(() => undefined)) })
    expect(api.openStudioLive).toHaveBeenCalledWith(ready.session, expect.any(Function), expect.any(Function))
    typeAndSend('make it warmer')
    await settle()
    expect(screen.getByText(words.sandbox.checking)).toBeTruthy()
    await send('r1', { type: 'step', step: 'reading' })
    await send('r1', { type: 'step', step: 'asking' })
    await send('r1', { type: 'text', text: 'I’m adding a reviews section.' })
    await send('r1', { type: 'step', step: 'checking' })
    await send('r1', { type: 'step', step: 'repairing', attempt: 1, of: 3 })
    expect(screen.queryByText(words.sandbox.checking)).toBeNull()
    const steps = screen.getAllByRole('listitem').filter((li) => li.classList.contains('df-studio-step'))
    expect(steps.map((li) => li.textContent)).toEqual([words.live.steps.reading, words.live.steps.asking, words.live.steps.checking, fill(words.live.steps.repairing, { attempt: '1', of: '3' })])
    expect(steps.map((li) => li.getAttribute('aria-current'))).toEqual([null, null, null, 'step'])
    expect(screen.getByText('I’m adding a reviews section.')).toBeTruthy()
    // The feed sits in the chat's polite live region.
    expect(steps[0]?.closest('[aria-live="polite"]')).not.toBeNull()
  })

  it('shows the AI’s own sentence above the steps, and one plain "making your changes" step, never a file name', async () => {
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>(() => undefined)) })
    await send('r5', { type: 'step', step: 'reading' })
    await send('r5', { type: 'step', step: 'asking' })
    await send('r5', { type: 'thought', text: 'I’ll make the hero warmer.' })
    await send('r5', { type: 'step', step: 'editing' })
    expect(screen.getByText('I’ll make the hero warmer.')).toBeTruthy()
    expect(screen.getByText(words.live.steps.editing)).toBeTruthy()
  })

  it('shows the merchant’s words in the chat at once and clears the box', async () => {
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>(() => undefined)) })
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'make it warmer' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    expect(box.value).toBe('')
    expect(screen.getByText('make it warmer').closest('.df-studio-user')).not.toBeNull()
  })

  it('shows the sent words once, not twice, while the change runs', async () => {
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>(() => undefined)) })
    typeAndSend('make it warmer')
    await settle()
    expect(screen.getAllByText('make it warmer').length).toBe(1)
  })

  it('keeps a friendly line changing while the AI works, so the wait never looks stuck', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>(() => undefined)) })
      await send('r6', { type: 'step', step: 'asking' })
      const line = () => document.querySelector('.df-studio-cooking')?.textContent
      expect(line()).toBe(words.live.cooking[0])
      await act(async () => {
        vi.advanceTimersByTime(3000)
      })
      expect(line()).toBe(words.live.cooking[1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('streams a chat answer word by word, announced once as "Writing an answer…"', async () => {
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>(() => undefined)) })
    await send('r2', { type: 'step', step: 'asking' })
    expect(screen.getByText(words.live.steps.asking)).toBeTruthy()
    await send('r2', { type: 'text', text: 'Linen looks ' })
    await send('r2', { type: 'text', text: 'best in calm tones' })
    expect(document.querySelector('.df-studio-stream')?.textContent).toBe('Linen looks best in calm tones')
    expect(screen.getByText(words.live.answering).getAttribute('role')).toBe('status')
    expect(screen.queryByText(words.live.steps.asking)).toBeNull()
  })

  it('follows another tab’s change and reads the chat once it ends; an ended run leaves no feed', async () => {
    await show()
    const reads = api.loadDesignChat.mock.calls.length
    await send('r3', { type: 'step', step: 'reading' })
    expect(screen.getByText(words.live.steps.reading)).toBeTruthy()
    await send('r3', { type: 'done', outcome: 'changed', messageId: 'm9' })
    await settle()
    expect(screen.queryByText(words.live.steps.reading)).toBeNull()
    expect(api.loadDesignChat.mock.calls.length).toBe(reads + 1)
    expect(api.loadOverview).toHaveBeenCalled()
  })

  it('works as before when the socket can’t connect: "Checking your change…" until the answer', async () => {
    let answer: (outcome: string) => void = () => undefined
    await show({ askDesign: vi.fn().mockReturnValue(new Promise<string>((resolve) => (answer = resolve))) })
    act(() => socket.up(false))
    typeAndSend('make it warmer')
    await settle()
    expect(screen.getByText(words.sandbox.checking)).toBeTruthy()
    await act(async () => answer('changed'))
    await settle()
    expect(screen.queryByText(words.sandbox.checking)).toBeNull()
  })
})

describe('a vague request’s questions, plan and build (#1243)', () => {
  const q = c.questions
  const plan = { header: 'logo and menu', footer: 'shipping and contact', pages: [{ page: 'home', title: 'Home', sections: ['hero with silk sarees', '3 tiles'] }, { page: 'product', title: 'Product', sections: ['large gallery'] }] }
  const asking = line('m5', 'questions', '', {
    flowState: 'open',
    questions: [
      { text: 'What should the home page lead with?', options: ['Silk sarees, your best seller', 'New arrivals'] },
      { text: 'What feeling?', options: ['Calm', 'Bold'] },
    ],
  })
  const vague = line('m4', 'user', 'Make my store look premium')
  const planned = line('m6', 'plan', 'Here is my plan.', { plan, flowState: 'open' })

  it('shows each question as a radio group of the AI’s answers, the first picked, with words of one’s own; Make the plan sends them', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [asking, vague, ...chat], next: null }), answerDesignQuestions: vi.fn().mockResolvedValue('asked') })
    const groups = screen.getAllByRole('group').filter((g) => g.classList.contains('df-studio-question'))
    expect(groups).toHaveLength(2)
    const lead = within(groups[0] as HTMLElement)
    expect((lead.getByRole('radio', { name: 'Silk sarees, your best seller' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(lead.getByRole('radio', { name: 'New arrivals' }))
    fireEvent.change(screen.getByRole('textbox', { name: fill(q.otherFor, { question: 'What feeling?' }) }), { target: { value: 'Quiet luxury' } })
    fireEvent.click(screen.getByRole('button', { name: q.answer }))
    await settle()
    expect(api.answerDesignQuestions).toHaveBeenCalledWith('m5', ['New arrivals', 'Quiet luxury'], false, null)
  })

  it('skips the questions, and shows answered ones read-only', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [asking, vague, ...chat], next: null }), answerDesignQuestions: vi.fn().mockResolvedValue('asked') })
    fireEvent.click(screen.getByRole('button', { name: q.skip }))
    await settle()
    expect(api.answerDesignQuestions).toHaveBeenCalledWith('m5', [], true, null)
    cleanup()
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [{ ...asking, flowState: 'answered', answers: ['New arrivals', 'My own'] }, vague], next: null }) })
    expect(screen.queryByRole('button', { name: q.answer })).toBeNull()
    expect(screen.getByText(q.answered)).toBeTruthy()
    expect((screen.getByRole('radio', { name: 'New arrivals' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('textbox', { name: fill(q.otherFor, { question: 'What feeling?' }) }) as HTMLInputElement).value).toBe('My own')
  })

  it('lists the plan’s pages with Build it, and sends words typed under it as a change to the plan', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [planned, vague, ...chat], next: null }), buildDesignPlan: vi.fn().mockResolvedValue('changed'), changeDesignPlan: vi.fn().mockResolvedValue('asked') })
    expect([...document.querySelectorAll('.df-studio-plan li')].map((li) => li.textContent)).toEqual(['Home hero with silk sarees and 3 tiles', 'Product large gallery', `${c.plan.header} logo and menu`, `${c.plan.footer} shipping and contact`])
    const box = screen.getByRole('textbox', { name: c.prompt })
    expect(box.getAttribute('placeholder')).toBe(c.placeholderPlan)
    fireEvent.change(box, { target: { value: 'Add a lookbook page' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.changeDesignPlan).toHaveBeenCalledWith('m6', 'Add a lookbook page', null)
    expect(api.askDesign).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: c.plan.build }))
    await settle()
    expect(api.buildDesignPlan).toHaveBeenCalledWith('m6', null)
  })

  it('shows "Building page 2 of 4: Product" over the pages and that page’s own steps; Stop asks the studio to stop', async () => {
    await show({ buildDesignPlan: vi.fn().mockReturnValue(new Promise<string>(() => undefined)), loadDesignChat: vi.fn().mockResolvedValue({ messages: [planned, vague, ...chat], next: null }) })
    fireEvent.click(screen.getByRole('button', { name: c.plan.build }))
    await settle()
    const titles = ['Home', 'Product', 'Collection', 'About']
    await send('b1', { type: 'page', index: 1, of: 4, page: 'home', titles })
    await send('b1', { type: 'step', step: 'checking' })
    await send('b1', { type: 'page', index: 2, of: 4, page: 'product', titles })
    await send('b1', { type: 'step', step: 'asking' })
    expect(screen.getByText(fill(words.live.building, { index: '2', of: '4', title: 'Product' }))).toBeTruthy()
    expect(screen.getByText(fill(words.live.pageDone, { title: 'Home' }))).toBeTruthy()
    expect(screen.getByText(fill(words.live.pageNow, { title: 'Product' }))).toBeTruthy()
    const steps = screen.getAllByRole('listitem').filter((li) => li.classList.contains('df-studio-step'))
    expect(steps.map((li) => li.textContent)).toEqual([words.live.steps.asking])
    fireEvent.click(screen.getByRole('button', { name: c.stop }))
    await settle()
    expect(api.cancelDesign).toHaveBeenCalled()
  })

  it('shows a build as one entry listing each page, with one Undo for all of it', async () => {
    const built = line('m7', 'ai', '', { canUndo: true, changed: ['Home', 'Product'], build: { stopped: true, pages: [{ page: 'home', title: 'Home', outcome: 'changed' }, { page: 'product', title: 'Product', outcome: 'changed' }, { page: 'about', title: 'About', outcome: 'left' }] } })
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [built, { ...planned, flowState: 'built' }, vague], next: null }) })
    expect(screen.getByText(fill(c.build.stopped, { built: '2', count: '3' }))).toBeTruthy()
    expect(screen.getByText(fill(c.build.outcomes.left, { title: 'About' }))).toBeTruthy()
    expect(screen.queryByRole('button', { name: c.plan.build })).toBeNull()
    expect(screen.getByText(c.plan.built)).toBeTruthy()
    expect(screen.queryByText(c.plan.building)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: c.build.undo }))
    await settle()
    expect(api.undoDesignChange).toHaveBeenCalledWith('m7')
  })

  it('says which page stopped a build: refused, or couldn’t be built', async () => {
    const pages = (outcome: 'refused' | 'failed') => [
      { page: 'home', title: 'Home', outcome: 'changed' as const },
      { page: 'product', title: 'Product', outcome },
      { page: 'about', title: 'About', outcome: 'left' as const },
    ]
    for (const outcome of ['refused', 'failed'] as const) {
      await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [line('m8', 'ai', '', { canUndo: true, build: { stopped: false, pages: pages(outcome) } }), vague], next: null }) })
      expect(screen.getByText(fill(c.build[outcome], { at: '2', count: '3', title: 'Product' }))).toBeTruthy()
      expect(screen.getByText(fill(c.build.outcomes[outcome], { title: 'Product' }))).toBeTruthy()
      cleanup()
    }
  })

  it('sends words under an open plan as a new request when an image is attached, or in Chat mode', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [planned, vague, ...chat], next: null }) })
    fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [new File(['x'], 'mood.png', { type: 'image/png' })] } })
    await settle()
    fireEvent.change(prompt(), { target: { value: 'Use this photo' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Use this photo', imageAssetId: 'a-photo', mode: 'change' }))
    fireEvent.click(screen.getByRole('button', { name: c.modeChat }))
    fireEvent.change(prompt(), { target: { value: 'Is this plan good?' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(api.askDesign).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Is this plan good?', mode: 'chat' }))
    expect(api.changeDesignPlan).not.toHaveBeenCalled()
  })

  it('words a plan that couldn’t be written, with no Try again: the questions stay open to answer again', async () => {
    const failed = line('m9', 'error', 'plan_failed')
    const reads = vi.fn().mockResolvedValueOnce({ messages: [asking, vague, ...chat], next: null }).mockResolvedValue({ messages: [failed, asking, vague, ...chat], next: null })
    await show({ loadDesignChat: reads, answerDesignQuestions: vi.fn().mockResolvedValue('failed') })
    fireEvent.click(screen.getByRole('button', { name: q.answer }))
    await settle()
    expect(screen.getByText(c.planError)).toBeTruthy()
    expect(screen.queryByRole('button', { name: c.retry })).toBeNull()
    expect(screen.getByRole('button', { name: q.answer })).toBeTruthy()
    expect(api.askDesign).not.toHaveBeenCalled()
  })

  it('says why a plan can’t be answered or changed again', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [asking, vague, ...chat], next: null }), answerDesignQuestions: vi.fn().mockRejectedValue(new ApiError('PLAN_GONE', 'Gone.')) })
    fireEvent.click(screen.getByRole('button', { name: q.answer }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(c.refused.PLAN_GONE)
    cleanup()
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [planned, vague, ...chat], next: null }), changeDesignPlan: vi.fn().mockRejectedValue(new ApiError('PLAN_CHANGES_USED', 'Used.')) })
    fireEvent.change(prompt(), { target: { value: 'Once more' } })
    fireEvent.click(screen.getByRole('button', { name: c.send }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(c.refused.PLAN_CHANGES_USED)
    expect(prompt().value).toBe('Once more')
  })

  it('shows open questions and an open plan read-only while the studio is locked', async () => {
    await show({ loadStudioSession: vi.fn().mockResolvedValue({ ...ready, state: 'busy' }), loadDesignChat: vi.fn().mockResolvedValue({ messages: [planned, asking, vague], next: null }) })
    expect(screen.getByText('Here is my plan.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: q.answer })).toBeNull()
    expect(screen.queryByRole('button', { name: q.skip })).toBeNull()
    expect(screen.queryByRole('button', { name: c.plan.build })).toBeNull()
    for (const radio of screen.getAllByRole('radio')) expect(radio.closest('fieldset')?.disabled).toBe(true)
  })
})

describe('a vague request’s messages before the studio draws them (#1243)', () => {
  it('reads questions and a plan as the AI’s words, so the chat still loads', async () => {
    await show({ loadDesignChat: vi.fn().mockResolvedValue({ messages: [line('m6', 'plan', 'Here is my plan.'), line('m5', 'questions', 'A few quick questions.'), ...chat], next: null }) })
    expect(screen.getByText('A few quick questions.')).toBeTruthy()
    expect(screen.getByText('Here is my plan.')).toBeTruthy()
    expect(screen.queryByText(c.loadFailed)).toBeNull()
  })
})
