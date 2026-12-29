import type postgres from 'postgres'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import { z } from 'zod'
import { hashSessionId, newSessionId } from '#auth/session'
import { agentLabelFrom } from '#core/agents'
import { resolveShopperSession } from '#auth/shopperAuth'
import { countAgentClientsSince, forgetRegisteredFrom, insertAgentClient, insertAgentGrant, insertAgentToken, revokeAgentToken, selectAgentClient, selectAgentToken, takeAgentGrant } from '#db/scoped/agentAuth'
import { withSystemScope } from '#db/scoped/index'

// OAuth 2.1 for agents acting for a store's signed-in customer (docs/api/AGENTS.md §3; MCP's authorization spec): the
// store's own host is both the authorization server and the resource. Public clients register themselves; codes are
// bound to their PKCE challenge; the customer proves their email or number with the storefront's own sign-in code.

export const accountResourcePath = '/mcp/account'
export const oauthPaths = { register: '/oauth/register', authorize: '/oauth/authorize', token: '/oauth/token', revoke: '/oauth/revoke' } as const
export const protectedResourcePath = '/.well-known/oauth-protected-resource'
export const authorizationServerPath = '/.well-known/oauth-authorization-server'

const codeMs = 10 * 60_000
const tokenMs = 30 * 86_400_000
/** New clients an hour (§7): one caller can't use up the store's, and an assistant's servers register for many shoppers. */
const clientsPerHour = { address: 30, store: 1000 }
const scope = 'orders.read'

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
const oauthError = (status: number, error: string, description: string) => json(status, { error, error_description: description })

export const protectedResourceMetadata = (origin: string) =>
  json(200, { resource: `${origin}${accountResourcePath}`, authorization_servers: [origin], scopes_supported: [scope], bearer_methods_supported: ['header'] })

export const authorizationServerMetadata = (origin: string) =>
  json(200, {
    issuer: origin,
    authorization_endpoint: `${origin}${oauthPaths.authorize}`,
    token_endpoint: `${origin}${oauthPaths.token}`,
    registration_endpoint: `${origin}${oauthPaths.register}`,
    revocation_endpoint: `${origin}${oauthPaths.revoke}`,
    revocation_endpoint_auth_methods_supported: ['none'],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [scope],
  })

/** The 401 that tells an MCP client where to sign in (RFC 9728). */
export const signInRequired = (origin: string) =>
  json(401, { error: 'invalid_token', error_description: 'Sign in to this shop to see your orders.' }, { 'www-authenticate': `Bearer resource_metadata="${origin}${protectedResourcePath}${accountResourcePath}", scope="${scope}"` })

// An https address, or a loopback http one for a desktop client (RFC 8252); never a fragment.
const redirectUri = z
  .string()
  .max(500)
  .refine((u) => {
    if (!URL.canParse(u)) return false
    const url = new URL(u)
    return url.hash === '' && (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  })
const registration = z.object({ client_name: z.string().min(1).max(100).optional(), redirect_uris: z.array(redirectUri).min(1).max(5) })

export interface OAuthDeps {
  sql: postgres.Sql
  storeId: string
  partnerId: string
  storeName: string
  origin: string
  /** The caller's address, kept as a hash for the hour it is counted over. */
  address: string
  now: () => Date
  activity: ActivityLog
  facts: RequestFacts
  /** Runs the storefront's sign-in code mutations as the Shop API would (its limits and log included). */
  signIn: (source: string, variables: Record<string, unknown>) => Promise<{ data: Record<string, unknown> | null; code: string | null }>
}

export const handleRegister = async (request: Request, deps: OAuthDeps): Promise<Response> => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  const body: unknown = await request.json().catch(() => null)
  const parsed = registration.safeParse(body)
  if (!parsed.success) return oauthError(400, 'invalid_client_metadata', 'redirect_uris must be https addresses (or loopback http).')
  const name = parsed.data.client_name ?? 'AI agent'
  const since = new Date(deps.now().getTime() - 3_600_000)
  const from = await hashSessionId(`${deps.storeId}:${deps.address}`)
  const client = await withSystemScope(deps.sql, async (tx) => {
    await forgetRegisteredFrom(tx, deps.storeId, since)
    const recent = await countAgentClientsSince(tx, deps.storeId, from, since)
    return recent.address >= clientsPerHour.address || recent.store >= clientsPerHour.store ? null : insertAgentClient(tx, deps.storeId, name, parsed.data.redirect_uris, from)
  })
  if (!client) return oauthError(429, 'slow_down', 'Too many apps registered at this shop in the last hour. Try again later.')
  return json(201, { client_id: client.id, client_name: client.client_name, redirect_uris: client.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'] })
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The sign-in and consent page: plain, labelled, keyboard-usable and never framed. English only until the API has the store's messages. */
// `redirectTo` is the client's registered origin: browsers apply form-action to the 302 that ends a form post too.
const page = (title: string, body: string, status = 200, redirectTo: string | null = null) =>
  new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title>
<style>body{font:16px system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#1d2430}label{display:block;margin:1rem 0 .25rem;font-weight:600}input{width:100%;padding:.6rem;font:inherit;box-sizing:border-box}button{margin-top:1.25rem;padding:.7rem 1.2rem;font:inherit;font-weight:600}p.err{color:#a4161a}</style>
</head><body><main>${body}</main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${redirectTo ? ` ${redirectTo}` : ''}; frame-ancestors 'none'`, 'x-frame-options': 'DENY' } },
  )

const authorizeParams = z.object({
  response_type: z.literal('code'),
  client_id: z.uuid(),
  redirect_uri: z.string().max(500),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(500).optional(),
})
type AuthorizeParams = z.infer<typeof authorizeParams>

const hidden = (p: AuthorizeParams) =>
  Object.entries(p)
    .filter((e): e is [string, string] => typeof e[1] === 'string')
    .map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`)
    .join('')

const channelOf = (to: string) => (to.trim().startsWith('+') ? 'PHONE' : 'EMAIL')

export const handleAuthorize = async (request: Request, url: URL, deps: OAuthDeps): Promise<Response> => {
  const form = request.method === 'POST' ? Object.fromEntries((await request.formData().catch(() => new FormData())).entries()) : Object.fromEntries(url.searchParams.entries())
  const params = authorizeParams.safeParse(form)
  if (!params.success) return page('Can’t sign in', '<h1>This sign-in link isn’t valid</h1><p>Go back to your assistant and connect again.</p>', 400)
  const p = params.data
  const client = await withSystemScope(deps.sql, (tx) => selectAgentClient(tx, deps.storeId, p.client_id))
  // An unknown client or address is never redirected to: the page says so instead (OAuth 2.1 §4.1.2.1).
  if (!client || !client.redirect_uris.includes(p.redirect_uri)) return page('Can’t sign in', '<h1>This app isn’t registered here</h1><p>Go back to your assistant and connect again.</p>', 400)
  const store = escape(deps.storeName)
  // The name is the client's own claim (open registration, §3): the page says so and shows where the code will go.
  const who = `an app calling itself “${escape(client.client_name)}”`
  const dest = `<p>It will send you back to <strong>${escape(new URL(p.redirect_uri).host)}</strong>. Continue only if you started this from that app.</p>`
  const step = typeof form['step'] === 'string' ? form['step'] : 'start'
  const to = typeof form['to'] === 'string' ? form['to'].trim().slice(0, 254) : ''
  const redirectTo = new URL(p.redirect_uri).origin

  if (request.method === 'GET' || step === 'start') {
    return page(`Sign in to ${deps.storeName}`, `<h1>Sign in to ${store}</h1><p>${who[0]?.toUpperCase() ?? ''}${who.slice(1)} wants to see your orders at ${store}. We’ll send you a code to confirm it’s you.</p>${dest}
<form method="post">${hidden(p)}<input type="hidden" name="step" value="send"><label for="to">Email, or mobile number with country code</label><input id="to" name="to" autocomplete="username" required maxlength="254"><button type="submit">Send code</button></form>`)
  }
  if (step === 'send') {
    const sent = await deps.signIn('mutation S($c: ShopSignInChannel!, $to: String!) { requestSignInCode(channel: $c, to: $to) }', { c: channelOf(to), to })
    const failed = sent.code ? '<p class="err" role="alert">We couldn’t send a code there. Check it and try again.</p>' : ''
    return page(`Enter your code`, `<h1>Enter the code we sent</h1>${failed}<p>Sent to ${escape(to)}.</p>
<form method="post">${hidden(p)}<input type="hidden" name="step" value="verify"><input type="hidden" name="to" value="${escape(to)}"><label for="code">Code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="10">
${dest}<p>By continuing you allow ${who} to see your orders at ${store} for 30 days. It can never pay for you.</p><button type="submit">Allow</button></form>`, 200, redirectTo)
  }
  const code = typeof form['code'] === 'string' ? form['code'].trim().slice(0, 10) : ''
  const verified = await deps.signIn('mutation V($c: ShopSignInChannel!, $to: String!, $code: String!) { verifySignInCode(channel: $c, to: $to, code: $code) { sessionToken } }', { c: channelOf(to), to, code })
  const session = (verified.data?.['verifySignInCode'] as { sessionToken: string | null } | null)?.sessionToken ?? null
  const customerId = session ? await resolveShopperSession(deps.sql, deps.storeId, session, deps.now()) : null
  if (!customerId) {
    return page('Enter your code', `<h1>That code didn’t work</h1><p class="err" role="alert">Check it, or start again for a new one.</p>
<form method="post">${hidden(p)}<input type="hidden" name="step" value="verify"><input type="hidden" name="to" value="${escape(to)}"><label for="code">Code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="10"><button type="submit">Allow</button></form>`, 400, redirectTo)
  }
  const grant = newSessionId()
  await withSystemScope(deps.sql, async (tx) =>
    insertAgentGrant(tx, { codeHash: await hashSessionId(grant), clientId: client.id, storeId: deps.storeId, customerId, redirectUri: p.redirect_uri, codeChallenge: p.code_challenge, expiresAt: new Date(deps.now().getTime() + codeMs) }),
  )
  const back = new URL(p.redirect_uri)
  back.searchParams.set('code', grant)
  if (p.state) back.searchParams.set('state', p.state)
  back.searchParams.set('iss', deps.origin)
  return new Response(null, { status: 302, headers: { location: back.toString(), 'cache-control': 'no-store' } })
}

const base64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

const agentAudit = { connected: 'customer.agent_connected', disconnected: 'customer.agent_disconnected' } as const

const agentEntry = (deps: OAuthDeps, action: string, clientName: string, customerId: string): ActivityEntry => ({
  category: 'write',
  action,
  result: 'success',
  actorKind: 'agent',
  actorId: null,
  actorLabel: agentLabelFrom(clientName),
  partnerId: deps.partnerId,
  storeId: deps.storeId,
  customerId,
  target: { type: 'customer', id: customerId, label: 'Shopper' },
  reason: null,
  api: 'mcp',
  visibility: 'store',
  ...deps.facts,
})

export const handleToken = async (request: Request, deps: OAuthDeps): Promise<Response> => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  const form = Object.fromEntries((await request.formData().catch(() => new FormData())).entries())
  const asked = z.object({ grant_type: z.literal('authorization_code'), code: z.string().regex(/^[0-9a-f]{64}$/), redirect_uri: z.string().max(500), client_id: z.uuid(), code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/) }).safeParse(form)
  if (!asked.success) return oauthError(400, 'invalid_request', 'Send grant_type, code, redirect_uri, client_id and code_verifier.')
  const a = asked.data
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(a.code_verifier)))
  return withSystemScope(deps.sql, async (tx) => {
    const grant = await takeAgentGrant(tx, deps.storeId, await hashSessionId(a.code), deps.now())
    if (!grant || grant.client_id !== a.client_id || grant.redirect_uri !== a.redirect_uri || grant.code_challenge !== challenge) return oauthError(400, 'invalid_grant', 'The code is used, expired or not this client’s.')
    const client = await selectAgentClient(tx, deps.storeId, grant.client_id)
    if (!client) return oauthError(400, 'invalid_grant', 'The code is used, expired or not this client’s.')
    const accessToken = newSessionId()
    await insertAgentToken(tx, { tokenHash: await hashSessionId(accessToken), clientId: grant.client_id, storeId: deps.storeId, customerId: grant.customer_id, expiresAt: new Date(deps.now().getTime() + tokenMs) })
    await deps.activity.record(tx, agentEntry(deps, agentAudit.connected, client.client_name, grant.customer_id))
    return json(200, { access_token: accessToken, token_type: 'Bearer', expires_in: tokenMs / 1000, scope })
  })
}

/** An assistant giving up its access, as when its customer disconnects it (RFC 7009): 200 whether or not the token was live. */
export const handleRevoke = async (request: Request, deps: OAuthDeps): Promise<Response> => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  const form = Object.fromEntries((await request.formData().catch(() => new FormData())).entries())
  const asked = z.object({ token: z.string().min(1).max(500), client_id: z.uuid().optional() }).safeParse(form)
  if (!asked.success) return oauthError(400, 'invalid_request', 'Send the token to revoke.')
  const { token, client_id: clientId = null } = asked.data
  const tokenHash = await hashSessionId(token)
  await withSystemScope(deps.sql, async (tx) => {
    const ended = await revokeAgentToken(tx, deps.storeId, tokenHash, clientId, deps.now())
    if (!ended) return
    await deps.activity.record(tx, agentEntry(deps, agentAudit.disconnected, ended.client_name, ended.customer_id))
  })
  return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } })
}

/** The customer and the agent a bearer token stands for, in this store; null for none or one not valid here. */
export const resolveAgentBearer = async (sql: postgres.Sql, storeId: string, request: Request, now: Date): Promise<{ customerId: string; agent: string } | null> => {
  const header = request.headers.get('authorization') ?? ''
  const token = /^Bearer ([0-9a-f]{64})$/.exec(header)?.[1]
  if (!token) return null
  const row = await withSystemScope(sql, async (tx) => selectAgentToken(tx, storeId, await hashSessionId(token), now))
  return row ? { customerId: row.customer_id, agent: agentLabelFrom(row.client_name) } : null
}
