import { CourierUnavailable, courierTimeoutMs, maxLabelBytes, type LabelFile } from '#core/couriers'
import { readCapped } from '#core/http'

// What every courier call shares (AGENTS.md Reliability): a timeout on each call, and for calls that change nothing at
// the courier a bounded retry with backoff. A purchase is never retried here: a lost answer could mean a second label.

export interface CallOptions {
  fetchImpl: typeof fetch
  signal: AbortSignal | undefined
  /** Only for a call that changes nothing at the courier (a login, a read, a file). */
  retry?: boolean
  name: string
}

const tries = 3
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const courierCall = async (url: string, init: RequestInit, o: CallOptions): Promise<Response> => {
  // Called bare: the Workers runtime refuses `fetch` called as a method of another object ("Illegal invocation").
  const send = o.fetchImpl
  for (let attempt = 1; ; attempt++) {
    const timeout = AbortSignal.timeout(courierTimeoutMs)
    let response: Response | null
    try {
      response = await send(url, { ...init, signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout })
    } catch {
      response = null
    }
    const again = o.retry === true && attempt < tries && !o.signal?.aborted && (response === null || response.status === 429 || response.status >= 500)
    if (!again) {
      if (response === null) throw new CourierUnavailable(`${o.name}: no answer`)
      return response
    }
    await response?.body?.cancel()
    await pause(250 * 2 ** attempt)
  }
}

// The courier's own file stores (Shiprocket's and EasyPost's labels sit on S3): a link anywhere else is refused, so a
// courier's answer can't point the Worker at another address (AGENTS.md Security: SSRF).
const labelHosts = ['.amazonaws.com', '.easypost.com', '.shiprocket.in', '.shiprocket.co']

export const isLabelHost = (raw: string): boolean => {
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && url.port === '' && labelHosts.some((h) => url.hostname.endsWith(h))
  } catch {
    return false
  }
}

const startsWith = (bytes: Uint8Array, magic: readonly number[]) => magic.every((b, i) => bytes[i] === b)

/** The label file a courier links to, checked by its bytes: a PDF or a PNG, within the cap. */
export const fetchLabel = async (raw: string, o: Omit<CallOptions, 'retry'>): Promise<LabelFile> => {
  if (!isLabelHost(raw)) throw new CourierUnavailable(`${o.name}: label link refused`)
  const response = await courierCall(raw, { redirect: 'manual' }, { ...o, retry: true })
  if (!response.ok) throw new CourierUnavailable(`${o.name}: label answered ${response.status}`)
  const read = await readCapped(response, maxLabelBytes)
  if (!read.ok) throw new CourierUnavailable(`${o.name}: label too large`)
  if (startsWith(read.bytes, [0x25, 0x50, 0x44, 0x46])) return { bytes: read.bytes, mime: 'application/pdf' }
  if (startsWith(read.bytes, [0x89, 0x50, 0x4e, 0x47])) return { bytes: read.bytes, mime: 'image/png' }
  throw new CourierUnavailable(`${o.name}: label unreadable`)
}

// An answer's shape without its values, which echo the address: its keys and the courier's own status code.
export const shapeOf = (body: unknown, depth = 1): string => {
  if (Array.isArray(body)) return `[${body.length}]`
  if (!body || typeof body !== 'object') return typeof body
  const code = 'status_code' in body && typeof body.status_code === 'number' ? ` ${body.status_code}` : ''
  const keys = Object.entries(body).filter(([k]) => /^[\w.]{1,40}$/.test(k)).slice(0, 10)
  return `${keys.map(([k, v]) => (depth > 0 && v && typeof v === 'object' ? `${k}{${shapeOf(v, depth - 1)}}` : k)).join(',')}${code}`
}

/** An Indian courier's time, which it writes without a zone. */
export const istTime = (raw: string | null | undefined): Date | null => {
  const m = raw ? /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(raw.trim()) ?? /^(\d{2}) (\d{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(raw.trim()) : null
  if (!m) return null
  const [y, mo, d] = (m[1]?.length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]]) as [string, string, string]
  const at = new Date(`${y}-${mo}-${d}T${m[4]}:${m[5]}:${m[6]}+05:30`)
  return Number.isNaN(at.getTime()) ? null : at
}
