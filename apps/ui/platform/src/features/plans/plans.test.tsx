import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Me } from '../../api/me'
import { messages } from '../../messages'
import type { PartnerRole } from '../shell/partnerRoles'
import { PlanEditor } from './PlanEditor'
import { makeLiveRefusal, withLeft } from './PlanEditorScreen'
import { UNLIMITED } from '../../api/planKeys'
import { draftOf, inputOf, isDirty, numbersWith, rowsAboveCeiling } from './planDraft'
import { makeDefaultDialog, makeLiveDialog, retireDialog, retireInput, saveDialog } from './planDialogs'
import { Plans } from './Plans'
import { growthEditors, newPlanEditor, plansPages } from './plansTestData'

const textOf = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, '’').replace(/&amp;/g, '&')
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => (match[1] ?? '').replace(/&amp;/g, '&'))
const render = async (element: ReactNode, path = '/plans') => {
  const router = createRouter({ routeTree: createRootRoute({ component: () => element }), history: createMemoryHistory({ initialEntries: [path] }) })
  await router.load()
  return renderToString(<RouterProvider router={router} />)
}
const owner: Me = { id: 'pu-1', name: 'Maya Ortiz', email: 'maya@northstar.com', role: 'partner-owner', partner: { id: 'p-1', name: 'Northstar Commerce', product: 'Northstar Shops', host: 'store.northstar.com', state: 'live' } }
const noop = () => undefined
const words = messages.plans

const editorFor = (id: 'growth' | null, role: PartnerRole = 'partner-owner') => (id === null ? newPlanEditor : growthEditors[role])

describe('the Plans list', () => {
  it('shows the Live plans with their prices per currency, the fee, trial, stores and status, and New plan for Owners', async () => {
    const html = await render(<Plans me={owner} page={plansPages['partner-owner']} forced={null} busy={false} onMakeDefault={noop} onReload={noop} />)
    const text = textOf(html)
    for (const column of Object.values(words.columns)) expect(text).toContain(column)
    expect(text).toContain('$49.00 / month · $490.00 / year')
    expect(text).toContain('CA$65.00 / month · CA$650.00 / year')
    expect(text).toContain('Shopevy’s fee $18.00 / store / month')
    expect(text).toContain('14 days')
    expect(html).toContain('<span class="df-pill df-pill--success">')
    expect(text).not.toContain('Basic (2024)')
    expect(hrefs(html)).toContain('/stores?plan=growth')
    expect(hrefs(html)).toContain('/plans/growth')
    expect(hrefs(html)).toContain('/plans/new')
    expect(text).toContain('charged by Shopevy for Northstar')
  })

  it('disables New plan with the reason for Finance, Support and Read-only', async () => {
    for (const role of ['partner-finance', 'partner-support', 'partner-read-only'] as const) {
      const html = await render(<Plans me={{ ...owner, role }} page={plansPages[role]} forced={null} busy={false} onMakeDefault={noop} onReload={noop} />)
      expect(hrefs(html)).not.toContain('/plans/new')
      expect(textOf(html)).toContain(words.refused.OWNERS_AND_ADMINS_ONLY)
    }
  })

  it('tags the default plan and gives every other Live plan a ⋮ menu for Owners and Admins', async () => {
    for (const role of ['partner-owner', 'partner-admin'] as const) {
      const html = await render(<Plans me={{ ...owner, role }} page={plansPages[role]} forced={null} busy={false} onMakeDefault={noop} onReload={noop} />)
      expect(textOf(html)).toContain(words.default)
      const menus = [...html.matchAll(/aria-label="([^"]*)" aria-haspopup="menu"/g)].map((match) => match[1])
      expect(menus).toEqual(['Growth', 'Pro'].map((plan) => words.moreActionsFor.replace('{plan}', plan)))
    }
  })

  it('shows the default to Finance, Support and Read-only with no Make default', async () => {
    for (const role of ['partner-finance', 'partner-support', 'partner-read-only'] as const) {
      const html = await render(<Plans me={{ ...owner, role }} page={plansPages[role]} forced={null} busy={false} onMakeDefault={noop} onReload={noop} />)
      expect(textOf(html)).toContain(words.default)
      expect(textOf(html)).not.toContain(words.makeDefault)
      expect(html).not.toContain('aria-haspopup="menu"')
    }
  })
})

describe('the plan editor', () => {
  const editor = editorFor('growth')
  const original = draftOf(editor.plan, editor.currencies, 14)
  const view = (props: Partial<Parameters<typeof PlanEditor>[0]> = {}) =>
    render(
      <PlanEditor me={owner} editor={editor} draft={original} original={original} quoted={editor.plan?.prices ?? []} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} {...props} />,
      '/plans/growth',
    )

  it('shows the matrix with Shopevy’s ceiling on every row and the margin from the fixture beside each price', async () => {
    const allowance = { ...original, numbers: { ...original.numbers, ai_mode: '2' } }
    const html = await view({ draft: allowance, original: allowance })
    const text = textOf(html)
    for (const row of Object.values(words.editor.rows)) expect(text).toContain(row)
    expect(text).toContain('Shopevy max 20,000')
    expect(text).toContain('Shopevy max 300 / month')
    expect(text).toContain(words.editor.poweredAllowed)
    expect(text).toContain('You keep $31.00 of $49.00')
    expect(text).toContain('Shopevy’s fee CA$24.32 / month (converted at the contract rate)')
    expect(text).toContain('44 stores are on this plan.')
    expect(text).not.toContain(words.editor.unsaved)
  })

  it('disables and greys Remove “Powered by” when the contract doesn’t allow it, and leaves it as today when it does (#1623)', async () => {
    const refused = await view({ editor: { ...editor, ceilings: { ...editor.ceilings, powered: { allowed: false, note: 'firstYear' } } } })
    expect(refused).toMatch(/<label class="df-matrix-toggle df-matrix-toggle--refused"><input type="checkbox" disabled=""/)
    const allowed = await view()
    expect(allowed).not.toContain('df-matrix-toggle--refused')
    const included = allowed.match(new RegExp(`<input type="checkbox"[^>]*>${words.editor.includedLabel}`, 'g')) ?? []
    expect(included.length).toBeGreaterThan(0)
    for (const box of included) expect(box).not.toContain('disabled')
  })

  it('keeps an already ticked Remove “Powered by” untickable when the contract refuses it, so Save can be unblocked (#1623)', async () => {
    const draft = { ...original, toggles: { ...original.toggles, powered_by_removal: true } }
    const html = await view({ editor: { ...editor, ceilings: { ...editor.ceilings, powered: { allowed: false, note: 'firstYear' } } }, draft })
    expect(html).not.toContain('df-matrix-toggle--refused')
    const box = html.match(/<input type="checkbox"[^>]*aria-describedby="ceiling-powered"[^>]*>/)?.[0] ?? ''
    expect(box).toContain('checked=""')
    expect(box).not.toContain('disabled')
    expect(textOf(html)).toContain(words.editor.poweredRefused)
  })

  it('marks a value above the ceiling, disables Save with the reason, and shows the save bar only when something changed', async () => {
    const draft = { ...original, numbers: { ...original.numbers, products: '25000' } }
    const html = await view({ draft })
    expect(isDirty(draft, original)).toBe(true)
    expect(rowsAboveCeiling(draft, editor.ceilings)).toEqual(['products'])
    expect(textOf(html)).toContain('Can’t be more than 20,000.')
    expect(textOf(html)).toContain('Products is above Shopevy’s maximum.')
    expect(textOf(html)).toContain(words.editor.unsaved)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save changes<\/button>/)
    expect(textOf(html)).toContain(words.editor.fixRows)
    expect(inputOf(draft, editor.ceilings)?.entitlements.products).toBe(25000)
  })

  it('lets a row with no Shopevy maximum take any number, and saves it', async () => {
    const open = { ...editor, ceilings: { ...editor.ceilings, amounts: { ...editor.ceilings.amounts, suppliers: null } } }
    const draft = { ...original, numbers: { ...original.numbers, suppliers: '999999' } }
    expect(rowsAboveCeiling(draft, open.ceilings)).toEqual([])
    const html = await view({ editor: open, draft })
    expect(textOf(html)).toContain(words.editor.noCeiling)
    expect(textOf(html)).not.toContain('above Shopevy’s maximum')
    expect(html).toMatch(/<button(?![^>]*disabled)[^>]*>Save changes<\/button>/)
  })

  it('shows no fee and no margin where Shopevy has no fee for a currency yet', async () => {
    const quoted = (editor.plan?.prices ?? []).map((price) => ({ ...price, fee: null, margin: { kind: 'noFee' as const } }))
    const text = textOf(await view({ quoted }))
    expect(text).toContain(words.editor.noFee)
    expect(text).not.toContain('Shopevy’s fee')
    const page = plansPages['partner-owner']
    const unfeed = { ...page, items: page.items.map((plan) => ({ ...plan, prices: plan.prices.map((price) => ({ ...price, fee: null })) })) }
    expect(textOf(await render(<Plans me={owner} page={unfeed} forced={null} busy={false} onMakeDefault={noop} onReload={noop} />))).not.toContain('Shopevy’s fee')
  })

  it('adds how many paid stores stay on the plan to the renewal and retire toasts, and nothing when none do', () => {
    for (const toast of [words.toasts.savedRenewal, words.toasts.retired]) {
      expect(withLeft(toast, 0)).toBe(toast)
      expect(withLeft(toast, 1)).toBe(`${toast} 1 store pays for its plan by subscription, so it stays on it until its Owner changes plan in Billing.`)
      expect(withLeft(toast, 1200)).toBe(`${toast} 1,200 stores pay for their plan by subscription, so they stay on it until their Owners change plan in Billing.`)
    }
  })

  it('words a refused Make live by the currency missing a price, or the plan having none', () => {
    expect(makeLiveRefusal({ ok: false, reason: 'UNPRICED_CURRENCY', currency: 'CAD' })).toContain('CAD')
    expect(makeLiveRefusal({ ok: false, reason: 'UNPRICED_CURRENCY', currency: null })).toBe(words.refused.UNPRICED)
    expect(makeLiveRefusal({ ok: false, reason: 'OWNERS_AND_ADMINS_ONLY' })).toBe(words.refused.OWNERS_AND_ADMINS_ONLY)
  })

  it('lets Finance change prices only, with the reason on the rest', async () => {
    const finance = editorFor('growth', 'partner-finance')
    const html = await render(
      <PlanEditor me={{ ...owner, role: 'partner-finance' }} editor={finance} draft={original} original={original} quoted={finance.plan?.prices ?? []} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} />,
      '/plans/growth',
    )
    expect(textOf(html)).toContain(words.editor.financeNote)
    expect(html).toMatch(/<input id="plan-name"[^>]*disabled=""/)
    expect(html).toMatch(/<input id="price-USD-monthly"(?![^>]*disabled)/)
    expect(html).toMatch(/<input class="df-matrix-input"[^>]*disabled=""/)
  })

  it('blocks a save while a limit is blank, as a new plan starts', async () => {
    const fresh = editorFor(null)
    const blank = draftOf(null, fresh.currencies, 14)
    const html = await render(
      <PlanEditor me={owner} editor={fresh} draft={{ ...blank, name: 'Scale' }} original={blank} quoted={[]} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} />,
      '/plans/new',
    )
    expect(textOf(html)).toContain('Enter a value for Products, Photos per product, Live offers at once, Staff seats, Suppliers allowed, Currencies, Languages, Riders, “Publish now” presses.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save changes<\/button>/)
    expect(inputOf({ ...blank, name: 'Scale' }, fresh.ceilings)).toBeNull()
  })

  it('says who can add a currency when the contract names none, and refuses Make live with that step, never an empty Prices card', async () => {
    const live = editorFor('growth')
    if (!live.plan) throw new Error('no plan')
    const draftPlan = { ...live.plan, status: 'draft' as const }
    const uncovered = { ...live, plan: { ...draftPlan, prices: [] }, currencies: [] }
    const none = draftOf(uncovered.plan, uncovered.currencies, 14)
    const html = await render(
      <PlanEditor me={owner} editor={uncovered} draft={none} original={none} quoted={[]} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} />,
      '/plans/growth',
    )
    const prices = /<section[^>]*aria-labelledby="plan-prices"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? ''
    expect(prices).not.toContain('<input')
    expect(textOf(prices)).toContain(words.editor.noCurrency)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Make live<\/button>/)
    expect(textOf(html.slice(html.indexOf('>Make live<')))).toContain(words.editor.noCurrency)
    const priced = { ...live, plan: draftPlan }
    const covered = draftOf(priced.plan, priced.currencies, 14)
    const ready = await render(
      <PlanEditor me={owner} editor={priced} draft={covered} original={covered} quoted={[]} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} />,
      '/plans/growth',
    )
    expect(textOf(ready)).not.toContain(words.editor.noCurrency)
    expect(ready).toMatch(/<button type="button" class="df-button">Make live<\/button>/)
  })

  describe('AI for descriptions and translations and AI design prompts (#1902)', () => {
    const fresh = editorFor(null)
    const empty = draftOf(null, fresh.currencies, 14)
    const blank = { ...empty, name: 'Scale', numbers: Object.fromEntries(Object.entries(empty.numbers).map(([key, text]) => [key, key === 'ai_prompts' || text !== '' ? text : '1'])) }
    const editorView = (draft: typeof blank, on = fresh) =>
      render(<PlanEditor me={owner} editor={on} draft={draft} original={blank} quoted={[]} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} />, '/plans/new')
    const aiRow = (html: string) => /<li><strong>AI design prompts[\s\S]*?<\/li>/.exec(html)?.[0] ?? null

    it('drops the Planned tag from AI for descriptions and translations only', async () => {
      const html = await editorView(blank)
      expect(/<strong>AI for descriptions and translations[\s\S]*?<\/strong>/.exec(html)?.[0]).not.toContain('df-matrix-planned')
      expect(html).toContain(`<span class="df-matrix-planned">${words.editor.planned}</span>`)
    })

    it('hides AI design prompts for Your own AI key and saves it as 0', async () => {
      const html = await editorView(blank)
      expect(aiRow(html)).toBeNull()
      expect(textOf(html)).not.toContain('AI design prompts')
      expect(inputOf(blank, fresh.ceilings)?.entitlements.ai_prompts).toBe(0)
    })

    it('hides it for Included and saves Shopevy’s maximum, or Unlimited where there is none', async () => {
      const included = { ...blank, numbers: numbersWith(blank, 'ai_mode', '1') }
      expect(aiRow(await editorView(included))).toBeNull()
      expect(inputOf(included, fresh.ceilings)?.entitlements.ai_prompts).toBe(1000)
      const open = { ...fresh.ceilings, amounts: { ...fresh.ceilings.amounts, ai_prompts: null } }
      expect(inputOf(included, open)?.entitlements.ai_prompts).toBe(UNLIMITED)
    })

    it('shows it for Monthly allowance, blank, with no Unlimited box, and asks for a number', async () => {
      const allowance = { ...blank, numbers: numbersWith({ ...blank, numbers: { ...blank.numbers, ai_prompts: '500' } }, 'ai_mode', '2') }
      const html = await editorView(allowance)
      const row = aiRow(html) ?? ''
      expect(row).toContain('class="df-matrix-input"')
      expect(row).not.toContain(words.editor.unlimited)
      expect(row).not.toContain('type="checkbox"')
      expect(textOf(html)).toContain('AI design prompts')
      expect(inputOf(allowance, fresh.ceilings)).toBeNull()
      expect(inputOf({ ...allowance, numbers: { ...allowance.numbers, ai_prompts: '40' } }, fresh.ceilings)?.entitlements.ai_prompts).toBe(40)
    })

    it('saves a saved plan’s hidden number by the same rule (the fixture’s Growth: own key, 200)', () => {
      const saved = draftOf(editor.plan, editor.currencies, 14)
      expect(saved.numbers.ai_prompts).toBe('200')
      expect(inputOf(saved, editor.ceilings)?.entitlements.ai_prompts).toBe(0)
      expect(inputOf({ ...saved, numbers: { ...saved.numbers, ai_mode: '1' } }, editor.ceilings)?.entitlements.ai_prompts).toBe(1000)
      expect(inputOf({ ...saved, numbers: { ...saved.numbers, ai_mode: '2' } }, editor.ceilings)?.entitlements.ai_prompts).toBe(200)
    })
  })

  it('shows Make live on a Retired plan, not Retire, and disables it while there are unsaved changes (#1855)', async () => {
    const base = editorFor('growth')
    if (!base.plan) throw new Error('no plan')
    const retired = { ...base, plan: { ...base.plan, status: 'retired' as const } }
    const saved = draftOf(retired.plan, retired.currencies, 14)
    const show = (draft: typeof saved) =>
      render(<PlanEditor me={owner} editor={retired} draft={draft} original={saved} quoted={[]} forced={null} busy={false} onDraft={noop} onSave={noop} onDiscard={noop} onMakeLive={noop} onRetire={noop} onReload={noop} />, '/plans/growth')
    const clean = await show(saved)
    expect(clean).toMatch(/<button type="button" class="df-button">Make live<\/button>/)
    expect(clean).not.toContain('Retire plan')
    expect(await show({ ...saved, description: 'Back soon' })).toMatch(/<button[^>]*disabled=""[^>]*>Make live<\/button>/)
  })

  it('confirms Make live on a Retired plan, and says which stores stay when a move was waiting (#1855)', () => {
    const plain = makeLiveDialog('Growth', null)
    expect(plain).toMatchObject({ title: 'Make Growth live again?', target: 'Growth', confirmLabel: words.dialogs.makeLive.confirm })
    expect(plain.consequence).toBe('Growth shows at signup and in Compare plans again.')
    const move = { stores: 44, to: { id: 'pro', name: 'Pro' }, on: '2026-11-01T00:00:00Z' }
    expect(makeLiveDialog('Growth', move).consequence).toMatch(/^Growth shows at signup and in Compare plans again\. 44 stores were going to move to Pro on .*2026\. They’ll stay on Growth\.$/)
    expect(makeLiveDialog('Growth', { ...move, stores: 1 }).consequence).toContain('1 store was going to move to Pro')
  })

  it('reads prices as money and keeps a half-typed one as text', () => {
    expect(inputOf({ ...original, prices: { ...original.prices, USD: { monthly: 'abc', yearly: '' } } }, editor.ceilings)).toBeNull()
  })

  it('asks before making a plan the default, naming the default it replaces', () => {
    const [starter, growth] = plansPages['partner-owner'].items
    if (!starter || !growth) throw new Error('no plans')
    const ask = makeDefaultDialog(growth, starter)
    expect(ask).toMatchObject({ title: 'Make Growth the default plan?', target: 'Growth', confirmLabel: words.dialogs.makeDefault.confirm })
    expect(ask.consequence).toBe('New stores will start their trial on Growth instead of Starter. Stores already signed up keep the plan they’re on.')
    expect(makeDefaultDialog(growth, undefined).consequence).toBe('New stores will start their trial on Growth. Stores already signed up keep the plan they’re on.')
  })

  it('asks the grandfathering question for a plan stores are on and names the stores a retirement affects', () => {
    const save = saveDialog('Growth', 44)
    expect(save.title).toBe('44 stores are on Growth. Who gets the change?')
    expect(save.choices?.[0]?.options.map((option) => option.value)).toEqual(['new', 'renewal'])
    expect(saveDialog('Scale', 0).consequence).toBe(words.dialogs.save.consequence)
    const retire = retireDialog('Growth', 44, editor)
    expect(retire.consequence).toBe('Growth disappears from signup now. 44 stores are on it.')
    expect(retire.choices?.map((choice) => choice.key)).toEqual(['keep', 'moveTo', 'on'])
    expect(retire.choices?.[1]?.when?.({ keep: 'move' })).toBe(true)
    expect(retire.choices?.[1]?.when?.({ keep: 'keep' })).toBe(false)
    expect(retireInput({ keep: 'move' })).toBeNull()
    expect(retireInput({ keep: 'move', moveTo: 'pro', on: '2026-11-01T00:00:00Z' })).toEqual({ keep: false, moveTo: 'pro', on: '2026-11-01T00:00:00Z' })
    expect(retireInput({ keep: 'keep' })).toEqual({ keep: true })
  })
})
