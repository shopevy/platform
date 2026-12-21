import { EmptyState, ErrorState, firstName, Icon, LoadingState, pollWhileVisible, useScreenState, type IconName } from '@dripfunnel/shared/ui'
import '@dripfunnel/shared/ui/states.css'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadHome, type HomeOrder, type StoreHome } from '../../api/home'
import { chooseShopCategory, loadShopCategory, type ShopCategoryChoice } from '../../api/shopCategory'
import { chooseTemplate, loadDomains, loadOverview, loadTemplates, previewLink, type StorefrontOverview } from '../../api/storefront'
import { loadPublishRun, publishDesign, type PublishRun } from '../../api/studio'
import { chooseRefusal, liveHost, startingTemplate } from '../storefront/overviewView'
import { refusedText } from '../storefront/studioRules'
import { usePublishRun } from '../storefront/usePublishRun'
import { BrandStep } from './BrandStep'
import { GoLiveStep, SiteBuildStep, type SiteStep } from './StorefrontStep'
import { SampleFeed } from './SampleFeed'
import { SearchSelect } from '../common/SearchSelect'
import { harnessEnabled, harnessSearch } from '../../harness'
import { fill, formatCount, messages, plural } from '../../messages'
import { merchantStatus, moneyText } from '../orders/orderView'
import { homeSample, homeStates, type HomeState } from './homeStates'
import { brandDone, dateLineOf, greetingOf, numbersOf, setupCount, setupOf, storefrontPhaseOf, tasksOf, type NumberCard, type SetupItem, type StorefrontPhase, type StorefrontSetup, type Task } from './homeView'
import './home.css'

const words = messages.home
const shellRoute = getRouteApi('/_app')
const creatingPollMs = 5_000
/** How long the harness's sample pretends building and publishing take. */
const sampleWaitMs = 6_000

type View = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; home: StoreHome; category?: ShopCategoryChoice | null; storefront?: StorefrontSetup | null; siteFailed?: boolean }

interface HomeSeat {
  supplier: boolean
  /** What the shop sells is the Owner's (`settings`). */
  owner: boolean
  reports: boolean
  /** May import products (`catalog.import`): the products step's Import and sample catalog. */
  importer: boolean
  /** May make the store's site (`storefront.read` and `publish`): the storefront steps. */
  site: boolean
  readOnly: boolean
}

const seatOf = (forced: HomeState | null, acting: { permissions: readonly string[]; seller: unknown }, readOnly: boolean): HomeSeat => {
  if (forced === 'denied') return { supplier: true, owner: false, reports: false, importer: false, site: false, readOnly: false }
  if (forced === 'manager' || forced === 'newManager') return { supplier: false, owner: false, reports: true, importer: true, site: false, readOnly: false }
  if (forced === 'staff' || forced === 'newStaff') return { supplier: false, owner: false, reports: false, importer: false, site: false, readOnly: false }
  if (forced) return { supplier: false, owner: true, reports: true, importer: true, site: true, readOnly: forced === 'readOnly' }
  const has = (p: string) => acting.permissions.includes(p)
  return { supplier: acting.seller !== null, owner: has('settings'), reports: has('reports.read'), importer: has('catalog.import'), site: has('storefront.read') && has('publish'), readOnly }
}

const siteOf = (overview: StorefrontOverview) => ({ status: overview.status, published: overview.live !== null, previewReady: overview.draft?.previewReady === true, publishing: overview.publishing })

const loadStorefrontSetup = async (): Promise<StorefrontSetup> => {
  const [overview, templates] = await Promise.all([loadOverview(), loadTemplates()])
  // The address is read only once the site is live, and the step is done without it when that read fails.
  const host = overview.live ? await loadDomains().then(liveHost, () => null) : null
  return { ...siteOf(overview), template: startingTemplate(templates), host }
}

const publishApi = { loadPublishRun }

const statusTone = { toShip: 'brand', partly: 'warning', shipped: 'success', refunded: 'muted', cancelled: 'muted' } as const

/** Home (PortalHome, FIRST-RELEASE §5): what needs the seat, the checklist for a new store, the numbers and the latest orders. */
export const Home = () => {
  const { acting } = shellRoute.useLoaderData()
  // The store switcher reopens /home in place: a new seat gets a fresh Home, never the last store's figures or steps.
  return <HomeScreen key={`${acting.store.id}:${acting.seller?.id ?? ''}`} />
}

const HomeScreen = () => {
  const { me, acting, state } = shellRoute.useLoaderData()
  const forced = useScreenState(homeStates, harnessEnabled)
  const sample = useMemo(() => homeSample(forced), [forced])
  const seat = useMemo(() => seatOf(forced, acting, state?.readOnly ?? false), [forced, acting, state])
  const [view, setView] = useState<View>({ kind: 'loading' })
  const latest = useRef(0)

  const load = useCallback(() => {
    // Only the latest request answers: a slow first read never replaces a retry's.
    const mine = ++latest.current
    if (forced === 'loading') return setView({ kind: 'loading' })
    if (forced === 'error') return setView({ kind: 'error' })
    if (sample) return setView({ kind: 'ready', ...sample })
    if (seat.supplier) return
    setView({ kind: 'loading' })
    const category = seat.owner ? loadShopCategory().catch(() => null) : Promise.resolve(null)
    void Promise.all([loadHome(), category]).then(
      async ([home, choice]) => {
        if (mine !== latest.current) return
        if (!home) return setView({ kind: 'error' })
        // The storefront steps live in the checklist, so the site is read only while the checklist can show.
        const wanted = seat.site && home.setup !== null && !home.hasOrders
        const site = wanted ? await loadStorefrontSetup().catch(() => null) : null
        if (mine === latest.current) setView({ kind: 'ready', home, category: choice, storefront: site, siteFailed: wanted && site === null })
      },
      () => {
        if (mine === latest.current) setView({ kind: 'error' })
      },
    )
  }, [forced, sample, seat.supplier, seat.owner, seat.site])
  useEffect(load, [load])

  // A failed first read keeps the step, with Try again reading only the site.
  const retrySite = async () => {
    const site = await loadStorefrontSetup()
    setView((v) => (v.kind === 'ready' ? { ...v, storefront: site, siteFailed: false } : v))
  }

  const setSite = useCallback((change: Partial<StorefrontSetup>) => setView((v) => (v.kind === 'ready' && v.storefront ? { ...v, storefront: { ...v.storefront, ...change } } : v)), [])
  // The harness's fake waits, cleared when Home closes.
  const sampleTimers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => sampleTimers.current.forEach(clearTimeout), [])
  const later = useCallback((work: () => void) => void sampleTimers.current.push(setTimeout(work, sampleWaitMs)), [])
  const setSetup = useCallback((change: Partial<NonNullable<StoreHome['setup']>>) => setView((v) => (v.kind === 'ready' && v.home.setup ? { ...v, home: { ...v.home, setup: { ...v.home.setup, ...change } } } : v)), [])

  const phase: StorefrontPhase | null =
    view.kind !== 'ready' ? null : view.siteFailed ? 'unavailable' : view.storefront ? storefrontPhaseOf(view.storefront, view.home.setup?.category === true && view.home.setup !== null && brandDone(view.home.setup)) : null

  // While the site is made, and until its preview is written, its status is read again, as on the Storefront page.
  const waiting = phase === 'creating' || (phase === 'open' && view.kind === 'ready' && view.storefront?.previewReady === false)
  useEffect(() => {
    if (!waiting || sample) return
    let asked = 0
    return pollWhileVisible(
      () => {
        const ask = ++asked
        loadOverview().then(
          (overview) => ask === asked && setSite(siteOf(overview)),
          () => undefined,
        )
      },
      creatingPollMs,
      { doc: document, win: window },
    )
  }, [waiting, sample, setSite])

  const createSite = useCallback(async () => {
    const template = view.kind === 'ready' ? view.storefront?.template : null
    if (!template) return
    if (sample) {
      setSite({ status: 'creating' })
      later(() => setSite({ status: 'not_published', previewReady: true }))
      return
    }
    setSite({ status: await chooseTemplate(template.key, true) })
  }, [view, sample, setSite, later])

  // The site is built as soon as it can be: the Owner never presses Create (FIRST-RELEASE §5).
  const [createError, setCreateError] = useState<string | null>(null)
  const started = useRef(false)
  const canStart = phase === 'ready' && !seat.readOnly && view.kind === 'ready' && view.storefront?.template != null
  useEffect(() => {
    if (!canStart || started.current) return
    started.current = true
    setCreateError(null)
    createSite().catch((e: unknown) => setCreateError(chooseRefusal(e)))
  }, [canStart, createSite])
  const createAgain = async () => {
    setCreateError(null)
    await createSite().catch((e: unknown) => {
      setCreateError(chooseRefusal(e))
      throw e
    })
  }

  // The first publish is followed here as the studio follows one, so the Owner never leaves Home.
  const [refused, setRefused] = useState<string | null>(null)
  const run = view.kind === 'ready' && !sample ? (view.storefront?.publishing ?? null) : null
  const publishEnded = useCallback(
    (answer: PublishRun | null) => {
      if (answer && answer.step !== 'live') {
        setRefused(refusedText(answer))
        return setSite({ publishing: null })
      }
      loadStorefrontSetup().then(
        (site) => setView((v) => (v.kind === 'ready' ? { ...v, storefront: site, siteFailed: false } : v)),
        () => setView((v) => (v.kind === 'ready' ? { ...v, siteFailed: true } : v)),
      )
    },
    [setSite],
  )
  const { lost, checkAgain } = usePublishRun(publishApi, run, { onEnd: publishEnded })
  const publishSite = async () => {
    setRefused(null)
    if (!sample) return setSite({ publishing: await publishDesign() })
    setSite({ publishing: 'sample' })
    later(() => setSite({ publishing: null, published: true, host: 'kesari.my-store.one' }))
  }
  const previewSite = () => (sample ? Promise.resolve('') : previewLink())

  const choose = async (id: string) => {
    const chosen = sample ? null : await chooseShopCategory(id)
    setView((v) =>
      v.kind === 'ready' && v.home.setup
        ? { ...v, home: { ...v.home, setup: { ...v.home.setup, category: true } }, category: v.category ? { ...v.category, current: chosen ?? v.category.options.find((o) => o.id === id) ?? null } : null }
        : v,
    )
    // The category decides the site's template, so the site read before it is out of date (FIRST-RELEASE §5).
    if (!sample && view.kind === 'ready' && view.storefront) await retrySite().catch(() => setView((v) => (v.kind === 'ready' ? { ...v, siteFailed: true } : v)))
  }

  const brandAdded = useCallback(() => setSetup({ brand: true }), [setSetup])
  const brandSkipped = useCallback(() => setSetup({ brandSkipped: true }), [setSetup])
  const sampleAdded = useCallback((collections: boolean) => setSetup(collections ? { products: true, collections: true } : { products: true }), [setSetup])

  const now = new Date()
  const timeZone = view.kind === 'ready' ? view.home.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone

  if (seat.supplier)
    return (
      <div className="df-home">
        <h1 className="df-page-title">{words.title}</h1>
        <EmptyState
          title={words.denied.title}
          body={fill(words.denied.body, { store: acting.store.name })}
          action={
            <Link className="df-button" to="/products" search={(prev) => harnessSearch(prev)}>
              {words.denied.action}
            </Link>
          }
        />
      </div>
    )

  const site: SiteStep | null =
    view.kind === 'ready' && phase
      ? {
          setup: view.siteFailed ? null : (view.storefront ?? null),
          phase,
          shopName: acting.store.name,
          createError,
          onCreate: createAgain,
          onRetry: retrySite,
          onPreview: previewSite,
          onPublish: publishSite,
          refused,
          lost,
          onCheckAgain: checkAgain,
        }
      : null

  return (
    <div className="df-home">
      <div>
        <h1 className="df-page-title">{greetingOf(firstName(me.name), timeZone, now)}</h1>
        <p className="df-page-lede">{dateLineOf(acting.store.name, timeZone, now)}</p>
      </div>
      {seat.readOnly && <p className="df-home-readonly">{words.readOnly}</p>}
      {view.kind === 'loading' && <LoadingState label={words.loading} />}
      {view.kind === 'error' && <ErrorState title={words.error.title} body={words.error.body} retry={{ label: words.error.retry, onRetry: load }} />}
      {view.kind === 'ready' && (
        <HomeBody
          home={view.home}
          category={view.category ?? null}
          storefront={view.siteFailed ? 'unavailable' : (view.storefront ?? null)}
          phase={phase}
          seat={seat}
          onChoose={choose}
          brand={{ shopName: acting.store.name, done: view.home.setup?.brand === true, skipped: view.home.setup?.brandSkipped === true, onDone: brandAdded, onSkipped: brandSkipped }}
          onSampleAdded={sampleAdded}
          site={site}
        />
      )}
    </div>
  )
}

interface BrandStepState {
  shopName: string
  done: boolean
  skipped: boolean
  onDone: () => void
  onSkipped: () => void
}

interface HomeBodyProps {
  home: StoreHome
  category: ShopCategoryChoice | null
  storefront: StorefrontSetup | 'unavailable' | null
  phase: StorefrontPhase | null
  seat: HomeSeat
  onChoose: (id: string) => Promise<void>
  brand: BrandStepState
  onSampleAdded: (collections: boolean) => void
  site: SiteStep | null
}

const HomeBody = ({ home, category, storefront, phase, seat, onChoose, brand, onSampleAdded, site }: HomeBodyProps) => {
  const tasks = tasksOf(home)
  const setup = setupOf(home, category?.current?.name ?? null, storefront, phase)
  const numbers = numbersOf(home)
  return (
    <>
      {tasks.length > 0 && (
        <section className="df-home-section" aria-labelledby="df-home-needs">
          <h2 id="df-home-needs" className="df-home-eyebrow df-home-eyebrow--brand">
            {words.needsYou}
          </h2>
          <ul className="df-home-tasks">
            {tasks.map((task) => (
              <li key={task.kind}>
                <TaskLink task={task} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {tasks.length === 0 && home.hasOrders && (
        <p className="df-home-clear" role="status">
          <strong>{words.allClear.title}</strong> {words.allClear.body}
        </p>
      )}
      {setup.length > 0 && (
        <Checklist
          items={setup}
          owner={seat.owner}
          categories={category?.options ?? []}
          onChoose={seat.readOnly ? null : onChoose}
          sample={category?.current?.hasSample === true}
          importer={seat.importer && !seat.readOnly}
          brand={seat.readOnly ? null : brand}
          onSampleAdded={onSampleAdded}
          site={seat.readOnly ? null : site}
        />
      )}
      {!home.hasOrders && setup.length === 0 && (
        <section className="df-home-card df-home-wait" aria-labelledby="df-home-wait">
          <h2 id="df-home-wait">{words.staffWait.title}</h2>
          <p>{words.staffWait.body}</p>
        </section>
      )}
      {home.hasOrders && (
        <section className="df-home-section" aria-labelledby="df-home-numbers">
          <h2 id="df-home-numbers" className="df-home-eyebrow">
            {home.sales ? words.numbers.title : words.numbers.titleToday}
          </h2>
          <ul className="df-home-numbers">
            {numbers.map((card) => (
              <li key={card.key}>
                <NumberLink card={card} reports={seat.reports} />
              </li>
            ))}
          </ul>
          <LatestOrders orders={home.latestOrders} />
        </section>
      )}
    </>
  )
}

const TaskBody = ({ task, cta }: { task: Task; cta: string }) => (
  <>
    <span className="df-home-task-count">{formatCount(task.count)}</span>
    <span className="df-home-task-text">
      <strong>{task.title}</strong>
      {task.body && <span>{task.body}</span>}
    </span>
    <span className="df-home-task-cta" aria-hidden="true">
      {cta} →
    </span>
  </>
)

/** Each task opens its filtered list, as the prototype's do; the payment to collect opens its oldest order. */
const TaskLink = ({ task }: { task: Task }) => {
  const t = words.tasks
  const className = `df-home-task df-home-task--${task.kind}`
  switch (task.kind) {
    case 'toShip':
      return (
        <Link className={className} to="/orders" search={(prev) => ({ ...harnessSearch(prev), filter: 'TO_SHIP' as const })}>
          <TaskBody task={task} cta={t.toShip.cta} />
        </Link>
      )
    case 'collect':
      return task.orderId ? (
        <Link className={className} to="/orders/$orderId" params={{ orderId: task.orderId }} search={(prev) => harnessSearch(prev)}>
          <TaskBody task={task} cta={t.collect.cta} />
        </Link>
      ) : (
        <Link className={className} to="/orders" search={(prev) => ({ ...harnessSearch(prev), filter: 'PAYMENT_PENDING' as const })}>
          <TaskBody task={task} cta={t.collect.cta} />
        </Link>
      )
    case 'approval':
      return (
        <Link className={className} to="/products" search={(prev) => ({ ...harnessSearch(prev), filter: 'pending' as const })}>
          <TaskBody task={task} cta={t.approval.cta} />
        </Link>
      )
    case 'lowStock':
      return (
        <Link className={className} to="/products" search={(prev) => ({ ...harnessSearch(prev), filter: 'low_stock' as const })}>
          <TaskBody task={task} cta={t.lowStock.cta} />
        </Link>
      )
    case 'courier':
      return (
        <Link className={className} to="/settings" search={(prev) => ({ ...harnessSearch(prev), tab: 'shipping' as const })}>
          <TaskBody task={task} cta={t.courier.cta} />
        </Link>
      )
  }
}

const stepIcon: Record<SetupItem['key'], IconName> = { category: 'offers', products: 'products', collections: 'collections', brand: 'brush', storefront: 'storefront', live: 'globe' }

const ProgressRing = ({ done, total }: { done: number; total: number }) => {
  const s = words.setup
  const share = total === 0 ? 1 : done / total
  const r = 30
  const around = 2 * Math.PI * r
  return (
    <div className="df-setup-ring" role="progressbar" aria-label={fill(s.progressLabel, { done: formatCount(done), total: formatCount(total) })} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <svg viewBox="0 0 72 72" aria-hidden="true">
        <circle className="df-setup-ring-track" cx="36" cy="36" r={r} />
        <circle className="df-setup-ring-fill" cx="36" cy="36" r={r} strokeDasharray={around} strokeDashoffset={around * (1 - share)} />
      </svg>
      <span className="df-setup-ring-text">{fill(s.progress, { done: formatCount(done), total: formatCount(total) })}</span>
    </div>
  )
}

type StepState = 'done' | 'current' | 'todo'

const SetupStep = ({ item, state, cta, children }: { item: SetupItem; state: StepState; cta?: ReactNode; children?: ReactNode }) => {
  const s = words.setup
  return (
    <li className={`df-setup-step df-setup-step--${state}`}>
      <span className="df-setup-node" aria-hidden="true">
        {item.done ? <Icon name="check" size={16} strokeWidth={2.6} /> : <Icon name={stepIcon[item.key]} size={18} />}
      </span>
      <div className="df-setup-body">
        <div className="df-setup-head">
          <h3 className="df-setup-label">
            {s[item.key].label}
            {item.done && <span className="df-visually-hidden"> {s.doneSuffix}</span>}
          </h3>
          {state === 'current' && <span className="df-setup-badge">{s.upNext}</span>}
          {cta && <span className="df-setup-cta">{cta}</span>}
        </div>
        {item.note && <p className="df-setup-note">{item.note}</p>}
        {children}
      </div>
    </li>
  )
}

interface ChecklistProps {
  items: SetupItem[]
  owner: boolean
  categories: ShopCategoryChoice['options']
  /** Null for a read-only session: the step then opens Settings, as the others do. */
  onChoose: ((id: string) => Promise<void>) | null
  /** The chosen category has a sample catalog staff made (CATALOG-DESIGN A4). */
  sample: boolean
  importer: boolean
  /** Null for a read-only session: the step then opens Site settings. */
  brand: BrandStepState | null
  onSampleAdded: (collections: boolean) => void
  /** Null for a read-only session: the steps then open Storefront. */
  site: SiteStep | null
}

const Checklist = ({ items, owner, categories, onChoose, sample, importer, brand, onSampleAdded, site }: ChecklistProps) => {
  const s = words.setup
  // Once the sample starts, its feed stays on the products step after the step is done.
  const [feeding, setFeeding] = useState(false)
  const categoryChosen = items.some((i) => i.key === 'category' && i.done)
  const { done, total } = setupCount(items)
  const current = items.find((i) => !i.done) ?? null
  const stateOf = (item: SetupItem): StepState => (item.done ? 'done' : item === current ? 'current' : 'todo')
  const open = (to: '/storefront', tab?: 'settings' | 'design') => (
    <Link to={to} search={(prev) => ({ ...harnessSearch(prev), ...(tab ? { tab } : {}) })}>
      {s.open}
    </Link>
  )

  const stepOf = (item: SetupItem) => {
    const state = stateOf(item)
    switch (item.key) {
      case 'category':
        if (!item.done && onChoose && categories.length > 0)
          return (
            <SetupStep key={item.key} item={item} state={state}>
              <CategoryPicker categories={categories} onChoose={onChoose} />
            </SetupStep>
          )
        return (
          <SetupStep
            key={item.key}
            item={item}
            state={state}
            cta={
              <Link to="/settings" search={(prev) => ({ ...harnessSearch(prev), tab: 'catalogue' as const })}>
                {item.done ? s.category.change : s.open}
              </Link>
            }
          />
        )
      case 'products':
        if ((!item.done && categoryChosen) || feeding)
          return (
            <SetupStep key={item.key} item={item} state={state}>
              <ProductsStep sample={sample && importer} importer={importer} onSampleStart={() => setFeeding(true)} onSampleAdded={onSampleAdded} />
            </SetupStep>
          )
        return (
          <SetupStep
            key={item.key}
            item={item}
            state={state}
            cta={
              !item.done && (
                <Link to="/products/$productId" params={{ productId: 'new' }} search={(prev) => harnessSearch(prev)}>
                  {s.products.cta}
                </Link>
              )
            }
          />
        )
      case 'collections':
        return (
          <SetupStep
            key={item.key}
            item={item}
            state={state}
            cta={
              !item.done && (
                <Link to="/collections" search={(prev) => harnessSearch(prev)}>
                  {s.collections.cta}
                </Link>
              )
            }
          />
        )
      case 'brand':
        return brand ? (
          <SetupStep key={item.key} item={item} state={state}>
            <BrandStep {...brand} />
          </SetupStep>
        ) : (
          <SetupStep key={item.key} item={item} state={state} cta={open('/storefront', 'settings')} />
        )
      case 'storefront':
        return site ? (
          <SetupStep key={item.key} item={item} state={state}>
            <SiteBuildStep site={site} />
          </SetupStep>
        ) : (
          <SetupStep key={item.key} item={item} state={state} cta={open('/storefront', 'design')} />
        )
      case 'live':
        return site ? (
          <SetupStep key={item.key} item={item} state={state}>
            <GoLiveStep site={site} />
          </SetupStep>
        ) : (
          <SetupStep key={item.key} item={item} state={state} cta={open('/storefront')} />
        )
    }
  }

  return (
    <section className="df-home-card df-setup" aria-labelledby="df-home-setup">
      <header className="df-setup-hero">
        <div className="df-setup-hero-text">
          <p className="df-setup-eyebrow">{s.eyebrow}</p>
          <h2 id="df-home-setup">{s.title}</h2>
          <p className="df-setup-next">{current ? fill(s.nextUp, { step: s[current.key].label }) : s.allDone}</p>
        </div>
        <ProgressRing done={done} total={total} />
      </header>
      <ol className="df-setup-steps">{items.map(stepOf)}</ol>
      {!owner && <p className="df-home-step-owner">{s.ownerNote}</p>}
      <p className="df-setup-foot">{s.footer}</p>
    </section>
  )
}

/** The products step once the category is chosen: the sample catalog (shown as it's added), an import, or by hand. */
const ProductsStep = ({ sample, importer, onSampleStart, onSampleAdded }: { sample: boolean; importer: boolean; onSampleStart: () => void; onSampleAdded: (collections: boolean) => void }) => {
  const s = words.setup.products
  const [manual, setManual] = useState(false)
  const others = (
    <>
      {importer && (
        <Link to="/products/import" className="df-button" search={(prev) => harnessSearch(prev)}>
          {s.import}
        </Link>
      )}
      <button type="button" className="df-button" aria-expanded={manual} onClick={() => setManual((m) => !m)}>
        {s.manual}
      </button>
    </>
  )
  return (
    <>
      {sample ? <SampleFeed onStart={onSampleStart} onDone={onSampleAdded} others={others} /> : <div className="df-setup-actions">{others}</div>}
      {manual && (
        <p className="df-setup-note">
          {s.manualNote}{' '}
          <Link to="/products/$productId" params={{ productId: 'new' }} search={(prev) => harnessSearch(prev)}>
            {s.cta}
          </Link>
        </p>
      )}
    </>
  )
}

/** The Owner picks what the shop sells right on the checklist; the sections it suggests are offered in Settings › Catalogue. */
const CategoryPicker = ({ categories, onChoose }: { categories: ShopCategoryChoice['options']; onChoose: (id: string) => Promise<void> }) => {
  const s = words.setup.category
  const id = useId()
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = () => {
    setBusy(true)
    setFailed(false)
    onChoose(picked).catch(() => (setFailed(true), setBusy(false)))
  }
  return (
    <form
      className="df-setup-picker"
      onSubmit={(e) => {
        e.preventDefault()
        if (picked) save()
      }}
    >
      <span id={`${id}-category`} className="df-visually-hidden">
        {s.picker}
      </span>
      <div className="df-setup-picker-row">
        <SearchSelect
          labelledBy={`${id}-category`}
          options={categories.filter((c) => !c.archived).map((c) => ({ id: c.id, label: c.name }))}
          value={picked || null}
          onChange={setPicked}
          placeholder={s.placeholder}
          noMatches={s.noMatches}
          disabled={busy}
        />
        <button type="submit" className="df-button df-button--primary" disabled={!picked || busy}>
          {s.save}
        </button>
      </div>
      <p className="df-setup-note">{s.hint}</p>
      {failed && (
        <p className="df-setup-alert" role="alert">
          {s.error}
        </p>
      )}
    </form>
  )
}

const NumberBody = ({ card }: { card: NumberCard }) => (
  <>
    <span className="df-home-number-label">{card.label}</span>
    {card.figures.map((figure) => (
      <span key={figure.value} className="df-home-number-figure">
        <span className="df-home-number-value">{figure.value}</span>
        {figure.delta && <span className={`df-home-number-delta df-home-number-delta--${figure.delta.tone}`}>{figure.delta.text}</span>}
      </span>
    ))}
    {card.note && <span className="df-home-number-delta df-home-number-delta--muted">{card.note}</span>}
  </>
)

/** Money opens Reports for a seat that reads it; the counts open their lists. */
const NumberLink = ({ card, reports }: { card: NumberCard; reports: boolean }) => {
  if (card.key === 'orders')
    return (
      <Link className="df-home-number" to="/orders" search={(prev) => harnessSearch(prev)}>
        <NumberBody card={card} />
      </Link>
    )
  if (card.key === 'returning')
    return (
      <Link className="df-home-number" to="/customers" search={(prev) => harnessSearch(prev)}>
        <NumberBody card={card} />
      </Link>
    )
  return reports ? (
    <Link className="df-home-number" to="/reports" search={(prev) => harnessSearch(prev)}>
      <NumberBody card={card} />
    </Link>
  ) : (
    <div className="df-home-number">
      <NumberBody card={card} />
    </div>
  )
}

const LatestOrders = ({ orders }: { orders: HomeOrder[] }) => {
  const o = messages.orders
  return (
    <div className="df-home-card df-home-latest">
      <div className="df-home-latest-head">
        <h3>{words.latest.title}</h3>
        <Link to="/orders" search={(prev) => harnessSearch(prev)}>
          {words.latest.all}
        </Link>
      </div>
      <ul aria-label={words.latest.label}>
        {orders.map((order) => {
          const status = merchantStatus(order.state, order.paymentState, order.fulfilmentState)
          return (
            <li key={order.id}>
              <Link className="df-home-order" to="/orders/$orderId" params={{ orderId: order.id }} search={(prev) => harnessSearch(prev)}>
                <span className="df-home-mono">{order.number}</span>
                <span className="df-home-order-who">
                  {order.customerName ?? o.row.guest}
                  {order.test && <span className="df-home-order-test">{fill(words.latest.test, { test: o.row.test })}</span>}
                </span>
                <span className={`df-home-order-status df-home-order-status--${statusTone[status]}`}>{o.status[status]}</span>
                <span className="df-home-order-total">{order.total ? moneyText(order.total) : fill(plural(o.row.items, order.items), { count: formatCount(order.items) })}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
