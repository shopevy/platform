import type postgres from 'postgres'
import type { ActivityEntry, ActivityLog, RequestFacts } from './activity'
import { hashSessionId, newSessionId } from './session'
import { agentLabelFrom } from '#core/agents'
import { countAgentClientsSince, forgetRegisteredFrom, insertAgentClient, insertAgentGrant, insertAgentToken, revokeAgentToken, selectAgentClient, selectAgentToken, takeAgentGrant, type AgentClientRow } from '#db/scoped/agentAuth'
import { withSystemScope } from '#db/scoped/index'

// Agents signing in for a store's customer (docs/api/AGENTS.md §3): who may register, what a code is bound to, and what
// a token stands for. The OAuth pages and answers are apis/mcp/oauth.ts's.

const codeMs = 10 * 60_000
export const agentTokenMs = 30 * 86_400_000
/** How long registrations are counted, and so how long an address is remembered (§7). */
export const registrationMs = 3_600_000
/** New clients in that time: one caller can't use up the store's, and an assistant's servers register for many shoppers. */
const clientsAllowed = { address: 30, store: 1000 }

const agentAudit = { connected: 'customer.agent_connected', disconnected: 'customer.agent_disconnected' } as const

export interface AgentAuthDeps {
  sql: postgres.Sql
  storeId: string
  partnerId: string
  activity: ActivityLog
  facts: RequestFacts
  now: () => Date
}

const base64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

export const createAgentAuth = ({ sql, storeId, partnerId, activity, facts, now }: AgentAuthDeps) => {
  const entry = (action: string, clientName: string, customerId: string): ActivityEntry => ({
    category: 'write',
    action,
    result: 'success',
    actorKind: 'agent',
    actorId: null,
    actorLabel: agentLabelFrom(clientName),
    partnerId,
    storeId,
    customerId,
    target: { type: 'customer', id: customerId, label: 'Shopper' },
    reason: null,
    api: 'mcp',
    visibility: 'store',
    ...facts,
  })

  /** A new client, or null once this address or the store has had its share. */
  const register = async (name: string, redirectUris: readonly string[], address: string): Promise<AgentClientRow | null> => {
    const since = new Date(now().getTime() - registrationMs)
    const from = await hashSessionId(`${storeId}:${address}`)
    return withSystemScope(sql, async (tx) => {
      const recent = await countAgentClientsSince(tx, storeId, from, since)
      return recent.address >= clientsAllowed.address || recent.store >= clientsAllowed.store ? null : insertAgentClient(tx, storeId, name, redirectUris, from)
    })
  }

  const client = (id: string): Promise<AgentClientRow | null> => withSystemScope(sql, (tx) => selectAgentClient(tx, storeId, id))

  /** A one-time code for a customer who has just proved who they are, bound to its client, address and PKCE challenge. */
  const grant = async (g: { clientId: string; customerId: string; redirectUri: string; codeChallenge: string }): Promise<string> => {
    const code = newSessionId()
    await withSystemScope(sql, async (tx) => insertAgentGrant(tx, { ...g, codeHash: await hashSessionId(code), storeId, expiresAt: new Date(now().getTime() + codeMs) }))
    return code
  }

  /** The access token a code buys, once; null for a code used, expired or not this client's. */
  const exchange = async (a: { code: string; clientId: string; redirectUri: string; codeVerifier: string }): Promise<string | null> => {
    const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(a.codeVerifier)))
    return withSystemScope(sql, async (tx) => {
      const taken = await takeAgentGrant(tx, storeId, await hashSessionId(a.code), now())
      if (!taken || taken.client_id !== a.clientId || taken.redirect_uri !== a.redirectUri || taken.code_challenge !== challenge) return null
      const owner = await selectAgentClient(tx, storeId, taken.client_id)
      if (!owner) return null
      const token = newSessionId()
      await insertAgentToken(tx, { tokenHash: await hashSessionId(token), clientId: taken.client_id, storeId, customerId: taken.customer_id, expiresAt: new Date(now().getTime() + agentTokenMs) })
      await activity.record(tx, entry(agentAudit.connected, owner.client_name, taken.customer_id))
      return token
    })
  }

  /** Ends a token its client gives up; nothing happens for one not live here. */
  const revoke = async (token: string, clientId: string | null): Promise<void> => {
    const tokenHash = await hashSessionId(token)
    await withSystemScope(sql, async (tx) => {
      const ended = await revokeAgentToken(tx, storeId, tokenHash, clientId, now())
      if (ended) await activity.record(tx, entry(agentAudit.disconnected, ended.client_name, ended.customer_id))
    })
  }

  return { register, client, grant, exchange, revoke }
}

/** The customer and the agent a bearer token stands for, in this store; null for none or one not valid here. */
export const resolveAgentBearer = async (sql: postgres.Sql, storeId: string, request: Request, now: Date): Promise<{ customerId: string; agent: string } | null> => {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return null
  const row = await withSystemScope(sql, async (tx) => selectAgentToken(tx, storeId, await hashSessionId(token), now))
  return row ? { customerId: row.customer_id, agent: agentLabelFrom(row.client_name) } : null
}
