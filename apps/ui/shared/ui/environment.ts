export type Environment = 'prod' | 'dev' | 'feature' | 'local'

// The dripfunnel.ai hosts redirect to shopevy.com's since #2140, and leave this list with the clean-up card.
const production = new Set(['admin.shopevy.com', 'platform.shopevy.com', 'admin.dripfunnel.ai', 'platform.dripfunnel.ai'])
const dev = new Set(['admin-dev.shopevy.com', 'platform-dev.shopevy.com'])
const local = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

// The four environments by hostname (ARCHITECTURE.md §6; decided on #65). Only the exact
// production hosts are prod: a look-alike or an unknown host is treated as a feature environment.
export const environmentFor = (hostname: string): Environment => {
  const host = hostname.toLowerCase()
  if (production.has(host)) return 'prod'
  if (dev.has(host)) return 'dev'
  if (local.has(host) || host.endsWith('.localhost')) return 'local'
  return 'feature'
}
