import type postgres from 'postgres'
import { z } from 'zod'
import type { SecretBox } from '#auth/secretBox'
import { selectSealedCourierAccounts } from '#db/scoped/courierAccounts'
import { withSystemScope } from '#db/scoped/index'
import type { CourierProvider } from '#core/couriers'
import type { StoreCourierAccounts } from './index'

// A store's own courier logins (#1489; THIRD-PARTY-ACCESS §4): sealed as one value by the shipping service, opened only
// here, where a call to the courier is about to go out.

const sealedLogin = z.object({ password: z.string().min(1), webhookToken: z.string().min(1).nullish() })

// A value that opens to something else (a key rotation, a bad write) is no account, never a thrown error at checkout.
const parsedLogin = (opened: string) => {
  try {
    return sealedLogin.safeParse(JSON.parse(opened))
  } catch {
    return null
  }
}

/** The store's logins, opened; a store with none, or a value that won't open, has no account. */
export const storeCourierAccounts =
  (sql: postgres.Sql, secrets: SecretBox | null) =>
  async (storeId: string): Promise<StoreCourierAccounts> => {
    const none: StoreCourierAccounts = { shiprocket: null, shippingxpress: null, easypost: null }
    if (!secrets) return none
    const rows = await withSystemScope(sql, (tx) => selectSealedCourierAccounts(tx, storeId))
    const loginOf = async (provider: CourierProvider) => {
      const row = rows.find((r) => r.provider === provider)
      const opened = row ? await secrets.open(row.credentials_sealed) : null
      const login = opened ? parsedLogin(opened) : null
      return row && login?.success ? { ...login.data, email: row.email, channelId: row.channel_id } : null
    }
    const [shiprocket, shippingxpress] = await Promise.all([loginOf('shiprocket'), loginOf('shippingxpress')])
    return {
      ...none,
      shiprocket: shiprocket?.email ? { email: shiprocket.email, password: shiprocket.password, webhookToken: shiprocket.webhookToken ?? null, channelId: shiprocket.channelId } : null,
      shippingxpress: shippingxpress ? { token: shippingxpress.password } : null,
    }
  }
