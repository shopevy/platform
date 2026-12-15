import { ConfirmDialog, ErrorState, LoadingState } from '@dripfunnel/shared/ui'
import { useEffect, useState } from 'react'
import { loadPlanProviders, setPlanProvider, type PlanProvider, type PlanProviders as Providers } from '../../api/planProviders'
import { fill, formatCount, messages, plural } from '../../messages'
import type { GatewayAccountProps } from './GatewayAccount'

// Billing › How merchants pay (SAAS §7.6): Razorpay or Stripe for each currency, and the switch that moves the stores
// still paying through the other one.

const words = messages.billing.providers

type Loaded = { state: 'loading' } | { state: 'error' } | { state: 'ready'; providers: Providers }
type Switch = { currency: string; to: PlanProvider; moving: number }

const other = (p: PlanProvider): PlanProvider => (p === 'razorpay' ? 'stripe' : 'razorpay')

export const PlanProviders = ({ mayChange, onToast }: GatewayAccountProps) => {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState<Switch | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    loadPlanProviders().then(
      (providers) => current && setLoaded({ state: 'ready', providers }),
      () => current && setLoaded({ state: 'error' }),
    )
    return () => {
      current = false
    }
  }, [attempt])
  const reload = () => setAttempt((n) => n + 1)
  const close = () => {
    setOpen(null)
    setError(null)
  }
  const confirm = (s: Switch) =>
    setPlanProvider(s.currency, s.to).then(
      (r) => {
        if (!r.ok) return setError(words.refusals[r.reason])
        close()
        onToast(fill(words.switchedToast, { currency: s.currency, provider: words.names[s.to] }))
        reload()
      },
      () => setError(words.failed),
    )

  return (
    <section className="df-panel df-panel--wide df-billing-providers" aria-labelledby="billing-providers">
      <div className="df-stack">
        <h2 id="billing-providers">{words.title}</h2>
        <span className="df-muted">{words.lede}</span>
      </div>
      {loaded.state === 'loading' && <LoadingState label={words.loading} rows={2} />}
      {loaded.state === 'error' && <ErrorState title={words.error} body={words.errorBody} retry={{ label: words.retry, onRetry: reload }} />}
      {loaded.state === 'ready' && loaded.providers.currencies.length === 0 && <p className="df-muted">{words.none}</p>}
      {loaded.state === 'ready' && loaded.providers.currencies.length > 0 && (
        <ul className="df-billing-modes-list">
          {loaded.providers.currencies.map((c) => {
            const to = other(c.provider)
            const connected = to === 'stripe' ? loaded.providers.stripeConnected : loaded.providers.razorpayConnected
            const paying = c.stores[c.provider]
            return (
              <li key={c.currency}>
                <span className="df-stack">
                  <strong>{c.currency}</strong>
                  <span className="df-muted">{fill(words.through, { provider: words.names[c.provider] })}</span>
                  <span className="df-muted">{fill(plural(words.paying, paying), { count: formatCount(paying) })}</span>
                </span>
                {mayChange && connected && (
                  <button type="button" className="df-button" onClick={() => setOpen({ currency: c.currency, to, moving: paying })}>
                    {fill(words.switchTo, { provider: words.names[to] })}
                  </button>
                )}
                {mayChange && !connected && <span className="df-muted">{fill(words.connectFirst, { provider: words.names[to] })}</span>}
              </li>
            )
          })}
        </ul>
      )}
      {loaded.state === 'ready' && !mayChange && <p className="df-muted">{words.ownersAndFinance}</p>}
      {open && (
        <ConfirmDialog
          open
          danger={open.moving > 0}
          title={fill(words.confirmTitle, { currency: open.currency, provider: words.names[open.to] })}
          target=""
          consequence={
            open.moving > 0
              ? fill(plural(words.moves, open.moving), { count: formatCount(open.moving), currency: open.currency, from: words.names[other(open.to)], provider: words.names[open.to] })
              : fill(words.noMoves, { currency: open.currency, from: words.names[other(open.to)], provider: words.names[open.to] })
          }
          confirmLabel={fill(words.switchTo, { provider: words.names[open.to] })}
          cancelLabel={words.cancel}
          error={error}
          onConfirm={() => void confirm(open)}
          onCancel={close}
        />
      )}
    </section>
  )
}
