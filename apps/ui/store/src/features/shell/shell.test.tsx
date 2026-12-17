import { SideNav } from '@dripfunnel/shared/ui'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Brand } from '../../api/brand'
import type { Acting, Me, StoreChoice, StoreState } from '../../api/shell'
import type { Seat } from '../../nav'
import { importRun } from '../imports/importRun'
import { AppHeader } from './AppHeader'
import { navRowsFor } from './navWords'
import { StoreBanners } from './StoreBanners'
import { trialDaysLeft } from './trial'

const render = async (element: ReactNode, path = '/home') => {
  const router = createRouter({ routeTree: createRootRoute({ component: () => element }), history: createMemoryHistory({ initialEntries: [path] }) })
  await router.load()
  return renderToString(<RouterProvider router={router} />)
}

const owner: Seat = { side: 'merchant', role: 'owner' }
const manager: Seat = { side: 'merchant', role: 'manager' }
const supplier: Seat = { side: 'supplier', tier: 'vendor-orders-fulfil', admin: true }
const acting: Acting = { store: { id: 's1', name: 'Kesari Threads' }, role: 'owner', tier: null, seller: null, plan: { id: 'p1', name: 'Business' }, permissions: [] }
const day = 24 * 60 * 60 * 1000
const state = (over: Partial<StoreState>): StoreState => ({ readOnly: false, status: 'active', trialEndsAt: null, pastDueSince: null, provisioning: null, support: null, planNotice: null, ...over })
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '’').replace(/\s+/g, ' ')

describe('the store menu', () => {
  it('draws the group headings, the badges with spoken labels and Billing’s days left', async () => {
    const html = await render(<SideNav rows={navRowsFor(owner, { ordersToShip: 3, productsToApprove: 0 }, 7)} variant="bar" label="Store" footer={null} />)
    expect(html).toContain('<h2 class="df-nav-group">Catalogue</h2>')
    expect(html).toContain('<h2 class="df-nav-group">Your shop</h2>')
    expect(html).toContain('<h2 class="df-nav-group">Admin</h2>')
    expect(html).toContain('<span class="df-visually-hidden">3 orders to ship</span>')
    expect(html).not.toContain('waiting for approval')
    expect(html).toContain('<span class="df-nav-note">7 days left</span>')
  })

  it('leaves out what a role can’t use, never greys it', async () => {
    const html = await render(<SideNav rows={navRowsFor(manager, { ordersToShip: 0, productsToApprove: 0 }, null)} variant="bar" label="Store" footer={null} />)
    expect(html).not.toContain('href="/settings"')
    expect(html).not.toContain('href="/billing"')
    expect(html).not.toContain('Admin</h2>')
    const vendor = await render(<SideNav rows={navRowsFor(supplier, { ordersToShip: 1, productsToApprove: 0 }, null)} variant="bar" label="Store" footer={null} />)
    expect(text(vendor)).toContain('Your products')
    expect(text(vendor)).toContain('Your team')
    expect(vendor).not.toContain('df-nav-group')
    expect(vendor).not.toContain('disabled')
  })

  it('notes "stock only" on a Stock-only supplier’s products, and on no other tier’s (FIRST-RELEASE §3.1)', async () => {
    const stock = await render(<SideNav rows={navRowsFor({ side: 'supplier', tier: 'vendor-stock', admin: false }, { ordersToShip: 0, productsToApprove: 0 }, null)} variant="bar" label="Store" footer={null} />)
    expect(stock).toContain('<span class="df-nav-note">stock only</span>')
    const catalogue = await render(<SideNav rows={navRowsFor({ side: 'supplier', tier: 'vendor-catalogue', admin: true }, { ordersToShip: 0, productsToApprove: 0 }, null)} variant="bar" label="Store" footer={null} />)
    expect(catalogue).not.toContain('stock only')
  })
})

describe('the shell’s banners', () => {
  const banners = (seat: Seat, s: StoreState, path?: string) => render(<StoreBanners seat={seat} acting={acting} state={s} brand={null} />, path)

  it('follows a running import on every screen but Import & export itself, with the way back to it', async () => {
    const running = { id: 'i1', state: 'running', source: 'csv', products: 10, ready: 8, matched: 0, done: 3, created: 0, updated: 0, skipped: 0, failed: 0, photosPending: 0, problemCount: 0, locations: [] as string[], conversion: null, stockCounted: true, problems: [], problemsCsv: null } as const
    importRun.set({ ...running, problems: [] })
    try {
      const home = await banners(owner, state({}))
      expect(text(home)).toContain('Importing products — 3 of 8 done. Keep working — we’ll tell you when it’s finished.')
      expect(home).toContain('href="/products/import"')
      expect(text(await banners(owner, state({}), '/products/import'))).not.toContain('Importing products')
      importRun.set({ ...running, problems: [], state: 'done' })
      expect(text(await banners(owner, state({})))).not.toContain('Importing products')
    } finally {
      importRun.set(null)
    }
  })

  it('shows the Owner the trial and its plan, with Choose a plan, and nobody else', async () => {
    const trial = state({ status: 'trial', trialEndsAt: new Date(Date.now() + 7 * day - 60_000).toISOString() })
    expect(text(await banners(owner, trial))).toContain('Free trial · 7 days left. You have everything in Business. No card needed.')
    expect(await banners(owner, trial)).toContain('href="/billing"')
    expect(text(await banners(manager, trial))).not.toContain('Free trial')
  })

  it('says which plan starts when the trial ends once it is paid for, on the last day too, and asks for nothing (#1862)', async () => {
    for (const left of [7, 1]) {
      const said = text(await banners(owner, state({ status: 'trial', trialEndsAt: new Date(Date.now() + left * day - 60_000).toISOString(), trialPlan: 'Growth' })))
      expect(said).toContain('Your free trial runs until')
      expect(said).toContain('Growth starts then, with its first payment.')
      expect(said).not.toContain('No card needed')
      expect(said).not.toContain('Your trial ends tomorrow.')
    }
  })

  it('turns the last day into the warning to choose what to keep', async () => {
    const ending = state({ status: 'trial', trialEndsAt: new Date(Date.now() + day - 60_000).toISOString() })
    expect(text(await banners(owner, ending))).toContain('Your trial ends tomorrow.')
    expect(await banners(owner, ending)).toContain('href="/billing/keep"')
  })

  it('says past due is view-only, and only the Owner gets the way to pay', async () => {
    const pastDue = state({ status: 'past_due', readOnly: true })
    expect(text(await banners(owner, pastDue))).toContain('Your store is view-only.')
    expect(await banners(owner, pastDue)).toContain('href="/billing"')
    expect(await banners(manager, pastDue)).not.toContain('href="/billing"')
    const trialEnded = text(await banners(owner, { ...pastDue, trialEndsAt: '2026-10-20T00:00:00.000Z' }))
    expect(trialEnded).toContain('Your free trial ended on Oct 20, 2026.')
    expect(trialEnded).not.toContain('last payment')
    const managers = text(await banners(manager, { ...pastDue, trialEndsAt: '2026-10-20T00:00:00.000Z' }))
    expect(managers).toContain('once the store’s owner pays for a plan.')
    expect(managers).not.toContain('pay for a plan to start')
  })

  const session = (over: Partial<NonNullable<StoreState['support']>> = {}) => ({ partnerName: 'Northstar Commerce', agentFirstName: 'Priya', endsAt: new Date(Date.now() + 28 * 60_000).toISOString(), sessionId: 'ss1', access: 'read' as const, allowedBy: null, writeRequest: null, extendable: null, ...over })

  it('names the partner’s support on a support session, never Shopevy', async () => {
    const html = text(await banners(manager, state({ support: session() })))
    expect(html).toContain('Northstar Commerce support (Priya) is viewing your store. Read-only.')
    expect(html).not.toContain('Shopevy')
  })

  it('says support can make changes once allowed, and by whom, never "Read-only" (ACCESS.md §8)', async () => {
    const allowed = text(await banners(owner, state({ support: session({ access: 'write', allowedBy: 'Mo Manager' }) })))
    expect(allowed).toContain('Northstar Commerce support (Priya) can make changes in your store. For this session only, allowed by Mo Manager.')
    expect(allowed).not.toContain('Read-only')
    expect(allowed).not.toContain('Give support a code')
    expect(text(await banners(owner, state({ support: session({ access: 'write' }) })))).toContain('can make changes in your store. For this session only. Passwords')
  })

  it('shows the agent’s ask with Deny and Allow to an Owner or a Manager, and who can answer to Staff (prototype “Asks to make changes”)', async () => {
    const asked = state({ support: session({ writeRequest: { note: 'Fix the product photos', state: 'pending' } }) })
    const forOwner = await banners(owner, asked)
    expect(text(forOwner)).toContain('Read-only. Priya asks to make changes: “Fix the product photos”')
    expect(forOwner).toContain('>Deny</button>')
    expect(forOwner).toContain('>Allow</button>')
    expect(forOwner).not.toContain('>Give support a code</button>')
    expect(await banners(manager, asked)).toContain('>Allow</button>')
    const forStaff = await banners({ side: 'merchant', role: 'staff' }, asked)
    expect(text(forStaff)).toContain('Only the owner or a manager can allow it.')
    expect(forStaff).not.toContain('>Allow</button>')
  })

  it('lets the agent ask once, then says it waits, and after a Deny that it may ask again', async () => {
    const agent = async (s: StoreState) => (await render(<StoreBanners seat={owner} acting={acting} state={s} brand={null} inSupport />)).replace(/&#x27;/g, '’')
    const fresh = await agent(state({ support: session() }))
    expect(fresh).toContain('>Ask to make changes</button>')
    expect(fresh).not.toContain('>Allow</button>')
    const waiting = await agent(state({ support: session({ writeRequest: { note: 'x', state: 'pending' } }) }))
    expect(text(waiting)).toContain('You asked to make changes. The store hasn’t answered yet.')
    expect(waiting).not.toContain('>Ask to make changes</button>')
    expect(waiting).toContain('>Enter the store’s code</button>')
    const refused = await agent(state({ support: session({ writeRequest: { note: 'x', state: 'denied' } }) }))
    expect(text(refused)).toContain('The store didn’t allow changes. You can ask again')
    expect(refused).toContain('>Ask to make changes</button>')
  })

  it('gives the agent, and only the agent, End session, also once it can make changes', async () => {
    const agent = async (s: StoreState) => (await render(<StoreBanners seat={owner} acting={acting} state={s} brand={null} inSupport />)).replace(/&#x27;/g, '’')
    expect(await agent(state({ support: session() }))).toContain('>End session</button>')
    const writing = await agent(state({ support: session({ access: 'write' }) }))
    expect(writing).toContain('>End session</button>')
    expect(writing).not.toContain('>Enter the store’s code</button>')
    expect(await banners(owner, state({ support: session() }))).not.toContain('>End session</button>')
  })

  it('offers the agent Extend 30 min while its one extension is still to take (ACCESS.md §8)', async () => {
    const agent = async (s: StoreState) => await render(<StoreBanners seat={owner} acting={acting} state={s} brand={null} inSupport />)
    expect(await agent(state({ support: session({ extendable: true }) }))).toContain('>Extend 30 min</button>')
    expect(await agent(state({ support: session({ extendable: false }) }))).not.toContain('>Extend 30 min</button>')
    expect(await banners(owner, state({ support: session({ extendable: null }) }))).not.toContain('>Extend 30 min</button>')
  })

  it('offers an Owner or a Manager a code to give, not Staff or a supplier, and the agent a place to type it', async () => {
    const give = '>Give support a code</button>'
    const enter = '>Enter the store’s code</button>'
    expect(await banners(owner, state({ support: session() }))).toContain(give)
    expect(await banners(manager, state({ support: session() }))).toContain(give)
    expect(await banners({ side: 'merchant', role: 'staff' }, state({ support: session() }))).not.toContain(give)
    expect(text(await banners(supplier, state({ support: session({ sessionId: null, access: null }) })))).not.toContain('code')
    const agent = (await render(<StoreBanners seat={owner} acting={acting} state={state({ support: session() })} brand={null} inSupport />)).replace(/&#x27;/g, '’')
    expect(agent).toContain(enter)
    expect(agent).not.toContain(give)
  })

  it('shows a supplier none of the plan, trial or billing banners', async () => {
    expect(text(await banners(supplier, state({ status: null, trialEndsAt: null }))).trim()).toBe('')
  })
})

describe('the header’s Help link', () => {
  const me: Me = { id: 'u1', name: 'Priya Mehta', email: 'priya@example.com', acting: null }
  const choice: StoreChoice = { membershipId: 'm1', store: { id: 's1', name: 'Kesari Threads' }, role: 'owner', tier: null, seller: null }
  const brand = (helpUrl: string | null): Brand => ({
    productName: 'Northstar Shops',
    primaryColor: '#1B3A5B',
    accentColor: null,
    font: null,
    corner: null,
    background: null,
    files: { logoLight: null, logoDark: null, mark: null, favicon: null },
    supportEmail: 'help@northstar.shop',
    supportUrl: 'https://northstar.shop/support',
    helpUrl,
    termsUrl: null,
    privacyUrl: null,
    poweredBy: true,
    googleSignIn: false,
  })
  const header = (b: Brand | null) => render(<AppHeader me={me} seat={owner} current={choice} stores={[choice]} brand={b} menuOpen={false} onOpenMenu={() => undefined} />)

  it('opens the partner’s help-centre link in a new tab', async () => {
    const html = await header(brand('https://help.northstar.shop/shops'))
    expect(html).toContain('<a class="df-help" href="https://help.northstar.shop/shops" target="_blank" rel="noopener noreferrer">')
    expect(text(html)).toContain('Help (opens in a new tab)')
  })

  it('leaves Help out when the partner set no link, and never falls back to its support link or email', async () => {
    const html = await header(brand(null))
    expect(html).not.toContain('df-help')
    expect(html).not.toContain('northstar.shop/support')
    expect(html).not.toContain('help@northstar.shop')
    expect(html).not.toContain('help.dripfunnel')
  })

  it('leaves Help out when there is no partner look at all', async () => {
    expect(await header(null)).not.toContain('df-help')
  })
})

describe('trialDaysLeft', () => {
  it('counts today, and never goes below zero', () => {
    const now = new Date('2026-10-05T09:00:00Z')
    expect(trialDaysLeft('2026-10-12T09:00:00Z', now)).toBe(7)
    expect(trialDaysLeft('2026-10-05T10:00:00Z', now)).toBe(1)
    expect(trialDaysLeft('2026-10-01T00:00:00Z', now)).toBe(0)
    expect(trialDaysLeft(null, now)).toBeNull()
  })
})
