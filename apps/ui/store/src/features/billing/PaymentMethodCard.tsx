import type { PlanPayments, Subscription } from '../../api/billing'
import { fill, messages } from '../../messages'
import { cardText, dayOf } from './billingView'

const words = messages.billing.card

export type CardStatus = { tone: 'done' | 'refused'; text: string }

/** Add card in a paid plan's trial; Update card once one is saved; never a Remove (#1949). */
export const cardActions = (sub: Subscription, payments: PlanPayments, canChange: boolean) => {
  const own = canChange && sub.collectedBy === 'partner' && payments.available && !sub.cancelAt
  const saved = Boolean(sub.card ?? sub.upiAutoPay)
  return {
    add: own && !saved && sub.status === 'trial' && sub.price.amount !== '0',
    update: own && saved && payments.subscribed && sub.status !== 'past_due',
  }
}

// Card that pays for your plan (PortalBilling; #1744, #1943, #1949): the card or UPI AutoPay the partner's Razorpay or
// Stripe subscription charges, added in the trial or updated later with nothing charged.
export const PaymentMethodCard = ({ sub, payments, canChange = false, busy = false, status = null, onAdd, onUpdate }: { sub: Subscription; payments: PlanPayments; canChange?: boolean; busy?: boolean; status?: CardStatus | null; onAdd?: () => void; onUpdate?: () => void }) => {
  const own = sub.collectedBy === 'partner'
  const saved = sub.upiAutoPay ? fill(words.upi, { handle: sub.upiAutoPay }) : sub.card ? cardText(sub.card) : null
  const stripe = payments.provider === 'stripe'
  const can = cardActions(sub, payments, canChange)
  const note = !own ? words.note : payments.available ? fill(stripe ? words.paidToStripe : words.paidTo, { partner: sub.partnerName }) : fill(words.unavailable, { partner: sub.partnerName })
  const trialEnds = sub.status === 'trial' ? (sub.scheduled?.at ?? sub.trialEndsAt) : null
  return (
    <section className="df-billing-card" aria-labelledby="df-billing-card">
      <h2 id="df-billing-card">{words.title}</h2>
      <p className="df-billing-strong">{saved ?? words.none}</p>
      {status && (
        <p className={status.tone === 'refused' ? 'df-billing-refusal' : 'df-billing-note'} role={status.tone === 'refused' ? 'alert' : 'status'}>
          {status.text}
        </p>
      )}
      {own && saved && trialEnds && <p className="df-billing-note">{fill(words.savedInTrial, { date: dayOf(trialEnds) })}</p>}
      {payments.mode === 'test' && <p className="df-billing-note">{words.testMode}</p>}
      <p className="df-billing-note">{note}</p>
      {own && payments.available && !saved && !can.add && <p className="df-billing-note">{stripe ? words.savedWithPlanStripe : words.savedWithPlan}</p>}
      {(can.add || can.update) && (
        <button type="button" className="df-button" disabled={busy} onClick={can.add ? onAdd : onUpdate}>
          {can.add ? words.add : words.update}
        </button>
      )}
    </section>
  )
}
