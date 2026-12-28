/* global process, console, fetch, AbortSignal */
// Run by `pnpm triggers:prod` before `wrangler triggers deploy --env prod` (docs/setup/prod.md §3.10 step 6): production's
// `*/*` on shopevy.com must not catch the consoles, the website or dev's hosts, so their Worker-less routes must exist first.

export const required = ['shopevy.com/*', 'www.shopevy.com/*', 'admin.shopevy.com/*', 'platform.shopevy.com/*', '*-dev.shopevy.com/*']

/** The required patterns that no Worker-less route on the zone holds. */
export const missingRoutes = (routes) => {
  const bare = new Set(routes.filter((r) => !r.script).map((r) => r.pattern))
  return required.filter((pattern) => !bare.has(pattern))
}

const main = async () => {
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!token) throw new Error('Set CLOUDFLARE_API_TOKEN, as for wrangler.')
  const api = async (path) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) })
    if (!response.ok) throw new Error(`Cloudflare answered ${response.status} for ${path.split('?')[0]}.`)
    return (await response.json()).result
  }
  const zone = (await api('zones?name=shopevy.com'))[0]?.id
  if (!zone) throw new Error('Zone shopevy.com not found with this token.')
  const missing = missingRoutes(await api(`zones/${zone}/workers/routes`))
  for (const pattern of missing) console.error(`Missing Worker-less route ${pattern} on shopevy.com.`)
  if (missing.length > 0) process.exit(1)
}

if (process.argv[1]?.endsWith('prod-routes-guard.mjs')) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
