import type { CartAddress } from './cart'
import { pgArray, type ScopedSql } from './index'

// Shopper identity (migration 0067; ACCESS §2.1): how a store signs its shoppers in, the codes that prove an email or a
// number, accounts and sessions. Read and written in system scope by auth/shopperAuth.ts, every query naming its store.

export interface CustomerAuthRow {
  email_enabled: boolean
  phone_enabled: boolean
}

/** Every store has its row (migration 0067); one missing signs nobody in rather than guess a way. */
export const selectCustomerAuth = async (tx: ScopedSql, storeId: string): Promise<CustomerAuthRow> =>
  (await tx<CustomerAuthRow[]>`select email_enabled, phone_enabled from store_customer_auth where store_id = ${storeId}`)[0] ?? { email_enabled: false, phone_enabled: false }

/** Codes asked for this email or number since a moment: what the per-address limit counts. */
export const countRecentCodes = async (tx: ScopedSql, storeId: string, by: { channel: string; target: string }, since: Date): Promise<number> =>
  (await tx<{ n: number }[]>`select count(*)::int as n from customer_code where store_id = ${storeId} and created_at > ${since} and channel = ${by.channel} and target = ${by.target}`)[0]?.n ?? 0

/** When each code was texted to a number since a moment: the Notify resend wait reads them (ACCESS.md §4). */
export const selectRecentTextTimes = async (tx: ScopedSql, storeId: string, target: string, since: Date): Promise<Date[]> =>
  (await tx<{ at: Date }[]>`select created_at as at from customer_code where store_id = ${storeId} and channel = 'phone' and target = ${target} and created_at > ${since}`).map((r) => r.at)

/** Codes a store has texted since a moment: what the per-store cap on paid messages counts. */
export const countStoreTexts = async (tx: ScopedSql, storeId: string, since: Date): Promise<number> =>
  (await tx<{ n: number }[]>`select count(*)::int as n from customer_code where store_id = ${storeId} and channel = 'phone' and created_at > ${since}`)[0]?.n ?? 0

export const insertCode = async (tx: ScopedSql, c: { storeId: string; channel: 'email' | 'phone'; target: string; codeHash: string | null; expiresAt: Date }): Promise<string> => {
  const [row] = await tx<{ id: string }[]>`
    insert into customer_code (store_id, channel, target, code_hash, expires_at) values (${c.storeId}, ${c.channel}, ${c.target}, ${c.codeHash}, ${c.expiresAt}) returning id
  `
  if (!row) throw new Error('customer_code: insert returned no row')
  return row.id
}

/** An emailed code is made when the email goes (saas/email), so none rests in the outbox; false once it can't be used. */
export const setCodeHash = async (tx: ScopedSql, id: string, codeHash: string, expiresAt: Date, now: Date): Promise<boolean> =>
  (await tx`update customer_code set code_hash = ${codeHash}, expires_at = ${expiresAt} where id = ${id} and used_at is null and expires_at > ${now}`).count > 0

export interface CodeForEmailRow {
  id: string
  store_id: string
  partner_id: string
  store_name: string
  target: string
}

export const selectCodeForEmail = async (tx: ScopedSql, id: string, now: Date): Promise<CodeForEmailRow | null> =>
  (
    await tx<CodeForEmailRow[]>`
      select c.id, c.store_id, s.partner_id, s.name as store_name, c.target from customer_code c join store s on s.id = c.store_id
      where c.id = ${id} and c.channel = 'email' and c.used_at is null and c.expires_at > ${now}
    `
  )[0] ?? null

export interface CodeRow {
  id: string
  code_hash: string | null
  attempts: number
}

/** The newest live code for this email or number, locked, so two tries can't both spend one attempt. */
export const selectLiveCode = async (tx: ScopedSql, storeId: string, channel: string, target: string, now: Date): Promise<CodeRow | null> =>
  (
    await tx<CodeRow[]>`
      select id, code_hash, attempts from customer_code
      where store_id = ${storeId} and channel = ${channel} and target = ${target} and used_at is null and expires_at > ${now}
      order by created_at desc limit 1 for update
    `
  )[0] ?? null

export const countCodeAttempt = async (tx: ScopedSql, id: string): Promise<void> => {
  await tx`update customer_code set attempts = attempts + 1 where id = ${id}`
}

export const spendCode = async (tx: ScopedSql, id: string, now: Date): Promise<void> => {
  await tx`update customer_code set used_at = ${now} where id = ${id}`
}

export interface ShopperRow {
  id: string
  email: string | null
  phone: string | null
  name: string | null
  password_hash: string | null
  status: 'active' | 'unverified' | 'deleted'
}

export const selectShopperBy = async (tx: ScopedSql, storeId: string, channel: 'email' | 'phone', target: string): Promise<ShopperRow | null> =>
  (
    await tx<ShopperRow[]>`
      select id, email, phone, name, password_hash, status from customer
      where store_id = ${storeId} and ${channel === 'email' ? tx`email = ${target}` : tx`phone = ${target}`}
    `
  )[0] ?? null

export const insertShopper = async (tx: ScopedSql, c: { storeId: string; channel: 'email' | 'phone'; target: string; name: string | null; passwordHash: string | null; now: Date }): Promise<string> => {
  const [row] = await tx<{ id: string }[]>`
    insert into customer (store_id, email, email_verified_at, phone, phone_verified_at, name, password_hash, status)
    values (${c.storeId}, ${c.channel === 'email' ? c.target : null}, ${c.channel === 'email' ? c.now : null},
      ${c.channel === 'phone' ? c.target : null}, ${c.channel === 'phone' ? c.now : null}, ${c.name}, ${c.passwordHash}, 'active')
    returning id
  `
  if (!row) throw new Error('customer: insert returned no row')
  return row.id
}

/** The proven email or number marked verified; an unverified account becomes active; a password set when one is given. */
export const proveShopper = async (tx: ScopedSql, id: string, channel: 'email' | 'phone', passwordHash: string | null, now: Date): Promise<void> => {
  await tx`
    update customer set
      email_verified_at = ${channel === 'email' ? tx`coalesce(email_verified_at, ${now})` : tx`email_verified_at`},
      phone_verified_at = ${channel === 'phone' ? tx`coalesce(phone_verified_at, ${now})` : tx`phone_verified_at`},
      password_hash = ${passwordHash ?? tx`password_hash`},
      status = case when status = 'unverified' then 'active' else status end
    where id = ${id}
  `
}

/** The proven number as the account's own, verified now; false when the account isn't an active one of this store. */
export const setShopperPhone = async (tx: ScopedSql, storeId: string, id: string, phone: string, now: Date): Promise<boolean> =>
  (await tx`update customer set phone = ${phone}, phone_verified_at = ${now} where id = ${id} and store_id = ${storeId} and status = 'active'`).count > 0

/** The store's placed guest orders with any of the account's verified emails or numbers become its account's; their ids. A preview's test order isn't a sale. */
export const linkGuestOrders = async (tx: ScopedSql, storeId: string, customerId: string): Promise<string[]> => {
  const linked = await tx<{ id: string }[]>`
    update "order" o set customer_id = c.id
    from customer c
    where c.id = ${customerId} and c.store_id = ${storeId}
      and o.store_id = ${storeId} and o.customer_id is null and o.state <> 'cart'
      and ((c.email_verified_at is not null and o.email = c.email) or (c.phone_verified_at is not null and o.phone = c.phone))
      and not exists (select 1 from payment m where m.order_id = o.id and m.mode = 'test')
    returning o.id
  `
  return linked.map((o) => o.id)
}

/** The oldest of the account's own orders with this number and its verified email, as many as an account keeps addresses. */
export const selectAccountOrderIdsWithPhone = async (tx: ScopedSql, storeId: string, customerId: string, phone: string): Promise<string[]> =>
  (
    await tx<{ id: string }[]>`
      select o.id from "order" o join customer c on c.id = o.customer_id and c.store_id = ${storeId}
      where o.store_id = ${storeId} and o.customer_id = ${customerId} and o.state <> 'cart' and o.shipping_address is not null and o.phone = ${phone}
        and c.email_verified_at is not null and o.email = c.email
      order by o.placed_at, o.id
      limit ${maxAddresses}
    `
  ).map((o) => o.id)

/** Of these orders, the delivery addresses of those with both the account's verified email and number, oldest first (the default, #1800). */
export const selectProvenOrderAddresses = async (tx: ScopedSql, storeId: string, customerId: string, orderIds: readonly string[]): Promise<CartAddress[]> =>
  (
    await tx<{ address: CartAddress }[]>`
      select o.shipping_address as address from "order" o join customer c on c.id = ${customerId} and c.store_id = ${storeId}
      where o.store_id = ${storeId} and o.id = any(${pgArray(orderIds)}::uuid[]) and o.shipping_address is not null
        and c.email_verified_at is not null and o.email = c.email and c.phone_verified_at is not null and o.phone = c.phone
      order by o.placed_at, o.id
    `
  ).map((o) => o.address)

export const insertShopperSession = async (tx: ScopedSql, s: { idHash: string; storeId: string; customerId: string; expiresAt: Date; now: Date }): Promise<void> => {
  await tx`insert into customer_session (id_hash, store_id, customer_id, created_at, last_seen_at, expires_at) values (${s.idHash}, ${s.storeId}, ${s.customerId}, ${s.now}, ${s.now}, ${s.expiresAt})`
}

/** A live session of an active shopper of this store, moved on 30 days from now. */
export const touchShopperSession = async (tx: ScopedSql, idHash: string, storeId: string, now: Date, expiresAt: Date): Promise<string | null> =>
  (
    await tx<{ customer_id: string }[]>`
      with live as (
        select s.id_hash, s.customer_id, s.last_seen_at from customer_session s join customer c on c.id = s.customer_id and c.store_id = ${storeId} and c.status = 'active'
        where s.id_hash = ${idHash} and s.store_id = ${storeId} and s.ended_at is null and s.expires_at > ${now}
      ), moved as (
        -- Moved on at most hourly: every storefront read carries the session, and most change nothing.
        update customer_session set last_seen_at = ${now}, expires_at = ${expiresAt}
        where id_hash in (select id_hash from live where last_seen_at < ${new Date(now.getTime() - 3_600_000)}) returning id_hash
      )
      select customer_id from live
    `
  )[0]?.customer_id ?? null

/** Every way into the account ends: its sessions, and the assistants connected to it (docs/api/AGENTS.md §3). */
export const endShopperSessions = async (tx: ScopedSql, customerId: string, storeId: string, now: Date): Promise<void> => {
  await tx`update customer_session set ended_at = ${now} where customer_id = ${customerId} and store_id = ${storeId} and ended_at is null`
  await tx`delete from agent_grant where customer_id = ${customerId} and store_id = ${storeId}`
  await tx`update agent_token set revoked_at = ${now} where customer_id = ${customerId} and store_id = ${storeId} and revoked_at is null`
}

/**
 * The cron's sweep: codes a day past their expiry, which hold an email or number that may be no customer's, and
 * sessions ended or expired 30 days ago.
 */
export const purgeShopperIdentity = async (tx: ScopedSql, now: Date, limit: number): Promise<number> => {
  const codes = await tx`delete from customer_code where id in (select id from customer_code where expires_at < ${new Date(now.getTime() - 86_400_000)} limit ${limit})`
  const sessions = await tx`
    delete from customer_session where id_hash in (select id_hash from customer_session
      where coalesce(ended_at, expires_at) < ${new Date(now.getTime() - 30 * 86_400_000)} limit ${limit})
  `
  return codes.count + sessions.count
}

export const endShopperSession = async (tx: ScopedSql, idHash: string, storeId: string, now: Date): Promise<string | null> =>
  (await tx<{ customer_id: string }[]>`update customer_session set ended_at = ${now} where id_hash = ${idHash} and store_id = ${storeId} and ended_at is null returning customer_id`)[0]?.customer_id ?? null

export interface AccountCountsRow {
  customers: number
  with_email: number
  with_phone: number
  phone_only: number
}

/** Settings › Customer accounts' line: accounts, with an email, with a number, and those a switch to email-only would ask. */
export const countAccounts = async (tx: ScopedSql, storeId: string): Promise<AccountCountsRow> =>
  (
    await tx<AccountCountsRow[]>`
      select count(*)::int as customers, count(email)::int as with_email, count(phone)::int as with_phone,
        count(*) filter (where phone is not null and email is null)::int as phone_only
      from customer where store_id = ${storeId} and status <> 'deleted'
    `
  )[0] ?? { customers: 0, with_email: 0, with_phone: 0, phone_only: 0 }

export const saveCustomerAuth = async (tx: ScopedSql, storeId: string, mode: { email: boolean; phone: boolean }, now: Date): Promise<void> => {
  await tx`
    insert into store_customer_auth (store_id, email_enabled, phone_enabled, updated_at) values (${storeId}, ${mode.email}, ${mode.phone}, ${now})
    on conflict (store_id) do update set email_enabled = excluded.email_enabled, phone_enabled = excluded.phone_enabled, updated_at = excluded.updated_at,
      revision = store_customer_auth.revision + 1
  `
}

export interface AddressRow {
  id: string
  name: string
  line1: string
  line2: string | null
  city: string
  region: string | null
  postal_code: string | null
  country: string
  phone: string | null
  is_default_shipping: boolean
  latitude: number | null
  longitude: number | null
  label_kind: AddressLabel['kind'] | null
  label_name: string | null
}

/** A shopper's name for a saved address (migration 0427): a name only with `other`. */
export interface AddressLabel {
  kind: 'home' | 'work' | 'other'
  name: string | null
}

export const maxAddresses = 20

export const selectAddresses = (tx: ScopedSql, customerId: string): Promise<AddressRow[]> =>
  tx<AddressRow[]>`
    select id, name, line1, line2, city, region, postal_code, country, phone, is_default_shipping, latitude, longitude, label_kind, label_name from customer_address
    where customer_id = ${customerId} and deleted_at is null order by is_default_shipping desc, created_at, id limit ${maxAddresses}
  `

export interface AddressWrite {
  name: string
  line1: string
  line2: string | null
  city: string
  region: string | null
  postalCode: string | null
  country: string
  phone: string | null
  latitude: number | null
  longitude: number | null
  /** Null on an edit leaves the address's default as it was. */
  isDefault: boolean | null
  /** Left out, an edit keeps the label it had; null clears it. */
  label?: AddressLabel | null
}

export const saveAddress = async (tx: ScopedSql, storeId: string, customerId: string, id: string | null, a: AddressWrite): Promise<string | null> => {
  // An address that isn't the shopper's changes nothing, its default included.
  if (id !== null && (await tx`select id from customer_address where id = ${id} and customer_id = ${customerId} and deleted_at is null for update`).length === 0) return null
  if (a.isDefault) await tx`update customer_address set is_default_shipping = false where customer_id = ${customerId} and is_default_shipping and deleted_at is null`
  if (id === null) {
    const [row] = await tx<{ id: string }[]>`
      insert into customer_address (customer_id, store_id, name, line1, line2, city, region, postal_code, country, phone, latitude, longitude, is_default_shipping, label_kind, label_name)
      values (${customerId}, ${storeId}, ${a.name}, ${a.line1}, ${a.line2}, ${a.city}, ${a.region}, ${a.postalCode}, ${a.country}, ${a.phone}, ${a.latitude}, ${a.longitude}, ${a.isDefault === true},
        ${a.label?.kind ?? null}, ${a.label?.name ?? null})
      returning id
    `
    return row?.id ?? null
  }
  const keep = a.label === undefined
  const done = await tx`
    update customer_address set name = ${a.name}, line1 = ${a.line1}, line2 = ${a.line2}, city = ${a.city}, region = ${a.region},
      postal_code = ${a.postalCode}, country = ${a.country}, phone = ${a.phone}, latitude = ${a.latitude}, longitude = ${a.longitude}, is_default_shipping = ${a.isDefault === null ? tx`is_default_shipping` : a.isDefault},
      label_kind = ${keep ? tx`label_kind` : (a.label?.kind ?? null)}, label_name = ${keep ? tx`label_name` : (a.label?.name ?? null)}
    where id = ${id} and customer_id = ${customerId} and deleted_at is null
  `
  return done.count > 0 ? id : null
}

/** Soft-deleted, its map pin and label's name erased with it (DATA-MODEL §5). */
export const removeAddress = async (tx: ScopedSql, customerId: string, id: string, now: Date): Promise<boolean> =>
  (await tx`update customer_address set deleted_at = ${now}, is_default_shipping = false, latitude = null, longitude = null, label_name = null where id = ${id} and customer_id = ${customerId} and deleted_at is null`).count > 0

export const selectAccount = async (tx: ScopedSql, customerId: string): Promise<{ id: string; name: string | null; email: string | null; phone: string | null; email_verified_at: Date | null; phone_verified_at: Date | null } | null> =>
  (await tx<{ id: string; name: string | null; email: string | null; phone: string | null; email_verified_at: Date | null; phone_verified_at: Date | null }[]>`
    select id, name, email, phone, email_verified_at, phone_verified_at from customer where id = ${customerId}
  `)[0] ?? null

export const renameShopper = async (tx: ScopedSql, customerId: string, name: string | null): Promise<boolean> =>
  (await tx`update customer set name = ${name} where id = ${customerId}`).count > 0

export const selectStoreName = async (tx: ScopedSql, storeId: string): Promise<string | null> =>
  (await tx<{ name: string }[]>`select name from store where id = ${storeId}`)[0]?.name ?? null
