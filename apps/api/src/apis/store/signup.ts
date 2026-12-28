import type { ShopDomain } from '#core/shopHosts'
import { z } from 'zod'
import type { RequestFacts } from '#auth/activity'
import { hashPassword, minPasswordLength } from '#auth/password'
import { readCookie } from '#auth/cookie'
import { hashSessionId, newSessionId } from '#auth/session'
import { bearerOf, wantsBodySession } from '#auth/storeCredential'
import { chooseCodeChannel, codeChannels, hashSmsCode, maxSmsCodeAttempts, maxSmsCodesPer10Min, newSmsCode, notifyWaitSeconds, phoneHint, smsCodeMs, type CodeChannel, type OpenCodeChannels } from '#auth/storeCodes'
import { codeMatches, type CodeCheck } from '#auth/codeCheck'
import { setStoreCookie } from '#auth/storeSession'
import { countriesIn, countryOf } from '#core/countries'
import { isE164 } from '#core/sms'
import { withSystemScope, type ScopedSql } from '#db/scoped/index'
import {
  advanceSignup,
  bumpSignupAttempt,
  countSignupsSince,
  countSignupTextsSince,
  deleteSignup,
  emailHasUser,
  insertSignup,
  selectLastSignupText,
  selectSignupSmsTimesSince,
  selectPartnerState,
  selectSignup,
  selectSignupCurrencies,
  setSignupPhoneCode,
  subdomainTaken,
  type ProvenPhone,
  type SignupRow,
} from '#db/scoped/signup'
import { selectSignInCandidate } from '#db/scoped/userSignIn'
import { queueSideEffect } from '#saas/outbox/index'
import { isReservedSlug, slugPattern } from '#saas/stores/slug'
import { queuePortalCode } from '#saas/portalCodes/index'
import { provisionStore, type FailAt } from '#saas/provisioning/index'
import { admit, type Admission, type StoreAuthDeps } from './admission'
import { json, readBody, refuse, type Refusal } from './authHttp'
import { brandName } from './codes'

// Merchant sign-up on a partner's portal host (FIRST-RELEASE §4, PortalAuth su1–su4, SAAS.md §4.1,
// §5): name, email and password; the emailed code; the store; while the partner's WhatsApp is on, the
// number's code; then the store is made.

export const signupCookieName = '__Host-portal_signup'
const signupMs = 24 * 60 * 60 * 1000
export const setSignupCookie = (token: string) => `${signupCookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${signupMs / 1000}`
const clearSignupCookie = () => `${signupCookieName}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`

/** The merchant app carries a Google sign-up as a bearer token instead of the cookie, as it does a session (ACCESS.md §2, §4). */
export const signupTokenOf = (request: Request): string | null => (wantsBodySession(request) ? bearerOf(request) : readCookie(request.headers.get('cookie'), signupCookieName))

const textsPerNumberPerDay = 3
const textsPerPartnerPerHour = 200
export const startsPerPartnerPerHour = 500

const startInput = z.strictObject({ name: z.string().max(120), email: z.string().max(320), password: z.string().max(1024) })
const codeInput = z.strictObject({ code: z.string().max(16) })
export const storeInput = z.strictObject({ storeName: z.string().max(120), subdomain: z.string().max(60), country: z.string().max(2) })
const phoneInput = z.strictObject({ phone: z.string().max(20), channel: z.enum(codeChannels).optional() })

export type SignupRefusal = Refusal | { code: 'SUBDOMAIN_TAKEN'; suggestions: string[] }

export const offeredCountries = async (tx: ScopedSql, partnerId: string) => countriesIn(new Set(await selectSignupCurrencies(tx, partnerId))).map((c) => ({ code: c.code, name: c.name, currency: c.currency }))

/** Where Cloudflare places the caller; null off Cloudflare (tests, a plain local run). */
const requestCountry = (request: Request): string | null => {
  const country = request.cf && 'country' in request.cf ? request.cf.country : null
  return typeof country === 'string' ? country : null
}

/** What the store step offers, and the caller's own country among them to start on (null: the browser guesses). */
export const countryChoice = async (tx: ScopedSql, partnerId: string, request: Request) => {
  const countries = await offeredCountries(tx, partnerId)
  const here = requestCountry(request)
  return { countries, suggestedCountry: countries.some((c) => c.code === here) ? here : null }
}

/** Step 1: the same answer, and the same email (a code, or how to sign in), whether or not the address has an account. */
export const startSignup = async (request: Request, deps: StoreAuthDeps): Promise<Response> => {
  const input = await readBody(request, startInput)
  if (!input) return refuse({ code: 'INVALID_INPUT' })
  const name = input.name.trim()
  const email = input.email.trim()
  if (name === '') return refuse({ code: 'NAME_REQUIRED' })
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return refuse({ code: 'INVALID_EMAIL' })
  if (input.password.length < minPasswordLength) return refuse({ code: 'WEAK_PASSWORD' })
  if (!(await deps.allowAttempt(`store:${deps.host}:signup:${email.toLowerCase()}`))) return refuse({ code: 'RATE_LIMITED' })
  const token = newSessionId()
  const passwordHash = await hashPassword(input.password)
  const now = deps.now()
  const open = await withSystemScope(deps.sql, async (tx) => {
    // SAAS.md §4.1: sign-up is open only while the partner is Live.
    if ((await selectPartnerState(tx, deps.partnerId)) !== 'live') return 'closed' as const
    // Per typed address and per client address already (handleStoreAuth); this bounds the partner's hour.
    if ((await countSignupsSince(tx, deps.partnerId, new Date(now.getTime() - 60 * 60_000))) >= startsPerPartnerPerHour) return 'busy' as const
    const signupId = await insertSignup(tx, { partnerId: deps.partnerId, tokenHash: await hashSessionId(token), name, email, passwordHash, expiresAt: new Date(now.getTime() + signupMs), now })
    await queueSideEffect(tx, { kind: 'email', idempotencyKey: `signup-code:${signupId}`, payload: { template: 'signup-code', signupId }, partnerId: deps.partnerId, storeId: null })
    return 'open' as const
  })
  if (open === 'closed') return refuse({ code: 'SIGNUP_CLOSED' })
  if (open === 'busy') return refuse({ code: 'RATE_LIMITED' })
  return json(200, { ok: true, step: 'verify-email' }, setSignupCookie(token))
}

/** Google proved the address, so the sign-up starts at the store step with no password (ACCESS.md §2; #1046). */
export const openGoogleSignup = async (deps: StoreAuthDeps, google: { name: string; email: string }): Promise<{ ok: true; token: string } | { ok: false; code: 'NO_ACCOUNT' | 'SIGNUP_CLOSED' | 'RATE_LIMITED' }> => {
  if (!(await deps.allowAttempt(`store:${deps.host}:signup:${google.email.toLowerCase()}`))) return { ok: false, code: 'RATE_LIMITED' }
  const token = newSessionId()
  const now = deps.now()
  const open = await withSystemScope(deps.sql, async (tx) => {
    // An invited person joins by the invitation, which Google never accepts (ACCESS.md §2); a sign-up would collide with them.
    if (await emailHasUser(tx, deps.partnerId, google.email)) return 'NO_ACCOUNT' as const
    if ((await selectPartnerState(tx, deps.partnerId)) !== 'live') return 'SIGNUP_CLOSED' as const
    if ((await countSignupsSince(tx, deps.partnerId, new Date(now.getTime() - 60 * 60_000))) >= startsPerPartnerPerHour) return 'RATE_LIMITED' as const
    const name = google.name.trim() || (google.email.split('@')[0] ?? '')
    await insertSignup(tx, { partnerId: deps.partnerId, tokenHash: await hashSessionId(token), name, email: google.email, passwordHash: null, stage: 'store', expiresAt: new Date(now.getTime() + signupMs), now })
    return null
  })
  return open ? { ok: false, code: open } : { ok: true, token }
}

/** What step 3 shows a store's address with: `{web address}{shopLabelSuffix}.{shopDomain}` (core/shopHosts.ts). */
export const shopAddressFields = (shops: ShopDomain | null) => ({ shopDomain: shops?.domain ?? null, shopLabelSuffix: shops?.suffix || null })

/** Where a sign-up stands, for a portal coming back from Google: the step, who it is for, and what step 3 offers. */
export const resumeSignup = async (request: Request, deps: StoreAuthDeps, cookie: string | null): Promise<Response> => {
  const outcome = await withSignup(deps, cookie, ['email', 'store', 'phone'], async (tx, s) => ({
    step: s.stage === 'email' ? 'verify-email' : s.stage,
    name: s.name,
    email: s.email,
    ...(await countryChoice(tx, deps.partnerId, request)),
    ...shopAddressFields(deps.shopDomain ?? null),
    codeChannels: await deps.codeChannels.forPartner(tx, deps.partnerId, null),
  }))
  return answer(outcome, isRefusal(outcome) ? {} : outcome)
}

const withSignup = async <T>(deps: StoreAuthDeps, cookie: string | null, stages: readonly SignupRow['stage'][], work: (tx: ScopedSql, s: SignupRow) => Promise<T | SignupRefusal>): Promise<T | SignupRefusal> => {
  if (!cookie) return { code: 'SIGNUP_EXPIRED' }
  const tokenHash = await hashSessionId(cookie)
  return withSystemScope(deps.sql, async (tx) => {
    const signup = await selectSignup(tx, deps.partnerId, tokenHash, deps.now())
    if (!signup || !stages.includes(signup.stage)) return { code: 'SIGNUP_EXPIRED' }
    return work(tx, signup)
  })
}

export const isRefusal = (v: unknown): v is SignupRefusal => typeof v === 'object' && v !== null && 'code' in v && typeof (v as { code: unknown }).code === 'string'

const answer = (outcome: unknown, ok: Record<string, unknown>, cookie?: string) => (isRefusal(outcome) ? refuseSignup(outcome) : json(200, { ok: true, ...ok }, cookie))

export const refuseSignup = (r: SignupRefusal): Response => (r.code === 'SUBDOMAIN_TAKEN' ? json(400, { ok: false, ...r }) : refuse(r))

/** A wrong code counts, committed with the answer; the fifth closes the code (a new one comes by asking again). */
const checkCode = async (tx: ScopedSql, s: SignupRow, which: 'email' | 'phone', typed: string, now: Date, mode: CodeCheck): Promise<Refusal | null> => {
  const hash = which === 'email' ? s.email_code_hash : s.phone_code_hash
  const expiresAt = which === 'email' ? s.email_code_expires_at : s.phone_code_expires_at
  const attempts = which === 'email' ? s.email_code_attempts : s.phone_code_attempts
  if (!hash || !expiresAt || expiresAt <= now || attempts >= maxSmsCodeAttempts) return { code: 'CODE_EXPIRED' }
  if (codeMatches((await hashSmsCode(`signup-${which}:${s.id}`, typed.trim())) === hash, mode, which === 'email' ? 'email' : 'text')) return null
  await bumpSignupAttempt(tx, s.id, which)
  return { code: 'WRONG_CODE', triesLeft: Math.max(0, maxSmsCodeAttempts - attempts - 1) }
}

/** Step 2: the emailed code proves the address; the answer carries the countries step 3 offers. */
export const verifySignupEmail = async (request: Request, deps: StoreAuthDeps, cookie: string | null): Promise<Response> => {
  const input = await readBody(request, codeInput)
  const now = deps.now()
  const outcome = await withSignup(deps, cookie, ['email'], async (tx, s) => {
    const wrong = input ? await checkCode(tx, s, 'email', input.code, now, deps.codeCheck) : { code: 'WRONG_CODE' as const }
    if (wrong) return wrong
    await advanceSignup(tx, s.id, 'store')
    return { ...(await countryChoice(tx, deps.partnerId, request)), ...shopAddressFields(deps.shopDomain ?? null) }
  })
  return answer(outcome, { step: 'store', ...(isRefusal(outcome) ? {} : outcome) })
}

export const suggestionsFor = async (tx: ScopedSql, base: string, signupId: string | null): Promise<string[]> => {
  const free: string[] = []
  for (const candidate of [`${base}-co`, `${base}-shop`, `${base}-store`, `${base}-online`]) {
    if (slugPattern.test(candidate) && !isReservedSlug(candidate) && !(await subdomainTaken(tx, candidate, signupId))) free.push(candidate)
    if (free.length === 2) break
  }
  return free
}

export interface StoreStep {
  storeName: string
  subdomain: string
  country: string
}

/** Step 3's checks, for a sign-up (its own address doesn't count against it) or a signed-in person's next store (#1136). */
export const checkStoreStep = async (tx: ScopedSql, partnerId: string, input: z.infer<typeof storeInput>, signupId: string | null): Promise<SignupRefusal | StoreStep> => {
  const storeName = input.storeName.trim()
  const subdomain = input.subdomain.trim().toLowerCase()
  if (storeName === '' || storeName.length > 80) return { code: 'NAME_REQUIRED' }
  if (!slugPattern.test(subdomain)) return { code: 'INVALID_SUBDOMAIN' }
  if (isReservedSlug(subdomain) || (await subdomainTaken(tx, subdomain, signupId))) {
    return { code: 'SUBDOMAIN_TAKEN', suggestions: await suggestionsFor(tx, subdomain, signupId) }
  }
  if (!(await offeredCountries(tx, partnerId)).some((c) => c.code === input.country)) return { code: 'COUNTRY_UNAVAILABLE' }
  return { storeName, subdomain, country: input.country }
}

interface Provisioned {
  admission: Admission
  storeId: string
}

/**
 * The store is made in the sign-up's transaction (SAAS.md §5, steps 1–3), with the proven number or none, and the Owner's
 * session opens as sign-in would: 2-factor is optional (ACCESS.md §4, #1008).
 */
const provisionSignup = async (tx: ScopedSql, deps: StoreAuthDeps, facts: RequestFacts, s: SignupRow, store: StoreStep, phone: ProvenPhone | null, now: Date, failAt?: FailAt): Promise<SignupRefusal | Provisioned> => {
  const country = countryOf(store.country)
  if (!country) return { code: 'SIGNUP_EXPIRED' }
  // The address was proven by email; an account made since then keeps it, and this sign-up stops here.
  if (await selectSignInCandidate(tx, deps.partnerId, s.email)) return { code: 'SIGNUP_EXPIRED' }
  const made = await provisionStore(tx, { partnerId: deps.partnerId, owner: { name: s.name, email: s.email, passwordHash: s.password_hash, phone }, store: { name: store.storeName, code: store.subdomain, country: country.code, currency: country.currency } }, now, failAt)
  if (!made.ok) return made.reason === 'SUBDOMAIN_TAKEN' ? { code: 'SUBDOMAIN_TAKEN', suggestions: await suggestionsFor(tx, store.subdomain, s.id) } : { code: 'COUNTRY_UNAVAILABLE' }
  await deps.activity.record(tx, {
    category: 'auth',
    action: 'store.created',
    result: 'success',
    actorKind: 'person',
    actorId: made.userId,
    actorLabel: null,
    partnerId: deps.partnerId,
    storeId: made.storeId,
    target: { type: 'store', id: made.storeId, label: store.storeName },
    reason: 'signup',
    api: 'store',
    visibility: 'store',
    ...facts,
  })
  await deleteSignup(tx, s.id)
  const candidate = await selectSignInCandidate(tx, deps.partnerId, s.email)
  if (!candidate) throw new Error('signup: the new account is not readable')
  return { admission: await admit(tx, deps, facts, candidate, false, now), storeId: made.storeId }
}

const provisioned = (request: Request, outcome: SignupRefusal | Provisioned): Response => {
  if (isRefusal(outcome)) return refuseSignup(outcome)
  const { admission } = outcome
  const body = { ok: true, step: admission.stage === 'full' ? 'done' : admission.stage, storeId: outcome.storeId }
  if (wantsBodySession(request)) return json(200, { ...body, token: admission.session })
  const headers = new Headers({ 'content-type': 'application/json' })
  headers.append('set-cookie', clearSignupCookie())
  headers.append('set-cookie', setStoreCookie(admission.session, admission.remember, admission.stage))
  return new Response(JSON.stringify(body), { status: 200, headers })
}

/**
 * Step 3: the store's name, its web address on the partner's domain, and its country (which sets the currency). While the
 * partner's WhatsApp is on the number's step follows; with it off the store is made now (SAAS.md §4.1).
 */
export const signupStore = async (request: Request, deps: StoreAuthDeps, facts: RequestFacts, cookie: string | null): Promise<Response> => {
  const input = await readBody(request, storeInput)
  const now = deps.now()
  const outcome = await withSignup(deps, cookie, ['store', 'phone'], async (tx, s): Promise<SignupRefusal | Provisioned | { codeChannels: OpenCodeChannels }> => {
    if (!input) return { code: 'INVALID_INPUT' }
    const store = await checkStoreStep(tx, deps.partnerId, input, s.id)
    if (isRefusal(store)) return store
    const codeChannels = await deps.codeChannels.forPartner(tx, deps.partnerId, null)
    if (!codeChannels.whatsapp) return provisionSignup(tx, deps, facts, s, store, null, now)
    await advanceSignup(tx, s.id, 'phone', { store_name: store.storeName, subdomain: store.subdomain, country: store.country })
    return { codeChannels }
  })
  if (!isRefusal(outcome) && 'codeChannels' in outcome) return answer(outcome, { step: 'phone', codeChannels: outcome.codeChannels })
  return provisioned(request, outcome)
}

/** The number's step is there only while the partner's WhatsApp is on (SAAS.md §4.1); otherwise the store step makes the store. */
const numberStepOpen = async (tx: ScopedSql, deps: StoreAuthDeps): Promise<boolean> => (await deps.codeChannels.forPartner(tx, deps.partnerId, null)).whatsapp

/** Step 4a: sends a code to the number, by WhatsApp first, so nobody opens a store in someone else's name (PortalAuth su4). */
export const sendSignupPhoneCode = async (request: Request, deps: StoreAuthDeps, cookie: string | null): Promise<Response> => {
  const input = await readBody(request, phoneInput)
  const now = deps.now()
  const outcome = await withSignup(deps, cookie, ['phone'], async (tx, s): Promise<SignupRefusal | { hint: string; channel: CodeChannel; codeChannels: OpenCodeChannels }> => {
    if (!(await numberStepOpen(tx, deps))) return { code: 'STEP_SKIPPED' }
    const phone = input?.phone.trim() ?? ''
    if (!isE164(phone)) return { code: 'INVALID_PHONE' }
    const open = await deps.codeChannels.forPartner(tx, deps.partnerId, phone)
    const channel = chooseCodeChannel(input?.channel, open, await selectLastSignupText(tx, s.id), now)
    if (typeof channel !== 'string') return channel
    // Per sign-up, per number and per partner, both channels together, so codes can't be pumped to numbers nobody here owns.
    if ((await countSignupTextsSince(tx, deps.partnerId, new Date(now.getTime() - 10 * 60_000), { signupId: s.id })) >= maxSmsCodesPer10Min) return { code: 'RATE_LIMITED' }
    if ((await countSignupTextsSince(tx, deps.partnerId, new Date(now.getTime() - signupMs), { phone })) >= textsPerNumberPerDay) return { code: 'RATE_LIMITED' }
    if ((await countSignupTextsSince(tx, deps.partnerId, new Date(now.getTime() - 60 * 60_000), {})) >= textsPerPartnerPerHour) return { code: 'RATE_LIMITED' }
    if (channel === 'sms' && (await deps.codeChannels.smsCodesOnly(tx, deps.partnerId, phone))) {
      const seconds = notifyWaitSeconds(await selectSignupSmsTimesSince(tx, s.id, new Date(now.getTime() - 10 * 60_000)), now)
      if (seconds > 0) return { code: 'TOO_SOON', seconds }
    }
    const code = newSmsCode()
    const expiresAt = new Date(now.getTime() + smsCodeMs)
    await setSignupPhoneCode(tx, { id: s.id, partnerId: deps.partnerId }, phone, channel, await hashSmsCode(`signup-phone:${s.id}`, code), expiresAt, now)
    await queuePortalCode(tx, {
      partnerId: deps.partnerId,
      channel,
      to: phone,
      purpose: 'verify_phone',
      code,
      expiresAt,
      brand: () => brandName(tx, deps.partnerId, now),
      idempotencyKey: `signup-phone:${s.id}:${now.toISOString()}`,
    })
    return { hint: phoneHint(phone), channel, codeChannels: open }
  })
  return answer(outcome, isRefusal(outcome) ? {} : outcome)
}

/** Step 4b: the code proves the number, and the store is made in the same transaction. */
export const verifySignupPhone = async (request: Request, deps: StoreAuthDeps, facts: RequestFacts, cookie: string | null, failAt?: FailAt): Promise<Response> => {
  const input = await readBody(request, codeInput)
  const now = deps.now()
  const outcome = await withSignup(deps, cookie, ['phone'], async (tx, s): Promise<SignupRefusal | Provisioned> => {
    if (!(await numberStepOpen(tx, deps))) return { code: 'STEP_SKIPPED' }
    const wrong = input ? await checkCode(tx, s, 'phone', input.code, now, deps.codeCheck) : { code: 'WRONG_CODE' as const }
    if (wrong) return wrong
    // The code just proven is the newest one sent, so its channel is the one that proved the number.
    const sent = await selectLastSignupText(tx, s.id)
    if (!s.phone || !sent || !s.store_name || !s.subdomain || !s.country) return { code: 'SIGNUP_EXPIRED' }
    return provisionSignup(tx, deps, facts, s, { storeName: s.store_name, subdomain: s.subdomain, country: s.country }, { number: s.phone, channel: sent.channel }, now, failAt)
  })
  return provisioned(request, outcome)
}
