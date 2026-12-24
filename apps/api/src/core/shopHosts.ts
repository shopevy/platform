// Every store's free addresses are one label on SHOP_DOMAIN, `{label}{suffix}.{domain}` (USERS-AND-DOMAINS §2):
// `acme.my-store.one` in production, `acme-dev.my-store.one` on dev (#2139). Build and read them only here.

export interface ShopDomain {
  domain: string
  /** `-dev` on dev, '' elsewhere. */
  suffix: string
}

export const shopDomainOf = (config: { SHOP_DOMAIN?: string | undefined; SHOP_LABEL_SUFFIX?: string | undefined }): ShopDomain | null =>
  config.SHOP_DOMAIN ? { domain: config.SHOP_DOMAIN, suffix: config.SHOP_LABEL_SUFFIX ?? '' } : null

/** `acme` → `acme.my-store.one`, or `acme-dev.my-store.one` on dev. */
export const shopHost = (shops: ShopDomain, label: string): string => `${label}${shops.suffix}.${shops.domain}`

/** What follows a store's slug in its live host: `.my-store.one`, or `-dev.my-store.one` on dev. */
export const shopHostTail = (shops: ShopDomain): string => `${shops.suffix}.${shops.domain}`.toLowerCase()

/** Whether `host` is any name under SHOP_DOMAIN, this environment's or another's. */
export const isUnderShopDomain = (host: string, shops: ShopDomain | null): boolean => shops !== null && host.toLowerCase().endsWith(`.${shops.domain.toLowerCase()}`)

const labelPattern = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

/** The label of one of this environment's shop hosts, its suffix taken off, or null: `acme-dev.my-store.one` → `acme` on dev. */
export const shopLabelOf = (host: string, shops: ShopDomain | null): string | null => {
  if (!shops) return null
  const name = host.toLowerCase()
  const tail = shopHostTail(shops)
  if (!name.endsWith(tail)) return null
  const label = name.slice(0, -tail.length)
  return labelPattern.test(label) ? label : null
}
