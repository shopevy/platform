import type postgres from 'postgres'
import { couriersFor, type BookedLabel, type CourierDirectory, type CourierProvider } from '#core/couriers'
import { easyPostHook } from '../couriers/easypost'
import { shiprocketHook } from '../couriers/shiprocket'
import type { SmsAccountCheck, SmsSender } from '#core/sms'
import type { WhatsAppAccountCheck, WhatsAppSender } from '#core/whatsapp'
import { withSystemScope } from '#db/scoped/index'
import { selectLocalExpectedRecords } from '#db/scoped/partnerDomains'
import type { CloudflareApi } from '../cloudflare/api'
import type { DnsLookup } from '../dns/doh'
import type { ExpoPush } from '../expoPush/index'
import type { SesApi } from '../ses/index'

// Local stand-ins for the last step of email, SMS, push, couriers, DNS and custom hostnames (docs/setup/local.md §6.1). Config refuses
// them anywhere but localhost (core/config.ts), so the personal data they print never leaves the developer's own terminal.

/** The marker `pnpm dev` (scripts/local/dev.ts) reads to show a message and keep it in apps/api/.local-mail/. */
export const localMessageMarker = '[local-message]'

export type LocalMessage = { kind: 'email'; to: readonly string[]; from: string; subject: string; text: string } | { kind: 'sms' | 'whatsapp' | 'push'; to: string; text: string }

const print = (message: LocalMessage) => console.log(`${localMessageMarker} ${JSON.stringify(message)}`)

/** SES's last step on this machine: the rendered email, as SES would have taken it. */
export const localEmail = (): SesApi => ({
  send: async (email) => {
    print({ kind: 'email', to: email.to, from: email.from, subject: email.subject, text: email.text })
    return { messageId: `local-${crypto.randomUUID()}` }
  },
})

/** MSG91's or Twilio's last step on this machine: the composed text. */
export const localSms = (): SmsSender => ({
  send: async (sms) => {
    print({ kind: 'sms', to: sms.to, text: sms.text })
    return { providerId: `local-${crypto.randomUUID()}` }
  },
})

/** A partner's SMS account check on this machine: every account works, since none reaches MSG91 or Twilio here. */
export const localSmsCheck = async (): Promise<SmsAccountCheck> => 'ok'

/** Expo's last step on this machine: each push to its subject, never its token; every receipt delivered. */
export const localPush = (): ExpoPush => ({
  send: async (messages) =>
    messages.map((m) => {
      print({ kind: 'push', to: m.subject, text: m.silent ? `(silent)\n${JSON.stringify(m.data)}` : `${m.title}\n${m.body}\n${JSON.stringify(m.data)}` })
      return { id: `local-${crypto.randomUUID()}`, error: null }
    }),
  receipts: async (ids) => new Map(ids.map((id) => [id, null])),
})

/** A partner's WhatsApp number's last step on this machine: the template and its variables. */
export const localWhatsApp = (): WhatsAppSender => ({
  send: async (message) => {
    print({ kind: 'whatsapp', to: message.to, text: `${message.template} (${message.language}): ${message.vars.join(' | ')}` })
    return { providerId: `local-${crypto.randomUUID()}` }
  },
})

/** A partner's WhatsApp account check on this machine: every account works, since none reaches Meta here. */
export const localWhatsAppCheck = async (): Promise<WhatsAppAccountCheck> => ({ status: 'ok' })

const isLocalName = (host: string) => host.toLowerCase().endsWith('.localhost')

/**
 * A `*.localhost` name answers with what its partner's domain record expects, so the real domain check marks it live
 * as DNS would on dev. Every other name goes to the real resolver.
 */
export const localDns = (sql: postgres.Sql, resolver: DnsLookup): DnsLookup => ({
  resolve: (host, type, signal) =>
    isLocalName(host) ? withSystemScope(sql, (tx) => selectLocalExpectedRecords(tx, host.toLowerCase(), type)) : resolver.resolve(host, type, signal),
})

/** A `*.localhost` name is live at once and never reaches Cloudflare for SaaS. Every other name goes to the real client. */
export const localCloudflare = (client: CloudflareApi): CloudflareApi => ({
  ensureHostname: async (hostname) =>
    isLocalName(hostname) ? { id: `local-${hostname}`, hostname, status: 'active', ssl: { status: 'active' } } : client.ensureHostname(hostname),
  removeHostname: async (hostname) => (isLocalName(hostname) ? undefined : client.removeHostname(hostname)),
})

// What the stand-in charges: a base and a step per started 500 g, in the store's own currency.
const localTariff: Record<Exclude<CourierProvider, 'shippingxpress'>, { currency: string; base: bigint; step: bigint; service: string; days: [number, number] }> = {
  shiprocket: { currency: 'INR', base: 4000n, step: 2000n, service: 'Local surface', days: [3, 5] },
  usps: { currency: 'USD', base: 550n, step: 110n, service: 'Local ground', days: [3, 5] },
  ups: { currency: 'USD', base: 750n, step: 130n, service: 'Local ground', days: [2, 4] },
  fedex: { currency: 'USD', base: 850n, step: 150n, service: 'Local express', days: [1, 3] },
}

/** Both local accounts' webhook secret (setup/local.md §6.1): Shiprocket's `x-api-key`, and EasyPost's signing key. */
export const localCourierHookSecret = 'local-courier-hook'

const servesRoute = (provider: CourierProvider, from: string, to: string) => from === to && from === (couriersFor('IN').includes(provider) ? 'IN' : 'US')

/** A one-page PDF naming the parcel, which the portal prints as the courier's label would be. */
const localLabelPdf = (lines: readonly string[]): Uint8Array<ArrayBuffer> => {
  const text = lines.map((l, i) => `BT /F1 12 Tf 40 ${380 - i * 18} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n')
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 288 432] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let body = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => {
    const at = body.length
    body += `${i + 1} 0 obj\n${o}\nendobj\n`
    return at
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(body)
}

/** The password the local stand-in refuses, so a wrong login can be tried without Shiprocket (docs/setup/local.md §6.1). */
export const localRefusedPassword = 'wrong-password'

/**
 * Every store has every account, quoting a fixed tariff within the courier's own country and booking labels with a
 * made-up tracking number, so checkout, Settings › Shipping and Ship items work locally without Shiprocket or EasyPost.
 * Connecting checks the login against `localRefusedPassword` only. An order sent to Shipping Xpress is given its tracking
 * number at the next tracking run.
 */
export const localCouriers = (): CourierDirectory => ({
  check: async (_, login) => (login.password === localRefusedPassword ? 'rejected' : 'ok'),
  forStore: async () => ({
    accounts: new Set(['shiprocket', 'shippingxpress', 'easypost'] as const),
    connectable: new Set(['shiprocket', 'shippingxpress', 'easypost'] as const),
    gateway: {
      quote: async (provider, parcel) => {
        if (provider === 'shippingxpress') return null
        const tariff = localTariff[provider]
        if (!servesRoute(provider, parcel.from.country, parcel.to.country)) return null
        const steps = BigInt(Math.max(1, Math.ceil(parcel.weightGrams / 500)))
        return { amount: { amount: tariff.base + tariff.step * (steps - 1n), currency: tariff.currency }, service: tariff.service, minDays: tariff.days[0], maxDays: tariff.days[1] }
      },
      book: async (provider, request): Promise<BookedLabel | null> => {
        if (!servesRoute(provider, request.from.country, request.to.country)) return null
        if (provider === 'shippingxpress') return { providerRef: request.reference, trackingNumber: null, trackingUrl: null, courierName: 'Shipping Xpress', label: null, pickup: null }
        const trackingNumber = `LOCAL${request.reference.replaceAll('-', '').slice(0, 12).toUpperCase()}`
        const courierName = `Local ${provider.toUpperCase()}`
        return {
          providerRef: `local-${request.reference}`,
          trackingNumber,
          trackingUrl: `https://track.localhost/${trackingNumber}`,
          courierName,
          label: { bytes: localLabelPdf([courierName, trackingNumber, `To ${request.to.city} ${request.to.postal}`]), mime: 'application/pdf' },
          pickup: request.pickup === 'scheduled' ? { ref: `local-pickup-${request.reference}`, date: null } : null,
        }
      },
      // Local tracking moves only by posting to the hook, below.
      track: async () => [],
      follow: async (_, parcels) => ({ unasked: [], found: parcels.filter((p) => !p.trackingNumber).map((p) => ({ providerRef: p.providerRef, trackingNumber: `LOCAL${p.providerRef.slice(-10).toUpperCase()}`, courierName: 'Local surface', event: null })) }),
      ping: async () => 'ok',
      remitted: async () => [],
      pickup: async (_, shipment) => ({ ref: `local-pickup-${shipment.providerRef}`, date: null }),
      // Read as the real hooks are, under one known secret, so a local label can be tracked by posting to the hook.
      readHook: (account, hook) => (account === 'shiprocket' ? shiprocketHook(localCourierHookSecret, hook) : easyPostHook(localCourierHookSecret, hook)),
    },
  }),
})
