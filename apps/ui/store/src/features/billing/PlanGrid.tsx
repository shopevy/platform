import { useId, useState } from 'react'
import type { BillingInterval, CataloguePlan, Subscription } from '../../api/billing'
import { fill, messages } from '../../messages'
import { byPrice, dayOf, includesRows, isFree, isUpgrade, money, planPoints, priceOf } from './billingView'

const words = messages.billing.plans
const includes = messages.billing.includes

type Action = { label: string; primary: boolean } | null

/** The button a plan's card offers; the API decides what the change is and refuses what it can't be. */
const actionOf = (plan: CataloguePlan, sub: Subscription, unpaid: boolean, picked: Subscription['scheduled'], interval: BillingInterval, current: CataloguePlan | undefined): Action => {
  if (!priceOf(plan, interval) || isFree(plan)) return null
  if (picked) {
    const chosen = picked.plan.id === plan.id
    if (chosen && picked.interval === interval) return null
    return { label: chosen ? words.switchTo[interval] : fill(words.instead, { plan: plan.name }), primary: false }
  }
  const pay = { label: fill(words.pay, { plan: plan.name }), primary: true }
  if (plan.current && unpaid) return pay
  if (plan.current) {
    if (interval !== sub.interval) return { label: words.switchTo[interval], primary: interval === 'YEAR' }
    return sub.scheduled ? { label: fill(words.keep, { plan: plan.name }), primary: true } : null
  }
  if (sub.scheduled?.plan.id === plan.id && sub.scheduled.interval === interval) return null
  if (unpaid) return pay
  return isUpgrade(plan, current) ? { label: words.upgrade, primary: true } : { label: words.downgrade, primary: false }
}

const tagOf = (plan: CataloguePlan, sub: Subscription, picked: Subscription['scheduled']): { text: string; current: boolean } | null => {
  if (picked?.plan.id === plan.id) return { text: fill(words.starts, { date: dayOf(picked.at) }), current: plan.current }
  if (plan.current) return { text: sub.status === 'trial' ? words.trial : words.yours, current: true }
  if (sub.scheduled?.plan.id === plan.id) return { text: fill(words.from, { date: dayOf(sub.scheduled.at) }), current: false }
  return null
}

export interface PlanGridProps {
  plans: readonly CataloguePlan[]
  sub: Subscription
  /** Not on a paid plan yet: every paid plan's button pays for it. */
  unpaid: boolean
  /** The plan paid for in the trial, starting when it ends. */
  picked: Subscription['scheduled']
  interval: BillingInterval
  canChange: boolean
  /** The plan whose quote is being read. */
  pending: string | null
  onPick: (plan: CataloguePlan) => void
}

/** The partner's plans, cheapest first, each with its price for the period shown and its limits (decided on #337: plans show their limits and quotas). */
export const PlanGrid = ({ plans: unsorted, sub, unpaid, picked, interval, canChange, pending, onPick }: PlanGridProps) => {
  const [open, setOpen] = useState(false)
  const tableId = useId()
  const plans = byPrice(unsorted)
  const current = plans.find((p) => p.current)
  if (plans.length === 0) return <p className="df-billing-note">{fill(words.none, { partner: sub.partnerName })}</p>
  return (
    <section className="df-billing-plans" aria-label={words.label}>
      <div className="df-billing-plan-grid">
        {plans.map((plan) => {
          const price = priceOf(plan, interval)
          const tag = tagOf(plan, sub, picked)
          const action = canChange ? actionOf(plan, sub, unpaid, picked, interval, current) : null
          return (
            <article key={plan.id} className={plan.current ? 'df-billing-plan df-billing-plan--current' : 'df-billing-plan'} aria-label={plan.name}>
              <div className="df-billing-plan-head">
                <h2>{plan.name}</h2>
                {tag && <span className={tag.current ? 'df-billing-tag df-billing-tag--current' : 'df-billing-tag'}>{tag.text}</span>}
              </div>
              <p className="df-billing-price">
                {price ? (
                  <>
                    <strong>{isFree(plan) ? words.free : money(price)}</strong> {!isFree(plan) && <span>{words.per[interval]}</span>}
                  </>
                ) : (
                  <span>{words.notOffered[interval]}</span>
                )}
              </p>
              <p className="df-billing-note df-billing-plan-note">{plan.description ?? words.billed[interval]}</p>
              <ul className="df-billing-points">
                {planPoints(plan).map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              {action && (
                <button type="button" className={action.primary ? 'df-button df-button--primary' : 'df-button'} disabled={pending !== null} aria-busy={pending === plan.id} onClick={() => onPick(plan)}>
                  {action.label}
                </button>
              )}
            </article>
          )
        })}
      </div>
      <button type="button" className="df-billing-link" aria-expanded={open} aria-controls={tableId} onClick={() => setOpen((o) => !o)}>
        {open ? includes.hide : includes.show}
      </button>
      <div id={tableId} className="df-billing-includes" hidden={!open}>
        <table>
          <caption className="df-visually-hidden">{includes.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{includes.setting}</th>
              {plans.map((p) => (
                <th key={p.id} scope="col">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {includesRows(plans).map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={plans[i]?.id ?? i}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
