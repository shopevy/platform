'use client'

import { useId, useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import { reservedPathSegments } from '../../contracts/routes'
import { marketPath } from '../../platform/browser/market'
import { useLocation } from '../../platform/browser/router'
import { useShopData } from '../../platform/render/data'
import { useStorefront } from '../../platform/store/context'

const text = z.string().nullable().optional()
const marketsQuery = `query Markets { store { markets { id name primary webMode pathPrefix } } }`
const marketsSchema = z.object({
  store: z.object({ markets: z.array(z.object({ id: z.string(), name: text, primary: z.boolean().nullable().optional(), webMode: text, pathPrefix: text })).nullable().optional() }).nullable(),
})
type MarketRow = NonNullable<NonNullable<z.infer<typeof marketsSchema>['store']>['markets']>[number]

type MarketChoice = { id: string; name: string; prefix: string | null; href: string }

/** The markets with an address of their own: the primary at the shop's, any other at its path unless core or a language holds it (ARCHITECTURE §3.1). */
const choicesOf = (rows: readonly MarketRow[], languages: readonly string[]): MarketChoice[] => {
  const held = new Set([...reservedPathSegments, ...languages.flatMap((l) => [l.toLowerCase(), l.toLowerCase().split('-')[0] ?? ''])])
  return rows.flatMap((m): MarketChoice[] => {
    if (!m.name) return []
    if (m.primary) return [{ id: m.id, name: m.name, prefix: null, href: '/' }]
    const prefix = m.webMode === 'path' ? m.pathPrefix : null
    return prefix && /^[a-z0-9][a-z0-9-]{0,19}$/.test(prefix) && !held.has(prefix) ? [{ id: m.id, name: m.name, prefix, href: `/${prefix}/` }] : []
  })
}

/** The edge opens the picked market at the main address from then on, over the shopper's country (LIVE-SHOP §5 step 4). */
const rememberMarket = (href: string) => {
  document.cookie = `df-market=${href}; path=/; max-age=31536000; samesite=lax; secure`
}

const unchanging = () => () => undefined

/**
 * The home page's market dropdown: a button naming the shopper's market over a list of links to each market's home page.
 * Nothing on another page, with fewer than two markets, or off the live shop, the only place a market's path is served.
 */
export const MarketPicker = ({ className }: { className?: string }) => {
  const { store, t, mode } = useStorefront()
  const { path } = useLocation()
  // Asked in the browser only, so a market added or removed shows without a publish, as its path does.
  const inBrowser = useSyncExternalStore(unchanging, () => true, () => false)
  const languages = [store.mainLanguage, ...(store.languages ?? [])]
  const home = path === '/' || languages.some((l) => path === `/${l.toLowerCase()}/`)
  const markets = useShopData(inBrowser && mode === 'live' && home ? 'markets' : null, async (client) => (await client.query(marketsQuery, marketsSchema)).store?.markets ?? [])
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const choices = choicesOf(markets.data ?? [], languages)
  const current = choices.find((c) => c.prefix === marketPath())
  if (choices.length < 2 || !current) return null
  return (
    <div
      className={className}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        e.stopPropagation()
        setOpen(false)
        toggle.current?.focus()
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button ref={toggle} type="button" aria-expanded={open} aria-controls={open ? listId : undefined} aria-label={t('market.change', { market: current.name })} onClick={() => setOpen(!open)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" />
        </svg>
        <span>{current.name}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        // Safari doesn't focus a pressed link: keeping the focus on the button lets the click land before the list closes.
        <ul id={listId} onMouseDown={(e) => e.preventDefault()}>
          {choices.map((c) => (
            <li key={c.id}>
              <a
                href={c.href}
                aria-current={c === current ? 'true' : undefined}
                onClick={() => {
                  rememberMarket(c.href)
                  setOpen(false)
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) rememberMarket(c.href)
                }}
              >
                {c.name}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
