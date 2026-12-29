import { DetailTabs, EmptyState, ErrorState, LoadingState, Toast, useScreenState } from '@dripfunnel/shared/ui'
import '@dripfunnel/shared/ui/detail.css'
import '@dripfunnel/shared/ui/states.css'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { loadActivity } from '../../api/activity'
import { loadStaffSeats } from '../../api/billing'
import { loadApps } from '../../api/apps'
import { loadCustomerAccounts } from '../../api/customerAccounts'
import { loadAgentSettings } from '../../api/agents'
import { loadApiKeyChoices, loadApiKeys, loadDeliveries, loadWebhookEvents, loadWebhooks } from '../../api/developers'
import { loadAllMarkets } from '../../api/markets'
import { loadFastrr, loadGateways } from '../../api/payments'
import { loadShipping } from '../../api/shipping'
import { loadPlaces } from '../../api/stock'
import { loadProductBasics } from '../../api/productEditor'
import { loadRiderPlan, loadRiders, type RiderPlan } from '../../api/riders'
import { loadMobileApps } from '../../api/mobileApps'
import { loadLocale, loadStoreInfo } from '../../api/settings'
import { loadSupportAccess } from '../../api/support'
import { loadInvoiceSettings, loadTax } from '../../api/tax'
import { loadApproval, loadPeople, loadSuppliers } from '../../api/team'
import { harnessEnabled, harnessSearch } from '../../harness'
import { messages } from '../../messages'
import '../common/pageTabs.css'
import { sampleReads, settingsStates, type SettingsReads } from './settingsStates'
import { StoreInfoTab } from './StoreInfoTab'
import { SupportAccessTab } from './SupportAccessTab'
import { AppsTab } from './AppsTab'
import { CustomerAccountsTab } from './CustomerAccountsTab'
import { AgentsTab } from './AgentsTab'
import { DevelopersTab } from './DevelopersTab'
import { PaymentsTab } from './PaymentsTab'
import { ShippingTab } from './ShippingTab'
import { settingsTabs, type SettingsTab } from './settingsSearch'
import { stripeBackOf, type StripeBack } from './stripeBack'
import { CatalogueTab } from './CatalogueTab'
import { ActivityTab } from '../activity/ActivityTab'
import { MarketsTab } from './MarketsTab'
import { TaxTab } from './TaxTab'
import { PeopleTab, SupplierTab } from './TeamTabs'
import { MobileAppsTab } from './MobileAppsTab'
import { RidersTab } from './RidersTab'
import { WarehousesView } from '../warehouses/WarehousesView'
import './settings.css'

const words = messages.settings
const shellRoute = getRouteApi('/_app')
const pageRoute = getRouteApi('/_app/settings')

/** How a tab says something saved: a toast alone, or a toast and its reads again. */
interface Done {
  toast: (text: string) => void
  reload: (text: string) => void
  /** Stripe's answer on the way back to Payment setup, until that tab has acted on it. */
  stripe: { back: StripeBack | null; seen: () => void }
  goTab: (tab: SettingsTab) => void
}
/** What a tab shows once its reads are in. */
type Render = (done: Done, canEdit: boolean) => ReactNode
type View = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; render: Render }

const apiReads: SettingsReads = { storeInfo: loadStoreInfo, locale: loadLocale, people: loadPeople, staffSeats: loadStaffSeats, suppliers: loadSuppliers, approval: loadApproval, tax: loadTax, invoice: loadInvoiceSettings, markets: loadAllMarkets, catalogue: loadProductBasics, gateways: loadGateways, fastrr: loadFastrr, shipping: loadShipping, customerAccounts: loadCustomerAccounts, agents: loadAgentSettings, apiKeys: loadApiKeys, apiKeyChoices: loadApiKeyChoices, webhooks: loadWebhooks, webhookEvents: loadWebhookEvents, deliveries: loadDeliveries, apps: loadApps, supportAccess: loadSupportAccess, activity: loadActivity, riders: loadRiders, riderPlan: loadRiderPlan, mobileApps: loadMobileApps, places: loadPlaces }

/** What the Own delivery card checks against: the first page of riders and the locations. */
const deliveryCurrency = async (reads: SettingsReads) => ((await reads.riderPlan()).ownDelivery ? (await reads.shipping()).currency : null)

const ownDeliveryOf = async (reads: SettingsReads) => {
  if (!(await reads.riderPlan()).ownDelivery) return null
  const [riders, places] = await Promise.all([reads.riders(null), reads.places()])
  return { riders: riders.nodes, moreRiders: riders.pageInfo.hasNextPage, places }
}

/** Each tab's reads, and what it shows with them. */
const loaders = (reads: SettingsReads, seat: { planName: string | null; owner: boolean; configure: boolean; forced: string | null }): Record<SettingsTab, () => Promise<Render>> => ({
  store: async () => {
    const [info, locale] = await Promise.all([reads.storeInfo(), reads.locale()])
    if (!info || !locale) throw new Error('store info missing')
    // Each card keeps what it saved; reading the tab again would throw away what's typed in the other two.
    return (done, canEdit) => <StoreInfoTab info={info} locale={locale} canEdit={canEdit} onSaved={done.toast} onMainChanged={done.reload} />
  },
  people: async () => {
    // Without the seats the list still shows: they're a note beside it.
    const [people, seats] = await Promise.all([reads.people(), reads.staffSeats().catch(() => null)])
    return (done, canEdit) => <PeopleTab people={people} seats={seats} canEdit={canEdit} onChanged={done.reload} />
  },
  supplier: async () => {
    const [suppliers, approval] = await Promise.all([reads.suppliers(), reads.approval()])
    return (done, canEdit) => <SupplierTab suppliers={suppliers} approval={approval} canEdit={canEdit} onChanged={done.reload} />
  },
  payments: async () => {
    const [gateways, info] = await Promise.all([reads.gateways(), reads.storeInfo()])
    // Shiprocket Checkout is offered to India stores only.
    const fastrr = info?.country === 'IN' ? reads.fastrr : null
    return (done, canEdit) => <PaymentsTab gateways={gateways} country={info?.country ?? null} canEdit={canEdit} canConfigure={seat.configure} fastrr={fastrr} back={done.stripe.back} onBackSeen={done.stripe.seen} onChanged={done.reload} />
  },
  // The form keeps its own draft over courier changes and uploads, so only a save's toast reaches the page.
  shipping: async () => {
    const [shipping, info] = await Promise.all([reads.shipping(), reads.storeInfo()])
    // Own delivery is extra to Shipping: if its reads fail, the rest of the tab still shows.
    const own = seat.owner ? await ownDeliveryOf(reads).catch(() => null) : null
    return (done, canEdit) => <ShippingTab shipping={shipping} country={info?.country ?? null} canEdit={canEdit} onSaved={done.toast} own={own} goTab={done.goTab} />
  },
  // The store's locations, and its suppliers' named, read-only (SetOps "Warehouse").
  warehouse: async () => {
    const currency = seat.owner ? await deliveryCurrency(reads).catch(() => null) : null
    return (_, canEdit) => <WarehousesView canEdit={canEdit} side="merchant" delivery={currency ? { currency } : null} />
  },
  tax: async () => {
    const [tax, invoice, info] = await Promise.all([reads.tax(), reads.invoice(), reads.storeInfo()])
    if (!tax || !invoice) throw new Error('tax setup missing')
    return (done, canEdit) => <TaxTab tax={tax} invoice={invoice} country={info?.country ?? null} taxId={info?.taxId ?? null} canEdit={canEdit} onSaved={done.toast} onChanged={done.reload} />
  },
  // Each save answers the market as stored, so the tab keeps its own list rather than reading again.
  markets: async () => {
    const [markets, locale] = await Promise.all([reads.markets(), reads.locale()])
    if (!locale) throw new Error('locale missing')
    return (done, canEdit) => <MarketsTab markets={markets} locale={locale} canEdit={canEdit} onSaved={done.toast} />
  },
  catalogue: async () => {
    const basics = await reads.catalogue()
    return (done, canEdit) => <CatalogueTab basics={basics} planName={seat.planName} owner={seat.owner} canEdit={canEdit} onSaved={done.toast} />
  },
  customers: async () => {
    const [accounts, info] = await Promise.all([reads.customerAccounts(), reads.storeInfo()])
    return (done, canEdit) => <CustomerAccountsTab accounts={accounts} country={info?.country ?? null} canEdit={canEdit} onSaved={done.toast} />
  },
  agents: async () => {
    const settings = await reads.agents()
    if (!settings) throw new Error('agent settings missing')
    return (done, canEdit) => <AgentsTab settings={settings} canEdit={canEdit} onSaved={done.toast} />
  },
  // Each list reads itself again after a write, so a secret shown once survives it.
  developers: async () => {
    const [keys, choices, suppliers, hooks, events] = await Promise.all([reads.apiKeys(), reads.apiKeyChoices(), reads.suppliers(), reads.webhooks(), reads.webhookEvents()])
    const data = { keys, choices, suppliers: suppliers.filter((s) => s.status === 'active').map(({ id, name }) => ({ id, name })), hooks, events }
    const again = { keys: reads.apiKeys, hooks: reads.webhooks, deliveries: reads.deliveries }
    return (done, canEdit) => <DevelopersTab data={data} reads={again} canEdit={canEdit} onToast={done.toast} />
  },
  apps: async () => {
    const apps = await reads.apps()
    return (done, canEdit) => <AppsTab initial={apps} read={reads.apps} canEdit={canEdit} onToast={done.toast} />
  },
  support: async () => {
    const access = await reads.supportAccess(null)
    return (done) => <SupportAccessTab initial={access} read={reads.supportAccess} onToast={done.toast} />
  },
  // Listed only when the plan has own_delivery; an address typed by hand gets the plain notice, no upsell (DELIVERY §9).
  riders: async () => {
    if (!seat.owner) return () => <EmptyState title={words.denied.title} body={words.denied.body} />
    const plan = await reads.riderPlan()
    if (!plan.ownDelivery) return () => <EmptyState title={words.riders.notAvailable.title} body={words.riders.notAvailable.body} />
    const first = await reads.riders(null)
    return (done, canEdit) => <RidersTab first={first} canEdit={canEdit} onChanged={done.reload} />
  },
  // Listed only when the plan has own_apps; the Owner's, as every tab here (SH 15).
  'mobile-apps': async () => {
    if (!seat.owner) return () => <EmptyState title={words.denied.title} body={words.denied.body} />
    const apps = await reads.mobileApps()
    if (!apps.available) return () => <EmptyState title={words.mobileApps.notAvailable.title} body={words.mobileApps.notAvailable.body} />
    return (done, canEdit) => <MobileAppsTab current={apps.current} canEdit={canEdit} onSaved={done.toast} />
  },
  // The log reads itself, by its filter in the address; a read-only store still reads and exports it.
  activity: async () => () => <ActivityTab read={reads.activity} canExport={seat.owner} forced={seat.forced} />,
})

/** Settings (PortalSettings, FIRST-RELEASE §15): the Owner's, one tab at a time. ?state= per settingsStates.ts. */
export const SettingsPage = () => {
  const { acting, state } = shellRoute.useLoaderData()
  const { tab = 'store', stripe, key } = pageRoute.useSearch()
  const navigate = useNavigate()
  const [stripeBack, setStripeBack] = useState(() => stripeBackOf(stripe, key))
  const forced = useScreenState(settingsStates, harnessEnabled)
  const allowed = forced ? forced !== 'denied' : acting.permissions.includes('settings')
  const owner = acting.role === 'owner'
  const configure = forced ? forced !== 'denied' : acting.permissions.includes('payments.configure')
  const readOnly = forced ? forced === 'readOnly' : (state?.readOnly ?? false)
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [toast, setToast] = useState<string | null>(null)
  const [listed, setListed] = useState({ riders: false, apps: false })
  // One plan read per source serves the tab list and the Riders tab; a failed read is forgotten, and a change reads it again.
  const planRead = useRef<{ reads: SettingsReads; read: Promise<RiderPlan> } | null>(null)
  const riderPlan = useCallback(() => {
    const reads = forced ? sampleReads : apiReads
    let cached = planRead.current
    if (cached?.reads !== reads) {
      const read = reads.riderPlan().catch((error: unknown) => {
        if (planRead.current?.read === read) planRead.current = null
        throw error
      })
      cached = { reads, read }
      planRead.current = cached
    }
    return cached.read
  }, [forced])
  useEffect(() => {
    if (!allowed || !owner || forced === 'loading' || forced === 'error') return
    let current = true
    // A failed read keeps the tab listed: its own body then shows the error and a retry.
    void riderPlan().then(
      (plan) => current && setListed({ riders: plan.ownDelivery, apps: plan.ownApps }),
      () => current && setListed({ riders: true, apps: true }),
    )
    return () => {
      current = false
    }
  }, [allowed, owner, forced, riderPlan])

  // Only the newest read may land: a reload a tab started must not fill another tab opened since.
  const latest = useRef(0)
  const planName = acting.plan?.name ?? null
  const load = useCallback(() => {
    const ask = ++latest.current
    if (forced === 'loading') return setView({ kind: 'loading' })
    if (forced === 'error') return setView({ kind: 'error' })
    if (!allowed) return
    setView({ kind: 'loading' })
    void loaders({ ...(forced ? sampleReads : apiReads), riderPlan }, { planName, owner, configure, forced })[tab]().then(
      (render) => ask === latest.current && setView({ kind: 'ready', render }),
      () => ask === latest.current && setView({ kind: 'error' }),
    )
    // The two values the loaders read, not the whole seat: a new `acting` object from the shell mustn't reload a tab.
  }, [forced, allowed, tab, planName, owner, configure, riderPlan])
  useEffect(load, [load])
  // The one-time key leaves the address bar and the history at once; the tab finishes with the copy kept above.
  useEffect(() => {
    if (stripe) void navigate({ to: '/settings', search: (prev) => ({ ...harnessSearch(prev, forced ?? undefined), tab: 'payments' }), replace: true })
  }, [stripe, navigate, forced])
  const stripeSeen = useCallback(() => setStripeBack(null), [])

  const reload = useCallback(
    (text: string) => {
      setToast(text)
      planRead.current = null
      load()
    },
    [load],
  )
  const goTab = useCallback((next: SettingsTab) => void navigate({ to: '/settings', search: (prev) => ({ ...harnessSearch(prev, forced ?? undefined), tab: next }) }), [navigate, forced])
  const done: Done = { toast: setToast, reload, stripe: { back: stripeBack, seen: stripeSeen }, goTab }

  const body = () => {
    if (!allowed) return <EmptyState title={words.denied.title} body={words.denied.body} />
    if (view.kind === 'loading') return <LoadingState label={words.loading} />
    if (view.kind === 'error') return <ErrorState title={words.error.title} body={words.error.body} retry={{ label: words.error.retry, onRetry: load }} />
    return view.render(done, !readOnly)
  }

  return (
    <div className="df-settings">
      <div className="df-page-tabs">
        <DetailTabs
          label={words.tabs.label}
          tabs={settingsTabs.filter((t) => (t !== 'riders' || (owner && listed.riders)) && (t !== 'mobile-apps' || (owner && listed.apps)))}
          labels={{ 'mobile-apps': words.tabs.mobileApps, riders: words.tabs.riders, store: words.tabs.store, people: words.tabs.people, supplier: words.tabs.supplier, payments: words.tabs.payments, shipping: words.tabs.shipping, warehouse: words.tabs.warehouse, tax: words.tabs.tax, markets: words.tabs.markets, catalogue: words.tabs.catalogue, customers: words.tabs.customers, agents: words.tabs.agents, developers: words.tabs.developers, apps: words.tabs.apps, support: words.tabs.support, activity: words.tabs.activity }}
          current={tab}
          link={(target, props) => <Link to="/settings" search={target === 'store' ? {} : { tab: target }} activeOptions={{ exact: true }} {...props} />}
        />
      </div>
      {allowed && readOnly && <p className="df-set-readonly">{words.readOnly}</p>}
      {body()}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  )
}

