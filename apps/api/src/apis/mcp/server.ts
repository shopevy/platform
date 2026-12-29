import { graphql, type GraphQLSchema } from 'graphql'
import { agentLabelOf } from '#core/agents'
import { resolveAgentBearer } from '#auth/agentAuth'
import { hashSessionId } from '#auth/session'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import { shopOf } from '#apis/shop/access'
import {
  accountResourcePath,
  authorizationServerMetadata,
  authorizationServerPath,
  handleAuthorize,
  handleRegister,
  handleRevoke,
  handleToken,
  oauthPaths,
  protectedResourceMetadata,
  protectedResourcePath,
  signInRequired,
  type OAuthDeps,
} from './oauth'
import { answerRpc, rpc } from './rpc'
import { toolsFor, type ShopCall, type Tool } from './tools'
import { ucpProfile, ucpTools } from './ucp'
import { isFeedPath } from '#apis/shop/feeds'

// A store's remote MCP server (docs/api/AGENTS.md §3): Streamable HTTP, stateless, JSON answers only. `/mcp` is anonymous
// (search, guest cart, checkout link); `/mcp/account` needs the customer's OAuth token. Every tool runs the Shop API.

export const mcpPath = '/mcp'
export const ucpProfilePath = '/.well-known/ucp'
export const ucpMcpPath = '/ucp/mcp'
const oauthPathSet: ReadonlySet<string> = new Set(Object.values(oauthPaths))
const agentPaths = new Set([mcpPath, accountResourcePath, ucpProfilePath, ucpMcpPath, protectedResourcePath, `${protectedResourcePath}${accountResourcePath}`, authorizationServerPath, ...oauthPathSet])

/** Whether the path is one of the agent surface's: the MCP servers, OAuth and its metadata, the UCP profile and the feeds. */
export const isAgentPath = (pathname: string) => agentPaths.has(pathname) || isFeedPath(pathname)


export interface AgentDeps {
  /** The Worker's per-store budget for agents (API_RATE_LIMITER); refuses where it isn't bound. */
  allowAgentCall: (key: string) => Promise<boolean>
}

/** Every agent path on a storefront host, after the Shop API's own host lookup and limits (index.ts handleShop). */
export const handleAgentRequest = async (request: Request, url: URL, context: ShopContext, deps: AgentDeps): Promise<Response> => {
  const { sql, shopper } = shopOf(context)
  const origin = url.origin
  if (url.pathname === protectedResourcePath || url.pathname === `${protectedResourcePath}${accountResourcePath}`) return protectedResourceMetadata(origin)
  if (url.pathname === authorizationServerPath) return authorizationServerMetadata(origin)
  // A shop that turned agents off answers none of it (Settings › AI agents, §2).
  if (!shopper.agentAccess || !shopper.available) {
    return new Response(JSON.stringify({ error: 'agents_off', message: 'This shop does not take AI agents. Open its website instead.' }), { status: 403, headers: { 'content-type': 'application/json' } })
  }
  // Every limit below is per address, so a caller without one is refused, never pooled (as handleShop does).
  const address = context.facts.ip
  if (!address) return new Response(null, { status: 429, headers: { 'retry-after': '60' } })
  const signIn: OAuthDeps['signIn'] = async (source, variables) => {
    const result = await graphql({ schema: shopSchema as GraphQLSchema, source, variableValues: variables, contextValue: { ...context } })
    return { data: (result.data as Record<string, unknown> | null | undefined) ?? null, code: (result.errors?.[0]?.extensions['code'] as string | undefined) ?? (result.errors ? 'FAILED' : null) }
  }
  const oauth: OAuthDeps = { sql, storeId: shopper.context.storeId, partnerId: shopper.context.partnerId, storeName: shopper.storeName ?? url.hostname, origin, address, now: context.now, activity: context.activity, facts: context.facts, signIn }
  if (url.pathname === ucpProfilePath) return ucpProfile(origin, shopper)
  // OAuth gets the agent budget too, per store and address, beside the Shop API's per-address limit (§7).
  if (oauthPathSet.has(url.pathname) && !(await deps.allowAgentCall(`oauth:${shopper.context.storeId}:${address}`))) {
    return new Response(JSON.stringify({ error: 'slow_down', error_description: 'Too many requests to this shop. Wait a minute, then try again.' }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '60' } })
  }
  if (url.pathname === oauthPaths.register) return handleRegister(request, oauth)
  if (url.pathname === oauthPaths.authorize) return handleAuthorize(request, url, oauth)
  if (url.pathname === oauthPaths.token) return handleToken(request, oauth)
  if (url.pathname === oauthPaths.revoke) return handleRevoke(request, oauth)

  // MCP's Streamable HTTP: a browser page on another site may not drive it (DNS rebinding); no SSE stream is offered.
  const sentOrigin = request.headers.get('origin')
  if (sentOrigin && sentOrigin !== origin) return new Response(null, { status: 403 })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  const account = url.pathname === accountResourcePath
  const bearer = await resolveAgentBearer(sql, shopper.context.storeId, request, context.now())
  if (account && !bearer) return signInRequired(origin)
  const agent = bearer?.agent ?? agentLabelOf(context.facts.userAgent)
  // Keyed on the address too: a label from the User-Agent is the caller's own to vary, and one shared would pool strangers.
  if (!(await deps.allowAgentCall(`mcp:${shopper.context.storeId}:${agent}:${address}`))) return rpc(null, { error: { code: -32000, message: 'Too many requests to this shop. Wait a minute, then try again.' } }, 429)

  const call: ShopCall = async (source, variables, cartToken) => {
    const orderTokenHash = cartToken && /^[0-9a-f]{64}$/.test(cartToken) ? await hashSessionId(cartToken) : null
    // The token stands for its customer only on the read-only account endpoint; `/mcp`'s writes stay a guest's.
    const caller = { kind: 'shopper' as const, customerId: account ? (bearer?.customerId ?? null) : null, orderTokenHash }
    const scoped: ShopContext = { ...context, agent, shopper: { ...shopper, context: { ...shopper.context, caller } } }
    const result = await graphql({ schema: shopSchema as GraphQLSchema, source, variableValues: variables, contextValue: scoped })
    const error = result.errors?.[0]
    return { data: (result.data as Record<string, unknown> | null | undefined) ?? null, error: error ? { code: (error.extensions['code'] as string | undefined) ?? 'FAILED', message: error.message } : null }
  }
  const available = url.pathname === ucpMcpPath ? ucpTools : toolsFor(bearer !== null && account)

  const ucp = url.pathname === ucpMcpPath
  return answerRpc(request, {
    name: ucp ? 'shopevy-store-ucp' : 'shopevy-store',
    title: shopper.storeName ?? url.hostname,
    instructions: ucp
      ? 'UCP checkout for one store (ucp.dev 2026-08-25). complete_checkout answers requires_escalation with continue_url, where the buyer pays; this server never charges.'
      : 'This is one shop. Search, compare and quote delivery freely. Ask the customer before giving their contact or address. create_checkout returns a payment_url on the payment provider’s page: the customer pays there; this server never charges. Keep the cart_token for the customer’s cart and orders.',
    tools: available.map((t: Tool) => ({ ...t, run: (input: Record<string, unknown>) => t.run(input, call, { agent, currency: shopper.currency }) })),
  })
}
