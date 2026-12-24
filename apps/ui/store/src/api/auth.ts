import { createAuthClient, type AuthRefusal as SharedAuthRefusal } from '@dripfunnel/shared/auth'
import { z } from 'zod'

// The Store API's /api/auth/* routes on a partner's portal host (ACCESS.md §4, §6; FIRST-RELEASE §4;
// apps/api src/apis/store/auth.ts, invitations.ts, signup.ts, emailChange.ts), through shared/auth.
export const authCodes = [
  'INVALID_CREDENTIALS',
  'WRONG_CODE',
  'CODE_EXPIRED',
  'LOCKED',
  'RATE_LIMITED',
  'NOT_CONNECTED',
  'INVALID_PHONE',
  'INVALID_INPUT',
  'INVALID_EMAIL',
  'INVALID_SUBDOMAIN',
  'SUBDOMAIN_TAKEN',
  'COUNTRY_UNAVAILABLE',
  'SIGNUP_CLOSED',
  'SIGNUP_EXPIRED',
  'NAME_REQUIRED',
  'WEAK_PASSWORD',
  'RESET_INVALID',
  'INVITATION_EXPIRED',
  'INVITATION_USED',
  'INVITATION_REPLACED',
  'INVITATION_INVALID',
  'EMAIL_CHANGE_INVALID',
  'FORBIDDEN',
  'STORE_LIMIT',
  'CHANNEL_OFF',
  'TOO_SOON',
  'STEP_SKIPPED',
  'PLAN_LIMIT',
] as const

export type AuthCode = (typeof authCodes)[number]

export type AuthRefusal = SharedAuthRefusal<AuthCode>

// The routes after which this browser is someone else (sharedSessionReads.ts `identityChanged`).
const { post } = createAuthClient({
  codes: authCodes,
  identityRoutes: new Set(['sign-in', 'second-factor', 'backup-code', 'enrol-second-factor', 'accept-invitation', 'join', 'reset-password', 'sign-up/store', 'sign-up/verify-phone', 'new-store']),
})

export const isRefusal = (value: { ok: boolean }): value is AuthRefusal => value.ok === false

const ok = z.object({ ok: z.literal(true) })
const method = z.enum(['app', 'sms'])

export const codeChannelSchema = z.enum(['whatsapp', 'sms'])
export type CodeChannel = z.infer<typeof codeChannelSchema>

/** Where a portal code can go now (ACCESS.md §4): the partner's WhatsApp, and SMS for the number's route. */
export const codeChannelsSchema = z.object({ whatsapp: z.boolean(), sms: z.boolean() })
export type CodeChannels = z.infer<typeof codeChannelsSchema>

/** A code sent: by which channel, to the number's last four (`•••• 2113`), and where the next one can go. */
const codeSent = z.object({ ok: z.literal(true), hint: z.string(), channel: codeChannelSchema, codeChannels: codeChannelsSchema })

const channelOf = (channel: CodeChannel | undefined) => (channel ? { channel } : {})

/** What follows a password, an accepted invitation or a reset: the portal, a code, or setting one up. */
const step = z.discriminatedUnion('step', [
  z.object({ ok: z.literal(true), step: z.literal('done') }),
  z.object({ ok: z.literal(true), step: z.literal('second-factor'), method, codeChannels: codeChannelsSchema.optional() }),
  z.object({ ok: z.literal(true), step: z.literal('enrol') }),
])

export type Admitted = z.infer<typeof step>

export const signIn = (email: string, password: string, remember: boolean) => post('sign-in', { email, password, remember }, step)

/** Sends the sign-in code, by WhatsApp unless another channel is asked for (ACCESS.md §4). */
export const sendCode = (channel?: CodeChannel) => post('send-code', channelOf(channel), codeSent)

export const verifyCode = (code: string) => post('second-factor', { code }, ok)

export const useBackupCode = (code: string) => post('backup-code', { code }, z.object({ ok: z.literal(true), left: z.number().int() }))

const enrolStep = z.union([
  z.object({ ok: z.literal(true), done: z.literal(true), backupCodes: z.array(z.string()) }),
  codeSent,
  z.object({ ok: z.literal(true), secret: z.string(), uri: z.string() }),
])

export type EnrolStep = z.infer<typeof enrolStep>

/** Set-up for a session held at enrolment (a team that requires 2-factor, #1008): the number, then its code; ten backup codes come back once at the end. */
export const enrolBySms = (phone: string, channel?: CodeChannel) => post('enrol-second-factor', { method: 'sms', phone, ...channelOf(channel) }, enrolStep)
export const confirmEnrolBySms = (code: string) => post('enrol-second-factor', { method: 'sms', code }, enrolStep)

/** The same answer for any email (ACCESS.md §2); only RATE_LIMITED differs. */
export const requestPasswordReset = (email: string) => post('request-password-reset', { email }, ok)

export const resetPassword = (token: string, password: string) => post('reset-password', { token, password }, step)

const invitationSchema = z.object({
  store: z.string(),
  role: z.string(),
  supplier: z.string().nullable(),
  email: z.string(),
  invitedBy: z.string(),
  path: z.enum(['new', 'join']),
})

export type Invitation = z.infer<typeof invitationSchema>

export const lookUpInvitation = (token: string) => post('invitation', { token }, z.object({ ok: z.literal(true), invitation: invitationSchema }))

export const acceptInvitation = (token: string, name: string, password: string) => post('accept-invitation', { token, name, password }, step)

export const joinStore = (token: string) => post('join', { token }, z.object({ ok: z.literal(true), step: z.enum(['done', 'enrol']) }))

export const confirmEmailChange = (token: string) => post('confirm-email', { token }, ok)

/** A refusal about the request, not the link: nothing was spent, so it may be asked again. */
export const isPassing = (answer: { ok: boolean; code?: string }): boolean => !answer.ok && (answer.code === 'NOT_CONNECTED' || answer.code === 'RATE_LIMITED')

const spending = new Map<string, Promise<{ ok: boolean }>>()

// A single-use token is asked for once at a time (StrictMode runs effects twice); a definite answer is
// kept for the page's life, a failed request isn't, so "Try again" asks the server again. `forget` names answers that
// say nothing about the link either.
const spendOnce = <T extends { ok: boolean; code?: string }>(key: string, ask: () => Promise<T>, forget: (answer: T) => boolean = isPassing): Promise<T> => {
  const held = spending.get(key)
  if (held) return held as Promise<T>
  const asked = ask().then((answer) => {
    if (forget(answer)) spending.delete(key)
    return answer
  })
  spending.set(key, asked)
  return asked
}

export const confirmEmailChangeOnce = (token: string) => spendOnce(`confirm:${token}`, () => confirmEmailChange(token))

// "Sign in first" is about the session, not the link: after signing in the same page asks again (#1356).
export const joinStoreOnce = (token: string) => spendOnce(`join:${token}`, () => joinStore(token), (answer) => isPassing(answer) || joinOutcome(answer) === 'signIn')

/** Where a join's answer leads: the store, setting up two-step sign-in, signing in first, a dead link, or trying again. */
export const joinOutcome = (answer: Awaited<ReturnType<typeof joinStore>>): 'done' | 'enrol' | 'signIn' | 'bad' | 'retry' => {
  if (!isRefusal(answer)) return answer.step
  if (answer.code === 'INVALID_CREDENTIALS') return 'signIn'
  return answer.code.startsWith('INVITATION_') ? 'bad' : 'retry'
}

const countrySchema = z.object({ code: z.string(), name: z.string(), currency: z.string() })

export type Country = z.infer<typeof countrySchema>

/** The caller's country as Cloudflare places it, when the partner offers it; optional while an older API answers. */
const suggestedCountry = z.string().nullable().optional()

export const startSignup = (name: string, email: string, password: string) => post('sign-up', { name, email, password }, z.object({ ok: z.literal(true), step: z.literal('verify-email') }))

export const verifySignupEmail = (code: string) => post('sign-up/verify-email', { code }, z.object({ ok: z.literal(true), step: z.literal('store'), countries: z.array(countrySchema), suggestedCountry, shopDomain: z.string().nullable().optional(), shopLabelSuffix: z.string().nullable().optional() }))

/** Where a sign-up stands, for a portal coming back from Google: who it's for and what step 3 offers. */
export const resumeSignup = () =>
  post('sign-up/resume', {}, z.object({ ok: z.literal(true), step: z.enum(['verify-email', 'store', 'phone']), name: z.string(), email: z.string(), countries: z.array(countrySchema), suggestedCountry, shopDomain: z.string().nullable(), shopLabelSuffix: z.string().nullable().optional(), codeChannels: codeChannelsSchema }))

/** The number's step follows while the partner's WhatsApp is on; with it off the store is made here (SAAS.md §4.1). */
export const signupStore = (storeName: string, subdomain: string, country: string) =>
  post(
    'sign-up/store',
    { storeName, subdomain, country },
    z.discriminatedUnion('step', [z.object({ ok: z.literal(true), step: z.literal('phone'), codeChannels: codeChannelsSchema }), z.object({ ok: z.literal(true), step: z.enum(['done', 'enrol']), storeId: z.string() })]),
  )

export const sendSignupPhone = (phone: string, channel?: CodeChannel) => post('sign-up/send-phone', { phone, ...channelOf(channel) }, codeSent)

export const verifySignupPhone = (code: string) => post('sign-up/verify-phone', { code }, z.object({ ok: z.literal(true), step: z.enum(['done', 'enrol']), storeId: z.string() }))

/** What the store step offers someone already signed in (#1136): the partner's countries and the free address's domain. */
export const newStoreOptions = () => post('new-store/options', {}, z.object({ ok: z.literal(true), countries: z.array(countrySchema), suggestedCountry, shopDomain: z.string().nullable(), shopLabelSuffix: z.string().nullable().optional() }))

/** Opens another store with the signed-in person as its Owner. */
export const createAnotherStore = (storeName: string, subdomain: string, country: string) =>
  post('new-store', { storeName, subdomain, country }, z.object({ ok: z.literal(true), step: z.enum(['done', 'enrol']), storeId: z.string() }))

/** A web address from a store name, as the prototype suggests one: lower-case words joined by hyphens. */
export const subdomainFrom = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

/** A backup code as the API stores it, `abcd-efgh` (storeCodes.ts), however it was typed; null if it isn't one. */
export const backupCodeFrom = (typed: string): string | null => {
  const match = /^([a-z0-9]{4})-?([a-z0-9]{4})$/.exec(typed.replace(/\s/g, '').toLowerCase())
  return match ? `${match[1]}-${match[2]}` : null
}
