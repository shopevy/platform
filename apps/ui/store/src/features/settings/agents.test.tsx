// @vitest-environment happy-dom
import { ApiError } from '@dripfunnel/shared/graphql'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSettings } from '../../api/agents'
import type { Acting } from '../../api/shell'
import { messages } from '../../messages'
import { settingsSearch } from './settingsSearch'

// Settings › AI agents driven as the Owner would (docs/api/AGENTS.md §2).

const w = messages.settings.agents

const agents = vi.hoisted(() => ({ loadAgentSettings: vi.fn(), saveAgentSettings: vi.fn() }))
vi.mock('../../api/agents', async (actual) => ({ ...(await actual<typeof import('../../api/agents')>()), ...agents }))

const { SettingsPage } = await import('./SettingsPage')

const owner: Acting = { store: { id: 's1', name: 'Kesari' }, role: 'owner', tier: null, seller: null, plan: null, permissions: ['settings'] }
const stored: AgentSettings = { agentAccess: true, crossStoreListing: false, partnerAllowsCrossStore: true, mcpUrl: 'https://kesari.my-store.one/mcp', returns: { accepted: null, windowDays: null, shippingPaidBy: null, refundMethod: null } }

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

const show = async ({ readOnly = false } = {}) => {
  const root = createRootRoute({ component: Outlet })
  const app = createRoute({ getParentRoute: () => root, id: '_app', loader: () => ({ acting: owner, state: { readOnly } }), component: Outlet })
  const page = createRoute({ getParentRoute: () => app, path: '/settings', validateSearch: settingsSearch, component: SettingsPage })
  const router = createRouter({ routeTree: root.addChildren([app.addChildren([page])]), history: createMemoryHistory({ initialEntries: ['/settings?tab=agents'] }) })
  await act(async () => {
    render(<RouterProvider router={router} />)
  })
  await settle()
  await settle()
}

const toggle = (name: string) => screen.getByRole('switch', { name }) as HTMLButtonElement

beforeEach(() => {
  agents.loadAgentSettings.mockResolvedValue(stored)
  agents.saveAgentSettings.mockImplementation(async (input: Omit<AgentSettings, 'partnerAllowsCrossStore' | 'mcpUrl'>) => ({ ...stored, ...input }))
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('AI agents', () => {
  it('shows agents allowed by default, with the store’s MCP address to give Claude', async () => {
    await show()
    expect(toggle(w.access.title).getAttribute('aria-checked')).toBe('true')
    expect((screen.getByLabelText(w.connect.label) as HTMLInputElement).value).toBe('https://kesari.my-store.one/mcp')
    expect(toggle(w.cross.title).getAttribute('aria-checked')).toBe('false')
  })

  it('turns agents off and states a 14-day return window, saving it all at once', async () => {
    await show()
    fireEvent.click(toggle(w.access.title))
    fireEvent.change(screen.getByLabelText(w.returns.accepted), { target: { value: 'yes' } })
    fireEvent.change(screen.getByLabelText(w.returns.days), { target: { value: '14' } })
    fireEvent.change(screen.getByLabelText(w.returns.paidBy), { target: { value: 'customer' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: w.save }))
    })
    expect(agents.saveAgentSettings).toHaveBeenCalledWith({ agentAccess: false, crossStoreListing: false, returns: { accepted: true, windowDays: 14, shippingPaidBy: 'customer', refundMethod: null } })
    expect(screen.getByText(w.saved)).toBeTruthy()
  })

  it('says why cross-store comparison can’t be turned on, and shows the API’s refusal in its words', async () => {
    agents.loadAgentSettings.mockResolvedValue({ ...stored, partnerAllowsCrossStore: false })
    agents.saveAgentSettings.mockRejectedValue(new ApiError('CROSS_STORE_OFF', 'no'))
    await show()
    expect(toggle(w.cross.title).disabled).toBe(true)
    expect(screen.getAllByText(w.cross.off).length).toBeGreaterThan(0)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: w.save }))
    })
    expect(screen.getByRole('alert').textContent).toBe(w.refused.CROSS_STORE_OFF)
  })

  it('reads only, with nothing to save, on a read-only store', async () => {
    await show({ readOnly: true })
    expect(toggle(w.access.title).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: w.save })).toBeNull()
  })
})
