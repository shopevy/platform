import { type ShopDomain } from '#core/shopHosts'
import { merchantRoles, merchantRolePermissions } from '#auth/storePermissions'
import { supportExtensionMs, supportSessionMs } from '#saas/support/index'
import { dispatchNotice, dispatchRecipients } from '#db/scoped/dispatch'
import { z } from 'zod'
import { mintInvitationToken, mintResetToken } from '#auth/partnerTokens'
import { mintStaffInvitationToken } from '#auth/staffTokens'
import { mintEmailChangeToken } from '#auth/emailChangeTokens'
import { mintSignupEmailCode } from '#auth/signupCodes'
import { hashShopperCode } from '#auth/shopperAuth'
import { newSmsCode, smsCodeMs } from '#auth/storeCodes'
import { selectCodeForEmail, setCodeHash } from '#db/scoped/shopper'
import { mintStoreInvitationToken, mintUserResetToken } from '#auth/storeTokens'
import { formatGiftCardCode, hashGiftCardCode, newGiftCardCode } from '#auth/giftCardCodes'
import type { LinkSigner } from '#auth/signedLink'
import { markGiftCardSent, selectDownloadsEmail, selectGiftCardStore } from '#db/scoped/deliveries'
import { downloadUrl } from '#engine/modules/deliveries/index'
import { invoiceLinkSeconds, invoiceUrl } from '#engine/modules/invoices/index'
import { hashSessionId, newSessionId } from '#auth/session'
import { selectBranding } from '#db/scoped/branding'
import { selectKeyCreatorName } from '#db/scoped/apiKeys'
import { markWishlistReminderSent, selectWishlistFlow, selectWishlistReminderToSend, skipWishlistReminder } from '#db/scoped/wishlistReminders'
import { markReminderSent, selectReminderFlow, selectReminderToSend, selectSampleItems, selectShopHost, skipReminder } from '#db/scoped/cartReminders'
import { defaultReminderStep, defaultReminderSteps, defaultWishlistSteps, mayEmail } from '#engine/modules/cartReminders/index'
import type { ScopedSql } from '#db/scoped/index'
import { selectOrderEmail, selectShipmentToTell, type OrderEmailRow } from '#db/scoped/orderUpdates'
import { selectBillingAccount } from '#db/scoped/partnerBilling'
import { selectCataloguePlan } from '#db/scoped/partnerPlans'
import { selectPlanNotice } from '#db/scoped/planNotice'
import { selectPlanDomainById } from '#db/scoped/planFeatures'
import { selectActivePartnerEmails, selectInvitedPartnerRole, selectLivePortalHost, selectPartner, selectPartnerDomainById, selectPartnerHosts, selectRecordPartner } from '#db/scoped/partners'
import { selectActiveStoreOwnerEmails, selectStore } from '#db/scoped/stores'
import { selectActiveStaffEmails } from '#db/scoped/staffMembers'
import { selectSupportEmail } from '#db/scoped/storeSupport'
import { selectEmailChangeForEmail } from '#db/scoped/profile'
import { selectSignupForEmail } from '#db/scoped/signup'
import { selectStoreInvitationForEmail, selectUserResetPartner } from '#db/scoped/userInvitations'
import { selectUserPartner } from '#db/scoped/userSignIn'
import { senderLabel } from '#saas/domains/index'
import { NotYet } from '#saas/outbox/index'
import { en } from './messages'
import type { Brand, EmailContent } from './render'

/** Hosts the links lead to, from the Worker's configuration. */
export interface EmailHosts {
  adminHost: string
  /** The domain of every store's free address (SHOP_DOMAIN); null where none is set. */
  shopDomain: ShopDomain | null
  platformHost: string
  /** Signs a paid order's download links (auth/signedLink.ts); null where CREDENTIALS_KEK isn't set. */
  downloadLinks?: LinkSigner | null
  /** Signs a shopper's invoice link; null where invoices aren't issued (no R2 bucket). */
  invoiceLinks?: LinkSigner | null
}

/** Who the email speaks for: Shopevy to its partners and staff, a partner to its merchants (SAAS §3.6). */
export type Voice = { kind: 'dripfunnel' } | { kind: 'partner'; label: string | null; emailHost: string | null }

export type Prepared =
  /** `accountSecurity`: an invitation, reset or lock notice, which is sent even to a suppressed address. */
  | {
      send: true
      to: string[]
      voice: Voice
      brand: Brand
      content: EmailContent
      accountSecurity: boolean
      /** What composing wrote (a gift card's code) is rolled back unless the message is handed to SES. */
      keptOnlyIfSent?: boolean
    }
  /** Nothing to send: the link is no longer open, or nobody is left to tell. A code, never a name. */
  | { send: false; reason: 'link_closed' | 'no_recipient' | 'tenant_mismatch' }

/** A merchant's link needs the partner's portal host: until one is live the email waits, checked hourly, never given up. */
export class NoPortalHost extends NotYet {
  constructor() {
    super('no_portal_host', 60 * 60 * 1000)
  }
}

// The Shopevy look, from the style guide's tokens (apps/ui/shared/ui/tokens.css).
const dripfunnel: Brand = { name: 'Shopevy', primary: '#121226', accent: '#5b3df5', supportEmail: null, supportUrl: null, poweredBy: false }

const id = z.uuid()
const email = z.string().max(320)
const payloads = {
  'delivery-unassigned': z.object({ deliveryId: id }),
  'delivery-code-unconfirmed': z.object({ deliveryId: id }),
  'order-not-delivered': z.object({ orderId: id, deliveryId: id }),
  'staff-invitation': z.object({ staffInvitationId: id, to: email }),
  'partner-owner-invitation': z.object({ partnerInvitationId: id, to: email, partnerName: z.string().max(200) }),
  'partner-team-invitation': z.object({ partnerInvitationId: id, to: email, partnerName: z.string().max(200) }),
  'partner-sign-up': z.object({ partnerInvitationId: id, to: email, partnerName: z.string().max(200) }),
  'partner-went-live': z.object({ partnerId: id, partnerName: z.string().max(200), host: z.string().max(253) }),
  'partner-password-reset': z.object({ partnerPasswordResetId: id, to: email }),
  'store-owner-invitation': z.object({ invitationId: id, to: email, storeId: id }),
  'user-password-reset': z.object({ userPasswordResetId: id, to: email }),
  'partner-user-locked': z.object({ partnerUserId: id, to: email, minutes: z.number().int().positive() }),
  'user-locked': z.object({ userId: id, to: email, minutes: z.number().int().positive() }),
  'user-email-change': z.object({ emailChangeId: id }),
  'signup-code': z.object({ signupId: id }),
  'shopper-code': z.object({ customerCodeId: id }),
  'user-email-changing': z.object({ emailChangeId: id }),
  // Rows queued before #518 also carry a kind, which may be the retired 'preview': the address row says what it is.
  'partner-domain-live': z.object({ partnerId: id, domainId: id }),
  'partner-card-declined': z.object({ invoiceId: z.string().max(255) }),
  'partner-payout-account-failed': z.object({}),
  'plan-change-at-renewal': z.object({ storeId: id, planId: id, changeAt: z.iso.datetime() }),
  'plan-retired-move': z.object({ storeId: id, planId: id, changeAt: z.iso.datetime() }),
  'store-plan-changed': z.object({ storeId: id, planId: id, when: z.enum(['next', 'now']) }),
  'store-plan-notice': z.object({ storeId: id, changedAt: z.iso.datetime() }),
  'store-domain-ending': z.object({ storeId: id, domainId: id, endsAt: z.iso.datetime() }),
  'store-suspended': z.object({ storeId: id, reason: z.string().max(500) }),
  'store-restored': z.object({ storeId: id }),
  'store-archived': z.object({ storeId: id }),
  'storefront-baseline': z.object({ storeId: id }),
  'support-session-started': z.object({ supportSessionId: id }),
  'support-write-allowed': z.object({ supportSessionId: id }),
  'webhook-disabled': z.object({ storeId: id, host: z.string().max(253) }),
  'api-keys-creator-gone': z.object({ storeId: id, creatorId: id, keys: z.number().int().positive() }),
  'store-role-changed': z.object({ storeId: id, to: email, role: z.enum(['owner', 'manager', 'staff']) }),
  'store-cancelled': z.object({ storeId: id, until: z.iso.datetime() }),
  'plan-provider-moved': z.object({ storeId: id, provider: z.enum(['razorpay', 'stripe']), until: z.iso.datetime() }),
  // #1744: the day before a renewal is charged on the saved card or UPI AutoPay (SAAS §7.4).
  'plan-renewal-reminder': z.object({ storeId: id, plan: z.string().min(1).max(100), amount: z.string().regex(/^\d+$/), currency: z.string().regex(/^[A-Z]{3}$/), method: z.discriminatedUnion('kind', [z.object({ kind: z.literal('card'), brand: z.string().max(40), last4: z.string().regex(/^\d{4}$/) }), z.object({ kind: z.literal('upi'), handle: z.string().max(80) })]).nullable(), at: z.iso.datetime(), first: z.boolean().optional() }),
  'order-confirmed': z.object({ orderId: id }),
  'order-shipped': z.object({ orderId: id, fulfilmentId: id }),
  'order-downloads': z.object({ orderId: id }),
  'gift-card': z.object({ giftCardId: id }),
  'order-delivered': z.object({ orderId: id, fulfilmentId: id }),
  'cart-reminder-test': z.object({ storeId: id, position: z.number().int().min(1).max(3), to: email }),
  'wishlist-reminder-test': z.object({ storeId: id, position: z.number().int().min(1).max(3), to: email }),
  'wishlist-reminder': z.object({
    reminderId: id,
    currency: z.string().regex(/^[A-Z]{3}$/),
    items: z.array(z.object({ name: z.string().max(400), amount: z.string().regex(/^\d{1,18}$/).nullable() })).max(20),
  }),
  'cart-reminder': z.object({
    reminderId: id,
    currency: z.string().regex(/^[A-Z]{3}$/),
    lines: z.array(z.object({ name: z.string().max(400), quantity: z.number().int().min(1).max(999), amount: z.string().regex(/^\d{1,18}$/).nullable() })).max(100),
  }),
} as const
export type Template = keyof typeof payloads

const templateOf = z.object({ template: z.string() }).loose()

const link = (host: string, path: string, token: string) => `https://${host}${path}?token=${encodeURIComponent(token)}`

// SES takes 50 recipients a message (integrations/ses).
const maxRecipients = 50

// Every active Owner: a removed or invited first Owner never hides a live one.
const owner = (tx: ScopedSql, partnerId: string) => selectActivePartnerEmails(tx, partnerId, ['partner-owner'], maxRecipients)

// Partners go Live without a review now (SAAS.md §3.2), so the staff who look after partners hear of each.
const staffToldOfGoLive = ['staff-super-admin', 'staff-partner-manager'] as const

// Billing is the Owner's and Finance's to fix (billing.write).
const billingPeople = (tx: ScopedSql, partnerId: string) => selectActivePartnerEmails(tx, partnerId, ['partner-owner', 'partner-finance'], maxRecipients)

const partnerBrand = async (tx: ScopedSql, partnerId: string): Promise<{ brand: Brand; voice: Voice } | null> => {
  const partner = await selectPartner(tx, partnerId)
  if (!partner) return null
  const { live } = await selectBranding(tx, partnerId)
  const brand: Brand = {
    name: live?.product_name ?? partner.product_name ?? partner.name,
    primary: live?.primary_color ?? partner.primary_color ?? dripfunnel.primary,
    accent: live?.accent_color ?? partner.accent_color ?? dripfunnel.accent,
    supportEmail: live?.support_email ?? null,
    supportUrl: live?.support_url ?? null,
    poweredBy: partner.powered_by !== 'off',
  }
  const hosts = await selectPartnerHosts(tx, partnerId)
  return { brand, voice: { kind: 'partner', label: senderLabel(hosts), emailHost: hosts.find((h) => h.kind === 'email' && h.status === 'live')?.host ?? null } }
}

// Owners whose membership and account are both live: never a suspended, deleted or never-joined one.
const storeOwners = (tx: ScopedSql, storeId: string) => selectActiveStoreOwnerEmails(tx, storeId, maxRecipients)

/**
 * The store, its Owners and its partner's look, for every email about a store. A store that isn't
 * the outbox row's partner's is refused, so one partner's data never reaches another's people.
 */
const merchant = async (tx: ScopedSql, storeId: string, partnerId: string | null) => {
  const store = await selectStore(tx, storeId)
  if (!store) return null
  if (store.partner_id !== partnerId) return 'mismatch' as const
  const look = await partnerBrand(tx, store.partner_id)
  if (!look) return null
  return { store, to: await storeOwners(tx, storeId), ...look }
}

const fromDripfunnel = (to: string[], content: EmailContent, accountSecurity = false): Prepared =>
  to.length === 0 ? { send: false, reason: 'no_recipient' } : { send: true, to, voice: { kind: 'dripfunnel' }, brand: dripfunnel, content, accountSecurity }

/** Billing's two notices name the card or account on file, read now rather than carried in the row. */
const billingEmail = async (tx: ScopedSql, template: 'partner-card-declined' | 'partner-payout-account-failed', partnerId: string): Promise<Prepared> => {
  const account = await selectBillingAccount(tx, partnerId)
  const to = await billingPeople(tx, partnerId)
  if (template === 'partner-card-declined') {
    const w = en.partnerCardDeclined
    const card = account?.card_brand && account.card_last4 ? w.card(account.card_brand, account.card_last4) : w.someCard
    return fromDripfunnel(to, { subject: w.subject, heading: w.heading, paragraphs: [w.body(card)] })
  }
  const w = en.partnerPayoutAccountFailed
  const where = account?.payout_bank && account.payout_last4 ? w.account(account.payout_bank, account.payout_last4) : w.someAccount
  return fromDripfunnel(to, { subject: w.subject, heading: w.heading, paragraphs: [w.body(where)] })
}

/**
 * The email an outbox row describes, with its one-time link minted now (ACCESS §6.1): run it in
 * the transaction that sends, so a failed send leaves no link behind.
 */
export const prepareEmail = async (tx: ScopedSql, row: { payload: unknown; partnerId: string | null; storeId?: string | null }, hosts: EmailHosts, now: Date): Promise<Prepared> => {
  const { payload } = row
  const template = templateOf.parse(payload).template
  if (!(template in payloads)) throw new Error(`email: unknown template ${template}`)
  const t = template as Template
  const parse = <K extends Template>(k: K) => payloads[k].parse(payload) as z.infer<(typeof payloads)[K]>

  switch (t) {
    case 'delivery-unassigned':
    case 'delivery-code-unconfirmed': {
      const p = parse(t)
      if (!row.storeId) return { send: false, reason: 'tenant_mismatch' }
      const notice = await dispatchNotice(tx, row.storeId, p.deliveryId)
      if (!notice || notice.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, notice.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const host = await selectLivePortalHost(tx, notice.partner_id)
      if (!host) throw new NoPortalHost()
      const roles = merchantRoles.filter((role) => merchantRolePermissions[role].includes('orders.fulfil'))
      const to = await dispatchRecipients(tx, row.storeId, roles)
      if (to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = t === 'delivery-unassigned' ? en.deliveryUnassigned : en.deliveryCodeUnconfirmed
      return { send: true, accountSecurity: false, to, ...look, content: { subject: w.subject(notice.number), heading: w.heading, paragraphs: [w.body], action: { label: w.action, url: `https://${host}/orders/${notice.order_id}` } } }
    }
    case 'staff-invitation': {
      const p = parse(t)
      // Staff email is Shopevy's own: a row filed under any partner is not one.
      if (row.partnerId !== null) return { send: false, reason: 'tenant_mismatch' }
      const token = await mintStaffInvitationToken(tx, p.staffInvitationId, now)
      if (!token) return { send: false, reason: 'link_closed' }
      const w = en.staffInvitation
      return fromDripfunnel([p.to], { subject: w.subject, heading: w.heading, paragraphs: [w.body], action: { label: w.action, url: link(hosts.adminHost, '/api/auth/accept-invitation', token) }, note: en.linkOnce }, true)
    }
    case 'partner-owner-invitation':
    case 'partner-sign-up':
    case 'partner-team-invitation': {
      const p = parse(t)
      if ((await selectRecordPartner(tx, 'invitation', p.partnerInvitationId)) !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const token = await mintInvitationToken(tx, p.partnerInvitationId, now)
      if (!token) return { send: false, reason: 'link_closed' }
      const url = link(hosts.platformHost, '/accept-invite', token)
      if (t === 'partner-owner-invitation' || t === 'partner-sign-up') {
        const w = t === 'partner-sign-up' ? en.partnerSignUp : en.partnerOwnerInvitation
        return fromDripfunnel([p.to], { subject: w.subject(p.partnerName), heading: w.heading(p.partnerName), paragraphs: [w.body(p.partnerName)], action: { label: w.action, url }, note: en.linkOnce }, true)
      }
      const role = await selectInvitedPartnerRole(tx, p.partnerInvitationId)
      const w = en.partnerTeamInvitation
      return fromDripfunnel([p.to], {
        subject: w.subject(p.partnerName),
        heading: w.heading(p.partnerName),
        paragraphs: [w.body(p.partnerName, role ? en.roles[role] : en.roles['partner-read-only'])],
        action: { label: w.action, url },
        note: en.linkOnce,
      }, true)
    }
    case 'partner-went-live': {
      const p = parse(t)
      if (p.partnerId !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const w = en.partnerWentLive
      const to = await selectActiveStaffEmails(tx, staffToldOfGoLive, maxRecipients)
      return fromDripfunnel(to, { subject: w.subject(p.partnerName), heading: w.heading(p.partnerName), paragraphs: [w.body(p.partnerName, p.host)], action: { label: w.action, url: `https://${hosts.adminHost}/partners/${p.partnerId}` } })
    }
    case 'partner-password-reset': {
      const p = parse(t)
      if ((await selectRecordPartner(tx, 'reset', p.partnerPasswordResetId)) !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const token = await mintResetToken(tx, p.partnerPasswordResetId, now)
      if (!token) return { send: false, reason: 'link_closed' }
      const w = en.partnerPasswordReset
      return fromDripfunnel([p.to], { subject: w.subject, heading: w.heading, paragraphs: [w.body], action: { label: w.action, url: link(hosts.platformHost, '/reset-password', token) }, note: w.note }, true)
    }
    case 'store-owner-invitation': {
      const p = parse(t)
      const invitation = await selectStoreInvitationForEmail(tx, p.invitationId)
      if (!invitation) return { send: false, reason: 'link_closed' }
      if (invitation.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, invitation.partner_id)
      const host = await selectLivePortalHost(tx, invitation.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      if (!host) throw new NoPortalHost()
      const token = await mintStoreInvitationToken(tx, p.invitationId, now)
      if (!token) return { send: false, reason: 'link_closed' }
      const w = en.storeInvitation
      const role = invitation.seller_name ? w.roles.supplier(invitation.seller_name) : (w.roles[invitation.role_key as 'owner' | 'manager' | 'staff'] ?? w.roles.staff)
      const content: EmailContent = invitation.has_account
        ? { subject: w.subject(invitation.store_name), heading: w.heading(invitation.store_name), paragraphs: [w.existingPerson(invitation.invited_by_label, invitation.store_name, role)], action: { label: w.actionJoin, url: link(host, '/join', token) }, note: w.note }
        : { subject: w.subject(invitation.store_name), heading: w.heading(invitation.store_name), paragraphs: [w.newPerson(invitation.invited_by_label, invitation.store_name, role)], action: { label: w.actionNew, url: link(host, '/accept-invite', token) }, note: w.note }
      return { send: true, accountSecurity: true, to: [p.to], voice: look.voice, brand: look.brand, content }
    }
    case 'user-password-reset': {
      const p = parse(t)
      const partnerId = await selectUserResetPartner(tx, p.userPasswordResetId)
      if (!partnerId) return { send: false, reason: 'link_closed' }
      if (partnerId !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, partnerId)
      const host = await selectLivePortalHost(tx, partnerId)
      if (!look) return { send: false, reason: 'no_recipient' }
      if (!host) throw new NoPortalHost()
      const token = await mintUserResetToken(tx, p.userPasswordResetId, now)
      if (!token) return { send: false, reason: 'link_closed' }
      const w = en.userPasswordReset
      return {
        send: true,
        accountSecurity: true,
        to: [p.to],
        voice: look.voice,
        brand: look.brand,
        content: { subject: w.subject(look.brand.name), heading: w.heading, paragraphs: [w.body(look.brand.name)], action: { label: w.action, url: link(host, '/reset-password', token) }, note: w.note },
      }
    }
    case 'partner-user-locked': {
      const p = parse(t)
      if ((await selectRecordPartner(tx, 'user', p.partnerUserId)) !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const w = en.partnerUserLocked
      return fromDripfunnel([p.to], { subject: w.subject, heading: w.heading, paragraphs: [w.body(p.minutes), w.notYou] }, true)
    }
    case 'signup-code': {
      const p = parse(t)
      const signup = await selectSignupForEmail(tx, p.signupId)
      if (!signup || signup.stage !== 'email') return { send: false, reason: 'link_closed' }
      if (signup.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, signup.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const brand = look.brand.name
      // A code is made either way, so the next step answers alike; only the mailbox learns of the account (ACCESS.md §2).
      const code = await mintSignupEmailCode(tx, p.signupId, now)
      if (!code) return { send: false, reason: 'link_closed' }
      if (signup.has_account) {
        const host = await selectLivePortalHost(tx, signup.partner_id)
        if (!host) throw new NoPortalHost()
        const w = en.signupHasAccount
        return { send: true, accountSecurity: true, to: [signup.email], voice: look.voice, brand: look.brand, content: { subject: w.subject(brand), heading: w.heading, paragraphs: [w.body(brand)], action: { label: w.action, url: `https://${host}/sign-in` }, note: w.note } }
      }
      const w = en.signupCode
      return { send: true, accountSecurity: true, to: [signup.email], voice: look.voice, brand: look.brand, content: { subject: w.subject(brand), heading: w.heading, paragraphs: [w.body(code)], note: w.note } }
    }
    case 'shopper-code': {
      const p = parse(t)
      const found = await selectCodeForEmail(tx, p.customerCodeId, now)
      if (!found) return { send: false, reason: 'link_closed' }
      if (found.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, found.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      // Made as it is sent, so the code never rests in the outbox (ACCESS.md §6.1); the same email whether or not there's an account.
      const code = newSmsCode()
      if (!(await setCodeHash(tx, found.id, await hashShopperCode(found.id, code), new Date(now.getTime() + smsCodeMs), now))) return { send: false, reason: 'link_closed' }
      const w = en.shopperCode
      return { send: true, accountSecurity: true, to: [found.target], voice: look.voice, brand: look.brand, content: { subject: w.subject(found.store_name), heading: w.heading, paragraphs: [w.body(code)], note: w.note } }
    }
    case 'user-email-change':
    case 'user-email-changing': {
      const p = parse(t)
      const change = await selectEmailChangeForEmail(tx, p.emailChangeId)
      if (!change) return { send: false, reason: 'link_closed' }
      if (change.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, change.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const brand = look.brand.name
      if (t === 'user-email-changing') {
        const w = en.userEmailChanging
        return { send: true, accountSecurity: true, to: [change.old_email], voice: look.voice, brand: look.brand, content: { subject: w.subject(brand), heading: w.heading, paragraphs: [w.body(brand), w.notYou] } }
      }
      const host = await selectLivePortalHost(tx, change.partner_id)
      if (!host) throw new NoPortalHost()
      const token = await mintEmailChangeToken(tx, p.emailChangeId, now)
      if (!token) return { send: false, reason: 'link_closed' }
      const w = en.userEmailChange
      return {
        send: true,
        accountSecurity: true,
        to: [change.new_email],
        voice: look.voice,
        brand: look.brand,
        content: { subject: w.subject(brand), heading: w.heading, paragraphs: [w.body(brand)], action: { label: w.action, url: link(host, '/confirm-email', token) }, note: w.note },
      }
    }
    case 'user-locked': {
      const p = parse(t)
      const partnerId = await selectUserPartner(tx, p.userId)
      if (!partnerId) return { send: false, reason: 'no_recipient' }
      if (partnerId !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, partnerId)
      if (!look) return { send: false, reason: 'no_recipient' }
      const w = en.userLocked
      return { send: true, accountSecurity: true, to: [p.to], voice: look.voice, brand: look.brand, content: { subject: w.subject(look.brand.name), heading: w.heading, paragraphs: [w.body(p.minutes), w.notYou] } }
    }
    case 'partner-domain-live': {
      const p = parse(t)
      if (p.partnerId !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const domain = await selectPartnerDomainById(tx, p.domainId)
      if (!domain) return { send: false, reason: 'no_recipient' }
      if (domain.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const w = en.partnerDomainLive
      return fromDripfunnel(await owner(tx, p.partnerId), { subject: w.subject(domain.host), heading: w.heading, paragraphs: [w.body(domain.host, w.kinds[domain.kind])] })
    }
    case 'partner-card-declined':
    case 'partner-payout-account-failed': {
      parse(t)
      return row.partnerId ? billingEmail(tx, t, row.partnerId) : { send: false, reason: 'no_recipient' }
    }
    case 'plan-change-at-renewal':
    case 'plan-retired-move': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      const plan = m && (await selectCataloguePlan(tx, m.store.partner_id, p.planId))
      if (!m || !plan || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = t === 'plan-change-at-renewal' ? en.planChangeAtRenewal : en.planRetiredMove
      const date = en.date(new Date(p.changeAt))
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(m.store.name, plan.name, date)] } }
    }
    case 'store-plan-changed': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      const plan = m && (await selectCataloguePlan(tx, m.store.partner_id, p.planId))
      if (!m || !plan || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storePlanChanged
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w[p.when](m.store.name, plan.name)] } }
    }
    case 'store-plan-notice': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      // A newer change replaced it before it went: that one's email tells the Owners instead.
      const notice = m && (await selectPlanNotice(tx, p.storeId))
      if (!m || !notice || notice.changed_at.getTime() !== new Date(p.changedAt).getTime()) return { send: false, reason: 'link_closed' }
      if (m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storePlanNotice
      // A key with no words is left out, as the portal's Billing does; planNoticeSettings.test.ts keeps the enforced ones named.
      const names = (keys: string[]) => keys.flatMap((k) => (w.settings[k] ? [w.settings[k]] : []))
      const included = names(notice.included)
      const lowered = names(notice.lowered)
      const paused = ([['products', notice.paused_products], ['staff', notice.paused_staff], ['suppliers', notice.paused_suppliers], ['riders', notice.paused_riders]] as const).filter(([, n]) => n > 0)
      const paragraphs = [
        w.body(m.store.name, notice.plan_name),
        ...(included.length > 0 ? [w.included(new Intl.ListFormat('en-GB').format(included))] : []),
        ...(lowered.length > 0 ? [w.lowered(new Intl.ListFormat('en-GB').format(lowered))] : []),
        ...(paused.length > 0 ? [w.paused(new Intl.ListFormat('en-GB').format(paused.map(([area, n]) => w.areas[area](n))))] : []),
      ]
      const host = paused.length > 0 ? await selectLivePortalHost(tx, m.store.partner_id) : null
      if (paused.length > 0 && !host) throw new NoPortalHost()
      const action = host ? { label: w.action, url: `https://${host}/billing/keep` } : undefined
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs, ...(action ? { action } : {}) } }
    }
    case 'store-domain-ending': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      // An upgrade or a removal before it went closes it: the domain no longer ends then.
      const domain = m && (await selectPlanDomainById(tx, p.domainId))
      if (!m || !domain || domain.store_id !== p.storeId || domain.plan_ends_at?.getTime() !== new Date(p.endsAt).getTime()) return { send: false, reason: 'link_closed' }
      if (m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storeDomainEnding
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(domain.host), heading: w.heading, paragraphs: [w.body(m.store.name, domain.host, en.date(new Date(p.endsAt))), w.kept] } }
    }
    case 'store-suspended': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storeSuspended
      // The partner's support, never Shopevy's (SAAS §4.2): without one, no contact line.
      const contact = m.brand.supportEmail ?? m.brand.supportUrl
      const paragraphs = [w.body(m.store.name), w.reason(p.reason), ...(contact ? [w.contact(contact)] : [])]
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs } }
    }
    case 'store-archived': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storeArchived
      // The partner's support, never Shopevy's (SAAS §4.2): without one, no contact line.
      const contact = m.brand.supportEmail ?? m.brand.supportUrl
      const paragraphs = [w.body(m.store.name), w.data, ...(contact ? [w.contact(contact)] : [])]
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs } }
    }
    case 'order-downloads': {
      const p = parse(t)
      const o = await selectDownloadsEmail(tx, p.orderId)
      if (!o || (o.downloads.length === 0 && o.keys.length === 0)) return { send: false, reason: 'link_closed' }
      if (o.partner_id !== row.partnerId || o.store_id !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      if (!o.email) return { send: false, reason: 'no_recipient' }
      const look = await partnerBrand(tx, o.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const host = await selectShopHost(tx, o.store_id, hosts.shopDomain)
      // A link needs the shop's address and the signing key; until both exist the email waits rather than going out bare.
      if (o.downloads.length > 0 && (!host || !hosts.downloadLinks)) throw new NotYet('no_download_host', 60 * 60 * 1000)
      const signer = hosts.downloadLinks ?? null
      const w = en.orderDownloads
      const links = host && signer ? await Promise.all(o.downloads.map(async (d) => w.link(d.name, await downloadUrl(signer, host, o.store_id, d.id)))) : []
      const first = o.downloads[0]
      const paragraphs = [w.intro(o.number), ...links, ...(first ? [w.rule(first.uses_left, en.date(new Date(first.expires_at)))] : []), ...o.keys.map((k) => w.key(k.name, k.key))]
      return { send: true, accountSecurity: false, to: [o.email], voice: look.voice, brand: { ...look.brand, name: o.store_name, supportUrl: null }, content: { subject: w.subject(o.store_name, o.number), heading: w.heading, paragraphs, note: w.note } }
    }
    case 'gift-card': {
      const p = parse(t)
      const owner = await selectGiftCardStore(tx, p.giftCardId)
      if (!owner) return { send: false, reason: 'link_closed' }
      if (owner.store_id !== row.storeId || owner.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      // Every skip comes before the code is set: a card is marked sent only with an email to carry its code.
      const look = await partnerBrand(tx, owner.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const code = newGiftCardCode()
      const card = await markGiftCardSent(tx, p.giftCardId, { hash: await hashGiftCardCode(owner.store_id, code), last4: code.slice(-4) }, now)
      if (!card) return { send: false, reason: 'link_closed' }
      const host = await selectShopHost(tx, card.store_id, hosts.shopDomain)
      const w = en.giftCard
      const paragraphs = [
        ...(card.recipient_name ? [w.hello(card.recipient_name)] : []),
        ...(card.message ? [w.message(card.message)] : []),
        w.code(formatGiftCardCode(code)),
        card.expires_at ? w.until(en.date(new Date(card.expires_at))) : w.never,
        w.use(card.store_name),
      ]
      const content: EmailContent = { subject: w.subject(card.store_name), heading: w.heading(en.money(card.locale, card.balance_amount, card.currency)), paragraphs, ...(host ? { action: { label: w.action, url: `https://${host}` } } : {}) }
      return { send: true, accountSecurity: false, keptOnlyIfSent: true, to: [card.recipient_email], voice: look.voice, brand: { ...look.brand, name: card.store_name, supportUrl: null }, content }
    }
    case 'support-session-started':
    case 'support-write-allowed': {
      const p = parse(t)
      const session = await selectSupportEmail(tx, p.supportSessionId)
      if (!session) return { send: false, reason: 'link_closed' }
      if (session.partner_id !== row.partnerId || session.store_id !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      const m = await merchant(tx, session.store_id, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      if (t === 'support-session-started') {
        const w = en.supportStarted
        const paragraphs = [w.body(session.agent_name, session.partner_name, m.store.name, session.user_name, supportSessionMs / 60_000, supportExtensionMs / 60_000), w.reason(session.reason), ...(session.ticket ? [w.ticket(session.ticket)] : []), w.control]
        return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(session.partner_name, m.store.name), heading: w.heading, paragraphs } }
      }
      const w = en.supportWriteAllowed
      const paragraphs = [w.body(session.decided_by_name ?? m.store.name, session.agent_name, session.partner_name, m.store.name), w.control]
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs } }
    }
    case 'order-not-delivered': {
      const p = parse(t)
      const notice = row.storeId ? await dispatchNotice(tx, row.storeId, p.deliveryId) : null
      const o = notice?.order_id === p.orderId ? await selectOrderEmail(tx, p.orderId, null) : null
      if (!o || o.state === 'cancelled') return { send: false, reason: 'link_closed' }
      if (o.partner_id !== row.partnerId || o.store_id !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      if (!o.email) return { send: false, reason: 'no_recipient' }
      const look = await partnerBrand(tx, o.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const brand: Brand = { ...look.brand, name: o.store_name, supportEmail: o.contact_email, supportUrl: null }
      const w = en.orderNotDelivered
      return { send: true, accountSecurity: false, to: [o.email], voice: look.voice, brand, content: { subject: w.subject(o.store_name, o.number), heading: w.heading, paragraphs: [w.intro(o.number), w.next] } }
    }
    case 'order-confirmed':
    case 'order-shipped':
    case 'order-delivered': {
      const p = parse(t)
      const fulfilmentId = 'fulfilmentId' in p ? p.fulfilmentId : null
      const o = await selectOrderEmail(tx, p.orderId, fulfilmentId)
      if (!o || o.state === 'cancelled' || o.lines.length === 0) return { send: false, reason: 'link_closed' }
      // The row's own store too: a forged row for another store of the same partner sends nothing.
      if (o.partner_id !== row.partnerId || o.store_id !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      if (!o.email) return { send: false, reason: 'no_recipient' }
      const look = await partnerBrand(tx, o.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      // A shopper hears from the store, in its partner's look: the store's name and its own contact (SAAS §3.6).
      const brand: Brand = { ...look.brand, name: o.store_name, supportEmail: o.contact_email, supportUrl: null }
      const item = (l: OrderEmailRow['lines'][number]) => (l.version_name ? `${l.name}, ${l.version_name}` : l.name)
      if (t === 'order-confirmed') {
        const w = en.orderConfirmed
        const money = (amount: string) => en.money(o.locale, amount, o.currency)
        // A customised line's answers under it, as the shopper gave them (#1371); files are counted, never attached.
        const answers = (l: OrderEmailRow['lines'][number]) =>
          (l.answers ?? []).map((a) => {
            const value = a.kind === 'choice' ? (a.choices ?? []).map((c) => w.choice(c.label, c.quantity, c.free > 0)).join(', ') : a.kind === 'text' ? (a.text ?? '') : w.files(a.uploads?.length ?? 0)
            return w.answer(a.label, value, BigInt(a.amount) > 0n ? money(a.amount) : null)
          })
        // orderNotify.ts issues the invoice before it queues this email; an order without one (queued before invoices
        // existed, or issued none) gets its confirmation without the button rather than waiting for one that won't come.
        const signer = hosts.invoiceLinks ?? null
        const host = await selectShopHost(tx, o.store_id, hosts.shopDomain)
        const invoice = signer && host && o.invoice_number ? { number: o.invoice_number, url: await invoiceUrl(signer, host, o.store_id, p.orderId, new Date(now.getTime() + invoiceLinkSeconds.email * 1000)) } : null
        const ship = o.shipping_address
        const totals = [
          { label: w.subtotal, value: money(o.subtotal_amount) },
          ...(BigInt(o.discount_amount) > 0n ? [{ label: w.discount, value: w.minus(money(o.discount_amount)) }] : []),
          ...(ship ? [{ label: w.shipping, value: BigInt(o.shipping_amount) > 0n ? money(o.shipping_amount) : w.freeShipping }] : []),
          ...(BigInt(o.tax_amount) > 0n ? [{ label: w.tax(o.tax_inclusive), value: money(o.tax_amount) }] : []),
          ...(BigInt(o.gift_card_amount) > 0n ? [{ label: w.giftCard, value: w.minus(money(o.gift_card_amount)) }] : []),
          { label: w.total, value: money(o.total_amount), strong: true },
        ]
        const payment = o.payment_method === 'cod' ? w.cod : o.payment_method === 'bank_transfer' ? w.transferPayment : w.prepaid
        const content: EmailContent = {
          subject: w.subject(o.store_name, o.number),
          heading: w.heading,
          paragraphs: [w.greeting(ship?.name.trim().split(/\s+/)[0] || null), w.intro(o.number)],
          order: {
            heading: w.summary,
            facts: [
              { label: w.orderNumber, value: `#${o.number}` },
              { label: w.placedOn, value: new Intl.DateTimeFormat(o.locale, { dateStyle: 'medium', timeZone: o.time_zone }).format(new Date(o.placed_at)) },
              ...(invoice ? [{ label: w.invoiceNumber, value: invoice.number }] : []),
            ],
            items: o.lines.map((l) => ({ name: w.item(l.name, l.version_name), details: answers(l), quantity: w.quantity(l.quantity), amount: money(l.amount) })),
            totals,
            panels: [
              ...(ship ? [{ heading: w.shipTo, lines: [ship.name, ship.line1, ship.line2, [ship.city, ship.region, ship.postalCode].filter(Boolean).join(', '), ship.phone].filter((x): x is string => typeof x === 'string' && x.trim() !== '') }] : []),
              { heading: w.payment, lines: [payment, ...(o.payment_method === 'bank_transfer' ? [w.transfer] : [])] },
            ],
          },
          ...(invoice ? { action: { label: w.invoice, url: invoice.url }, note: w.invoiceNote(invoice.number) } : {}),
          closing: [w.dispatch, w.thanks],
        }
        // The shop's own colour and logo (Storefront › Brand) on its confirmation, where it set them.
        const shopBrand: Brand = { ...brand, primary: o.store_colour ?? brand.primary, logoUrl: host && o.logo_asset_id ? `https://${host}/shop-api/assets/${o.logo_asset_id}` : null }
        return { send: true, accountSecurity: false, to: [o.email], voice: look.voice, brand: shopBrand, content }
      }
      const shipment = fulfilmentId ? await selectShipmentToTell(tx, fulfilmentId) : null
      if (!shipment || shipment.order_id !== p.orderId) return { send: false, reason: 'tenant_mismatch' }
      if (t === 'order-delivered') {
        const d = en.orderDelivered
        const content: EmailContent = { subject: d.subject(o.store_name, o.number), heading: d.heading, paragraphs: [shipment.kind === 'local' ? d.localIntro(o.number) : d.intro(o.number), ...o.lines.map((l) => d.line(l.quantity, item(l)))] }
        return { send: true, accountSecurity: false, to: [o.email], voice: look.voice, brand, content }
      }
      const w = en.orderShipped
      const tracking = shipment.tracking_number ? [shipment.courier_name ? w.courier(shipment.courier_name, shipment.tracking_number) : w.tracking(shipment.tracking_number)] : []
      const content: EmailContent = {
        subject: w.subject(o.store_name, o.number),
        heading: w.heading,
        paragraphs: [w.intro(o.number), ...o.lines.map((l) => w.line(l.quantity, item(l))), ...(shipment.kind === 'local' ? [w.handoverCode] : tracking)],
        ...(shipment.tracking_url ? { action: { label: w.action, url: shipment.tracking_url } } : {}),
      }
      return { send: true, accountSecurity: false, to: [o.email], voice: look.voice, brand, content }
    }
    case 'webhook-disabled': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.webhookDisabled
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(p.host, m.store.name)] } }
    }
    case 'api-keys-creator-gone': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const creator = await selectKeyCreatorName(tx, p.creatorId, m.store.partner_id)
      if (!creator) return { send: false, reason: 'no_recipient' }
      const w = en.apiKeysCreatorGone
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(creator, p.keys, m.store.name)] } }
    }
    case 'store-role-changed': {
      const p = parse(t)
      const store = await selectStore(tx, p.storeId)
      if (!store) return { send: false, reason: 'no_recipient' }
      if (store.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, store.partner_id)
      const host = await selectLivePortalHost(tx, store.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      if (!host) throw new NoPortalHost()
      const w = en.storeRoleChanged
      return { send: true, accountSecurity: false, to: [p.to], voice: look.voice, brand: look.brand, content: { subject: w.subject(store.name), heading: w.heading, paragraphs: [w.body(store.name, w.roles[p.role])], action: { label: w.action, url: `https://${host}/` } } }
    }
    case 'cart-reminder': {
      const p = parse(t)
      const r = await selectReminderToSend(tx, p.reminderId)
      // Decided otherwise since it was queued, or sent by an earlier delivery: nothing goes twice.
      if (!r || r.state !== 'queued' || r.channel !== 'email') return { send: false, reason: 'link_closed' }
      if (r.partner_id !== row.partnerId || r.store_id !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, r.partner_id)
      if (!r.to || !look) return { send: false, reason: 'no_recipient' }
      // Asked again as it goes: a retry can come after the shopper unsubscribed.
      if (!mayEmail(r.store_country, r.consent)) {
        await skipReminder(tx, p.reminderId, 'opted_out')
        return { send: false, reason: 'no_recipient' }
      }
      const host = await selectShopHost(tx, r.store_id, hosts.shopDomain)
      if (!host) {
        await skipReminder(tx, p.reminderId, 'no_shop_host')
        return { send: false, reason: 'no_recipient' }
      }
      // Made as it is sent, so the link never rests in the outbox (ACCESS §6.1); it opens the cart and unsubscribes.
      const token = newSessionId()
      if (!(await markReminderSent(tx, p.reminderId, await hashSessionId(token), now))) return { send: false, reason: 'link_closed' }
      const w = en.cartReminder
      const words = { subject: r.subject ?? defaultReminderStep.subject, body: r.body ?? defaultReminderStep.body }
      const money = (amount: string | null) => (amount === null ? null : en.money(r.locale, amount, p.currency))
      const address = ['street', 'city', 'postal', 'region'].map((k) => r.address[k]?.trim() ?? '').filter((part) => part !== '')
      const paragraphs = [
        words.body,
        ...p.lines.map((l) => w.line(l.quantity, l.name, money(l.amount))),
        ...(r.code && r.code_percent ? [w.code(r.code, r.code_percent)] : []),
      ]
      const note = [w.why(host), w.unsubscribe(`https://${host}/unsubscribe/${token}`), ...(address.length > 0 ? [`${r.store_name}, ${address.join(', ')}`] : [])].join(' ')
      // From the store, in its partner's look, as an order email is (SAAS §3.6).
      const brand: Brand = { ...look.brand, name: r.store_name, supportEmail: r.contact_email, supportUrl: null }
      const content: EmailContent = { subject: words.subject || defaultReminderStep.subject, heading: w.greeting(r.name?.trim().split(/\s+/)[0] || null), paragraphs, action: { label: w.action, url: `https://${host}/cart/r/${token}` }, note }
      return { send: true, accountSecurity: false, to: [r.to], voice: look.voice, brand, content }
    }
    case 'wishlist-reminder': {
      const p = parse(t)
      const r = await selectWishlistReminderToSend(tx, p.reminderId)
      // Decided otherwise since it was queued, or sent by an earlier delivery: nothing goes twice.
      if (!r || r.state !== 'queued') return { send: false, reason: 'link_closed' }
      if (r.partner_id !== row.partnerId || r.store_id !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, r.partner_id)
      if (!r.to || !look) return { send: false, reason: 'no_recipient' }
      // Asked again as it goes: a retry can come after the shopper unsubscribed.
      if (!mayEmail(r.store_country, r.consent)) {
        await skipWishlistReminder(tx, p.reminderId, 'opted_out')
        return { send: false, reason: 'no_recipient' }
      }
      const host = await selectShopHost(tx, r.store_id, hosts.shopDomain)
      if (!host) {
        await skipWishlistReminder(tx, p.reminderId, 'no_shop_host')
        return { send: false, reason: 'no_recipient' }
      }
      // Made as it is sent, so the link never rests in the outbox (ACCESS §6.1); it unsubscribes.
      const token = newSessionId()
      if (!(await markWishlistReminderSent(tx, p.reminderId, await hashSessionId(token), now))) return { send: false, reason: 'link_closed' }
      const w = en.wishlistReminder
      const money = (amount: string | null) => (amount === null ? null : en.money(r.locale, amount, p.currency))
      const address = ['street', 'city', 'postal', 'region'].map((k) => r.address[k]?.trim() ?? '').filter((part) => part !== '')
      const paragraphs = [r.body ?? defaultWishlistSteps[0].body, ...p.items.map((i) => w.line(i.name, money(i.amount)))]
      const note = [w.why(host), w.unsubscribe(`https://${host}/unsubscribe/${token}`), ...(address.length > 0 ? [`${r.store_name}, ${address.join(', ')}`] : [])].join(' ')
      const brand: Brand = { ...look.brand, name: r.store_name, supportEmail: r.contact_email, supportUrl: null }
      const content: EmailContent = { subject: r.subject || defaultWishlistSteps[0].subject, heading: w.greeting(r.name?.trim().split(/\s+/)[0] || null), paragraphs, action: { label: w.action, url: `https://${host}/account/wishlist/` }, note }
      return { send: true, accountSecurity: false, to: [r.to], voice: look.voice, brand, content }
    }
    case 'cart-reminder-test': {
      const p = parse(t)
      if (p.storeId !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      const store = await selectStore(tx, p.storeId)
      if (!store) return { send: false, reason: 'no_recipient' }
      if (store.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, store.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const host = (await selectShopHost(tx, p.storeId, hosts.shopDomain)) ?? `${store.code}.example`
      const saved = (await selectReminderFlow(tx, p.storeId)).steps.find((x) => x.position === p.position)
      const fallback = defaultReminderSteps.find((x) => x.position === p.position)
      const step = saved ? { subject: saved.subject, body: saved.body } : fallback
      const percent = saved ? (saved.discount_bps === null ? null : saved.discount_bps / 100) : (fallback?.discountPercent ?? null)
      const w = en.cartReminder
      const items = await selectSampleItems(tx, p.storeId)
      // A sample cart and a code that works at no checkout; nothing in it counts in the store's results (Carts "Send me a test").
      const paragraphs = [w.test, step?.body ?? '', ...items.map((i) => w.line(1, i.name, null)), ...(percent ? [w.code('BACK-SAMPLE', percent)] : [])].filter((x) => x !== '')
      const brand: Brand = { ...look.brand, name: store.name, supportEmail: null, supportUrl: null }
      const content: EmailContent = { subject: w.testSubject(step?.subject || defaultReminderStep.subject), heading: w.greeting(null), paragraphs, action: { label: w.action, url: `https://${host}/` }, note: w.why(host) }
      return { send: true, accountSecurity: false, to: [p.to], voice: look.voice, brand, content }
    }
    case 'wishlist-reminder-test': {
      const p = parse(t)
      if (p.storeId !== row.storeId) return { send: false, reason: 'tenant_mismatch' }
      const store = await selectStore(tx, p.storeId)
      if (!store) return { send: false, reason: 'no_recipient' }
      if (store.partner_id !== row.partnerId) return { send: false, reason: 'tenant_mismatch' }
      const look = await partnerBrand(tx, store.partner_id)
      if (!look) return { send: false, reason: 'no_recipient' }
      const host = (await selectShopHost(tx, p.storeId, hosts.shopDomain)) ?? `${store.code}.example`
      const saved = (await selectWishlistFlow(tx, p.storeId)).steps.find((x) => x.position === p.position)
      const step = saved ?? defaultWishlistSteps.find((x) => x.position === p.position)
      const w = en.wishlistReminder
      const items = await selectSampleItems(tx, p.storeId)
      // A sample wishlist and an unsubscribe link that opens nothing; no reminder is recorded for any shopper (Wishlists "Send me a test").
      const paragraphs = [w.test, step?.body ?? '', ...items.map((i) => w.line(i.name, null))].filter((x) => x !== '')
      const note = [w.why(host), w.unsubscribe(`https://${host}/unsubscribe/sample`)].join(' ')
      const brand: Brand = { ...look.brand, name: store.name, supportEmail: null, supportUrl: null }
      const content: EmailContent = { subject: w.testSubject(step?.subject || defaultWishlistSteps[0].subject), heading: w.greeting(null), paragraphs, action: { label: w.action, url: `https://${host}/account/wishlist/` }, note }
      return { send: true, accountSecurity: false, to: [p.to], voice: look.voice, brand, content }
    }
    case 'store-restored': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storeRestored
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(m.store.name)] } }
    }
    case 'storefront-baseline': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storefrontBaseline
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(m.store.name), w.kept] } }
    }
    case 'plan-renewal-reminder': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.planRenewalReminder
      const amount = en.money('en', p.amount, p.currency)
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name, amount), heading: w.heading(amount), paragraphs: [w.body(m.store.name, p.plan, amount, en.date(new Date(p.at)), p.method, p.first ?? false), w.change] } }
    }
    case 'plan-provider-moved': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.planProviderMoved
      const provider = p.provider === 'stripe' ? 'Stripe' : 'Razorpay'
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(m.store.name, m.brand.name, provider, en.date(new Date(p.until))), w.action(provider)] } }
    }
    case 'store-cancelled': {
      const p = parse(t)
      const m = await merchant(tx, p.storeId, row.partnerId)
      if (m === 'mismatch') return { send: false, reason: 'tenant_mismatch' }
      if (!m || m.to.length === 0) return { send: false, reason: 'no_recipient' }
      const w = en.storeCancelled
      return { send: true, accountSecurity: false, to: m.to, voice: m.voice, brand: m.brand, content: { subject: w.subject(m.store.name), heading: w.heading, paragraphs: [w.body(m.store.name, en.date(new Date(p.until))), w.data] } }
    }
  }
}
