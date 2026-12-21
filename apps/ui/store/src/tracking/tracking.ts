// Ad attribution and GTM on mystore.shopevy.com only (#1986, docs/ui/store/README.md §6).
// The collector shows the cookie banner and enforces the choice; this file only sets the default.

const trackedHost = 'mystore.shopevy.com'
const collectorSrc = 'https://funnel-collect.dripfunnel-dev.workers.dev/s.js'
const collectorKey = 'pk_gQcRGkglZTWEr8XS'
const gtmSrc = 'https://www.googletagmanager.com/gtm.js?id=GTM-MFMTTRCQ'
const staffKey = 'df-untracked'
const indianTimeZones = ['Asia/Kolkata', 'Asia/Calcutta']
const consentModes = ['ad_storage', 'ad_user_data', 'ad_personalization', 'analytics_storage'] as const

export type Consent = 'granted' | 'denied'
/** off: nothing loads in this tab; otherwise the consent both scripts start from, until the banner's choice. */
export type Decision = 'off' | Consent

export type Visit = { hostname: string; pathname: string; timeZone: string; staffTab: boolean }

const isStaffEntry = (pathname: string) => /^\/(support|impersonate)\//.test(pathname)

/** India starts granted (decided 2026-12-10 on #1978); elsewhere denied until the visitor accepts. Staff tabs never load. */
export const decide = (visit: Visit): Decision => {
  if (visit.hostname !== trackedHost || visit.staffTab || isStaffEntry(visit.pathname)) return 'off'
  return indianTimeZones.includes(visit.timeZone) ? 'granted' : 'denied'
}

const read = (storage: () => Storage, key: string): string | null => {
  try {
    return storage().getItem(key)
  } catch {
    return null
  }
}
const write = (storage: () => Storage, key: string, value: string) => {
  try {
    storage().setItem(key, value)
  } catch {
    // A blocked store only means the guard is lost for this tab.
  }
}

export const currentVisit = (): Visit => ({
  hostname: location.hostname,
  pathname: location.pathname,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  staffTab: read(() => sessionStorage, staffKey) === '1',
})

type Queued = [string, unknown[]]
type Funnel = NonNullable<Window['funnel']>
type TrackingWindow = Window & { dataLayer?: unknown[] }

/** s.js replays funnel.q on load, so calls made before it arrives aren't lost. */
const installStub = () => {
  if (window.funnel) return
  const q: Queued[] = []
  const queue = (name: string) => (...args: unknown[]) => void q.push([name, args])
  const stub: Funnel & { q: Queued[] } = { q, identify: queue('identify'), track: queue('track'), consent: queue('consent'), showConsent: queue('showConsent') }
  window.funnel = stub
}

const addScript = (src: string, data: Record<string, string> = {}) => {
  const script = document.createElement('script')
  script.async = true
  script.src = src
  Object.assign(script.dataset, data)
  document.head.appendChild(script)
}

let loaded = false
const loadScripts = (consent: Consent) => {
  if (loaded) return
  loaded = true
  installStub()
  const layer = ((window as TrackingWindow).dataLayer ??= [])
  // Consent Mode v2's default goes first, so GTM and s.js both start from it.
  const gtag: (...args: unknown[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params -- GTM reads a command only as an Arguments object, as gtag() pushes it
    layer.push(arguments)
  }
  gtag('consent', 'default', Object.fromEntries(consentModes.map((mode) => [mode, consent])))
  addScript(collectorSrc, consent === 'granted' ? { key: collectorKey, consent } : { key: collectorKey })
  layer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
  addScript(gtmSrc)
}

/** Run once before the app renders. */
export const startTracking = (visit: Visit = currentVisit()): Decision => {
  if (isStaffEntry(visit.pathname)) write(() => sessionStorage, staffKey, '1')
  const decision = decide(visit)
  if (decision !== 'off') loadScripts(decision)
  return decision
}

/** Whether this tab has the collector, so My profile can offer its banner again. */
export const offersChoice = (visit: Visit = currentVisit()) => decide(visit) !== 'off'

export const showConsent = () => window.funnel?.showConsent()

// s.js drops identify and strips ids from events while consent is denied, so these need no check of their own.
let identified = ''
/** Sent again only when the person, email or plan changes; the shell's loader runs on every navigation. */
export const identifyOnce = (id: string, email: string, plan: string | undefined) => {
  const key = [id, email, plan ?? ''].join('\n')
  if (!window.funnel || key === identified) return
  identified = key
  window.funnel.identify(id, plan ? { email, plan } : { email })
}

export const trackSignup = () => window.funnel?.track('signup')

/** The funnel's Activated stage: a user's first new product, sent once per user. */
export const trackActivated = (userId: string) => {
  const key = `df-activated:${userId}`
  if (!window.funnel || read(() => localStorage, key)) return
  window.funnel.track('activated', { feature: 'first_product' })
  write(() => localStorage, key, '1')
}

export const resetTrackingForTests = () => {
  loaded = false
  identified = ''
}
