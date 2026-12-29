// Technical logs (LOGGING.md §9): ids, codes and timings, never a name, an email, an address
// or a payload. The key list is the whole contract; `technicalLine` drops anything else.
export const technicalLogKeys = [
  'event',
  'requestId',
  'api',
  'host',
  'partnerId',
  'storeId',
  'sellerId',
  'status',
  'durationMs',
  'code',
  'count',
  'metric',
  'value',
  'paths',
] as const

export type TechnicalLogKey = (typeof technicalLogKeys)[number]

export interface TechnicalEvent {
  event: string
  requestId?: string | null
  api?: 'admin' | 'platform' | 'store' | 'shop' | 'delivery' | 'hooks' | 'studio' | 'compare' | 'system' | null
  host?: string | null
  partnerId?: string | null
  storeId?: string | null
  sellerId?: string | null
  status?: number
  durationMs?: number
  code?: string
  count?: number
  /** A measurement's name and value (core/metrics.ts). */
  metric?: string
  value?: number
  /** The platform's own template files an upgrade wrote or removed, never their contents (storefront ARCHITECTURE §7.1). */
  paths?: string[]
}

export const technicalLine = (event: TechnicalEvent): string => {
  const line: Partial<Record<TechnicalLogKey, unknown>> = {}
  for (const key of technicalLogKeys) {
    const value = event[key]
    if (value !== undefined) line[key] = value
  }
  return JSON.stringify(line)
}

export const logEvent = (event: TechnicalEvent): void => {
  console.log(technicalLine(event))
}

/** What failed, as a class and a SQLSTATE or system code (`PostgresError:28P01`, `Error:ECONNREFUSED`); never the message, which can carry anything. */
export const failureCode = (error: unknown, stepClasses: readonly string[] = []): string => {
  if (!(error instanceof Error)) return typeof error
  const code = (error as { code?: unknown }).code
  // A Workflow step's error arrives as a plain Error whose message starts with its class (#784); only a listed class is read.
  const leading = error.name === 'Error' ? /^([A-Za-z][A-Za-z0-9]{0,40}):/.exec(error.message)?.[1] : undefined
  const name = leading !== undefined && stepClasses.includes(leading) ? leading : error.name
  return typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? `${name}:${code}` : name
}
