import { Strip, useNow } from '@dripfunnel/shared/ui'
import { Link, useRouterState } from '@tanstack/react-router'
import type { Brand } from '../../api/brand'
import { supportContact } from '../../brand/current'
import type { Acting, StoreState } from '../../api/shell'
import { fill, formatCount, formatDay, messages, plural } from '../../messages'
import type { Seat } from '../../nav'
import { useOnline } from '../common/online'
import { isRunning, useImportRun } from '../imports/importRun'
import { PlanNoticeBanner } from './PlanNoticeBanner'
import { SupportBanner } from './SupportBanner'
import { trialDaysLeft } from './trial'

const words = messages.shell.banners

/** Why a suspended store can't be used, and whom to ask: the banner's and the suspended page's one sentence. */
export const suspendedBody = (brand: Brand | null): string => {
  const support = supportContact(brand)
  return fill(words.suspended.body, { contact: support ? fill(words.suspended.contact, { support }) : words.suspended.noContact })
}

const Said = ({ title, body }: { title: string; body: string }) => (
  <>
    <strong>{title}</strong> {body}
  </>
)

// The shell's banners (FIRST-RELEASE.md §3.3) in the prototype's order and words. A supplier never
// sees plan, trial or billing state (§19): the API sends it none.
export const StoreBanners = ({ seat, acting, state, brand, inSupport = false }: { seat: Seat; acting: Acting; state: StoreState | null; brand: Brand | null; inSupport?: boolean }) => {
  const online = useOnline()
  const now = new Date(useNow(60_000))
  const owner = seat.side === 'merchant' && seat.role === 'owner'
  const days = state?.status === 'trial' ? trialDaysLeft(state.trialEndsAt, now) : null
  const trialPlan = days !== null && state?.trialEndsAt ? (state.trialPlan ?? null) : null
  const run = useImportRun()
  const onImports = useRouterState({ select: (r) => r.location.pathname === '/products/import' })
  const importing = isRunning(run) && !onImports ? run : null
  return (
    <>
      {state?.provisioning && (
        <Strip tone="info">
          <Said title={words.provisioning.title} body={words.provisioning.body} />
        </Strip>
      )}
      {state?.status === 'past_due' && (
        <Strip tone="warning" action={owner ? <Link className="df-strip-button" to="/billing">{words.pastDue.action}</Link> : undefined}>
          <Said title={words.pastDue.title} body={state.trialEndsAt ? fill(owner ? words.pastDue.trialEnded : words.pastDue.trialEndedStaff, { date: formatDay(state.trialEndsAt.slice(0, 10)) }) : words.pastDue.body} />
        </Strip>
      )}
      {owner && trialPlan && state?.trialEndsAt && (
        <Strip tone="info" action={<Link className="df-strip-button" to="/billing">{words.trialPaid.action}</Link>}>
          <Said title={fill(words.trialPaid.title, { date: formatDay(state.trialEndsAt.slice(0, 10)) })} body={fill(words.trialPaid.body, { plan: trialPlan })} />
        </Strip>
      )}
      {owner && !trialPlan && days !== null && days > 1 && (
        <Strip tone="info" action={<Link className="df-strip-button" to="/billing">{words.trial.action}</Link>}>
          <Said title={fill(words.trial.title, { days: fill(plural(messages.shell.trialNote, days), { count: formatCount(days) }) })} body={fill(words.trial.body, { plan: acting.plan?.name ?? '' })} />
        </Strip>
      )}
      {owner && !trialPlan && days !== null && days <= 1 && (
        <Strip tone="warning" action={<Link className="df-strip-button" to="/billing/keep">{words.trialEnding.action}</Link>}>
          <Said title={words.trialEnding.title} body={words.trialEnding.body} />
        </Strip>
      )}
      {owner && state?.planNotice && <PlanNoticeBanner notice={state.planNotice} />}
      {state?.status === 'suspended' && (
        <Strip tone="danger">
          <Said title={words.suspended.title} body={suspendedBody(brand)} />
        </Strip>
      )}
      {state?.status === 'cancelled' && (
        <Strip tone="warning">
          <Said title={words.cancelled.title} body={words.cancelled.body} />
        </Strip>
      )}
      {state?.support && (
        <SupportBanner
          support={state.support}
          now={now}
          inSupport={inSupport}
          canDecide={seat.side === 'merchant' && (seat.role === 'owner' || seat.role === 'manager')}
          manager={seat.side === 'merchant' && seat.role === 'manager'}
          storeName={acting.store.name}
        />
      )}
      {importing && (
        <Strip tone="info" action={<Link className="df-strip-button" to="/products/import">{messages.imports.banner.view}</Link>}>
          {online ? (
            <Said title={messages.imports.banner.title} body={fill(messages.imports.banner.body, { done: formatCount(importing.done), total: formatCount(importing.ready) })} />
          ) : (
            <Said title={messages.imports.banner.pausedTitle} body={messages.imports.banner.pausedBody} />
          )}
        </Strip>
      )}
      {!online && (
        <Strip tone="offline">
          <Said title={words.offline.title} body={words.offline.body} />
        </Strip>
      )}
    </>
  )
}
