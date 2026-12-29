import { pgArray, type ScopedSql } from './index'

// OAuth for agents acting for a store's customer (docs/api/AGENTS.md §3; migration 0461), in system scope as shopper
// sessions are: every query names the store the request's host resolved, so one store's client, code or token is never found on another's.

export interface AgentClientRow {
  id: string
  client_name: string
  redirect_uris: string[]
}

export const insertAgentClient = async (tx: ScopedSql, storeId: string, name: string, redirectUris: readonly string[], registeredFrom: string | null = null): Promise<AgentClientRow> => {
  const [row] = await tx<AgentClientRow[]>`
    insert into agent_client (store_id, client_name, redirect_uris, registered_from) values (${storeId}, ${name}, ${pgArray(redirectUris)}::text[], ${registeredFrom}) returning id, client_name, redirect_uris
  `
  if (!row) throw new Error('agent client not written')
  return row
}

/** Forgets where clients registered from once the hour it is counted over has passed; every store's when none is named. */
export const forgetRegisteredFrom = async (tx: ScopedSql, storeId: string | null, before: Date): Promise<void> => {
  await tx`update agent_client set registered_from = null where registered_from is not null and created_at <= ${before} and ${storeId === null ? tx`true` : tx`store_id = ${storeId}`}`
}

/** How many clients registered in this store since a time, by anyone and from one address (its hash). */
export const countAgentClientsSince = async (tx: ScopedSql, storeId: string, registeredFrom: string, since: Date): Promise<{ store: number; address: number }> =>
  (await tx<{ store: number; address: number }[]>`
    select count(*)::int as store, (count(*) filter (where registered_from = ${registeredFrom}))::int as address from agent_client where store_id = ${storeId} and created_at > ${since}
  `)[0] ?? { store: 0, address: 0 }

export const selectAgentClient = async (tx: ScopedSql, storeId: string, id: string): Promise<AgentClientRow | null> =>
  (await tx<AgentClientRow[]>`select id, client_name, redirect_uris from agent_client where id = ${id} and store_id = ${storeId}`)[0] ?? null

export const insertAgentGrant = async (
  tx: ScopedSql,
  g: { codeHash: string; clientId: string; storeId: string; customerId: string; redirectUri: string; codeChallenge: string; expiresAt: Date },
): Promise<void> => {
  await tx`
    insert into agent_grant (code_hash, client_id, store_id, customer_id, redirect_uri, code_challenge, expires_at)
    values (${g.codeHash}, ${g.clientId}, ${g.storeId}, ${g.customerId}, ${g.redirectUri}, ${g.codeChallenge}, ${g.expiresAt})
  `
}

/** A code is taken once: the grant is deleted as it is read, so a second exchange finds nothing. */
export const takeAgentGrant = async (tx: ScopedSql, storeId: string, codeHash: string, now: Date) =>
  (
    await tx<{ client_id: string; customer_id: string; redirect_uri: string; code_challenge: string }[]>`
      delete from agent_grant where code_hash = ${codeHash} and store_id = ${storeId} and expires_at > ${now}
      returning client_id, customer_id, redirect_uri, code_challenge
    `
  )[0] ?? null

export const insertAgentToken = async (tx: ScopedSql, t: { tokenHash: string; clientId: string; storeId: string; customerId: string; expiresAt: Date }): Promise<void> => {
  await tx`
    insert into agent_token (token_hash, client_id, store_id, customer_id, expires_at)
    values (${t.tokenHash}, ${t.clientId}, ${t.storeId}, ${t.customerId}, ${t.expiresAt})
  `
}

/** The customer and the client's name a live token stands for, in this store only. */
export const selectAgentToken = async (tx: ScopedSql, storeId: string, tokenHash: string, now: Date) =>
  (
    await tx<{ customer_id: string; client_name: string }[]>`
      select t.customer_id, c.client_name from agent_token t join agent_client c on c.id = t.client_id
      join customer u on u.id = t.customer_id and u.store_id = t.store_id and u.status = 'active'
      where t.token_hash = ${tokenHash} and t.store_id = ${storeId} and t.revoked_at is null and t.expires_at > ${now}
    `
  )[0] ?? null

/** Ends one live token, where it is this client's when one is named; answers whose it was, once. */
export const revokeAgentToken = async (tx: ScopedSql, storeId: string, tokenHash: string, clientId: string | null, now: Date) =>
  (
    await tx<{ customer_id: string; client_name: string }[]>`
      update agent_token t set revoked_at = ${now} from agent_client c
      where c.id = t.client_id and t.token_hash = ${tokenHash} and t.store_id = ${storeId} and t.revoked_at is null and t.expires_at > ${now}
        and ${clientId === null ? tx`true` : tx`t.client_id = ${clientId}`}
      returning t.customer_id, c.client_name
    `
  )[0] ?? null

/** Ends every agent's access to a store's customers: live tokens, and codes not yet exchanged. */
export const revokeStoreAgentAuth = async (tx: ScopedSql, storeId: string, now: Date): Promise<void> => {
  await tx`delete from agent_grant where store_id = ${storeId}`
  await tx`update agent_token set revoked_at = ${now} where store_id = ${storeId} and revoked_at is null`
}

/** Codes and tokens past their time, and clients a day old that hold neither, cleared by the daily cron. */
export const deleteExpiredAgentAuth = async (tx: ScopedSql, now: Date): Promise<void> => {
  await forgetRegisteredFrom(tx, null, new Date(now.getTime() - 3_600_000))
  await tx`delete from agent_grant where expires_at < ${now}`
  await tx`delete from agent_token where expires_at < ${new Date(now.getTime() - 30 * 86_400_000)}`
  await tx`
    delete from agent_client c where c.created_at < ${new Date(now.getTime() - 86_400_000)}
      and not exists (select 1 from agent_grant g where g.client_id = c.id) and not exists (select 1 from agent_token t where t.client_id = c.id)
  `
}
