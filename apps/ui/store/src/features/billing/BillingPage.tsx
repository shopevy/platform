import { isApiError } from '@dripfunnel/shared/graphql'
import { csv } from '@dripfunnel/shared/format'
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, reserveTab, Strip, Toast, useScreenState } from '@dripfunnel/shared/ui'
import '@dripfunnel/shared/ui/states.css'
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cancelStore, changePlan, confirmPlanPayment, confirmStripeCardChange, confirmStripePlanPayment, invoicePdf, startCardChange, startPlanPayment, startStripeCardChange, startStripePlanPayment, loadAllInvoices, loadBilling, loadMoreInvoices, quotePlanChange, type BillingDetails, type BillingInterval, type BillingRead, type CataloguePlan, type PlanChangeQuote, type PlanChangeWhen, type PlanPayments, type Subscription } from '../../api/billing'
import { loadProfile } from '../../api/profile'
import { harnessEnabled, harnessSearch } from '../../harness'
import { fill, formatCount, formatTime, messages, plural } from '../../messages'
import { downloadCsv } from '../common/download'
import { refusalIn } from '../common/refusal'
import { BillingDetailsDialog } from './BillingDetailsDialog'
import { billingSeat } from './billingSeat'
import { billingSample, billingStates } from './billingStates'
import { billToLines, dayOf, invoiceCsvRows, invoiceRow, isFree, isUnpaid, metersOf, money, paidInTrial, priceOf, trialEndedAt } from './billingView'
import { PaymentMethodCard, type CardStatus } from './PaymentMethodCard'
import { PlanGrid } from './PlanGrid'
import { openCheckout } from './razorpayCheckout'
import { StoreDataPanel, useStoreDataExport } from './StoreData'
import './billing.css'

const words = messages.billing
const shellRoute = getRouteApi('/_app')
const billingRoute = getRouteApi('/_app/billing')
const refused = refusalIn(words.refused)
// The provider refused the card, so the saved one stays (#1949).
const cardRefusal = (error: unknown): CardStatus => ({ tone: 'refused', text: isApiError(error, 'PAYMENT_FAILED') || isApiError(error, 'CARD_REFUSED') ? words.card.refused : refused(error) })

type View = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; read: BillingRead }

// `thenKeep`: Close my store's "Move to Free instead" goes on to Choose what to keep (PortalBilling).
type Change = { plan: CataloguePlan; interval: BillingInterval; quotes: Partial<Record<PlanChangeWhen, PlanChangeQuote>>; thenKeep: boolean } | { plan: CataloguePlan; interval: BillingInterval; keep: string }

/** Billing (PortalBilling, FIRST-RELEASE §16): the partner's plans, usage, the card, the invoice details, the invoices and Close my store. */
export const BillingPage = () => {
  const { acting, state } = shellRoute.useLoaderData()
  const router = useRouter()
  const forced = useScreenState(billingStates, harnessEnabled)
  const sample = useMemo(() => billingSample(forced), [forced])
  const seat = useMemo(() => billingSeat(forced && { denied: forced === 'denied', readOnly: forced === 'readOnly' || forced === 'pastDue' || forced === 'trialEnded' || forced === 'closing' }, acting, state), [forced, acting, state])

  const [view, setView] = useState<View>({ kind: 'loading' })
  const [period, setPeriod] = useState<BillingInterval | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [change, setChange] = useState<Change | null>(null)
  const [changeError, setChangeError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState<string | null>(null)
  const data = useStoreDataExport(Boolean(sample), acting.store.id)
  const latest = useRef(0)

  // Only the latest read answers, so a slow first read never replaces the one after a change.
  const load = useCallback(() => {
    const mine = ++latest.current
    if (forced === 'loading') return setView({ kind: 'loading' })
    if (forced === 'error') return setView({ kind: 'error' })
    if (sample) return setView({ kind: 'ready', read: sample })
    if (!seat.canRead) return
    setView({ kind: 'loading' })
    void loadBilling().then(
      (read) => mine === latest.current && setView({ kind: 'ready', read }),
      () => mine === latest.current && setView({ kind: 'error' }),
    )
  }, [forced, sample, seat.canRead])
  useEffect(load, [load])

  // Back from Stripe Checkout (#1943): the session is confirmed once, then dropped from the address.
  const { stripe_session: stripeSession } = billingRoute.useSearch()
  useEffect(() => {
    if (!stripeSession || sample || !seat.canRead) return
    setNotice(words.stripeReturn.confirming)
    void confirmStripePlanPayment(stripeSession)
      .then(async ({ subscription }) => {
        setNotice(null)
        const { scheduled } = subscription
        setToast(scheduled ? fill(words.stripeReturn.inTrial, { plan: scheduled.plan.name, date: dayOf(scheduled.at) }) : fill(words.stripeReturn.done, { plan: subscription.plan.name }))
        await router.invalidate()
      })
      .catch((error: unknown) => setNotice(refused(error)))
      .finally(() => {
        load()
        void router.navigate({ to: '/billing', search: (prev) => ({ ...prev, stripe_session: undefined }), replace: true })
      })
  }, [stripeSession, sample, seat.canRead, load, router])

  // Back from Stripe's card form (#1949): confirmed once, then dropped from the address.
  const [cardStatus, setCardStatus] = useState<CardStatus | null>(null)
  const { stripe_card: stripeCard } = billingRoute.useSearch()
  useEffect(() => {
    if (!stripeCard || sample || !seat.canRead) return
    setCardStatus({ tone: 'done', text: words.card.confirming })
    void confirmStripeCardChange(stripeCard)
      .then(() => setCardStatus({ tone: 'done', text: words.card.updated }))
      .catch((error: unknown) => setCardStatus(cardRefusal(error)))
      .finally(() => {
        load()
        void router.navigate({ to: '/billing', search: (prev) => ({ ...prev, stripe_card: undefined }), replace: true })
      })
  }, [stripeCard, sample, seat.canRead, load, router])

  const read = view.kind === 'ready' ? view.read : null
  const sub = read?.subscription ?? null
  const unpaid = Boolean(read && sub && isUnpaid(sub, read.payments))
  const picked = read && sub ? paidInTrial(sub, read.payments) : null
  const trialEnded = sub && trialEndedAt(sub)
  const free = read?.plans.find((p) => isFree(p) && !p.current)
  const shown = period ?? sub?.interval ?? 'MONTH'

  if (!seat.canRead)
    return (
      <div className="df-billing">
        <h1 className="df-page-title">{words.title}</h1>
        <EmptyState title={words.denied.title} body={words.denied.body} />
      </div>
    )

  const openChange = (next: Change | null) => {
    setChangeError(null)
    setChange(next)
  }

  /** The quote first: both amounts and the date before anything is charged (SAAS §7.2). */
  const pick = async (plan: CataloguePlan, thenKeep = false) => {
    if (!sub) return
    setNotice(null)
    if (plan.current && sub.scheduled && sub.interval === shown && !unpaid) return openChange({ plan, interval: shown, keep: sub.scheduled.plan.name })
    if (sample) return openChange({ plan, interval: shown, quotes: sampleQuotes(plan, shown, sub, unpaid), thenKeep })
    setPending(plan.id)
    try {
      const quotes: Partial<Record<PlanChangeWhen, PlanChangeQuote>> = {}
      try {
        quotes.NOW = await quotePlanChange(plan.id, shown, 'NOW')
      } catch (error) {
        if (!isApiError(error, 'AT_PERIOD_END_ONLY')) throw error
      }
      if (!quotes.NOW || quotes.NOW.offered.includes('PERIOD_END')) quotes.PERIOD_END = await quotePlanChange(plan.id, shown, 'PERIOD_END')
      openChange({ plan, interval: shown, quotes, thenKeep })
    } catch (error) {
      setNotice(refused(error))
    } finally {
      setPending(null)
    }
  }

  const confirmChange = (when: PlanChangeWhen, pay: boolean) => {
    if (!change || !sub) return
    if (sample) return openChange(null)
    setChangeError(null)
    setBusy(true)
    // A paid plan through Razorpay is a new subscription approved in Checkout, the first or a change's (#1744; SAAS §7.4).
    // Razorpay's Checkout takes over the screen, so the dialog closes as it opens; what goes wrong after shows on the page.
    // Through Stripe the first payment is on Stripe's own page, which comes back here (#1943; SAAS §7.5).
    if (pay && read?.payments.provider === 'stripe') {
      startStripePlanPayment(change.plan.id, change.interval)
        .then(({ url }) => window.location.assign(url))
        .catch((error: unknown) => {
          setChangeError(refused(error))
          setBusy(false)
        })
      return
    }
    let inCheckout = false
    const changed = pay
      ? Promise.all([startPlanPayment(change.plan.id, change.interval, when), loadProfile().catch(() => null)])
          .then(([start, payer]) => {
            inCheckout = true
            openChange(null)
            return openCheckout(start, { name: sub.partnerName, description: fill(words.change.checkoutLine, { plan: change.plan.name }) }, payer)
          })
          .then(async (answer) => (answer ? (await confirmPlanPayment(answer)).subscription : Promise.reject(new Error('closed'))))
      : changePlan(change.plan.id, change.interval, when)
    changed
      .then(async (after) => {
        openChange(null)
        setToast(changedToast(after, change))
        if ('quotes' in change && change.thenKeep) return router.navigate({ to: '/billing/keep', search: (prev) => harnessSearch(prev) })
        load()
        await router.invalidate()
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === 'closed') return
        if (!inCheckout) return setChangeError(refused(error))
        // Razorpay may have taken the payment even though confirming failed: show what the API has now.
        setNotice(refused(error))
        load()
      })
      .finally(() => setBusy(false))
  }

  /**
   * Add card in the trial is the trial plan paid for from the trial's end (SAAS §7.4); Update card replaces the saved one.
   * Nothing is charged either way (#1949). Stripe's form is its own page, which comes back here.
   */
  const saveCard = (update: boolean) => {
    if (!sub || !read || sample) return
    setCardStatus(null)
    setBusy(true)
    if (read.payments.provider === 'stripe') {
      void (update ? startStripeCardChange() : startStripePlanPayment(sub.plan.id, sub.interval))
        .then(({ url }) => window.location.assign(url))
        .catch((error: unknown) => {
          setCardStatus(cardRefusal(error))
          setBusy(false)
        })
      return
    }
    // Add card subscribes the trial's own plan; Update card the plan charged next.
    const plan = update ? (sub.scheduled?.plan.name ?? sub.plan.name) : sub.plan.name
    void Promise.all([update ? startCardChange() : startPlanPayment(sub.plan.id, sub.interval, 'NOW'), loadProfile().catch(() => null)])
      .then(([start, payer]) => openCheckout(start, { name: sub.partnerName, description: fill(words.card.checkoutLine, { plan }) }, payer))
      .then(async (answer) => {
        if (!answer) return
        await confirmPlanPayment(answer)
        setCardStatus(update ? { tone: 'done', text: words.card.updated } : null)
        load()
        await router.invalidate()
      })
      .catch((error: unknown) => setCardStatus(cardRefusal(error)))
      .finally(() => setBusy(false))
  }

  const savedDetails = (details: BillingDetails) => {
    setEditing(false)
    setToast(words.details.form.saved)
    setView((v) => (v.kind === 'ready' ? { kind: 'ready', read: { ...v.read, details } } : v))
  }

  const openClose = (open: boolean) => {
    setCloseError(null)
    setClosing(open)
  }

  /** Close my store's three ways (PortalBilling): take the data, move to the free plan, or close. */
  const closeChoice = (next: string, free: CataloguePlan | undefined) => {
    if (next === 'export') {
      openClose(false)
      return data.start()
    }
    if (next === 'free' && free) {
      openClose(false)
      return void pick(free, true)
    }
    if (sample) return openClose(false)
    setCloseError(null)
    setBusy(true)
    cancelStore()
      .then(async (after) => {
        openClose(false)
        setToast(fill(words.close.closed, { date: dayOf(after.cancelAt ?? after.periodEnd) }))
        load()
        await router.invalidate()
      })
      .catch((error: unknown) => setCloseError(refused(error)))
      .finally(() => setBusy(false))
  }

  const payments = read?.payments
  const canChange = Boolean(seat.canWrite && sub && (sub.collectedBy === 'dripfunnel' || payments?.available) && !sub.cancelAt && (!seat.readOnly || sub.status === 'past_due'))

  return (
    <div className="df-billing">
      <div className="df-billing-head">
        <div>
          <h1 className="df-page-title">{words.title}</h1>
          {sub && (
            <p className="df-page-lede">
              {fill(words.payLine, { partner: sub.partnerName })} {fill(words.collected[sub.collectedBy === 'partner' && read?.payments.available ? read.payments.provider : sub.collectedBy], { partner: sub.partnerName })}
            </p>
          )}
        </div>
        {sub && (
          <div className="df-billing-period" role="group" aria-label={words.period.label}>
            {(['MONTH', 'YEAR'] as const).map((i) => (
              <button key={i} type="button" aria-pressed={shown === i} onClick={() => setPeriod(i)}>
                {words.period[i]}
              </button>
            ))}
          </div>
        )}
      </div>
      {seat.readOnly && !(trialEnded && canChange) && <p className="df-billing-readonly">{words.readOnly}</p>}
      {read && trialEnded && canChange && (
        <Strip tone="warning">
          <strong>{fill(words.banners.trialEnded.title, { date: dayOf(trialEnded) })}</strong> {trialEndedBody(read.plans)}
        </Strip>
      )}
      {sub?.cancelAt && (
        <Strip
          tone="warning"
          action={
            seat.canWrite ? (
              <button type="button" className="df-strip-button" disabled={data.preparing} onClick={data.start}>
                {words.banners.closing.action}
              </button>
            ) : undefined
          }
        >
          <strong>{fill(words.banners.closing.title, { date: dayOf(sub.cancelAt) })}</strong> {words.banners.closing.body}
        </Strip>
      )}
      {sub?.ownDomain && (
        <Strip tone={sub.ownDomain.paused ? 'warning' : 'info'}>
          <strong>
            {sub.ownDomain.servesUntil
              ? fill(words.banners.ownDomain.until, { host: sub.ownDomain.host, date: dayOf(sub.ownDomain.servesUntil) })
              : fill(words.banners.ownDomain.paused, { host: sub.ownDomain.host })}
          </strong>{' '}
          {words.banners.ownDomain.body}
        </Strip>
      )}
      {sub?.scheduled && !picked && (
        <Strip
          tone="info"
          action={
            <Link className="df-strip-button" to="/billing/keep" search={(prev) => harnessSearch(prev)}>
              {words.banners.scheduled.action}
            </Link>
          }
        >
          <strong>{fill(words.banners.scheduled.title, { plan: sub.scheduled.plan.name, date: dayOf(sub.scheduled.at) })}</strong> {words.banners.scheduled.body}
        </Strip>
      )}
      {notice && (
        <p className="df-billing-refusal" role="alert">
          {notice}
        </p>
      )}
      {view.kind === 'loading' && <LoadingState label={words.loading} />}
      {view.kind === 'error' && <ErrorState title={words.error.title} body={words.error.body} retry={{ label: words.error.retry, onRetry: load }} />}
      {read && !sub && <EmptyState title={words.noPlan.title} body={words.noPlan.body} />}
      {read && sub && (
        <>
          <PlanGrid plans={read.plans} sub={sub} unpaid={unpaid} picked={picked} interval={shown} canChange={canChange} pending={pending} onPick={(plan) => void pick(plan)} />
          {sub.status === 'trial' && !picked && free && (
            <Link className="df-billing-link" to="/billing/keep" search={(prev) => harnessSearch(prev)}>
              {fill(words.plans.keepLink, { plan: free.name })}
            </Link>
          )}
          <div className="df-billing-two">
            <UsageCard read={read} />
            <div className="df-billing-stack">
              <PaymentMethodCard
                sub={sub}
                payments={read.payments}
                canChange={seat.canWrite && !seat.readOnly}
                busy={busy}
                status={cardStatus}
                onAdd={() => saveCard(false)}
                onUpdate={() => saveCard(true)}
              />
              <DetailsCard read={read} canEdit={seat.canWrite && !seat.readOnly} onEdit={() => setEditing(true)} />
            </div>
          </div>
          <InvoicesCard read={read} sub={sub} sample={Boolean(sample)} onToast={setToast} />
          <StoreDataPanel data={data} />
          {sub.asOf && sub.collectedBy === 'dripfunnel' && <p className="df-billing-note">{fill(words.asOf, { time: formatTime(sub.asOf) })}</p>}
          {seat.canWrite && !sub.cancelAt && (
            <button type="button" className="df-billing-close" onClick={() => openClose(true)}>
              {words.close.open}
            </button>
          )}
        </>
      )}
      {change && sub && (
        <ChangeDialog change={change} sub={sub} unpaid={unpaid} picked={picked} checkout={sub.collectedBy === 'partner' && payments?.available ? checkoutOf(payments) : null} busy={busy} error={changeError} onConfirm={confirmChange} onCancel={() => openChange(null)} />
      )}
      {editing && read && <BillingDetailsDialog details={read.details} store={read.store} sample={Boolean(sample)} onSaved={savedDetails} onCancel={() => setEditing(false)} />}
      {closing && sub && (
        <CloseDialog sub={sub} store={acting.store.name} free={canChange ? free : undefined} error={closeError} onChoose={(next) => closeChoice(next, free)} onCancel={() => openClose(false)} />
      )}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  )
}

const changedToast = (after: Subscription, change: Change): string => {
  if ('keep' in change) return fill(words.change.kept, { plan: change.plan.name })
  if (after.scheduled) return fill(after.status === 'trial' ? words.change.inTrial : words.change.scheduled, { plan: after.scheduled.plan.name, date: dayOf(after.scheduled.at) })
  return fill(words.change.done, { plan: after.plan.name })
}

/** After the trial: the one paid plan by name, or a choice of them (#1862). */
const trialEndedBody = (plans: readonly CataloguePlan[]): string => {
  const payable = plans.filter((p) => !isFree(p) && (priceOf(p, 'MONTH') || priceOf(p, 'YEAR')))
  const only = payable.length === 1 ? payable[0] : undefined
  return only ? fill(words.banners.trialEnded.one, { plan: only.name }) : words.banners.trialEnded.many
}

/** The harness's quote: the dialog's words without asking the API. */
const sampleQuotes = (plan: CataloguePlan, interval: BillingInterval, sub: Subscription, unpaid: boolean): Partial<Record<PlanChangeWhen, PlanChangeQuote>> => {
  const price = (interval === 'YEAR' ? plan.yearly : plan.monthly) ?? sub.price
  const zero = { amount: '0', currency: price.currency }
  if (sub.status === 'trial' && sub.trialEndsAt && sub.collectedBy === 'partner') return { NOW: { offered: ['NOW'], charge: zero, credit: zero, today: zero, from: sub.trialEndsAt, nextPrice: price } }
  return unpaid
    ? { NOW: { offered: ['NOW'], charge: price, credit: zero, today: price, from: new Date().toISOString(), nextPrice: price } }
    : { PERIOD_END: { offered: ['PERIOD_END'], charge: zero, credit: zero, today: zero, from: sub.periodEnd, nextPrice: price } }
}

// How a paid plan is paid on the partner's own billing: Razorpay Checkout for the first and every change (#1744), Stripe
// Checkout for the first only, after which changes are charged to the saved card (#1943).
type CheckoutKind = 'first' | 'change' | 'stripe' | null
const checkoutOf = (p: PlanPayments): CheckoutKind => (p.provider === 'stripe' ? (p.subscribed ? null : 'stripe') : p.subscribed ? 'change' : 'first')

const ChangeDialog = ({ change, sub, unpaid, picked, checkout, busy, error, onConfirm, onCancel }: { change: Change; sub: Subscription; unpaid: boolean; picked: Subscription['scheduled']; checkout: CheckoutKind; busy: boolean; error: string | null; onConfirm: (when: PlanChangeWhen, pay: boolean) => void; onCancel: () => void }) => {
  const w = words.change
  const per = w.per[change.interval]
  if ('keep' in change)
    return (
      <ConfirmDialog
        open
        title={fill(w.titleKeep, { plan: change.plan.name })}
        target={fill(w.target, { plan: change.plan.name, price: money(sub.price) })}
        consequence={fill(w.keep, { plan: change.plan.name, next: change.keep })}
        confirmLabel={fill(w.confirmKeep, { plan: change.plan.name })}
        cancelLabel={w.cancel}
        blocked={busy ? w.loading : null}
        error={error}
        notes={checkout === 'change' ? [w.changeNote] : []}
        onConfirm={() => onConfirm('NOW', checkout === 'change')}
        onCancel={onCancel}
      />
    )
  const ways = (['NOW', 'PERIOD_END'] as const).filter((when) => change.quotes[when])
  const first = ways[0] ?? 'NOW'
  const due = change.quotes[first]?.today
  const paying = unpaid && due !== undefined && due.amount !== '0' ? due : null
  const next = change.quotes[first]?.nextPrice
  /** Charged from the trial's end, with nothing today (SAAS §7.4). */
  const afterTrial = sub.status === 'trial' && due?.amount === '0' && next !== undefined && next.amount !== '0'
  const settingUp = afterTrial && (checkout === 'first' || checkout === 'stripe')
  const consequence = (when: PlanChangeWhen) => {
    const q = change.quotes[when]
    if (!q) return ''
    const price = money(q.nextPrice)
    if (afterTrial) return fill(w.afterTrial, { date: dayOf(q.from), price, per })
    if (when === 'PERIOD_END') return fill(w.later, { from: dayOf(q.from), plan: change.plan.name, price, per })
    if (paying) return fill(w.payStart, { today: money(q.today), price, per })
    if (q.credit.amount === '0' && q.charge.amount === q.today.amount) return fill(w.start, { today: money(q.today), price, per })
    return fill(w.now, { today: money(q.today), charge: money(q.charge), plan: change.plan.name, credit: money(q.credit), current: sub.plan.name, from: dayOf(q.from), price, per })
  }
  const needsCard = !checkout && !sub.card && !sub.upiAutoPay && next !== undefined && next.amount !== '0'
  const payWith = (when: PlanChangeWhen) => {
    const q = change.quotes[when]
    if (checkout === 'first' || checkout === 'stripe') return Boolean(q && (afterTrial || q.today.amount !== '0'))
    return checkout === 'change' && q !== undefined && q.nextPrice.amount !== '0'
  }
  const payNote = checkout === 'change' ? w.changeNote : afterTrial ? (checkout === 'stripe' ? w.trialNoteStripe : w.trialNote) : checkout === 'stripe' ? w.payNoteStripe : w.payNote
  return (
    <ConfirmDialog
      open
      title={fill(paying || (afterTrial && !picked) ? w.titlePay : w.title, { plan: change.plan.name })}
      target={fill(w.target, { plan: change.plan.name, price: next ? `${money(next)} ${per}` : '' })}
      consequence={(_, picks) => consequence(ways.find((when) => when === picks['when']) ?? first)}
      notes={[w.tax, ...(payWith(first) ? [payNote] : [])]}
      confirmLabel={paying ? fill(w.confirmPay, { today: money(paying) }) : settingUp ? w.confirmTrial : fill(w.confirm, { plan: change.plan.name })}
      cancelLabel={w.cancel}
      choices={[
        ...(ways.length > 1 ? [{ key: 'when', label: w.when, options: ways.map((when) => ({ value: when, label: when === 'NOW' ? w.whenNow : w.whenLater })), initial: first, error: () => null }] : []),
      ]}
      blocked={needsCard ? w.noCard : busy ? w.loading : null}
      error={error}
      onConfirm={(_, __, picks) => {
        const when = ways.find((way) => way === picks['when']) ?? first
        onConfirm(when, payWith(when))
      }}
      onCancel={onCancel}
    />
  )
}

const UsageCard = ({ read }: { read: BillingRead }) => {
  const meters = metersOf(read.usage, new Date())
  return (
    <section id="df-billing-usage-card" className="df-billing-card" aria-labelledby="df-billing-usage">
      <h2 id="df-billing-usage">{words.usage.title}</h2>
      {meters.length === 0 && <p className="df-billing-note">{words.usage.none}</p>}
      {meters.map((m) => (
        <div key={m.key} className="df-billing-meter">
          <div className="df-billing-meter-row">
            <span>{m.label}</span>
            <span className={`df-billing-meter-value df-billing-meter-value--${m.tone}`}>{m.value}</span>
          </div>
          {m.percent !== null && (
            <div className="df-billing-bar" role="meter" aria-label={m.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.percent} aria-valuetext={m.value}>
              <span className={`df-billing-bar-fill df-billing-bar-fill--${m.tone}`} style={{ width: `${m.percent}%` }} />
            </div>
          )}
          {m.note && <span className="df-billing-note">{m.note}</span>}
        </div>
      ))}
    </section>
  )
}

const DetailsCard = ({ read, canEdit, onEdit }: { read: BillingRead; canEdit: boolean; onEdit: () => void }) => {
  const { lines, kind } = billToLines(read.details, read.store)
  return (
    <section className="df-billing-card" aria-labelledby="df-billing-details">
      <div className="df-billing-card-head">
        <h2 id="df-billing-details">{words.details.title}</h2>
        {canEdit && (
          <button type="button" className="df-billing-link" onClick={onEdit} aria-label={words.details.editLabel}>
            {words.details.edit}
          </button>
        )}
      </div>
      {lines.map((line) => (
        <p key={line} className="df-billing-line">
          {line}
        </p>
      ))}
      <p className="df-billing-note">{words.details.notes[kind]}</p>
    </section>
  )
}

const InvoicesCard = ({ read, sub, sample, onToast }: { read: BillingRead; sub: Subscription; sample: boolean; onToast: (text: string) => void }) => {
  const [rows, setRows] = useState(read.invoices.rows)
  const [next, setNext] = useState(read.invoices.next)
  const [busy, setBusy] = useState<'more' | 'export' | null>(null)
  useEffect(() => {
    setRows(read.invoices.rows)
    setNext(read.invoices.next)
  }, [read])

  const more = () => {
    if (!next) return
    setBusy('more')
    loadMoreInvoices(next)
      .then((page) => {
        setRows((r) => [...r, ...page.rows])
        setNext(page.next)
      })
      .catch((error: unknown) => onToast(refused(error)))
      .finally(() => setBusy(null))
  }

  const exportAll = () => {
    if (sample) return downloadCsv(csv(invoiceCsvRows(rows)), words.invoices.file)
    setBusy('export')
    loadAllInvoices()
      .then((all) => downloadCsv(csv(invoiceCsvRows(all)), words.invoices.file))
      .catch((error: unknown) => onToast(refused(error)))
      .finally(() => setBusy(null))
  }

  // The tab opens on the click, before the invoice's link comes back, or the browser blocks it.
  const openPdf = (id: string) => {
    if (sample) return
    const tab = reserveTab()
    if (tab.blocked) return onToast(words.invoices.pdfBlocked)
    invoicePdf(id)
      .then((url) => tab.go(url))
      .catch((error: unknown) => {
        tab.close()
        onToast(refused(error))
      })
  }

  return (
    <section className="df-billing-card df-billing-invoices" aria-labelledby="df-billing-invoices">
      <div className="df-billing-card-head">
        <h2 id="df-billing-invoices">{words.invoices.title}</h2>
        {rows.length > 0 && (
          <button type="button" className="df-billing-link" disabled={busy !== null} onClick={exportAll}>
            {busy === 'export' ? words.invoices.exporting : words.invoices.exportAll}
          </button>
        )}
      </div>
      {rows.length === 0 && <p className="df-billing-note">{sub.status === 'trial' ? words.invoices.noneTrial : words.invoices.none}</p>}
      {rows.length > 0 && (
        <ul className="df-billing-invoice-list">
          {rows.map(invoiceRow).map((row) => (
            <li key={row.id} className="df-billing-invoice">
              <span className="df-billing-invoice-number">{row.number}</span>
              <span className="df-billing-invoice-day">{row.day}</span>
              <span className="df-billing-invoice-label">{row.label}</span>
              <span>{row.amount}</span>
              <span className={`df-billing-invoice-status df-billing-invoice-status--${row.tone}`}>{row.status}</span>
              <button type="button" className="df-billing-link" onClick={() => openPdf(row.id)} aria-label={fill(words.invoices.pdfLabel, { number: row.number })}>
                {words.invoices.pdf}
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" className="df-button df-billing-more" disabled={busy !== null} onClick={more}>
          {words.invoices.more}
        </button>
      )}
    </section>
  )
}

const CloseDialog = ({ sub, store, free, error, onChoose, onCancel }: { sub: Subscription; store: string; free: CataloguePlan | undefined; error: string | null; onChoose: (next: string) => void; onCancel: () => void }) => {
  const w = words.close
  // A paid plan sells until its period ends; a trial or a free plan closes at once (SAAS §4.2).
  const paid = sub.status !== 'trial' && Number(sub.price.amount) > 0
  const products = free?.values.find((v) => v.key === 'products')
  const keeps = products?.amount != null ? fill(plural(messages.keep.products, products.amount), { count: formatCount(products.amount) }) : null
  const options = [
    { value: 'export', label: w.choices.export },
    ...(free ? [{ value: 'free', label: fill(w.choices.free, { plan: free.name }) }] : []),
    { value: 'close', label: w.choices.close },
  ]
  return (
    <ConfirmDialog
      open
      danger
      title={w.title}
      target={store}
      consequence={paid ? fill(w.paid, { date: dayOf(sub.periodEnd) }) : w.now}
      notes={[w.kept, w.download, ...(free && keeps ? [fill(w.free, { plan: free.name, count: keeps })] : [])]}
      choices={[{ key: 'next', label: w.next, options, initial: 'export', error: () => null }]}
      confirmLabel={w.confirm}
      cancelLabel={w.cancel}
      error={error}
      onConfirm={(_, __, picks) => onChoose(picks['next'] ?? 'export')}
      onCancel={onCancel}
    />
  )
}
