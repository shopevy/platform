// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Cookies } from '../features/profile/Cookies'
import { messages } from '../messages'
import { decide, identifyOnce, trackSignup, offersChoice, resetTrackingForTests, startTracking, trackActivated, type Visit } from './tracking'

const words = messages.profile.cookies
const visit = (over: Partial<Visit> = {}): Visit => ({ hostname: 'mystore.shopevy.com', pathname: '/sign-up', timeZone: 'Asia/Kolkata', staffTab: false, ...over })
const scripts = () => [...document.head.querySelectorAll<HTMLScriptElement>('script[src]')]
const loaded = () => scripts().map((s) => s.getAttribute('src'))
const collector = 'https://funnel-collect.dripfunnel-dev.workers.dev/s.js'
const gtm = 'https://www.googletagmanager.com/gtm.js?id=GTM-MFMTTRCQ'
const layer = () => (window as unknown as { dataLayer: unknown[] }).dataLayer
const all = (state: string) => ({ ad_storage: state, ad_user_data: state, ad_personalization: state, analytics_storage: state })

afterEach(() => {
  cleanup()
  resetTrackingForTests()
  document.head.innerHTML = ''
  localStorage.clear()
  sessionStorage.clear()
  for (const key of ['funnel', 'dataLayer']) Reflect.deleteProperty(window, key)
})

describe('whether a visit is tracked (#1986)', () => {
  it('starts India granted, by its time zone under either name, and everyone else denied', () => {
    expect(decide(visit())).toBe('granted')
    expect(decide(visit({ timeZone: 'Asia/Calcutta' }))).toBe('granted')
    expect(decide(visit({ timeZone: 'Europe/Berlin' }))).toBe('denied')
  })

  it.each(['localhost', 'store.acme.dripfunnel.dev', 'mystore.shopevy.com.evil.example', 'mystore.dripfunnel.com', 'portal.other-partner.com'])('never tracks %s', (hostname) => {
    expect(decide(visit({ hostname }))).toBe('off')
  })

  it('never tracks a staff support or impersonation tab, nor a reload in it', () => {
    expect(decide(visit({ pathname: '/support/enter' }))).toBe('off')
    expect(decide(visit({ pathname: '/impersonate/enter' }))).toBe('off')
    expect(decide(visit({ pathname: '/home', staffTab: true }))).toBe('off')
  })
})

describe('loading the scripts', () => {
  it('outside India: consent mode denied before GTM, and the collector without data-consent, so it stays cookieless and shows its banner', () => {
    expect(startTracking(visit({ timeZone: 'Europe/Berlin' }))).toBe('denied')
    expect(loaded()).toEqual([collector, gtm])
    const command = layer()[0] as IArguments
    expect(Object.prototype.toString.call(command)).toBe('[object Arguments]')
    expect([...command]).toEqual(['consent', 'default', all('denied')])
    expect(layer()[1]).toMatchObject({ event: 'gtm.js' })
    expect(scripts()[0]?.dataset).toEqual({ key: 'pk_gQcRGkglZTWEr8XS' })
  })

  it('in India: consent mode and the collector start granted', () => {
    expect(startTracking(visit())).toBe('granted')
    expect([...(layer()[0] as IArguments)]).toEqual(['consent', 'default', all('granted')])
    expect(scripts()[0]?.dataset).toEqual({ key: 'pk_gQcRGkglZTWEr8XS', consent: 'granted' })
  })

  it('queues calls until the collector arrives, and loads only once', () => {
    startTracking(visit())
    startTracking(visit())
    expect(loaded()).toEqual([collector, gtm])
    window.funnel?.identify('u1')
    expect((window.funnel as unknown as { q: unknown[] }).q).toEqual([['identify', ['u1']]])
  })

  it('loads nothing for a staff entry, which marks the tab', () => {
    expect(startTracking(visit({ pathname: '/support/enter' }))).toBe('off')
    expect(loaded()).toEqual([])
    expect('funnel' in window).toBe(false)
    expect(sessionStorage.getItem('df-untracked')).toBe('1')
  })
})

describe('the events', () => {
  it('identifies once per person, email and plan', () => {
    const identify = vi.fn()
    window.funnel = { identify, track: vi.fn(), consent: vi.fn(), showConsent: vi.fn() }
    identifyOnce('u1', 'farhan@example.com', 'Growth')
    identifyOnce('u1', 'farhan@example.com', 'Growth')
    identifyOnce('u1', 'farhan@example.com', undefined)
    expect(identify.mock.calls).toEqual([
      ['u1', { email: 'farhan@example.com', plan: 'Growth' }],
      ['u1', { email: 'farhan@example.com' }],
    ])
  })

  it('sends signup, and does nothing when the collector never loaded', () => {
    expect(() => trackSignup()).not.toThrow()
    const track = vi.fn()
    window.funnel = { identify: vi.fn(), track, consent: vi.fn(), showConsent: vi.fn() }
    trackSignup()
    expect(track.mock.calls).toEqual([['signup']])
  })

  it('sends activated once per user', () => {
    const track = vi.fn()
    window.funnel = { identify: vi.fn(), track, consent: vi.fn(), showConsent: vi.fn() }
    trackActivated('u1')
    trackActivated('u1')
    trackActivated('u2')
    expect(track.mock.calls).toEqual([
      ['activated', { feature: 'first_product' }],
      ['activated', { feature: 'first_product' }],
    ])
  })
})

describe('changing the choice later, on My profile', () => {
  it('offers the collector’s banner on the tracked host only, never in a staff tab', () => {
    expect(offersChoice(visit())).toBe(true)
    expect(offersChoice(visit({ timeZone: 'Europe/Berlin' }))).toBe(true)
    expect(offersChoice(visit({ hostname: 'mystore.dripfunnel.com' }))).toBe(false)
    expect(offersChoice(visit({ staffTab: true }))).toBe(false)
  })

  it('opens the collector’s banner again', () => {
    const { unmount } = render(<Cookies shown={false} />)
    expect(screen.queryByRole('button', { name: words.open })).toBeNull()
    unmount()
    const showConsent = vi.fn()
    window.funnel = { identify: vi.fn(), track: vi.fn(), consent: vi.fn(), showConsent }
    render(<Cookies shown />)
    fireEvent.click(screen.getByRole('button', { name: words.open }))
    expect(showConsent).toHaveBeenCalledOnce()
  })
})
